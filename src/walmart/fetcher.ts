import type { WalmartProduct, WalmartSeller } from './types';

const BASE = 'https://www.walmart.com';

// ── Layer 1: GraphQL (orchestra endpoint) ─────────────────────────────────────

const GQL_QUERY = `
query ProductPage($itemId: String!, $storeId: String) {
  product(itemId: $itemId, storeId: $storeId) {
    id
    usItemId
    upc
    name
    brand
    availabilityStatus
    orderLimit
    priceInfo { currentPrice { price } }
    reviewStatistics { averageOverallRating overallRatingCount }
    category { path { name } }
    badges { flags { key } }
    sellers {
      sellerId
      sellerName
      sellerDisplayName
      priceInfo { currentPrice { price } }
      shippingOption { price { price } }
      availabilityStatus
      orderLimit
      fulfillmentType
      quantityOnHand
    }
  }
}`;

interface GqlSeller {
  sellerId: string;
  sellerName?: string;
  sellerDisplayName?: string;
  priceInfo?: { currentPrice?: { price?: number } };
  shippingOption?: { price?: { price?: number } };
  availabilityStatus?: string;
  orderLimit?: number;
  fulfillmentType?: string;
  quantityOnHand?: number | null;
}

interface GqlProduct {
  usItemId?: string;
  upc?: string;
  name?: string;
  brand?: string;
  availabilityStatus?: string;
  orderLimit?: number;
  priceInfo?: { currentPrice?: { price?: number } };
  reviewStatistics?: { averageOverallRating?: number; overallRatingCount?: number };
  category?: { path?: Array<{ name?: string }> };
  badges?: { flags?: Array<{ key?: string }> };
  sellers?: GqlSeller[];
}

function gqlSellerToWalmartSeller(s: GqlSeller): WalmartSeller {
  const name = s.sellerDisplayName || s.sellerName || s.sellerId;
  return {
    sellerId: s.sellerId,
    sellerName: name,
    price: s.priceInfo?.currentPrice?.price ?? 0,
    shipping: s.shippingOption?.price?.price ?? 0,
    stockCount: s.quantityOnHand ?? null,
    availabilityStatus: s.availabilityStatus ?? 'UNKNOWN',
    orderLimit: s.orderLimit ?? null,
    isFulfillmentWalmart: s.fulfillmentType === 'FC',
    isWalmartSold: s.sellerId === '0',
    source: 'graphql',
  };
}

