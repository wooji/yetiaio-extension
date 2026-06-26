import type { Credentials, FeeEstimate, Offer, ProductData } from '../shared/types';
import { bsrToEstSales } from '../shared/profit';

const LWA_TOKEN_URL = 'https://api.amazon.com/auth/o2/token';
const SP_API_BASE = 'https://sellingpartnerapi-na.amazon.com';
const AWS_SERVICE = 'execute-api';
const AWS_REGION = 'us-east-1';

// Approximate Amazon US category sizes (number of products) for BSR% calculation
const CATEGORY_SIZES: Record<string, number> = {
  'Electronics': 5_000_000,
  'Clothing, Shoes & Jewelry': 90_000_000,
  'Home & Kitchen': 30_000_000,
  'Sports & Outdoors': 20_000_000,
  'Toys & Games': 8_000_000,
  'Books': 50_000_000,
  'Health & Household': 15_000_000,
  'Beauty & Personal Care': 12_000_000,
  'Tools & Home Improvement': 10_000_000,
  'Grocery & Gourmet Food': 5_000_000,
  'Office Products': 8_000_000,
  'Pet Supplies': 5_000_000,
  'Automotive': 40_000_000,
  'Baby': 4_000_000,
  'Musical Instruments': 2_000_000,
  'Video Games': 1_000_000,
  'Arts, Crafts & Sewing': 8_000_000,
  'Industrial & Scientific': 30_000_000,
  'Garden & Outdoor': 10_000_000,
  'Cell Phones & Accessories': 4_000_000,
  'Computers & Accessories': 5_000_000,
  'Appliances': 2_000_000,
  'Movies & TV': 3_000_000,
  'CDs & Vinyl': 1_000_000,
  'Kitchen & Dining': 10_000_000,
};

function bsrTopPercent(bsr: number, category: string): number {
  // category may be a display name or a product category ID (underscores, no spaces)
  const normalized = category.toLowerCase().replace(/_/g, ' ').replace(/ display on website$/, '').trim();
  const size = Object.entries(CATEGORY_SIZES).find(([k]) =>
    normalized.includes(k.toLowerCase()) || k.toLowerCase().includes(normalized.split(' ')[0])
  )?.[1] ?? 3_000_000;
  return Math.min(100, (bsr / size) * 100);
}

let cachedToken: { value: string; expiresAt: number } | null = null;

async function getAccessToken(creds: Credentials): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 60_000) {
    return cachedToken.value;
  }

  const res = await fetch(LWA_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: creds.lwaRefreshToken,
      client_id: creds.lwaClientId,
      client_secret: creds.lwaClientSecret,
    }),
  });

  if (!res.ok) throw new Error(`LWA token refresh failed: ${res.status}`);
  const json = await res.json() as { access_token: string; expires_in: number };
  cachedToken = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
  return cachedToken.value;
}

// Convert ArrayBuffer to hex string
function bufferToHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// SHA-256 hash and return hex string
async function sha256Hex(data: string): Promise<string> {
  const encoded = new TextEncoder().encode(data);
  const hash = await crypto.subtle.digest('SHA-256', encoded);
  return bufferToHex(hash);
}

// HMAC-SHA256 sign
async function hmacSha256(key: Uint8Array, data: string): Promise<Uint8Array> {
  const keyBuf = key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey('raw', keyBuf, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data));
  return new Uint8Array(signature);
}

