import type { ProductData } from './types';

const DB_NAME = 'yetiaio';
const DB_VERSION = 1;
const STORE_PRODUCTS = 'products';
const TTL_MS = 60 * 60 * 1000; // 60 minutes

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE_PRODUCTS, { keyPath: 'asin' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedProduct(asin: string): Promise<ProductData | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PRODUCTS, 'readonly');
    const req = tx.objectStore(STORE_PRODUCTS).get(asin);
    req.onsuccess = () => {
      const row = req.result as ProductData | undefined;
      if (!row) return resolve(null);
      if (Date.now() - row.fetchedAt > TTL_MS) return resolve(null);
      resolve(row);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function cacheProduct(data: ProductData): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_PRODUCTS, 'readwrite');
    tx.objectStore(STORE_PRODUCTS).put(data);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
