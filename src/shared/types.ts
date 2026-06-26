export interface Credentials {
  lwaClientId: string;
  lwaClientSecret: string;
  lwaRefreshToken: string;
  marketplaceId: string;
  awsAccessKeyId: string;
  awsSecretAccessKey: string;
  awsRegion: string;
}

export interface ParsedProxy {
  host: string;
  port: number;
  user: string;
  pass: string;
}

export interface Settings {
  credentials: Credentials | null;
  proxies: ParsedProxy[];
  defaultFulfillment: 'FBA' | 'FBM';
}

export interface Offer {
  sellerId: string;
  sellerName: string;
  isFBA: boolean;
  isPrime: boolean;
  price: number;
  shipping: number;
  stock: number;
  stockTier: number; // 0=undisclosed,1=1,2=2-5,3=6-10,4=11-20,5=21-30,6=31+
  isBuyBox: boolean;
}

export interface ProductData {
  asin: string;
  title: string;
  bsr: number;
  bsrCategory: string;
  bsrTopPercent: number;
  buyBoxPrice: number | null;
  amazonPrice: number | null;
  lowestFBA: number | null;
  lowestFBM: number | null;
  countFBA: number;
  countFBM: number;
  estimatedSalesPerMonth: number | null;
  offers: Offer[];
  fetchedAt: number;
}

// Data scraped directly from Amazon page DOM (zero API calls, instant)
export interface ScrapedData {
  title: string;
  bsr: number;
  bsrCategory: string;
  buyBoxPrice: number | null;
  amazonPrice: number | null;
}

export interface FeeEstimate {
  referralFee: number;
  fulfillmentFee: number;
  storageFee: number;
  totalFees: number;
}

export interface ProfitResult {
  profit: number;
  roi: number;
  totalFees: number;
  margin: number;
  breakeven: number;
  maxCost: number;
  estimatedPayout: number;
}

export interface OfferScrapeResult {
  sellerId: string;
  sellerName: string;
  stock: number; // actual count or 0 if unknown
  offerListingId?: string;
}

export interface DealerNetMatch {
  id: string;
  title: string;
  sku: string;
  price: number;
  stock: number;
  condition: string;
}

export type DealerNetResult =
  | { found: true; match: DealerNetMatch }
  | { found: false };

export type MessageType =
  | { type: 'GET_PRODUCT'; asin: string; scrapedOffers?: OfferScrapeResult[] }
  | { type: 'GET_FEES'; asin: string; salePrice: number; fulfillment: 'FBA' | 'FBM' }
  | { type: 'GET_SETTINGS' }
  | { type: 'SAVE_SETTINGS'; settings: Settings }
  | { type: 'SCRAPE_OFFERS'; asin: string }
  | { type: 'CHECK_RESTRICTIONS'; asin: string }
  | { type: 'GET_DEALERNET'; title: string };

export type MessageResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
