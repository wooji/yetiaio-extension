import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { WalmartApp } from '../walmart/WalmartApp';
import { fetchWalmartProduct } from '../walmart/fetcher';
import type { WalmartSeller } from '../walmart/types';
import panelCss from '../panel/panel.css?inline';

// ── Fetch interceptor (page-context script injected via web_accessible_resources)
function injectInterceptor() {
  if (document.getElementById('yio-intercept')) return;
  const s = document.createElement('script');
  s.id = 'yio-intercept';
  s.src = chrome.runtime.getURL('interceptor.js');
  (document.head || document.documentElement).prepend(s);
}

// ── Intercepted seller storage ────────────────────────────────────────────────
const _intercepted: WalmartSeller[] = [];
const _listeners: Array<() => void> = [];
// Raw debug: last 10 intercepted payloads (url + truncated data)
const _rawDebug: Array<{ url: string; keys: string; sample: string }> = [];
// Stock updates from proxy cart probes (sellerId → real stockCount)
const _stockUpdates = new Map<string, number>();
const _stockListeners: Array<(sellerId: string, count: number) => void> = [];

// Route GET fetches through the MAIN-world interceptor so Cloudflare sees a page request, not extension.
let _mwFetchId = 0;
const _mwPending = new Map<number, (r: { status: number; text: string }) => void>();
window.addEventListener('message', (ev: MessageEvent) => {
  const d = ev.data as { __yioFetchResult?: number; id?: number; status?: number; text?: string };
  if (d?.__yioFetchResult !== 1 || d.id == null) return;
  const resolve = _mwPending.get(d.id);
  if (resolve) { _mwPending.delete(d.id); resolve({ status: d.status ?? 0, text: d.text ?? '' }); }
});
function mainWorldFetch(url: string, opts: Record<string, unknown> = {}): Promise<{ status: number; text: string }> {
  return new Promise((resolve) => {
    const id = ++_mwFetchId;
    _mwPending.set(id, resolve);
    window.postMessage({ __yioFetch: 1, id, url, opts }, '*');
    setTimeout(() => { if (_mwPending.delete(id)) resolve({ status: 0, text: '' }); }, 15000);
  });
}

