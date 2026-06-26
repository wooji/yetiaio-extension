import type { OfferScrapeResult } from '../shared/types';

export async function fetchSellerNames(sellerIds: string[]): Promise<Record<string, string>> {
  const map: Record<string, string> = {};
  await Promise.all(sellerIds.slice(0, 12).map(async (id) => {
    try {
      const res = await fetch(`/sp?seller=${id}`, { credentials: 'include' });
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const name =
        doc.querySelector<HTMLElement>('#sellerName')?.textContent?.trim() ??
        doc.querySelector<HTMLElement>('.a-profile-name')?.textContent?.trim() ??
        doc.querySelector<HTMLElement>('h1')?.textContent?.trim() ??
        doc.title.replace(/^Amazon\.com\s*:\s*/i, '').replace(/\s*:.*$/, '').trim();
      if (name && name.length > 1 && name !== id) map[id] = name;
    } catch { /* skip */ }
  }));
  return map;
}

function extractOfferListingIdFromForm(offerEl: Element): string | undefined {
  // Try every form inside this offer block
  const forms = offerEl.querySelectorAll<HTMLFormElement>('form');
  for (const form of forms) {
    // FormData reads ALL inputs including hidden ones — works even in React-rendered forms
    const fd = new FormData(form);
    const id = (fd.get('offerListingID.0') ?? fd.get('offerListingID')) as string | null;
    if (id) return id;

    // Fallback: direct input query (in case FormData misses it)
    const input = form.querySelector<HTMLInputElement>('input[name*="offerListing"]');
    if (input?.value) return input.value;
  }

  // Also check data attributes on ATC buttons
  const btn = offerEl.querySelector<HTMLElement>('[data-offer-listing-id], [data-aod-atc-offer-listing-id]');
  if (btn) {
    return btn.getAttribute('data-offer-listing-id') ??
           btn.getAttribute('data-aod-atc-offer-listing-id') ?? undefined;
  }

  return undefined;
}

async function probeAmazonStock(offerListingId: string, asin: string): Promise<number> {
  try {
    const body = new URLSearchParams({
      'ASIN.0': asin,
      'offerListingID.0': offerListingId,
      'quantity.0': '999',
      'submit.add-to-cart': 'Submit',
    });

    const res = await fetch('/gp/add-to-cart/html/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      credentials: 'include',
    });

    const html = await res.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    let qty = 0;

    // Quantity input in cart page (name="quantity.CXXXXX")
    const qtyInput = doc.querySelector<HTMLInputElement>('input[name^="quantity."]');
    if (qtyInput?.value) qty = parseInt(qtyInput.value, 10) || 0;

    // "We couldn't add more than X" or "maximum ... X" error
    if (!qty) {
      const m = html.match(/(?:couldn.t add more than|maximum.*?is|only)\s+(\d+)/i);
      if (m) qty = parseInt(m[1], 10);
    }

    // "X of this item added"
    if (!qty) {
      const m = html.match(/(\d+)\s+of\s+this\s+item/i);
      if (m) qty = parseInt(m[1], 10);
    }

    // sc-quantity-textfield span
    if (!qty) {
      const span = doc.querySelector('.sc-quantity-textfield, [data-quantity]');
      if (span?.textContent) qty = parseInt(span.textContent.trim(), 10) || 0;
    }

    console.log(`[YetiAIO] cart probe ${offerListingId.slice(0, 16)}… → ${qty}`);

    // Clean up cart
    const deleteM = html.match(/name="delete\.([^"]+)"/);
    if (deleteM) {
      const del = new URLSearchParams({ [`delete.${deleteM[1]}`]: 'Delete' });
      fetch('/gp/cart/view.html', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: del.toString(),
        credentials: 'include',
      }).catch(() => {});
    }

    return qty;
  } catch {
    return 0;
  }
}

async function enrichWithCartProbes(results: OfferScrapeResult[], asin: string): Promise<OfferScrapeResult[]> {
  const toProbe = results.filter(r => r.offerListingId && r.stock === 0);
  if (toProbe.length === 0) return results;

  console.log(`[YetiAIO] cart-probing ${toProbe.length} sellers`);
  const BATCH = 3;
  for (let i = 0; i < toProbe.length; i += BATCH) {
    await Promise.all(toProbe.slice(i, i + BATCH).map(async r => {
      const count = await probeAmazonStock(r.offerListingId!, asin);
      if (count > 0) r.stock = count;
    }));
  }
  return results;
}