export async function fetchViaGraphQL(itemId: string): Promise<WalmartProduct | null> {
  try {
    const res = await fetch(`${BASE}/orchestra/home/graphql/${itemId}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json',
        'wm_mp': 'true',
        'wm_qos.correlation_id': crypto.randomUUID(),
      },
      credentials: 'include',
      body: JSON.stringify({ query: GQL_QUERY, variables: { itemId } }),
    });
    if (!res.ok) return null;
    const json = await res.json() as { data?: { product?: GqlProduct } };
    const p = json?.data?.product;
    if (!p) return null;

    const categoryPath = p.category?.path?.map(c => c.name ?? '').filter(Boolean).join(' > ') ?? null;
    const isBestSeller = p.badges?.flags?.some(f => f.key?.toLowerCase().includes('bestseller')) ?? false;

    return {
      itemId,
      upc: p.upc ?? null,
      title: p.name ?? '',
      brand: p.brand ?? null,
      price: p.priceInfo?.currentPrice?.price ?? null,
      availabilityStatus: p.availabilityStatus ?? 'UNKNOWN',
      stockCount: null,
      orderLimit: p.orderLimit ?? null,
      categoryPath,
      reviewCount: p.reviewStatistics?.overallRatingCount ?? null,
      averageRating: p.reviewStatistics?.averageOverallRating ?? null,
      isBestSeller,
      sellers: (p.sellers ?? []).map(gqlSellerToWalmartSeller),
      fetchedAt: Date.now(),
      source: 'graphql',
    };
  } catch {
    return null;
  }
}

// ── Layer 2: __NEXT_DATA__ parse ──────────────────────────────────────────────

interface NextDataOffer {
  sellerId?: string;
  sellerName?: string;
  sellerDisplayName?: string;
  priceInfo?: { currentPrice?: { price?: number } };
  shippingOption?: { price?: { price?: number } };
  availabilityStatus?: string;
  orderLimit?: number;
  fulfillmentType?: string;
  quantityOnHand?: number | null;
  wfsEnabled?: boolean;
}

interface RawConditionOffer {
  offerId?: string;
  availabilityStatus?: { display?: string; value?: string } | string;
  condition?: { code?: number; text?: string; groupCode?: number; groupText?: string };
  price?: { price?: number; priceString?: string };
  topBoostedOffer?: unknown;
  moreConditions?: { priceString?: string };
}

interface NextDataProduct {
  usItemId?: string;
  upc?: string;
  name?: string;
  brand?: string;
  availabilityStatus?: string;
  orderLimit?: number;
  priceInfo?: { currentPrice?: { price?: number } };
  reviewStatistics?: { averageOverallRating?: number; overallRatingCount?: number };
  category?: { path?: Array<{ name?: string }> };
  badges?: { flags?: Array<{ key?: string }> };
  sellers?: GqlSeller[];
  quantityOnHand?: number;
  // Walmart single-seller fields (buybox winner lives here)
  sellerId?: string;
  sellerName?: string;
  sellerDisplayName?: string;
  sellerType?: string;
  wfsEnabled?: boolean;
  secondaryOffers?: NextDataOffer[];
  conditionOffers?: (NextDataOffer | RawConditionOffer)[];
  primaryOffer?: NextDataOffer;
}

interface AnyData {
  product?: NextDataProduct;
  [key: string]: unknown;
}

function extractProductFromData(data: AnyData): NextDataProduct | null {
  if (data?.product) return data.product;
  for (const key of Object.keys(data)) {
    const val = data[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const candidate = val as AnyData;
      if (candidate.name && candidate.availabilityStatus) return candidate as unknown as NextDataProduct;
    }
  }
  return null;
}

// Walk entire JSON tree, collect every object that has a sellerId field
function deepFindSellers(obj: unknown, out: Map<string, WalmartSeller> = new Map()): Map<string, WalmartSeller> {
  if (!obj || typeof obj !== 'object') return out;
  if (Array.isArray(obj)) { obj.forEach(v => deepFindSellers(v, out)); return out; }
  const o = obj as Record<string, unknown>;
  if (typeof o['sellerId'] === 'string' && (o['sellerId'] as string).length > 0) {
    const sid = o['sellerId'] as string;
    if (!out.has(sid)) {
      const price =
        ((o['priceInfo'] as Record<string,unknown>|undefined)?.['currentPrice'] as Record<string,unknown>|undefined)?.['price'] as number | undefined ??
        ((o['price'] as Record<string,unknown>|undefined)?.['price'] as number | undefined) ??
        (o['price'] as number | undefined) ?? 0;
      const avail = (o['availabilityStatus'] as string | undefined) ?? 'UNKNOWN';
      out.set(sid, {
        sellerId: sid,
        sellerName: ((o['sellerDisplayName'] ?? o['sellerName'] ?? sid) as string),
        price: typeof price === 'number' ? price : 0,
        shipping: 0,
        stockCount: (o['quantityOnHand'] as number | null | undefined) ?? null,
        availabilityStatus: avail,
        orderLimit: (o['orderLimit'] as number | null | undefined) ?? null,
        isFulfillmentWalmart: o['wfsEnabled'] === true || /^(FC|WFS|WALMART_FULFILLED)$/i.test(String(o['fulfillmentType'] ?? '')),
        isWalmartSold: sid === '0' || String(o['sellerType'] ?? '').toUpperCase() === 'WMT',
        source: 'next-data',
      });
    }
  }
  for (const k of Object.keys(o)) deepFindSellers(o[k], out);
  return out;
}

function parseNextDataRaw(): { product: NextDataProduct | null; allSellers: WalmartSeller[] } {
  if (typeof document === 'undefined') return { product: null, allSellers: [] };
  const sellerMap = new Map<string, WalmartSeller>();
  let product: NextDataProduct | null = null;

  // Scan ALL script tags with JSON content for seller data
  const scripts = Array.from(document.querySelectorAll<HTMLScriptElement>('script'));
  for (const script of scripts) {
    const text = script.textContent ?? '';
    if (!text.trim().startsWith('{') && !text.trim().startsWith('[')) continue;
    if (!text.includes('sellerId') && !text.includes('seller_id') && script.id !== '__NEXT_DATA__') continue;
    try {
      const parsed = JSON.parse(text) as unknown;
      // Extract product from __NEXT_DATA__ specifically
      if (script.id === '__NEXT_DATA__') {
        const nd = parsed as { props?: { pageProps?: { initialData?: { data?: AnyData } } } };
        const data = nd?.props?.pageProps?.initialData?.data;
        if (data) product = extractProductFromData(data);
        deepFindSellers(parsed, sellerMap);
      } else {
        deepFindSellers(parsed, sellerMap);
      }
    } catch { /* not valid JSON */ }
  }

  console.log('[YetiAIO] all-script seller scan found:', sellerMap.size, 'unique sellerIds:', [...sellerMap.keys()]);
  return { product, allSellers: [...sellerMap.values()] };
}

function parseNextDataFromDOM(): NextDataProduct | null {
  return parseNextDataRaw().product;
}

// Fetch product page with conditionGroupCode to find sellers for each condition
async function fetchSellersForConditionGroups(itemId: string, groupCodes: number[]): Promise<WalmartSeller[]> {
  const results = await Promise.allSettled(groupCodes.map(async code => {
    const url = `${BASE}/ip/${itemId}?conditionGroupCode=${code}`;
    const res = await fetch(url, {
      headers: { accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
      credentials: 'include',
    });
    if (!res.ok) return [];
    const html = await res.text();
    const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return [];
    const nd = JSON.parse(m[1]) as { props?: { pageProps?: { initialData?: { data?: AnyData } } } };
    const data = nd?.props?.pageProps?.initialData?.data;
    if (!data) return [];
    const found = [...deepFindSellers(data).values()];
    console.log(`[YetiAIO] conditionGroup ${code} → ${found.length} sellers`);
    return found;
  }));
  const all: WalmartSeller[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    if (r.status === 'fulfilled') {
      for (const s of r.value) {
        if (!seen.has(s.sellerId)) { seen.add(s.sellerId); all.push(s); }
      }
    }
  }
  return all;
}

function extractSellersFromProduct(p: NextDataProduct): WalmartSeller[] {
  const sellers: WalmartSeller[] = [];

  function offerToSeller(o: NextDataOffer, src: string): WalmartSeller {
    const isWFS = o.wfsEnabled === true || o.fulfillmentType === 'FC';
    const isWMT = o.sellerId === '0';
    return {
      sellerId: o.sellerId ?? 'unknown',
      sellerName: o.sellerDisplayName || o.sellerName || o.sellerId || 'Unknown',
      price: o.priceInfo?.currentPrice?.price ?? 0,
      shipping: o.shippingOption?.price?.price ?? 0,
      stockCount: o.quantityOnHand ?? null,
      availabilityStatus: o.availabilityStatus ?? 'UNKNOWN',
      orderLimit: o.orderLimit ?? null,
      isFulfillmentWalmart: isWFS,
      isWalmartSold: isWMT,
      source: src as WalmartSeller['source'],
    };
  }

  const seen = new Set<string>();

  // Primary seller is stored at product level
  if (p.sellerId) {
    const primary: NextDataOffer = {
      sellerId: p.sellerId,
      sellerName: p.sellerName,
      sellerDisplayName: p.sellerDisplayName,
      priceInfo: p.priceInfo,
      availabilityStatus: p.availabilityStatus,
      orderLimit: p.orderLimit,
      quantityOnHand: p.quantityOnHand,
      wfsEnabled: p.wfsEnabled,
    };
    sellers.push(offerToSeller(primary, 'next-data'));
    seen.add(p.sellerId);
  }

  // primaryOffer may duplicate or add info
  if (p.primaryOffer?.sellerId && !seen.has(p.primaryOffer.sellerId)) {
    sellers.push(offerToSeller(p.primaryOffer, 'next-data'));
    seen.add(p.primaryOffer.sellerId);
  }

  for (const offer of [...(p.secondaryOffers ?? []), ...(p.conditionOffers ?? [])]) {
    if (!offer.sellerId || seen.has(offer.sellerId)) continue;
    sellers.push(offerToSeller(offer, 'next-data'));
    seen.add(offer.sellerId);
  }

  // Fallback: old sellers array (GraphQL path)
  for (const s of p.sellers ?? []) {
    if (!s.sellerId || seen.has(s.sellerId)) continue;
    sellers.push(gqlSellerToWalmartSeller(s));
    seen.add(s.sellerId);
  }

  console.log('[YetiAIO] extractSellersFromProduct:', sellers.length, 'sellers');
  return sellers;
}

// Fetch product page with each offerId to resolve seller identity per condition offer
async function fetchSellersByOfferIds(
  itemId: string,
  offerIds: string[],
): Promise<WalmartSeller[]> {
  if (offerIds.length === 0) return [];
  const sellers: WalmartSeller[] = [];
  const seen = new Set<string>();

  await Promise.allSettled(offerIds.map(async (offerId) => {
    try {
      const url = `${BASE}/ip/${itemId}?offerId=${encodeURIComponent(offerId)}`;
      const res = await fetch(url, {
        headers: { accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
        credentials: 'include',
      });
      if (!res.ok) { console.log(`[YetiAIO] offerId fetch ${offerId} → ${res.status}`); return; }
      const html = await res.text();
      const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!match) return;
      const nextData = JSON.parse(match[1]) as {
        props?: { pageProps?: { initialData?: { data?: AnyData } } }
      };
      const data = nextData?.props?.pageProps?.initialData?.data;
      if (!data) return;
      const p = extractProductFromData(data);
      if (!p?.sellerId || seen.has(p.sellerId)) return;
      seen.add(p.sellerId);
      const offer: NextDataOffer = {
        sellerId: p.sellerId,
        sellerName: p.sellerName,
        sellerDisplayName: p.sellerDisplayName,
        priceInfo: p.priceInfo,
        availabilityStatus: p.availabilityStatus,
        orderLimit: p.orderLimit,
        quantityOnHand: p.quantityOnHand,
        wfsEnabled: p.wfsEnabled,
      };
      // Try cart probe to get actual stock count for this offer
      let stockCount: number | null = p.quantityOnHand ?? null;
      let orderLimit: number | null = p.orderLimit ?? null;
      if (stockCount === null) {
        try {
          const cartRes = await fetch(
            `${BASE}/api/customer/cart-item-gwc/v2/cart/guestcart`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json', 'wm_mp': 'true' },
              credentials: 'include',
              body: JSON.stringify({ items: [{ itemId, quantity: 9999, offerId }] }),
            }
          );
          if (cartRes.ok) {
            const cartJson = await cartRes.json() as { cart?: { lineItems?: Array<{ maxQuantity?: number }> } };
            const item = cartJson?.cart?.lineItems?.[0];
            if (item?.maxQuantity != null) { stockCount = item.maxQuantity; orderLimit = item.maxQuantity; }
          }
        } catch { /* ignore */ }
      }
      sellers.push({
        sellerId: p.sellerId,
        sellerName: p.sellerDisplayName || p.sellerName || p.sellerId,
        price: p.priceInfo?.currentPrice?.price ?? 0,
        shipping: 0,
        stockCount,
        availabilityStatus: p.availabilityStatus ?? 'UNKNOWN',
        orderLimit,
        isFulfillmentWalmart: p.wfsEnabled === true,
        isWalmartSold: p.sellerId === '0',
        source: 'next-data',
      });
      console.log(`[YetiAIO] offerId ${offerId} → seller ${p.sellerId} stock=${stockCount} (${p.sellerDisplayName || p.sellerName})`);
    } catch (e) {
      console.log(`[YetiAIO] offerId fetch error for ${offerId}:`, e);
    }
  }));

  console.log(`[YetiAIO] fetchSellersByOfferIds: resolved ${sellers.length} sellers from ${offerIds.length} offerIds`);
  return sellers;
}

// ── Walmart orchestra GraphQL: GetAllSellerOffers + GetViewAllOffersViewMore ───

const GQL_HEADERS = {
  'accept': 'application/json',
  'accept-language': 'en-US,en;q=0.9',
  'content-type': 'application/json',
  'wm_mp': 'true',
  'x-o-bu': 'WALMART-US',
  'x-o-ccm': 'server',
  'x-o-mart': 'B2C',
  'x-o-platform': 'rweb',
  'x-o-segment': 'oaoh',
  'tenant-id': 'elh9ie',
  'x-apollo-operation-name': 'GetAllSellerOffers',
  'x-o-correlationid': crypto.randomUUID(),
};

const ALL_SELLER_HASH = '234bb53653540400f507595cf2d5471b173cd0105323409ded5fffa05c083bce';
const VIEW_MORE_HASH  = 'ea37e00784f30b81d8d7ad84670c3008fe6b8d6a18a8946da0f9b5d1b0bb43f1';

interface OrchestraOffer {
  offerId?: string;
  sellerId?: string;
  sellerDisplayName?: string;
  sellerName?: string;
  priceInfo?: { currentPrice?: { price?: number; priceString?: string } };
  shippingOption?: { price?: { price?: number }; shipPrice?: { price?: number } };
  availabilityStatus?: string;
  orderLimit?: number | null;
  fulfillmentType?: string;
  quantityOnHand?: number | null;
  wfsEnabled?: boolean;
  sellerType?: string;
  fulfillmentOptions?: Array<{ type?: string; orderLimit?: number | null; availabilityStatus?: string }>;
}

/** Collect ALL arrays in the response that look like offer lists. Return the largest. */
function findOfferArray(obj: unknown, candidates: OrchestraOffer[][] = [], depth = 0): OrchestraOffer[] {
  if (!obj || typeof obj !== 'object' || depth > 10) {
    if (depth === 0) return candidates.sort((a, b) => b.length - a.length)[0] ?? [];
    return [];
  }
  if (Array.isArray(obj)) {
    // Qualify: items must have sellerId + (offerId or priceInfo) — marketplace offers always have offerId
    const hits = obj.filter(item =>
      item && typeof item === 'object' &&
      typeof (item as Record<string,unknown>)['sellerId'] === 'string' &&
      (item as Record<string,unknown>)['sellerId'] !== '' &&
      ('offerId' in (item as object) || 'priceInfo' in (item as object))
    ) as OrchestraOffer[];
    if (hits.length > 0) candidates.push(hits);
    for (const item of obj) findOfferArray(item, candidates, depth + 1);
  } else {
    const o = obj as Record<string, unknown>;
    for (const key of Object.keys(o)) findOfferArray(o[key], candidates, depth + 1);
  }
  if (depth === 0) {
    const best = candidates.sort((a, b) => b.length - a.length)[0] ?? [];
    console.log('[YetiAIO] findOfferArray candidates:', candidates.map(c => c.length), '→ picking', best.length);
    return best;
  }
  return [];
}

function parseOrchestraOffers(json: unknown): { sellers: WalmartSeller[]; offerIds: Map<string, string> } {
  // Try direct known path first: data.product.allOffers
  const typed = json as Record<string, unknown>;
  const directPath = (typed?.['data'] as Record<string,unknown>)?.['product'] as Record<string,unknown> | undefined;
  const directOffers = directPath?.['allOffers'] as OrchestraOffer[] | undefined;
  const raw: OrchestraOffer[] = Array.isArray(directOffers) && directOffers.length > 0
    ? directOffers
    : findOfferArray(json);
  console.log('[YetiAIO] parseOrchestraOffers:', raw.length, 'offers via', Array.isArray(directOffers) && directOffers.length > 0 ? 'direct path' : 'findOfferArray');
  const sellers: WalmartSeller[] = [];
  const offerIds = new Map<string, string>(); // sellerId → offerId
  const seen = new Set<string>();
  for (const o of raw) {
    const sid = o.sellerId;
    if (!sid || seen.has(sid)) continue;
    seen.add(sid);
    if (o.offerId) offerIds.set(sid, o.offerId);
    const price = o.priceInfo?.currentPrice?.price ?? 0;
    const isWFS = o.wfsEnabled === true || o.fulfillmentType === 'FC';
    const isWMT = sid === '0' || String(o.sellerType ?? '').toUpperCase() === 'WMT';
    // orderLimit lives inside fulfillmentOptions[SHIPPING].orderLimit, not top-level
    const shippingOpt = o.fulfillmentOptions?.find(f => f.type === 'SHIPPING');
    const orderLimit = shippingOpt?.orderLimit ?? o.orderLimit ?? null;
    const shipPrice = (o.shippingOption as Record<string,unknown> | undefined)?.['shipPrice'] as { price?: number } | undefined;
    sellers.push({
      sellerId: sid,
      sellerName: o.sellerDisplayName ?? o.sellerName ?? sid,
      price,
      shipping: shipPrice?.price ?? 0,
      stockCount: o.quantityOnHand ?? null,
      availabilityStatus: o.availabilityStatus ?? shippingOpt?.availabilityStatus ?? 'UNKNOWN',
      orderLimit,
      isFulfillmentWalmart: isWFS,
      isWalmartSold: isWMT,
      source: 'next-data',
    });
  }
  return { sellers, offerIds };
}

export async function fetchViaGetAllSellerOffers(itemId: string): Promise<{ sellers: WalmartSeller[]; offerIds: Map<string, string> }> {
  const sellers: WalmartSeller[] = [];
  const offerIds = new Map<string, string>();
  const seen = new Set<string>();

  const addResult = (result: { sellers: WalmartSeller[]; offerIds: Map<string, string> }) => {
    for (const s of result.sellers) {
      if (!seen.has(s.sellerId)) { seen.add(s.sellerId); sellers.push(s); }
    }
    for (const [sid, oid] of result.offerIds) {
      if (!offerIds.has(sid)) offerIds.set(sid, oid);
    }
  };

  try {
    const variables = encodeURIComponent(JSON.stringify({ itemId, isSubscriptionEligible: true }));
    const url = `${BASE}/orchestra/home/graphql/GetAllSellerOffers/${ALL_SELLER_HASH}?variables=${variables}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { ...GQL_HEADERS, 'x-apollo-operation-name': 'GetAllSellerOffers' },
      credentials: 'include',
    });
    console.log(`[YetiAIO] GetAllSellerOffers → ${res.status}`);
    if (res.ok) {
      const json = await res.json() as unknown;
      addResult(parseOrchestraOffers(json));
    }
  } catch (e) {
    console.log('[YetiAIO] GetAllSellerOffers error:', e);
  }

  console.log(`[YetiAIO] fetchViaGetAllSellerOffers total: ${sellers.length} sellers, ${offerIds.size} offerIds`);
  return { sellers, offerIds };
}