let _probInFlight = false;
async function pageProbeStock(itemId: string, sellers: Array<{ sellerId: string; offerId: string }>) {
  if (_probInFlight) return;
  _probInFlight = true;
  console.log(`[YetiAIO] page probe: ${sellers.length} sellers`);

  function emitStock(sellerId: string, qty: number) {
    _stockUpdates.set(sellerId, qty);
    _stockListeners.forEach(fn => fn(sellerId, qty));
  }

  for (const { sellerId, offerId } of sellers) {
    let resolved = false;

    // Method A: v4 JSON API (GET) via MAIN-world proxy to bypass Cloudflare
    try {
      const url = `https://www.walmart.com/api/product/v4/page/products?itemId=${itemId}&offerId=${encodeURIComponent(offerId)}&pageType=ItemPage`;
      const r = await mainWorldFetch(url, { headers: { accept: 'application/json', 'wm_mp': 'true', 'x-o-platform': 'rweb', 'x-o-bu': 'WALMART-US' }, credentials: 'include' });
      console.log(`[YetiAIO] v4-api ${sellerId} → HTTP ${r.status}`);
      if (r.status >= 200 && r.status < 300) {
        const raw = r.text;
        const snap = raw.match(/"(quantityOnHand|orderLimit|maxCartQuantity|availableQuantity|stockCount|quantityLabel)"[^,]{0,60}/g);
        console.log(`[YetiAIO] v4-api fields ${sellerId}:`, snap?.slice(0,8).join(' | '));
        const m = raw.match(/"quantityOnHand"\s*:\s*(\d+)/);
        if (m && parseInt(m[1], 10) > 0) {
          emitStock(sellerId, parseInt(m[1], 10)); resolved = true;
        }
      }
    } catch (e) { console.log(`[YetiAIO] v4-api error:`, e); }

    // Method B: HTML page fetch via MAIN-world proxy
    if (!resolved) {
      try {
        const r = await mainWorldFetch(`https://www.walmart.com/ip/${itemId}?offerId=${encodeURIComponent(offerId)}`, { headers: { accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' }, credentials: 'include' });
        console.log(`[YetiAIO] page-fetch ${sellerId} → HTTP ${r.status}`);
        if (r.status >= 200 && r.status < 300) {
          const html = r.text;

          // Extract __NEXT_DATA__ and dump the full offer object matching this offerId
          try {
            const ndm = html.match(/<script id="__NEXT_DATA__"[^>]*>(\{.{20,})\s*<\/script>/s);
            console.log(`[YetiAIO] __NEXT_DATA__ found=${!!ndm} len=${ndm?.[1]?.length ?? 0}`);
            if (ndm) {
              let nd: Record<string, unknown>;
              try { nd = JSON.parse(ndm[1]) as Record<string, unknown>; }
              catch (pe) { console.log(`[YetiAIO] __NEXT_DATA__ JSON.parse fail:`, String(pe).slice(0,200)); nd = {} as Record<string, unknown>; }
              const allO = findAllOffers(nd);
              console.log(`[YetiAIO] __NEXT_DATA__ allOffers count=${allO.length}`);
              const myOffer = allO.find(o => String(o['offerId'] ?? '') === offerId || String(o['sellerId'] ?? '') === sellerId);
              if (myOffer) {
                console.log(`[YetiAIO] FULL offer ${sellerId}:`, JSON.stringify(myOffer));
              } else if (allO.length > 0) {
                console.log(`[YetiAIO] sample offer keys:`, Object.keys(allO[0]).join(','));
              }
            } else {
              // Log a snippet of HTML to understand the page structure
              const qohIdx = html.indexOf('"quantityOnHand"');
              if (qohIdx >= 0) console.log(`[YetiAIO] qoh context:`, html.slice(Math.max(0,qohIdx-30), qohIdx+80));
            }
          } catch (ndErr) { console.log(`[YetiAIO] __NEXT_DATA__ error:`, String(ndErr).slice(0,200)); }

          const snap = html.match(/"(quantityOnHand|orderLimit|maxCartQuantity|availableQuantity|stockCount|quantityLabel)"[^,]{0,80}/g);
          console.log(`[YetiAIO] page fields ${sellerId}:`, snap?.slice(0, 8).join(' | '));

          // quantityOnHand direct
          const qoh = html.match(/"quantityOnHand"\s*:\s*(\d+)/);
          if (qoh && parseInt(qoh[1], 10) > 0) {
            emitStock(sellerId, parseInt(qoh[1], 10)); resolved = true;
          }
          // "Only X left" text
          if (!resolved) {
            const only = html.match(/Only (\d+) left/i);
            if (only) { emitStock(sellerId, parseInt(only[1], 10)); resolved = true; }
          }
          // orderLimit from this specific offerId page — when < Walmart default (12), IS actual stock
          if (!resolved) {
            const ol = html.match(/"orderLimit"\s*:\s*(\d+)/);
            if (ol) {
              const limit = parseInt(ol[1], 10);
              if (limit < 12) {
                console.log(`[YetiAIO] orderLimit-as-stock ${sellerId} → ${limit}`);
                emitStock(sellerId, limit); resolved = true;
              }
            }
          }

          // Method C: alternative cart endpoint (different Cloudflare profile — not the blocked v2 path)
          if (!resolved) {
            try {
              const uuid = crypto.randomUUID();
              const r2 = await fetch(`https://www.walmart.com/api/v3/cart/guest/${uuid}/items`, {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  'accept': 'application/json',
                  'wm_mp': 'true',
                  'x-o-bu': 'WALMART-US',
                  'x-o-platform': 'rweb',
                  'x-o-segment': 'oaoh',
                  'tenant-id': 'elh9ie',
                },
                credentials: 'include',
                body: JSON.stringify({ items: [{ itemId, offerId, quantity: 9999 }] }),
              });
              console.log(`[YetiAIO] v3-cart ${sellerId} → HTTP ${r2.status}`);
              if (r2.ok) {
                const cj = await r2.json() as { items?: Array<{ maxQuantity?: number; quantity?: number }> };
                const mq = cj?.items?.[0]?.maxQuantity;
                if (mq != null) { emitStock(sellerId, mq); resolved = true; }
                console.log(`[YetiAIO] v3-cart ${sellerId} maxQty=${mq}`);
              }
            } catch (e2) { console.log(`[YetiAIO] v3-cart error:`, e2); }
          }
        }
      } catch (e) { console.log(`[YetiAIO] page-fetch error:`, e); }
    }

    if (!resolved) console.log(`[YetiAIO] no stock resolved for ${sellerId}`);
    await new Promise(res => setTimeout(res, 300));
  }
  _probInFlight = false;
}

/** Collect ALL arrays with sellerId+offerId items; return the largest (= real marketplace offer list). */
function findOfferArray(obj: unknown, _candidates: Record<string,unknown>[][] = [], depth = 0): Record<string, unknown>[] {
  if (!obj || typeof obj !== 'object' || depth > 10) {
    if (depth === 0) return (_candidates.sort((a, b) => b.length - a.length)[0] ?? []);
    return [];
  }
  if (Array.isArray(obj)) {
    const hits = (obj as unknown[]).filter(item =>
      item && typeof item === 'object' &&
      typeof (item as Record<string,unknown>)['sellerId'] === 'string' &&
      (item as Record<string,unknown>)['sellerId'] !== '' &&
      ('offerId' in (item as object) || 'priceInfo' in (item as object))
    ) as Record<string, unknown>[];
    if (hits.length > 0) _candidates.push(hits);
    for (const item of obj) findOfferArray(item, _candidates, depth + 1);
  } else {
    for (const key of Object.keys(obj as object)) findOfferArray((obj as Record<string,unknown>)[key], _candidates, depth + 1);
  }
  if (depth === 0) return (_candidates.sort((a, b) => b.length - a.length)[0] ?? []);
  return [];
}

/** Flatten all offer-like objects anywhere in the tree (for __NEXT_DATA__ inspection). */
function findAllOffers(obj: unknown, acc: Record<string, unknown>[] = [], depth = 0): Record<string, unknown>[] {
  if (!obj || typeof obj !== 'object' || depth > 15) return acc;
  if (Array.isArray(obj)) {
    for (const item of obj as unknown[]) {
      if (item && typeof item === 'object' && ('sellerId' in (item as object) || 'offerId' in (item as object))) {
        acc.push(item as Record<string, unknown>);
      }
      findAllOffers(item, acc, depth + 1);
    }
  } else {
    for (const v of Object.values(obj as Record<string, unknown>)) findAllOffers(v, acc, depth + 1);
  }
  return acc;
}

function parseApiResponse(data: unknown, pageItemId?: string | null): WalmartSeller[] {
  // Try known path data.product.allOffers first
  const typed = data as Record<string, unknown>;
  const directOffers = ((typed?.['data'] as Record<string,unknown>)?.['product'] as Record<string,unknown>)?.['allOffers'];
  const raw: Record<string, unknown>[] = Array.isArray(directOffers) && directOffers.length > 0
    ? directOffers as Record<string, unknown>[]
    : findOfferArray(data);

  // Filter to only offers for THIS product — rejects carousel/ad/recommendation data
  const filtered = pageItemId
    ? raw.filter(o => !o['usItemId'] || String(o['usItemId']) === pageItemId)
    : raw;

  if (pageItemId && filtered.length < raw.length) {
    console.log(`[YetiAIO] parseApiResponse: filtered ${raw.length - filtered.length} offers for wrong product (kept ${filtered.length} for itemId=${pageItemId})`);
  }

  return filtered.map(o => {
    const sid = String(o['sellerId'] ?? '');
    if (!sid) return null;
    const price =
      ((o['priceInfo'] as Record<string,unknown>|undefined)?.['currentPrice'] as Record<string,unknown>|undefined)?.['price'] as number | undefined ??
      (o['price'] as number | undefined) ?? 0;
    // orderLimit is inside fulfillmentOptions[SHIPPING].orderLimit
    const fulfillmentOptions = o['fulfillmentOptions'] as Array<Record<string,unknown>> | undefined;
    const shippingOpt = fulfillmentOptions?.find(f => f['type'] === 'SHIPPING');
    const orderLimit = (shippingOpt?.['orderLimit'] as number | null | undefined) ?? (o['orderLimit'] as number | null | undefined) ?? null;
    const shipPrice = (o['shippingOption'] as Record<string,unknown>|undefined)?.['shipPrice'] as Record<string,unknown> | undefined;
    return {
      sellerId: sid,
      sellerName: String(o['sellerDisplayName'] ?? o['sellerName'] ?? sid),
      price: typeof price === 'number' ? price : 0,
      shipping: (shipPrice?.['price'] as number | undefined) ?? 0,
      stockCount: (o['quantityOnHand'] as number | null | undefined) ?? null,
      availabilityStatus: String(o['availabilityStatus'] ?? shippingOpt?.['availabilityStatus'] ?? 'UNKNOWN'),
      orderLimit,
      isFulfillmentWalmart: o['wfsEnabled'] === true || o['fulfillmentType'] === 'FC',
      isWalmartSold: sid === '0' || String(o['sellerType'] ?? '').toUpperCase() === 'WMT',
      source: 'dom-scrape' as const,
    } satisfies WalmartSeller;
  }).filter((s): s is WalmartSeller => s !== null);
}

// Reset state when SPA navigates to a different product
let _currentItemId = extractItemId();
function resetIfNavigated() {
  const newId = extractItemId();
  if (newId && newId !== _currentItemId) {
    console.log(`[YetiAIO] SPA navigation: ${_currentItemId} → ${newId}, resetting intercepted sellers`);
    _currentItemId = newId;
    _intercepted.length = 0;
    _stockUpdates.clear();
  }
}
// Hook history.pushState/replaceState for SPA nav detection
const _origPush = history.pushState.bind(history);
const _origReplace = history.replaceState.bind(history);
history.pushState = function(...args) { _origPush(...args); resetIfNavigated(); };
history.replaceState = function(...args) { _origReplace(...args); resetIfNavigated(); };
window.addEventListener('popstate', resetIfNavigated);

window.addEventListener('message', (e: MessageEvent) => {
  if (!e.data?.__yio) return;
  const url: string = e.data.url ?? '';
  resetIfNavigated();
  // Cart probe stock update
  if (url === 'yio://stock') {
    const sellerId = e.data.sellerId as string;
    const stockCount = e.data.stockCount as number;
    if (sellerId && typeof stockCount === 'number') {
      _stockUpdates.set(sellerId, stockCount);
      _stockListeners.forEach(fn => fn(sellerId, stockCount));
    }
    return;
  }
  const data: unknown = e.data.data;
  // Store raw debug snapshot (top-level keys + first 2000 chars of JSON)
  if (_rawDebug.length < 20) {
    try {
      const topKeys = data && typeof data === 'object' ? Object.keys(data as object).join(',') : typeof data;
      const sample = JSON.stringify(data).slice(0, 2000);
      _rawDebug.push({ url, keys: topKeys, sample });
    } catch { /* ignore */ }
  }
  // Stock resolution when GetAllSellerOffers captured
  if (url.includes('GetAllSellerOffers')) {
    try {
      const allOffers = ((data as Record<string, unknown>)?.['data'] as Record<string, unknown>)?.['product'] as Record<string, unknown>;
      const offers = allOffers?.['allOffers'] as Array<Record<string, unknown>> | undefined;
      if (Array.isArray(offers) && offers.length > 0) {
        const itemId = String(offers[0]['usItemId'] ?? '') || extractItemId() || '';
        console.log(`[YetiAIO] GetAllSellerOffers captured: ${offers.length} offers, itemId=${itemId}`);
        // FULL raw dump of first offer — find every field Walmart returns
        console.log('[YetiAIO] RAW offer[0]:', JSON.stringify(offers[0], null, 2));
        console.log('[YetiAIO] RAW offer[1]:', JSON.stringify(offers[1], null, 2));

        // Pass 1: emit quantityOnHand directly from GQL response (WFS sellers have it)
        for (const o of offers) {
          const sid = String(o['sellerId'] ?? '');
          const qoh = o['quantityOnHand'];
          if (sid && qoh != null && typeof qoh === 'number' && qoh > 0) {
            console.log(`[YetiAIO] GQL quantityOnHand ${sid} → ${qoh}`);
            _stockUpdates.set(sid, qoh);
            _stockListeners.forEach(fn => fn(sid, qoh));
          }
        }

        // Pass 2: page-fetch probe for sellers still without stock (GET, not Cloudflare-blocked)
        const needProbe = offers
          .filter(o => o['sellerId'] && o['offerId'] && !(o['quantityOnHand'] != null && (o['quantityOnHand'] as number) > 0))
          .map(o => ({ sellerId: String(o['sellerId']), offerId: String(o['offerId']) }));
        if (itemId && needProbe.length > 0) {
          pageProbeStock(itemId, needProbe).catch(console.error);
        }
      }
    } catch { /* ignore */ }
  }

  const fresh = parseApiResponse(data, _currentItemId);
  // GetAllSellerOffers is authoritative — update existing entries, don't just skip dupes
  const isAuthoritative = url.includes('GetAllSellerOffers');
  let changed = 0;
  for (const s of fresh) {
    const existingIdx = _intercepted.findIndex(e => e.sellerId === s.sellerId);
    if (existingIdx >= 0) {
      if (isAuthoritative) {
        _intercepted[existingIdx] = s; // replace stale entry with authoritative data
        changed++;
      }
    } else {
      _intercepted.push(s);
      changed++;
    }
  }
  if (changed > 0) _listeners.forEach(fn => fn());
});

// Expose debug + stock subscription for panel
(window as unknown as Record<string, unknown>)['__yioRawDebug'] = _rawDebug;
(window as unknown as Record<string, unknown>)['__yioStockUpdates'] = _stockUpdates;
(window as unknown as Record<string, unknown>)['__yioOnStock'] = (fn: (sellerId: string, count: number) => void) => {
  _stockListeners.push(fn);
  return () => { const i = _stockListeners.indexOf(fn); if (i >= 0) _stockListeners.splice(i, 1); };
};

/** Wait for _intercepted to grow past `baseline` count, or timeout. */
function waitForMoreIntercept(baseline: number, ms = 10000): Promise<WalmartSeller[]> {
  if (_intercepted.length > baseline) return Promise.resolve([..._intercepted]);
  return new Promise(resolve => {
    const t = setTimeout(() => { remove(); resolve([..._intercepted]); }, ms);
    const cb = () => {
      if (_intercepted.length > baseline) { clearTimeout(t); remove(); resolve([..._intercepted]); }
    };
    _listeners.push(cb);
    function remove() { const i = _listeners.indexOf(cb); if (i >= 0) _listeners.splice(i, 1); }
  });
}

// ── DOM scraper ───────────────────────────────────────────────────────────────
function waitForEl(selector: string, timeout = 8000): Promise<Element | null> {
  return new Promise(resolve => {
    const el = document.querySelector(selector);
    if (el) { resolve(el); return; }
    const obs = new MutationObserver(() => {
      const found = document.querySelector(selector);
      if (found) { obs.disconnect(); resolve(found); }
    });
    obs.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { obs.disconnect(); resolve(null); }, timeout);
  });
}

function clickSellerButton(): boolean {
  const all = Array.from(document.querySelectorAll<HTMLElement>('button, a, span, [role="button"]'));

  // Priority: text patterns that match "See all X sellers" or "X new from $Y"
  const match = all.find(el => {
    const t = (el.textContent ?? '').trim();
    if (/review|rating|star|cart|wish|share|compare/i.test(t)) return false;
    return (/more conditions from other sellers/i.test(t))
      || (/see\s+all\s+\d+\s+seller/i.test(t))
      || (/\d+\s+new\s+from\s+\$/i.test(t) && t.length < 80)
      || (/^\d+\s+new$/i.test(t));
  });
  if (match) { console.log('[YetiAIO] click via text:', match.textContent?.trim()); match.click(); return true; }

  // data-testid fallback
  const byId = [
    '[data-testid="see-all-sellers-btn"]',
    '[data-testid="see-all-sellers"]',
    '[data-testid="buybox-see-all-sellers"]',
    '[data-testid="all-sellers-btn"]',
    '[data-testid="other-sellers-btn"]',
  ];
  for (const sel of byId) {
    const el = document.querySelector<HTMLElement>(sel);
    if (el) { console.log('[YetiAIO] click via selector:', sel); el.click(); return true; }
  }

  console.log('[YetiAIO] no seller button found');
  return false;
}

function parseSellersFromDOM(root: Document | Element = document): WalmartSeller[] {
  const sellers: WalmartSeller[] = [];
  const seen = new Set<string>();

  function addSeller(sellerId: string, name: string, price: number, txt: string) {
    if (seen.has(sellerId)) return;
    seen.add(sellerId);
    sellers.push({
      sellerId,
      sellerName: name,
      price,
      shipping: 0,
      stockCount: null,
      availabilityStatus: /in stock|add to cart/i.test(txt) ? 'IN_STOCK' : 'UNKNOWN',
      orderLimit: null,
      isFulfillmentWalmart: /walmart fulfillment|wfs/i.test(txt),
      isWalmartSold: sellerId === '0',
      source: 'dom-scrape',
    });
  }

  // Strategy 1: any link/element with sellerId in href or data attr
  (root as Element).querySelectorAll<HTMLAnchorElement>('a[href*="sellerId"], a[href*="selectedSellerId"]').forEach(link => {
    const m = link.href.match(/[?&](?:selected)?[Ss]ellerId=([A-Za-z0-9]+)/);
    if (!m) return;
    const container = link.closest('[class*="seller"],[class*="offer"],[data-testid*="seller"],[data-testid*="offer"]') ?? link.parentElement;
    const priceEl = container?.querySelector('[class*="price"],[data-testid*="price"]');
    const price = parseFloat((priceEl?.textContent ?? '').replace(/[^0-9.]/g, '')) || 0;
    addSeller(m[1], link.textContent?.trim() || m[1], price, container?.textContent ?? '');
  });

  // Strategy 2: walk the modal/drawer if open — look for seller row containers
  const modalRoots = Array.from(
    (root as Element).querySelectorAll<HTMLElement>(
      '[role="dialog"],[class*="drawer"],[class*="modal"],[class*="flyout"],[class*="allSeller"],[class*="all-seller"]'
    )
  );
  const searchRoots: Element[] = modalRoots.length > 0 ? modalRoots : [(root as Element)];

  for (const sr of searchRoots) {
    // Each seller row: element containing a price AND a seller name AND (add-to-cart OR select)
    const rows = Array.from(sr.querySelectorAll<HTMLElement>(
      '[class*="seller"],[class*="offer"],[class*="tile"],[data-testid*="seller-row"],[data-testid*="offer-row"],[data-testid*="seller-tile"]'
    ));
    for (const row of rows) {
      const txt = row.textContent ?? '';
      if (!/\$\d/.test(txt)) continue; // no price — skip
      const priceMatch = txt.match(/\$(\d+(?:\.\d{2})?)/);
      const price = priceMatch ? parseFloat(priceMatch[1]) : 0;
      const nameEl = row.querySelector<HTMLElement>(
        '[class*="seller-name"],[class*="sellerName"],[data-testid*="seller-name"],[class*="seller-display"],[class*="sellerDisplay"]'
      );
      const name = nameEl?.textContent?.trim() || (/sold by (.+?)(\.|$)/i.exec(txt)?.[1]?.trim()) || '';
      if (!name) continue;
      const fakeId = `dom-${name.toLowerCase().replace(/\W+/g, '-')}`;
      addSeller(fakeId, name, price, txt);
    }

    // Strategy 3: "Add to cart" buttons in seller modal
    sr.querySelectorAll<HTMLElement>('button').forEach(btn => {
      if (!/add to cart|select/i.test(btn.textContent ?? '')) return;
      const card = btn.closest<HTMLElement>('[class*="seller"],[class*="offer"],[class*="tile"],[class*="item"]');
      if (!card) return;
      const txt = card.textContent ?? '';
      const priceMatch = txt.match(/\$(\d+(?:\.\d{2})?)/);
      const price = priceMatch ? parseFloat(priceMatch[1]) : 0;
      const nameEl = card.querySelector<HTMLElement>('[class*="seller-name"],[class*="sellerName"],[data-testid*="seller-name"]');
      const name = nameEl?.textContent?.trim() || (/sold by (.+?)(\s+\$|$)/i.exec(txt)?.[1]?.trim()) || '';
      if (!name) return;
      const fakeId = `dom-${name.toLowerCase().replace(/\W+/g, '-')}`;
      addSeller(fakeId, name, price, txt);
    });
  }

  console.log('[YetiAIO] DOM parse found', sellers.length, 'sellers');
  return sellers;
}

export async function scrapeAllSellers(): Promise<WalmartSeller[]> {
  const baseline = _intercepted.length;
  const clicked = clickSellerButton();

  // Race: new intercepted sellers vs DOM modal render
  const MODAL_SELECTORS = [
    '[role="dialog"] [class*="seller"]',
    '[class*="drawer"] [class*="seller"]',
    '[class*="modal"] [class*="seller"]',
    '[class*="allSeller"]',
    '[class*="all-seller"]',
    '[data-testid*="seller-row"]',
    '[data-testid*="offer-row"]',
    'a[href*="sellerId"]',
    'a[href*="selectedSellerId"]',
  ].join(',');

  // Run both in parallel — whoever gives more data wins
  const [intercepted, modalEl] = await Promise.all([
    waitForMoreIntercept(baseline, 10000),
    clicked ? waitForEl(MODAL_SELECTORS, 8000) : Promise.resolve(null),
  ]);

  // Interceptor got NEW sellers beyond baseline
  if (intercepted.length > baseline) {
    console.log('[YetiAIO] intercept:', intercepted.length - baseline, 'new sellers');
    return intercepted;
  }

  // Modal appeared in DOM — parse it
  if (modalEl) {
    const modal = modalEl.closest<HTMLElement>('[role="dialog"],[class*="drawer"],[class*="modal"]') ?? document.body;
    const domSellers = parseSellersFromDOM(modal);
    if (domSellers.length > 0) return domSellers;
  }

  // Last resort: full-page DOM parse
  const domSellers = parseSellersFromDOM();
  if (domSellers.length > 0) return domSellers;

  // Return whatever the interceptor has (even if just baseline sellers)
  return intercepted;
}

// ── Panel mount ───────────────────────────────────────────────────────────────
function extractItemId(): string | null {
  const match = location.pathname.match(/\/ip\/(?:[^/]+\/)?(\d{6,12})(?:[/?]|$)/);
  return match?.[1] ?? null;
}

function getTarget(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('[data-testid="product-title"]')?.closest<HTMLElement>('[class*="prod-ProductTitle"]') ??
    document.querySelector<HTMLElement>('[data-testid="add-to-cart-section"]') ??
    document.querySelector<HTMLElement>('.prod-ProductCTA') ??
    document.querySelector<HTMLElement>('[class*="prod-blk"]') ??
    null
  );
}

function mountPanel(itemId: string, target: HTMLElement) {
  if (document.getElementById('yetiaio-walmart-host')) return;

  const host = document.createElement('div');
  host.id = 'yetiaio-walmart-host';
  host.style.cssText = 'width:100%;margin-bottom:12px;';

  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = panelCss as unknown as string;
  shadow.appendChild(style);

  const mountPoint = document.createElement('div');
  shadow.appendChild(mountPoint);

  target.insertBefore(host, target.firstChild);

  createRoot(mountPoint).render(
    <StrictMode><WalmartApp itemId={itemId} fetchProduct={() => fetchWalmartProduct(itemId, scrapeAllSellers, (sid, stock) => { _stockUpdates.set(sid, stock); _stockListeners.forEach(fn => fn(sid, stock)); })} /></StrictMode>,
  );
}

function injectPanel(itemId: string) {
  injectInterceptor();
  const target = getTarget();
  if (target) { mountPanel(itemId, target); return; }

  const observer = new MutationObserver(() => {
    const t = getTarget();
    if (t) { observer.disconnect(); mountPanel(itemId, t); }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  setTimeout(() => {
    if (document.getElementById('yetiaio-walmart-host')) return;
    observer.disconnect();

    const host = document.createElement('div');
    host.id = 'yetiaio-walmart-host';
    host.style.cssText = [
      'position:fixed', 'top:120px', 'right:20px',
      'z-index:2147483647', 'width:420px',
      'max-height:calc(100vh - 130px)', 'overflow-y:auto',
      'box-shadow:0 4px 20px rgba(0,0,0,0.25)', 'background:white',
      'border-radius:4px',
    ].join(';');

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = panelCss as unknown as string;
    shadow.appendChild(style);
    const mountPoint = document.createElement('div');
    shadow.appendChild(mountPoint);
    document.body.appendChild(host);

    createRoot(mountPoint).render(
      <StrictMode><WalmartApp itemId={itemId} fetchProduct={() => fetchWalmartProduct(itemId, scrapeAllSellers, (sid, stock) => { _stockUpdates.set(sid, stock); _stockListeners.forEach(fn => fn(sid, stock)); })} /></StrictMode>,
    );
  }, 5000);
}

const itemId = extractItemId();
if (itemId) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => injectPanel(itemId));
  } else {
    injectPanel(itemId);
  }
}
