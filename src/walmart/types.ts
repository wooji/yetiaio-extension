export interface WalmartSeller {
  sellerId: string;
  sellerName: string;
  price: number;
  shipping: number;
  stockCount: number | null;       // null = unknown
  availabilityStatus: string;      // 'IN_STOCK' | 'OUT_OF_STOCK' | etc.
  orderLimit: number | null;       // proxy for low-stock threshold
  isFulfillmentWalmart: boolean;
  isWalmartSold: boolean;
  source: 'graphql' | 'next-data' | 'cart-probe' | 'dom-scrape';
}

export interface WalmartProduct {
  itemId: string;
  upc: string | null;
  title: string;
  brand: string | null;
  price: number | null;
  availabilityStatus: string;
  stockCount: number | null;
  orderLimit: number | null;
  categoryPath: string | null;
  reviewCount: number | null;
  averageRating: number | null;
  isBestSeller: boolean;
  sellers: WalmartSeller[];
  fetchedAt: number;
  source: 'graphql' | 'next-data' | 'cart-probe' | 'dom-scrape';
}

export type WalmartMessageType =
  | { type: 'WALMART_GET_PRODUCT'; itemId: string }

export type WalmartMessageResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