interface ProductV4Response {
  item?: {
    product?: {
      quantityOnHand?: number | null;
      orderLimit?: number | null;
      availabilityStatus?: string;
      offers?: Array<{ quantityOnHand?: number | null; orderLimit?: number | null }>;
    };
  };
  // alternate shapes
  quantityOnHand?: number | null;
  product?: { quantityOnHand?: number | null };
}

interface CartLineItem {
  maxQuantity?: number | null;
  availableQuantity?: number | null;
  quantityLabel?: string | null;
  quantity?: number;
}

function extractStockFromCartItem(item: CartLineItem): number | null {
  // quantityLabel like "12 left" is most explicit
  if (item.quantityLabel) {
    const m = item.quantityLabel.match(/(\d+)/);
    if (m) return parseInt(m[1], 10);
  }
  // availableQuantity is separate from order-limit maxQuantity on some responses
  if (item.availableQuantity != null && item.availableQuantity > 0) return item.availableQuantity;
  if (item.maxQuantity != null) return item.maxQuantity;
  return null;
}

/** Run stock enrichment: v4 JSON API → page fetch → cart probe. Calls onUpdate per seller. */
export async function enrichSellerStock(
  itemId: string,
  sellers: WalmartSeller[],
  offerIds: Map<string, string>,
  onUpdate: (sellerId: string, stock: number) => void,
): Promise<void> {
  for (const seller of sellers) {
    const offerId = offerIds.get(seller.sellerId) ?? null;
    let resolved = false;

    // Method 1: /api/product/v4/page/products JSON API — proper JSON, fastest, includes quantityOnHand
    if (offerId) {
      try {
        const url = `${BASE}/api/product/v4/page/products?itemId=${itemId}&offerId=${encodeURIComponent(offerId)}&pageType=ItemPage`;
        const res = await fetch(url, {
          headers: { accept: 'application/json', 'wm_mp': 'true', 'x-o-platform': 'rweb' },
          credentials: 'include',
        });
        if (res.ok) {
          const json = await res.json() as ProductV4Response;
          const qoh = json?.item?.product?.quantityOnHand
            ?? json?.item?.product?.offers?.[0]?.quantityOnHand
            ?? json?.quantityOnHand
            ?? json?.product?.quantityOnHand
            ?? null;
          if (qoh != null && qoh > 0) {
            console.log(`[YetiAIO] v4-api stock ${seller.sellerName} → ${qoh}`);
            onUpdate(seller.sellerId, qoh);
            resolved = true;
          }
        }
      } catch { /* fall through */ }
    }

    // Method 2: HTML page fetch → __NEXT_DATA__ quantityOnHand
    if (!resolved) {
      try {
        const url = offerId
          ? `${BASE}/ip/${itemId}?offerId=${encodeURIComponent(offerId)}`
          : `${BASE}/ip/${itemId}?selectedSellerId=${encodeURIComponent(seller.sellerId)}`;
        const res = await fetch(url, {
          headers: { accept: 'text/html', 'accept-language': 'en-US,en;q=0.9' },
          credentials: 'include',
        });
        if (res.ok) {
          const html = await res.text();
          const m = html.match(/"quantityOnHand"\s*:\s*(\d+)/);
          if (m) {
            const qty = parseInt(m[1], 10);
            console.log(`[YetiAIO] page-fetch stock ${seller.sellerName} → ${qty}`);
            onUpdate(seller.sellerId, qty);
            resolved = true;
          }
        }
      } catch { /* fall through */ }
    }

    // Method 3: cart probe qty=9999 — read quantityLabel + availableQuantity + maxQuantity
    if (!resolved) {
      try {
        const cartItem = offerId
          ? { itemId, quantity: 9999, offerId }
          : { itemId, quantity: 9999 };
        const r = await fetch(`${BASE}/api/customer/cart-item-gwc/v2/cart/guestcart`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'accept': 'application/json', 'wm_mp': 'true' },
          credentials: 'include',
          body: JSON.stringify({ items: [cartItem] }),
        });
        if (r.ok) {
          const cj = await r.json() as { cart?: { lineItems?: CartLineItem[] } };
          const li = cj?.cart?.lineItems?.[0];
          if (li) {
            const stock = extractStockFromCartItem(li);
            if (stock != null) { onUpdate(seller.sellerId, stock); }
            console.log(`[YetiAIO] cart-probe ${seller.sellerName} label=${li.quantityLabel} avail=${li.availableQuantity} max=${li.maxQuantity} → ${stock}`);
          }
        }
      } catch { /* ignore */ }
    }

    await new Promise(r => setTimeout(r, 200));
  }
}

