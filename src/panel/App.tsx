import { useEffect, useState, useCallback, useRef } from 'react';
import type { ProductData, FeeEstimate, ScrapedData, OfferScrapeResult, DealerNetResult } from '../shared/types';
import { bsrToEstSales } from '../shared/profit';

const CATEGORY_SIZES: Record<string, number> = {
  'electronics': 5_000_000, 'clothing': 90_000_000, 'home': 30_000_000,
  'sport': 20_000_000, 'toy': 8_000_000, 'book': 50_000_000,
  'health': 15_000_000, 'beauty': 12_000_000, 'tool': 10_000_000,
  'grocery': 5_000_000, 'office': 8_000_000, 'pet': 5_000_000,
  'automotive': 40_000_000, 'baby': 4_000_000, 'industrial': 30_000_000,
};

function calcBsrPct(bsr: number, category: string): number {
  const cat = category.toLowerCase().replace(/_/g, ' ');
  const size = Object.entries(CATEGORY_SIZES).find(([k]) => cat.includes(k))?.[1] ?? 3_000_000;
  return Math.min(100, (bsr / size) * 100);
}
import { OffersTable } from './components/OffersTable';
import { QuickInfo } from './components/QuickInfo';
import { DealerNetRow } from './components/DealerNetRow';

type LoadState = 'loading' | 'error' | 'no-creds' | 'ready';

interface Props {
  asin: string;
  scraped?: ScrapedData;
  getScrapedOffers?: () => Promise<OfferScrapeResult[]>;
  getSellerNames?: (ids: string[]) => Promise<Record<string, string>>;
}

function scrapedToPartial(asin: string, s: ScrapedData): ProductData {
  return {
    asin, title: s.title, bsr: s.bsr, bsrCategory: s.bsrCategory,
    bsrTopPercent: 0, buyBoxPrice: s.buyBoxPrice, amazonPrice: s.amazonPrice,
    lowestFBA: null, lowestFBM: null, countFBA: 0, countFBM: 0,
    estimatedSalesPerMonth: null, offers: [], fetchedAt: Date.now(),
  };
}

