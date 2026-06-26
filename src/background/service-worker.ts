import type { MessageType, MessageResponse, Settings, OfferScrapeResult, DealerNetResult } from '../shared/types';
import type { WalmartMessageType, WalmartProduct } from '../walmart/types';
import { getCachedProduct, cacheProduct } from '../shared/db';
import { fetchProductData, fetchFeeEstimate, checkRestrictions } from './sp-api';
import { fetchWalmartProduct } from '../walmart/fetcher';

const inflight = new Map<string, Promise<MessageResponse<unknown>>>();

async function getSettings(): Promise<Settings> {
  const result = await chrome.storage.local.get('settings');
  return (result['settings'] as Settings) ?? { credentials: null, proxies: [], defaultFulfillment: 'FBA' };
}

function mergeScrapedOffers(offers: ProductData['offers'], scraped: OfferScrapeResult[]) {
  if (!scraped.length) return offers;
  const map = new Map(scraped.map(s => [s.sellerId, s]));
  return offers.map(o => {
    const s = map.get(o.sellerId);
    return s ? { ...o, sellerName: s.sellerName || o.sellerName, stock: s.stock > 0 ? s.stock : o.stock } : o;
  });
}

// TypeScript helper — ProductData imported from types via sp-api
type ProductData = import('../shared/types').ProductData;

const walmartCache = new Map<string, { data: WalmartProduct; ts: number }>();
const WALMART_TTL = 5 * 60 * 1000; // 5 min

chrome.runtime.onMessage.addListener(
  (msg: MessageType | WalmartMessageType, _sender, sendResponse: (r: MessageResponse<unknown>) => void) => {
    if ((msg as WalmartMessageType).type === 'WALMART_GET_PRODUCT') {
      const { itemId } = msg as WalmartMessageType & { itemId: string };
      const cached = walmartCache.get(itemId);
      if (cached && Date.now() - cached.ts < WALMART_TTL) {
        sendResponse({ ok: true, data: cached.data });
        return true;
      }
      fetchWalmartProduct(itemId)
        .then(data => {
          walmartCache.set(itemId, { data, ts: Date.now() });
          sendResponse({ ok: true, data });
        })
        .catch((err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }));
      return true;
    }
    handleMessage(msg as MessageType).then(sendResponse).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      sendResponse({ ok: false, error: message });
    });
    return true;
  },
);

async function handleMessage(msg: MessageType): Promise<MessageResponse<unknown>> {
  switch (msg.type) {
    case 'GET_SETTINGS': {
      const settings = await getSettings();
      return { ok: true, data: settings };
    }
    case 'SAVE_SETTINGS': {
      await chrome.storage.local.set({ settings: msg.settings });
      return { ok: true, data: null };
    }
    case 'GET_PRODUCT': {
      const scrapedOffers = msg.scrapedOffers ?? [];

      const cached = await getCachedProduct(msg.asin);
      if (cached) {
        cached.offers = mergeScrapedOffers(cached.offers, scrapedOffers);
        return { ok: true, data: cached };
      }

      const key = `product:${msg.asin}`;
      if (inflight.has(key)) return inflight.get(key)!;

      const settings = await getSettings();
      if (!settings.credentials) return { ok: false, error: 'No SP-API credentials configured' };

      const promise = fetchProductData(msg.asin, settings.credentials)
        .then(async (data) => {
          data.offers = mergeScrapedOffers(data.offers, scrapedOffers);
          await cacheProduct(data);
          return { ok: true, data } as MessageResponse<unknown>;
        })
        .catch((err: unknown) => ({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        } as MessageResponse<unknown>))
        .finally(() => inflight.delete(key));

      inflight.set(key, promise);
      return promise;
    }
    case 'GET_FEES': {
      const settings = await getSettings();
      if (!settings.credentials) return { ok: false, error: 'No SP-API credentials configured' };
      const fees = await fetchFeeEstimate(msg.asin, msg.salePrice, msg.fulfillment, settings.credentials);
      return { ok: true, data: fees };
    }
    case 'CHECK_RESTRICTIONS': {
      const settings = await getSettings();
      if (!settings.credentials) return { ok: true, data: null };
      const isRestricted = await checkRestrictions(msg.asin, settings.credentials);
      return { ok: true, data: isRestricted };
    }
    case 'GET_DEALERNET': {
      try {
        const res = await fetch(
          `http://127.0.0.1:42719/dealernet/product?q=${encodeURIComponent(msg.title)}`,
          { signal: AbortSignal.timeout(3000) }
        );
        const data = await res.json() as DealerNetResult;
        return { ok: true, data };
      } catch {
        // YetiAIO not running or no data yet
        return { ok: true, data: { found: false } as DealerNetResult };
      }
    }
    default:
      return { ok: false, error: 'Unknown message type' };
  }
}