// Try Walmart's internal offer listing REST endpoint for all marketplace sellers
async function fetchAllSellers(itemId: string): Promise<GqlSeller[]> {
  const endpoints = [
    `${BASE}/api/offer/v1/listing?itemIds=${itemId}&storeId=&postalCode=`,
    `${BASE}/api/offer/v3/listing?itemIds=${itemId}`,
  ];
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers: { 'accept': 'application/json', 'wm_mp': 'true' },
        credentials: 'include',
      });
      console.log(`[YetiAIO] fetchAllSellers ${url} → ${res.status}`);
      if (!res.ok) continue;
      const json = await res.json() as {
        offers?: Array<{
          sellerId?: string; sellerName?: string; sellerDisplayName?: string;
          priceInfo?: { currentPrice?: { price?: number } };
          shippingOption?: { price?: { price?: number } };
          availabilityStatus?: string; orderLimit?: number;
          fulfillmentType?: string; quantityOnHand?: number | null;
        }>;
        payload?: { offers?: unknown[] };
      };
      const raw = json?.offers ?? (json?.payload?.offers as typeof json.offers) ?? [];
      console.log(`[YetiAIO] fetchAllSellers got ${raw?.length ?? 0} offers, top keys:`, Object.keys(json).join(','));
      if (raw && raw.length > 0) return raw as GqlSeller[];
    } catch (e) {
      console.log(`[YetiAIO] fetchAllSellers error for ${url}:`, e);
    }
  }
  return [];
}

