import { useState } from 'react';
import type { Offer } from '../../shared/types';

interface Props {
  offers: Offer[];
  costPrice?: number;
  fees?: { referralFee: number; fulfillmentFee: number; totalFees: number };
}

const TIER_LABELS = ['?', '1', '2-5', '6-10', '11-20', '21-30', '31+'];

function stockLabel(offer: Offer): string {
  if (offer.stock > 0 && offer.stockTier === 0) return String(offer.stock); // scraped exact count
  if (offer.stock > 0) return String(offer.stock);
  return TIER_LABELS[offer.stockTier] ?? '?';
}

const th: React.CSSProperties = { padding: '3px 6px', textAlign: 'left', fontWeight: 600, fontSize: 11, color: '#555' };
const td: React.CSSProperties = { padding: '3px 6px' };

export function OffersTable({ offers, costPrice = 0, fees }: Props) {
  const [showAll, setShowAll] = useState(true);
  const [collapsed, setCollapsed] = useState(false);

  const fbaCount = offers.filter(o => o.isFBA).length;
  const fbmCount = offers.filter(o => !o.isFBA).length;
  const displayed = showAll ? offers : offers.filter(o => o.stock > 0);

  return (
    <section style={{ borderBottom: '1px solid #ccc' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#e8e8e8', padding: '3px 8px', borderBottom: '1px solid #ccc', cursor: 'pointer' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#333' }} onClick={() => setCollapsed(c => !c)}>Offers</span>
        <span style={{ fontSize: 10, color: '#666' }} onClick={() => setCollapsed(c => !c)}>{collapsed ? '▼' : '▲'}</span>
      </div>

      {!collapsed && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 8px', background: '#fafafa', borderBottom: '1px solid #ddd' }}>
            <button onClick={() => setShowAll(false)} style={{ fontSize: 11, padding: '1px 12px', cursor: 'pointer', borderRadius: 2, background: !showAll ? '#1565c0' : '#e0e0e0', color: !showAll ? '#fff' : '#555', border: '1px solid ' + (!showAll ? '#1565c0' : '#ccc') }}>Live</button>
            <button onClick={() => setShowAll(true)} style={{ fontSize: 11, padding: '1px 12px', cursor: 'pointer', borderRadius: 2, background: showAll ? '#1565c0' : '#e0e0e0', color: showAll ? '#fff' : '#555', border: '1px solid ' + (showAll ? '#1565c0' : '#ccc') }}>All Offers</button>
          </div>

          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
            <thead>
              <tr style={{ background: '#f5f5f5', borderBottom: '1px solid #ddd' }}>
                <th style={th}>#</th>
                <th style={th}>Seller</th>
                <th style={{ ...th, textAlign: 'right' }}>Stock</th>
                <th style={{ ...th, textAlign: 'right' }}>Price</th>
                <th style={{ ...th, textAlign: 'right', color: '#2e7d32' }}>Profit</th>
                <th style={{ ...th, textAlign: 'right', color: '#2e7d32' }}>ROI</th>
              </tr>
            </thead>
            <tbody>
              {displayed.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: '12px', color: '#999' }}>No offers found</td></tr>
              ) : displayed.map((offer, i) => {
                const price = offer.price + offer.shipping;
                const profit = fees && costPrice > 0 ? price - costPrice - fees.totalFees : null;
                const roi = profit !== null && costPrice > 0 ? (profit / costPrice) * 100 : null;
                return (
                  <tr key={offer.sellerId + i} style={{ borderBottom: '1px solid #eee', background: i % 2 === 0 ? '#fff' : '#fafafa' }}>
                    <td style={{ ...td, color: '#888' }}>{i + 1}</td>
                    <td style={td}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ display: 'inline-block', fontSize: 10, fontWeight: 700, padding: '1px 5px', borderRadius: 2, background: offer.isFBA ? '#c8e6c9' : '#fff8e1', color: offer.isFBA ? '#1b5e20' : '#6d4c00', border: '1px solid ' + (offer.isFBA ? '#81c784' : '#ffcc02') }}>{offer.isFBA ? 'FBA' : 'FBM'}</span>
                        <span style={{ fontSize: 10, color: '#555', maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={offer.sellerId}>
                          {offer.sellerName !== offer.sellerId ? offer.sellerName : `…${offer.sellerId.slice(-6)}`}
                        </span>
                      </div>
                    </td>
                    <td style={{ ...td, textAlign: 'right', color: '#333' }}>{stockLabel(offer)}</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 600 }}>${price.toFixed(2)}</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 600, color: profit !== null ? (profit >= 0 ? '#2e7d32' : '#c62828') : '#aaa' }}>{profit !== null ? `$${profit.toFixed(2)}` : '–'}</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 600, color: roi !== null ? (roi >= 0 ? '#2e7d32' : '#c62828') : '#aaa' }}>{roi !== null ? `${Math.round(roi)}%` : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div style={{ display: 'flex', gap: 6, padding: '4px 8px', background: '#f5f5f5', borderTop: '1px solid #ddd', fontSize: 11 }}>
            <span style={{ background: '#e0e0e0', padding: '1px 6px', borderRadius: 2 }}>Offers: {offers.length}</span>
            <span style={{ background: '#c8e6c9', color: '#1b5e20', padding: '1px 6px', borderRadius: 2, border: '1px solid #81c784' }}>FBA: {fbaCount}</span>
            <span style={{ background: '#fff8e1', color: '#6d4c00', padding: '1px 6px', borderRadius: 2, border: '1px solid #ffcc02' }}>FBM: {fbmCount}</span>
          </div>
        </>
      )}
    </section>
  );
}