// Derive signing key (AWS SigV4 process)
async function getSigningKey(secretKey: string, dateStamp: string, region: string, service: string): Promise<Uint8Array> {
  const kDate = await hmacSha256(new TextEncoder().encode(`AWS4${secretKey}`), dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  const kSigning = await hmacSha256(kService, 'aws4_request');
  return kSigning;
}

// Build canonical request for SigV4
function buildCanonicalRequest(
  method: string,
  path: string,
  query: string,
  headers: Record<string, string>,
  signedHeaders: string[],
  payloadHash: string,
): string {
  const canonicalHeaders = signedHeaders
    .sort()
    .map((h) => `${h.toLowerCase()}:${headers[h]}\n`)
    .join('');
  const signedHeadersList = signedHeaders.sort().map((h) => h.toLowerCase()).join(';');
  return `${method}\n${path}\n${query}\n${canonicalHeaders}\n${signedHeadersList}\n${payloadHash}`;
}

// Build string to sign for SigV4
function buildStringToSign(algorithm: string, dateTime: string, credentialScope: string, canonicalHash: string): string {
  return `${algorithm}\n${dateTime}\n${credentialScope}\n${canonicalHash}`;
}

// Sign request with AWS SigV4
async function signRequest(
  method: string,
  path: string,
  headers: Record<string, string>,
  payload: string,
  creds: Credentials,
): Promise<string> {
  const now = new Date();
  const dateTime = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const dateStamp = dateTime.slice(0, 8);
  const credentialScope = `${dateStamp}/${AWS_REGION}/${AWS_SERVICE}/aws4_request`;

  const payloadHash = await sha256Hex(payload);
  const headersForSigning = {
    ...headers,
    host: 'sellingpartnerapi-na.amazon.com',
    'x-amz-date': dateTime,
    'x-amz-access-token': headers['x-amz-access-token'],
  };

  const signedHeaders = ['host', 'x-amz-access-token', 'x-amz-date'];
  const canonicalRequest = buildCanonicalRequest(method, path, '', headersForSigning, signedHeaders, payloadHash);
  const canonicalHash = await sha256Hex(canonicalRequest);
  const stringToSign = buildStringToSign('AWS4-HMAC-SHA256', dateTime, credentialScope, canonicalHash);

  const signingKey = await getSigningKey(creds.awsSecretAccessKey, dateStamp, AWS_REGION, AWS_SERVICE);
  const signatureBuf = await hmacSha256(signingKey, stringToSign);
  const sigBuf = signatureBuf.buffer.slice(signatureBuf.byteOffset, signatureBuf.byteOffset + signatureBuf.byteLength) as ArrayBuffer;
  const signature = bufferToHex(sigBuf);

  const authHeader = `AWS4-HMAC-SHA256 Credential=${creds.awsAccessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders.join(';')}, Signature=${signature}`;
  return authHeader;
}

async function spFetch<T>(path: string, creds: Credentials, body?: unknown): Promise<T> {
  const token = await getAccessToken(creds);
  const method = body ? 'POST' : 'GET';
  const payload = body ? JSON.stringify(body) : '';

  const headers: Record<string, string> = {
    'x-amz-access-token': token,
    'Content-Type': 'application/json',
  };

  const authHeader = await signRequest(method, path, headers, payload, creds);
  headers.Authorization = authHeader;
  headers.host = 'sellingpartnerapi-na.amazon.com';
  headers['x-amz-date'] = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

  const res = await fetch(`${SP_API_BASE}${path}`, {
    method,
    headers,
    ...(body ? { body: payload } : {}),
  });
  if (!res.ok) {
    const errorBody = await res.text();
    throw new Error(`SP-API ${path} → ${res.status}: ${errorBody}`);
  }
  return res.json() as Promise<T>;
}

export async function fetchProductData(asin: string, creds: Credentials): Promise<ProductData> {
  const marketplaceId = creds.marketplaceId;

  const [offersResp, catalogResp, competitiveResp] = await Promise.all([
    spFetch<SpItemOffersResponse>(
      `/products/pricing/v0/items/${asin}/offers?MarketplaceId=${marketplaceId}&ItemCondition=New`,
      creds,
    ),
    spFetch<SpCatalogItemResponse>(
      `/catalog/2022-04-01/items/${asin}?marketplaceIds=${marketplaceId}&includedData=salesRanks,summaries`,
      creds,
    ),
    spFetch<SpCompetitivePricingResponse>(
      `/products/pricing/v0/competitivePrice?Asins=${asin}&MarketplaceId=${marketplaceId}`,
      creds,
    ).catch(() => null as SpCompetitivePricingResponse | null),
  ]);

  const summary = catalogResp.summaries?.[0];

  // BSR: try competitive pricing first (most reliable), fall back to catalog salesRanks
  const competitiveSalesRankings = competitiveResp?.payload?.[0]?.Product?.SalesRankings ?? [];
  console.log('[YetiAIO] competitiveSalesRankings:', JSON.stringify(competitiveSalesRankings));
  console.log('[YetiAIO] catalogResp.salesRanks:', JSON.stringify(catalogResp.salesRanks));

  let bsr = 0;
  let bsrCategory = '';

  if (competitiveSalesRankings.length > 0) {
    // Pick the ranking with the highest rank number (root/broadest category)
    const topRanking = competitiveSalesRankings.reduce(
      (best, r) => (r.Rank > best.Rank ? r : best),
      competitiveSalesRankings[0],
    );
    bsr = topRanking.Rank;
    bsrCategory = topRanking.ProductCategoryId.replace(/_display_on_website$/, '').replace(/_/g, ' ');
  } else {
    const allRanks = (catalogResp.salesRanks ?? []).flatMap((sr) => sr.ranks ?? []);
    const primaryRank = allRanks.length > 0
      ? allRanks.reduce((best, r) => (r.rank > best.rank ? r : best), allRanks[0])
      : null;
    bsr = primaryRank?.rank ?? 0;
    bsrCategory = primaryRank?.title ?? primaryRank?.displayGroupName ?? '';
  }

  const rawOffers = offersResp.payload?.Offers ?? [];
  const buyBoxPrice = offersResp.payload?.Summary?.BuyBoxPrices?.[0]?.LandedPrice?.Amount ?? null;
  const amazonPrice = offersResp.payload?.Summary?.BuyBoxPrices?.find(
    (b) => b.condition === 'New',
  )?.LandedPrice?.Amount ?? null;

  // QuantityTier buckets: 0=undisclosed, 1=1, 2=2-5, 3=6-10, 4=11-20, 5=21-30, 6=31+
  const tierToStock = [0, 1, 3, 8, 15, 25, 31];
  const offers: Offer[] = rawOffers.map((o) => ({
    sellerId: o.SellerId,
    sellerName: o.SellerId, // enriched later by content script SCRAPE_OFFERS
    isFBA: o.Fulfillment?.FulfillmentChannel === 'Amazon',
    isPrime: o.PrimeInformation?.IsPrime ?? false,
    price: o.ListingPrice?.Amount ?? 0,
    shipping: o.Shipping?.Amount ?? 0,
    stock: tierToStock[o.QuantityTier ?? 0] ?? 0,
    stockTier: o.QuantityTier ?? 0,
    isBuyBox: o.IsBuyBoxWinner ?? false,
  }));

  const fbaOffers = offers.filter((o) => o.isFBA);
  const fbmOffers = offers.filter((o) => !o.isFBA);
  const lowestFBA = fbaOffers.length ? Math.min(...fbaOffers.map((o) => o.price + o.shipping)) : null;
  const lowestFBM = fbmOffers.length ? Math.min(...fbmOffers.map((o) => o.price + o.shipping)) : null;

  return {
    asin,
    title: summary?.itemName ?? '',
    bsr,
    bsrCategory,
    bsrTopPercent: bsr > 0 ? bsrTopPercent(bsr, bsrCategory) : 0,
    buyBoxPrice,
    amazonPrice,
    lowestFBA,
    lowestFBM,
    countFBA: fbaOffers.length,
    countFBM: fbmOffers.length,
    estimatedSalesPerMonth: bsr > 0 ? bsrToEstSales(bsr, bsrCategory) : null,
    offers,
    fetchedAt: Date.now(),
  };
}

let cachedSellerId: string | null = null;

async function getSellerIdFromApi(creds: Credentials): Promise<string> {
  if (cachedSellerId) return cachedSellerId;
  const res = await spFetch<{ payload?: { sellerId?: string }[] }>(
    '/sellers/v1/marketplaceParticipations',
    creds,
  );
  const id = res.payload?.[0]?.sellerId ?? '';
  if (id) cachedSellerId = id;
  return id;
}

export async function checkRestrictions(asin: string, creds: Credentials): Promise<boolean> {
  try {
    const sellerId = await getSellerIdFromApi(creds);
    if (!sellerId) return false;
    const res = await spFetch<{ restrictions?: unknown[] }>(
      `/listings/2021-08-01/restrictions?asin=${asin}&sellerId=${sellerId}&marketplaceIds=${creds.marketplaceId}&conditionType=new_new`,
      creds,
    );
    return (res.restrictions?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function fetchFeeEstimate(
  asin: string,
  salePrice: number,
  fulfillment: 'FBA' | 'FBM',
  creds: Credentials,
): Promise<FeeEstimate> {
  const marketplaceId = creds.marketplaceId;
  const feesBody = {
    FeesEstimateRequest: {
      MarketplaceId: marketplaceId,
      IsAmazonFulfilled: fulfillment === 'FBA',
      PriceToEstimateFees: {
        ListingPrice: { CurrencyCode: 'USD', Amount: salePrice },
        Shipping: { CurrencyCode: 'USD', Amount: 0 },
      },
      Identifier: asin,
    },
  };

  const res = await spFetch<SpFeesResponse>(
    `/products/fees/v0/items/${asin}/feesEstimate`,
    creds,
    feesBody,
  );

  const components = res.payload?.FeesEstimateResult?.FeesEstimate?.FeeDetailList ?? [];
  let referralFee = 0;
  let fulfillmentFee = 0;

  for (const fee of components) {
    if (fee.FeeType === 'ReferralFee') referralFee = fee.FeeAmount?.Amount ?? 0;
    if (fee.FeeType === 'FBAFees' || fee.FeeType === 'VariableClosingFee') {
      fulfillmentFee += fee.FeeAmount?.Amount ?? 0;
    }
  }

  return { referralFee, fulfillmentFee, storageFee: 0, totalFees: referralFee + fulfillmentFee };
}

// SP-API response shape types (minimal)
interface SpItemOffersResponse {
  payload?: {
    Summary?: {
      BuyBoxPrices?: { condition: string; LandedPrice: { Amount: number } }[];
    };
    Offers?: {
      SellerId: string;
      Fulfillment?: { FulfillmentChannel?: string };
      PrimeInformation?: { IsPrime?: boolean };
      ListingPrice?: { Amount: number };
      Shipping?: { Amount: number };
      QuantityTier?: number;
      IsBuyBoxWinner?: boolean;
    }[];
  };
}

interface SpCatalogItemResponse {
  summaries?: { itemName?: string }[];
  salesRanks?: {
    marketplaceId?: string;
    ranks?: { rank: number; title?: string; displayGroupName?: string; link?: string }[];
  }[];
}

interface SpCompetitivePricingResponse {
  payload?: {
    ASIN?: string;
    Product?: {
      SalesRankings?: { ProductCategoryId: string; Rank: number }[];
    };
  }[];
}

interface SpFeesResponse {
  payload?: {
    FeesEstimateResult?: {
      FeesEstimate?: {
        FeeDetailList?: { FeeType: string; FeeAmount?: { Amount: number } }[];
      };
    };
  };
}