export async function fetchViaNextData(itemId: string): Promise<WalmartProduct | null> {
  try {
    // Parse current page DOM first (zero network request)
    let p = parseNextDataFromDOM();

    // Fallback: fetch the page HTML if DOM parse failed
    if (!p) {
      const res = await fetch(`${BASE}/ip/${itemId}`, {
        headers: { 'accept': 'text/html', 'accept-language': 'en-US,en;q=0.9' },
        credentials: 'include',
      });
      if (!res.ok) return null;
      const html = await res.text();
      const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!match) return null;
      const nextData = JSON.parse(match[1]) as {
        props?: { pageProps?: { initialData?: { data?: AnyData } } }
      };
      const data = nextData?.props?.pageProps?.initialData?.data;
      p = data ? extractProductFromData(data) : null;
    }

    if (!p) return null;

    const categoryPath = p.category?.path?.map(c => c.name ?? '').filter(Boolean).join(' > ') ?? null;
    const isBestSeller = p.badges?.flags?.some(f => f.key?.toLowerCase().includes('bestseller')) ?? false;

    // Extract sellers from product-level fields (Walmart stores buybox seller here)
    const sellers = extractSellersFromProduct(p);

    return {
      itemId,
      upc: p.upc ?? null,
      title: p.name ?? '',
      brand: p.brand ?? null,
      price: p.priceInfo?.currentPrice?.price ?? null,
      availabilityStatus: p.availabilityStatus ?? 'UNKNOWN',
      stockCount: p.quantityOnHand ?? null,
      orderLimit: p.orderLimit ?? null,
      categoryPath,
      reviewCount: p.reviewStatistics?.overallRatingCount ?? null,
      averageRating: p.reviewStatistics?.averageOverallRating ?? null,
      isBestSeller,
      sellers,
      fetchedAt: Date.now(),
      source: 'next-data',
    };
  } catch {
    return null;
  }
}