function parseAodContainer(container: Element): OfferScrapeResult[] {
  const results: OfferScrapeResult[] = [];
  const offers = container.querySelectorAll('[id^="aod-offer"]');
  console.log('[YetiAIO] AOD DOM offer nodes:', offers.length);

  offers.forEach((offer) => {
    const link = offer.querySelector<HTMLAnchorElement>('a[href*="seller="]');
    if (!link) return;
    const href = link.getAttribute('href') ?? '';
    const m = href.match(/[?&]seller=([A-Z0-9]{10,})/);
    if (!m) return;
    const sellerId = m[1];
    if (results.find(r => r.sellerId === sellerId)) return;

    const sellerName = link.textContent?.trim() ?? '';
    if (!sellerName || sellerName.length < 2) return;

    let stock = 0;
    const text = offer.textContent ?? '';
    const onlyM = text.match(/Only (\d+) left/i);
    const countM = text.match(/(\d+) (available|in stock)/i);
    if (onlyM) stock = parseInt(onlyM[1], 10);
    else if (countM) stock = parseInt(countM[1], 10);
    else if (/in stock/i.test(text) && !/out of stock/i.test(text)) stock = 99;

    const offerListingId = extractOfferListingIdFromForm(offer);
    console.log(`[YetiAIO] offer ${sellerId}: offerListingId=${offerListingId ? offerListingId.slice(0, 20) + '…' : 'NOT FOUND'}`);

    results.push({ sellerId, sellerName, stock, offerListingId });
  });
  return results;
}

function waitForElement(selector: string, timeout = 5000): Promise<Element | null> {
  return new Promise((resolve) => {
    const el = document.querySelector(selector);
    if (el) { resolve(el); return; }
    const observer = new MutationObserver(() => {
      const found = document.querySelector(selector);
      if (found) { observer.disconnect(); resolve(found); }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { observer.disconnect(); resolve(null); }, timeout);
  });
}

export async function scrapeOfferListing(asin: string): Promise<OfferScrapeResult[]> {
  let results: OfferScrapeResult[] = [];

  // Strategy 1: AOD already in DOM
  const existingAod = document.querySelector('#aod-container, #aod-main-offer-price');
  if (existingAod) {
    results = parseAodContainer(existingAod);
    console.log('[YetiAIO] scraped (existing AOD):', results.length, 'sellers');
  }

  // Strategy 2: Click "See All Buying Options"
  if (!results.length) {
    const trigger =
      document.querySelector<HTMLElement>('#aod-ingress-link') ??
      document.querySelector<HTMLElement>('[data-feature-name="aod-ingress"] a') ??
      Array.from(document.querySelectorAll<HTMLElement>('a, button')).find(el =>
        /all buying options|see all/i.test(el.textContent ?? '')
      ) ?? null;

    if (trigger) {
      console.log('[YetiAIO] clicking AOD trigger');
      trigger.click();
      const aodEl = await waitForElement('#aod-container, [id^="aod-offer"]', 6000);
      if (aodEl) {
        await new Promise(r => setTimeout(r, 1000)); // let all offers render
        const container = document.querySelector('#aod-container') ?? aodEl.parentElement ?? document.body;
        results = parseAodContainer(container);
        console.log('[YetiAIO] scraped (click AOD):', results.length, 'sellers');
        // Cart probe BEFORE closing — forms still in DOM (offerListingId already extracted)
      }
    }
  }

  // Strategy 3: seller links on page
  if (!results.length) {
    document.querySelectorAll<HTMLAnchorElement>('a[href*="seller="]').forEach((link) => {
      const href = link.getAttribute('href') ?? '';
      const m = href.match(/[?&]seller=([A-Z0-9]{10,})/);
      if (!m) return;
      const sellerId = m[1];
      if (results.find(r => r.sellerId === sellerId)) return;
      const sellerName = link.textContent?.trim() ?? '';
      if (!sellerName || sellerName.length < 2) return;
      results.push({ sellerId, sellerName, stock: 0 });
    });
  }

  // Cart probe sellers that have offerListingId but stock=0
  results = await enrichWithCartProbes(results, asin);

  // Close AOD after probing
  document.querySelector<HTMLElement>('#aod-close, [data-action="aod-close"], .aod-close-button')?.click();

  console.log('[YetiAIO] final results:', JSON.stringify(results));
  return results;
}
