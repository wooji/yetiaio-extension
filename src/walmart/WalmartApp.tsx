import { useEffect, useState } from 'react';
import type { WalmartProduct, WalmartSeller } from './types';

type LoadState = 'loading' | 'error' | 'ready';

interface Props {
  itemId: string;
  fetchProduct: () => Promise<WalmartProduct>;
}

function stockLabel(seller: WalmartSeller, overrides?: Map<string, number>): string {
  const ov = overrides?.get(seller.sellerId);
  if (ov !== undefined) return String(ov);
  if (seller.stockCount !== null && seller.stockCount !== undefined) return String(seller.stockCount);
  if (seller.orderLimit !== null && seller.orderLimit !== undefined) return `≤${seller.orderLimit}`;
  return seller.availabilityStatus === 'IN_STOCK' ? '✓' : '✗';
}

function statusColor(status: string): string {
  if (status === 'IN_STOCK') return '#2e7d32';
  if (status === 'OUT_OF_STOCK') return '#c62828';
  return '#888';
}

const th: React.CSSProperties = { padding: '3px 6px', textAlign: 'left', fontWeight: 600, fontSize: 11, color: '#555' };
const td: React.CSSProperties = { padding: '3px 6px', fontSize: 11 };

export function WalmartApp({ itemId, fetchProduct }: Props) {
  const [state, setState] = useState<LoadState>('loading');
  const [product, setProduct] = useState<WalmartProduct | null>(null);
  const [stockOverrides, setStockOverrides] = useState<Map<string, number>>(new Map());
  const [error, setError] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [sellersCollapsed, setSellersCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyDebug = () => {
    const raw = (window as unknown as Record<string, unknown>)['__yioRawDebug'];
    const text = JSON.stringify({ itemId, sellers: product?.sellers ?? [], raw }, null, 2);
    navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  };

  const load = () => {
    setState('loading');
    fetchProduct()
      .then(data => { setProduct(data); setState('ready'); })
      .catch((err: unknown) => { setError(err instanceof Error ? err.message : String(err)); setState('error'); });
  };

  useEffect(() => { if (itemId) load(); }, [itemId]);

  // Live stock updates from background proxy probes
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    const existing = win['__yioStockUpdates'] as Map<string, number> | undefined;
    if (existing?.size) setStockOverrides(new Map(existing));
    const unsub = (win['__yioOnStock'] as ((fn: (s: string, c: number) => void) => () => void) | undefined)?.(
      (sellerId, count) => setStockOverrides(prev => new Map(prev).set(sellerId, count))
    );
    return () => unsub?.();
  }, []);


  const handleRefresh = load;

  return (
    <div style={{ width: 420, background: '#fff', border: '1px solid #aaa', borderRadius: 3, boxShadow: '0 2px 12px rgba(0,0,0,0.18)', fontFamily: 'Arial, sans-serif', userSelect: 'none' }}>
      {/* Header */}
      <div style={{ background: '#0071ce', color: '#fff', padding: '5px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '3px 3px 0 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 700, fontSize: 13, letterSpacing: 1 }}>YetiAIO</span>
          <span style={{ fontSize: 10, opacity: 0.75, background: 'rgba(255,255,255,0.15)', padding: '1px 5px', borderRadius: 2 }}>Walmart</span>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button onClick={copyDebug} title="Copy debug data" style={{ background: 'none', border: 'none', color: copied ? '#90ee90' : '#fff', cursor: 'pointer', fontSize: 11, opacity: 0.8 }}>{copied ? '✓' : '⎘'}</button>
          <button onClick={handleRefresh} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 13, opacity: 0.8 }}>↻</button>
          <button onClick={() => setCollapsed(c => !c)} style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', fontSize: 11, opacity: 0.8 }}>{collapsed ? '▼' : '▲'}</button>
        </div>
      </div>

      {!collapsed && (
        <>
          {state === 'loading' && (
            <div style={{ padding: 16, textAlign: 'center', color: '#999', fontSize: 12 }}>Loading…</div>
          )}

          {state === 'error' && (
            <div style={{ padding: 12, textAlign: 'center', fontSize: 12, color: '#c62828' }}>{error}</div>
          )}

          {state === 'ready' && product && (
            <>
              {/* Product title */}
              {product.title && (
                <div style={{ padding: '4px 8px', borderBottom: '1px solid #ddd', background: '#fafafa' }}>
                  <div style={{ fontSize: 11, fontWeight: 600, color: '#222', lineHeight: 1.3, marginBottom: 2 }}>{product.title}</div>
                  <div style={{ fontSize: 10, color: '#888' }}>Item #{itemId}{product.upc ? ` · UPC: ${product.upc}` : ''}</div>
                </div>
              )}

              {/* Quick stats grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', borderBottom: '1px solid #ddd' }}>
                {[
                  { label: 'Price', value: product.price ? `$${product.price.toFixed(2)}` : '–' },
                  { label: 'Stock', value: product.stockCount !== null ? String(product.stockCount) : (product.orderLimit ? `≤${product.orderLimit}` : '–') },
                  { label: 'Rating', value: product.averageRating ? `${product.averageRating.toFixed(1)}★` : '–' },
                  { label: 'Reviews', value: product.reviewCount ? product.reviewCount.toLocaleString() : '–' },
                ].map(({ label, value }, i) => (
                  <div key={label} style={{ borderRight: i < 3 ? '1px solid #ddd' : undefined }}>
                    <div style={{ textAlign: 'center', fontSize: 10, color: '#0071ce', background: '#f5f5f5', padding: '2px', borderBottom: '1px solid #ddd' }}>{label}</div>
                    <div style={{ textAlign: 'center', padding: '3px 4px', background: '#e3f2fd', fontSize: 12, fontWeight: 700 }}>{value}</div>
                  </div>
                ))}
              </div>

              {/* Status + Best Seller row */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #ddd' }}>
                <div style={{ textAlign: 'center', padding: '4px', fontSize: 11, fontWeight: 700, borderRight: '1px solid #ddd', color: statusColor(product.availabilityStatus) }}>
                  {product.availabilityStatus === 'IN_STOCK' ? 'IN STOCK' : product.availabilityStatus === 'OUT_OF_STOCK' ? 'OUT OF STOCK' : product.availabilityStatus}
                </div>
                <div style={{ textAlign: 'center', padding: '4px', fontSize: 11 }}>
                  {product.isBestSeller
                    ? <span style={{ background: '#ff9800', color: '#fff', fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 2 }}>BEST SELLER</span>
                    : <span style={{ color: '#aaa', fontSize: 10 }}>—</span>
                  }
                </div>
              </div>

              {/* Category */}
              {product.categoryPath && (
                <div style={{ padding: '3px 8px', fontSize: 10, color: '#666', borderBottom: '1px solid #ddd', background: '#fafafa' }}>
                  {product.categoryPath}
                </div>
              )}

              {/* Source badge */}
              <div style={{ padding: '2px 8px', fontSize: 10, color: '#888', background: '#f9f9f9', borderBottom: '1px solid #ddd', display: 'flex', justifyContent: 'space-between' }}>
                <span>Source: <strong>{product.source}</strong></span>
                <span>{new Date(product.fetchedAt).toLocaleTimeString()}</span>
              </div>

              {/* Sellers table */}
              <section style={{ borderBottom: '1px solid #ccc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#e8e8e8', padding: '3px 8px', borderBottom: '1px solid #ccc', cursor: 'pointer' }} onClick={() => setSellersCollapsed(c => !c)}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#333' }}>Sellers ({product.sellers.length})</span>
                  <span style={{ fontSize: 10, color: '#666' }}>{sellersCollapsed ? '▼' : '▲'}</span>
                </div>

                {!sellersCollapsed && (
                  product.sellers.length === 0 ? (
                    <div style={{ padding: 12, textAlign: 'center', color: '#999', fontSize: 11 }}>No seller data available</div>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                      <thead>
                        <tr style={{ background: '#f5f5f5', borderBottom: '1px solid #ddd' }}>
                          <th style={th}>#</th>
                          <th style={th}>Seller</th>
                          <th style={{ ...th, textAlign: 'right' }}>Stock</th>
                          <th style={{ ...th, textAlign: 'right' }}>Limit</th>
                          <th style={{ ...th, textAlign: 'right' }}>Price</th>
                          <th style={{ ...th, textAlign: 'right' }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {product.sellers.map((seller, i) => (
                          <tr key={seller.sellerId + i} style={{ borderBottom: '1px solid #eee', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                            <td style={{ ...td, color: '#888' }}>{i + 1}</td>
                            <td style={td}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                {seller.isWalmartSold && (
                                  <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 4px', borderRadius: 2, background: '#0071ce', color: '#fff' }}>WMT</span>
                                )}
                                {seller.isFulfillmentWalmart && !seller.isWalmartSold && (
                                  <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 4px', borderRadius: 2, background: '#c8e6c9', color: '#1b5e20', border: '1px solid #81c784' }}>WFS</span>
                                )}
                                {!seller.isFulfillmentWalmart && !seller.isWalmartSold && (
                                  <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 4px', borderRadius: 2, background: '#fff3e0', color: '#e65100', border: '1px solid #ffb74d' }}>SF</span>
                                )}
                                <span style={{ fontSize: 10, color: '#555', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={seller.sellerId}>
                                  {seller.sellerName}
                                </span>
                              </div>
                            </td>
                            <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: (stockOverrides.get(seller.sellerId) ?? seller.stockCount) != null ? ((stockOverrides.get(seller.sellerId) ?? seller.stockCount ?? 0) > 0 ? '#2e7d32' : '#c62828') : '#888' }}>
                              {stockLabel(seller, stockOverrides)}
                            </td>
                            <td style={{ ...td, textAlign: 'right', color: '#666' }}>
                              {seller.orderLimit ?? '–'}
                            </td>
                            <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>
                              {seller.price > 0 ? `$${(seller.price + seller.shipping).toFixed(2)}` : '–'}
                            </td>
                            <td style={{ ...td, textAlign: 'right', color: statusColor(seller.availabilityStatus), fontSize: 10, fontWeight: 700 }}>
                              {seller.availabilityStatus === 'IN_STOCK' ? '✓' : seller.availabilityStatus === 'OUT_OF_STOCK' ? '✗' : '?'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