// ── Layer 3: Add-to-cart probe (maxQuantity = actual stock proxy) ──────────────

interface CartResponse {
  cart?: {
    lineItems?: Array<{
      quantity?: number;
      quantityLabel?: string;
      maxQuantity?: number;
    }>;
  };
}

export async function fetchViaCartProbe(itemId: string): Promise<Pick<WalmartProduct, 'stockCount' | 'orderLimit' | 'availabilityStatus'> | null> {
  try {
    const res = await fetch(`${BASE}/api/customer/cart-item-gwc/v2/cart/guestcart`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'accept': 'application/json',
        'wm_mp': 'true',
      },
      credentials: 'include',
      body: JSON.stringify({
        items: [{ itemId, quantity: 1, offerId: itemId }],
      }),
    });
    if (!res.ok) return null;
    const json = await res.json() as CartResponse;
    const item = json?.cart?.lineItems?.[0];
    if (!item) return null;

    return {
      stockCount: item.maxQuantity ?? null,
      orderLimit: item.maxQuantity ?? null,
      availabilityStatus: item.maxQuantity && item.maxQuantity > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK',
    };
  } catch {
    return null;
  }
}

// ── Orchestrator: try all layers, merge best data ─────────────────────────────

export async function fetchWalmartProduct(
  itemId: string,
  getSellers?: () => Promise<WalmartSeller[]>,
  onStockUpdate?: (sellerId: string, stock: number) => void,
): Promise<WalmartProduct> {
  // Fire direct API call + next-data parse in parallel
  const [orchestraResult, next] = await Promise.all([
    fetchViaGetAllSellerOffers(itemId),
    fetchViaNextData(itemId),
  ]);
  const { sellers: orchestraSellers, offerIds } = orchestraResult;

  // Direct API returned sellers — authoritative, skip interceptor entirely
  if (orchestraSellers.length > 0) {
    const base = next ?? {
      itemId, upc: null, title: '', brand: null, price: null,
      availabilityStatus: 'UNKNOWN', stockCount: null, orderLimit: null,
      categoryPath: null, reviewCount: null, averageRating: null,
      isBestSeller: false, sellers: [], fetchedAt: Date.now(), source: 'next-data' as const,
    };
    // Kick off cart probes in background for exact stock counts
    if (onStockUpdate && offerIds.size > 0) {
      enrichSellerStock(itemId, orchestraSellers, offerIds, onStockUpdate).catch(() => {});
    }
    return { ...base, sellers: orchestraSellers };
  }

  // Interceptor scrape fallback: only used when direct API returns nothing
  if (getSellers) {
    const scraped = await getSellers().catch(() => [] as WalmartSeller[]);
    if (scraped.length > 0) {
      const base = next ?? {
        itemId, upc: null, title: '', brand: null, price: null,
        availabilityStatus: 'UNKNOWN', stockCount: null, orderLimit: null,
        categoryPath: null, reviewCount: null, averageRating: null,
        isBestSeller: false, sellers: [], fetchedAt: Date.now(), source: 'next-data' as const,
      };
      if (onStockUpdate) {
        enrichSellerStock(itemId, scraped, new Map(), onStockUpdate).catch(() => {});
      }
      return { ...base, sellers: scraped };
    }
  }

  if (next && next.sellers.length > 0) {
    if (next.stockCount === null) {
      const cart = await fetchViaCartProbe(itemId);
      if (cart) {
        next.stockCount = cart.stockCount;
        next.orderLimit = cart.orderLimit ?? next.orderLimit;
      }
    }
    return next;
  }

  // Layer 2: GraphQL
  const gql = await fetchViaGraphQL(itemId);
  console.log('[YetiAIO] GraphQL result:', gql ? `${gql.sellers.length} sellers` : 'null');
  if (gql && gql.sellers.length > 0) {
    if (gql.stockCount === null) {
      const cart = await fetchViaCartProbe(itemId);
      if (cart) {
        gql.stockCount = cart.stockCount;
        gql.orderLimit = cart.orderLimit ?? gql.orderLimit;
      }
    }
    return gql;
  }

  // Layer 3: cart probe — merge with any partial next-data we have
  const cart = await fetchViaCartProbe(itemId);
  if (next) {
    next.stockCount = cart?.stockCount ?? next.stockCount;
    next.orderLimit = cart?.orderLimit ?? next.orderLimit;
    return next;
  }
  return {
    itemId,
    upc: null,
    title: '',
    brand: null,
    price: null,
    availabilityStatus: cart?.availabilityStatus ?? 'UNKNOWN',
    stockCount: cart?.stockCount ?? null,
    orderLimit: cart?.orderLimit ?? null,
    categoryPath: null,
    reviewCount: null,
    averageRating: null,
    isBestSeller: false,
    sellers: [],
    offerIds: new Map(),
    fetchedAt: Date.now(),
    source: 'cart-probe',
  };
}