export function App({ asin, scraped, getScrapedOffers, getSellerNames }: Props) {
  const [state, setState] = useState<LoadState>('loading');
  const [product, setProduct] = useState<ProductData | null>(scraped ? scrapedToPartial(asin, scraped) : null);
  const [error, setError] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [costPrice, setCostPrice] = useState(0);
  const [fees, setFees] = useState<FeeEstimate | null>(null);
  const [isRestricted, setIsRestricted] = useState<boolean | null>(null);
  const [dealernetResult, setDealernetResult] = useState<DealerNetResult | null>(null);

  const scrapedOffersRef = useRef<OfferScrapeResult[]>([]);

  useEffect(() => {
    if (!asin) return;
    setDealernetResult(null);
    // Scrape AOD in parallel, then include results with SP-API request
    const sendRequest = (scrapedOffers: OfferScrapeResult[]) => {
      chrome.runtime.sendMessage({ type: 'GET_PRODUCT', asin, scrapedOffers }, (res) => {
      if (!res?.ok) {
        if (res?.error?.includes('No SP-API')) setState('no-creds');
        else { setError(res?.error ?? 'Unknown error'); setState('error'); }
        return;
      }
      const apiData = res.data as ProductData;
      setProduct((prev) => {
        const bsr = apiData.bsr || prev?.bsr || 0;
        const bsrCategory = apiData.bsrCategory || prev?.bsrCategory || '';
        const bsrTopPercent = bsr ? calcBsrPct(bsr, bsrCategory) : 0;
        const estimatedSalesPerMonth = bsr ? bsrToEstSales(bsr, bsrCategory) : null;
        return {
          ...apiData,
          bsr,
          bsrCategory,
          bsrTopPercent,
          estimatedSalesPerMonth: apiData.estimatedSalesPerMonth ?? estimatedSalesPerMonth,
          title: apiData.title || prev?.title || '',
          buyBoxPrice: apiData.buyBoxPrice ?? prev?.buyBoxPrice ?? null,
          amazonPrice: apiData.amazonPrice ?? prev?.amazonPrice ?? null,
        };
      });
      const merged = { ...apiData } as ProductData; // reference for seller name enrichment
      setState('ready');

      // Query local YetiAIO server for matching DealerNet listing
      const titleToQuery = apiData.title || scraped?.title || '';
      if (titleToQuery) {
        chrome.runtime.sendMessage({ type: 'GET_DEALERNET', title: titleToQuery }, (r) => {
          if (r?.ok) setDealernetResult(r.data as DealerNetResult);
        });
      }

      // Enrich seller names via /sp?seller=ID for any still showing raw IDs
      if (getSellerNames && merged.offers.length > 0) {
        const needNames = merged.offers
          .filter(o => o.sellerName === o.sellerId)
          .map(o => o.sellerId);
        if (needNames.length > 0) {
          getSellerNames(needNames).then(nameMap => {
            if (Object.keys(nameMap).length === 0) return;
            setProduct(prev => prev ? {
              ...prev,
              offers: prev.offers.map(o => ({
                ...o,
                sellerName: nameMap[o.sellerId] ?? o.sellerName,
              })),
            } : prev);
          });
        }
      }

      // Check gating/eligibility
      chrome.runtime.sendMessage({ type: 'CHECK_RESTRICTIONS', asin }, (r) => {
        if (r?.ok && r.data !== null) setIsRestricted(r.data as boolean);
      });
      });
    };
    if (getScrapedOffers) {
      getScrapedOffers().then(offers => { scrapedOffersRef.current = offers; sendRequest(offers); });
    } else {
      sendRequest([]);
    }
  }, [asin]);

  const getFees = useCallback((salePrice: number, fulfillment: 'FBA' | 'FBM'): Promise<FeeEstimate> =>
    new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: 'GET_FEES', asin, salePrice, fulfillment }, (res) => {
        if (res?.ok) { setFees(res.data as FeeEstimate); resolve(res.data as FeeEstimate); }
        else reject(new Error(res?.error ?? 'Fee fetch failed'));
      });
    }), [asin]);

  const handleRefresh = () => {
    setState('loading');
    const doRefresh = (scrapedOffers: OfferScrapeResult[]) => {
      chrome.runtime.sendMessage({ type: 'GET_PRODUCT', asin, scrapedOffers }, (res) => {
        if (res?.ok) { setProduct(res.data as ProductData); setState('ready'); }
        else { setError(res?.error ?? 'Error'); setState('error'); }
      });
    };
    if (getScrapedOffers) {
      getScrapedOffers().then(doRefresh);
    } else {
      doRefresh(scrapedOffersRef.current);
    }
  };

  const showPartial = state === 'loading' && product !== null;
  const showReady = state === 'ready' && product !== null;

  return (
    <div style={{ width: 420, background: '#fff', border: '1px solid #aaa', borderRadius: 3, boxShadow: '0 2px 12px rgba(0,0,0,0.18)', fontFamily: 'Arial, sans-serif', userSelect: 'none' }}>
      {/* Header */}
      <div style={{ background: '#1565c0', color: '#fff', padding: '5px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '3px 3px 0 0' }}>
        <span style={{ fontWeight: 700, fontSize: 13, letterSpacing: 1 }}>YetiAIO</span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <a href={chrome.runtime.getURL('settings.html')} target="_blank" rel="noreferrer" style={{ color: '#fff', opacity: 0.8, fontSize: 12, textDecoration: 'none' }}>⚙</a>
          <button onClick={() => setCollapsed(c => !c)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 11, opacity: 0.8 }}>{collapsed ? '▼' : '▲'}</button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Product info bar */}
          {product?.title && (
            <div style={{ padding: '4px 8px', borderBottom: '1px solid #ddd', background: '#fafafa' }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: '#222', lineHeight: 1.3, marginBottom: 2 }}>{product.title}</div>
              <div style={{ fontSize: 10, color: '#888' }}>ASIN: {asin}</div>
            </div>
          )}

          {state === 'loading' && !showPartial && (
            <div style={{ padding: 16, textAlign: 'center', color: '#999', fontSize: 12 }}>Loading…</div>
          )}

          {showPartial && (
            <div style={{ padding: '2px 8px', fontSize: 10, color: '#1565c0', background: '#e3f2fd', borderBottom: '1px solid #bbdefb' }}>↻ Loading live data…</div>
          )}

          {state === 'no-creds' && (
            <div style={{ padding: 12, textAlign: 'center', fontSize: 12, color: '#c62828' }}>
              SP-API credentials not configured.{' '}
              <a href={chrome.runtime.getURL('settings.html')} target="_blank" rel="noreferrer" style={{ color: '#1565c0' }}>Open Settings</a>
            </div>
          )}

          {state === 'error' && (
            <div style={{ padding: 12, textAlign: 'center', fontSize: 12, color: '#c62828' }}>{error}</div>
          )}

          {(showPartial || showReady) && product && (
            <QuickInfo
              product={product}
              onRefresh={handleRefresh}
              getFees={getFees}
              onCostChange={setCostPrice}
              onFeesChange={setFees}
              isRestricted={isRestricted}
            />
          )}

          {(showPartial || showReady) && (
            <DealerNetRow result={dealernetResult} />
          )}

          {showReady && product && (
            <OffersTable offers={product.offers} costPrice={costPrice} fees={fees ?? undefined} />
          )}
        </>
      )}
    </div>
  );
}
