import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../panel/App';
import panelCss from '../panel/panel.css?inline';
import { scrapeAmazonPage } from './scrape';
import { scrapeOfferListing, fetchSellerNames } from './scrapeOffers';
import type { ScrapedData } from '../shared/types';

// Handle SCRAPE_OFFERS requests from service worker
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'SCRAPE_OFFERS') {
    scrapeOfferListing(msg.asin as string)
      .then(data => sendResponse({ ok: true, data }))
      .catch(() => sendResponse({ ok: false, data: [] }));
    return true; // async
  }
});

function extractAsin(): string | null {
  const match = location.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/);
  return match?.[1] ?? null;
}

function getTarget(): HTMLElement | null {
  return (
    document.getElementById('centerCol') ??
    document.getElementById('ppd-main') ??
    document.querySelector<HTMLElement>('#centerCol') ??
    document.querySelector<HTMLElement>('#dp-container #centerCol') ??
    null
  );
}

function mountPanel(asin: string, target: HTMLElement, scraped: ScrapedData) {
  if (document.getElementById('yetiaio-host')) return;

  const host = document.createElement('div');
  host.id = 'yetiaio-host';
  host.style.cssText = 'width:100%;margin-bottom:10px;';

  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = panelCss as unknown as string;
  shadow.appendChild(style);

  const mountPoint = document.createElement('div');
  shadow.appendChild(mountPoint);

  target.insertBefore(host, target.firstChild);

  const getScrapedOffers = () => scrapeOfferListing(asin);
  const getSellerNames = (ids: string[]) => fetchSellerNames(ids);
  createRoot(mountPoint).render(
    <StrictMode><App asin={asin} scraped={scraped} getScrapedOffers={getScrapedOffers} getSellerNames={getSellerNames} /></StrictMode>,
  );
}

function injectPanel(asin: string, scraped: ScrapedData) {
  const target = getTarget();
  if (target) { mountPanel(asin, target, scraped); return; }

  // rightCol loads dynamically — watch for it
  const observer = new MutationObserver(() => {
    const t = getTarget();
    if (t) { observer.disconnect(); mountPanel(asin, t, scraped); }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Hard fallback after 5s — fixed panel aligned to right-column position
  setTimeout(() => {
    if (document.getElementById('yetiaio-host')) return;
    observer.disconnect();

    const host = document.createElement('div');
    host.id = 'yetiaio-host';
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

    const getScrapedOffers = () => scrapeOfferListing(asin);
  const getSellerNames = (ids: string[]) => fetchSellerNames(ids);
  createRoot(mountPoint).render(
    <StrictMode><App asin={asin} scraped={scraped} getScrapedOffers={getScrapedOffers} getSellerNames={getSellerNames} /></StrictMode>,
  );
  }, 5000);
}

const asin = extractAsin();
if (asin) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { const scraped = scrapeAmazonPage(); injectPanel(asin, scraped); });
  } else {
    const scraped = scrapeAmazonPage();
  injectPanel(asin, scraped);
  }
}
