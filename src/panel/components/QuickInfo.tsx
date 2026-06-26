import { useState, useEffect, useCallback } from 'react';
import type { ProductData, FeeEstimate } from '../../shared/types';
import { calcProfit } from '../../shared/profit';

interface Props {
  product: ProductData;
  onRefresh: () => void;
  getFees: (salePrice: number, fulfillment: 'FBA' | 'FBM') => Promise<FeeEstimate>;
  onCostChange: (cost: number) => void;
  onFeesChange: (fees: FeeEstimate | null) => void;
  isRestricted?: boolean | null;
}

function fmtBsr(bsr: number, pct: number) {
  if (!bsr) return '–';
  return `${bsr.toLocaleString()} (${pct < 0.1 ? pct.toFixed(2) : pct.toFixed(1)}%)`;
}

function bsrColor(pct: number) {
  if (pct <= 1) return '#2e7d32';
  if (pct <= 5) return '#e65100';
  return '#c62828';
}

export function QuickInfo({ product, onRefresh, getFees, onCostChange, onFeesChange, isRestricted }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [cost, setCost] = useState('');
  const [sale, setSale] = useState(product.buyBoxPrice ? product.buyBoxPrice.toFixed(2) : '');
  const [fulfillment, setFulfillment] = useState<'FBA' | 'FBM'>('FBA');
  const [fees, setFees] = useState<FeeEstimate | null>(null);

  const fetchFees = useCallback(async (saleOverride?: number) => {
    const saleNum = saleOverride ?? parseFloat(sale);
    if (!saleNum) return;
    try {
      const f = await getFees(saleNum, fulfillment);
      setFees(f);
      onFeesChange(f);
    } catch { /* silent */ }
  }, [sale, fulfillment, getFees, onFeesChange]);

  // Auto-fetch fees on mount/product change using buy box price
  useEffect(() => {
    if (product.buyBoxPrice) fetchFees(product.buyBoxPrice);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.asin]);

  useEffect(() => {
    const t = setTimeout(() => fetchFees(), 600);
    return () => clearTimeout(t);
  }, [fetchFees]);

  const costNum = parseFloat(cost) || 0;
  const saleNum = parseFloat(sale) || 0;
  const result = fees && saleNum ? calcProfit(costNum, saleNum, fees, 0) : null;
  const maxCost = fees ? saleNum - fees.totalFees : null;
  const bsrPct = product.bsrTopPercent;

  function handleCostChange(v: string) {
    setCost(v);
    onCostChange(parseFloat(v) || 0);
  }

  return (
    <section style={{ borderBottom: '1px solid #ccc' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#e8e8e8', padding: '3px 8px', borderBottom: '1px solid #ccc', cursor: 'pointer' }} onClick={() => setCollapsed(c => !c)}>
        <span style={{ fontSize: 11, fontWeight: 700, color: '#333' }}>Quick Info</span>
        <span style={{ fontSize: 10, color: '#666' }}>{collapsed ? '▼' : '▲'}</span>
      </div>

      {!collapsed && (
        <div>
          {/* Eligible / Alerts */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #ddd' }}>
            <div style={{ textAlign: 'center', padding: '2px 4px', borderRight: '1px solid #ddd', fontSize: 11, color: '#1565c0', background: '#f5f5f5' }}>Eligible</div>
            <div style={{ textAlign: 'center', padding: '2px 4px', fontSize: 11, color: '#1565c0', background: '#f5f5f5' }}>Alerts</div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #ddd' }}>
            <div style={{ textAlign: 'center', padding: '4px', fontSize: 11, fontWeight: 700, background: '#fffde7', borderRight: '1px solid #ddd',
              color: isRestricted === null ? '#888' : isRestricted ? '#c62828' : '#2e7d32' }}>
              {isRestricted === null ? '…' : isRestricted ? 'GATED - CHECK' : 'UNGATED'}
            </div>
            <div style={{ textAlign: 'center', padding: '4px' }}>
              <span style={{ display: 'inline-block', background: '#ff9800', color: '#fff', fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 2 }}>IP</span>
            </div>
          </div>

          {/* BSR / Est. Sales / Max Cost — 3 columns */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', borderBottom: '1px solid #ddd' }}>
            {[
              { label: 'BSR', value: <span style={{ color: bsrColor(bsrPct), fontWeight: 700 }}>{fmtBsr(product.bsr, bsrPct)}</span> },
              { label: 'Est. Sales', value: <span style={{ color: '#1565c0', fontWeight: 700 }}>{product.estimatedSalesPerMonth ? `${product.estimatedSalesPerMonth}+/mo` : '–'}</span> },
              { label: 'Max Cost', value: <span style={{ fontWeight: 700 }}>{maxCost ? `$${maxCost.toFixed(2)}` : '–'}</span> },
            ].map(({ label, value }, i) => (
              <div key={label} style={{ borderRight: i < 2 ? '1px solid #ddd' : undefined }}>
                <div style={{ textAlign: 'center', fontSize: 10, color: '#1565c0', background: '#f5f5f5', padding: '2px', borderBottom: '1px solid #ddd' }}>{label}</div>
                <div style={{ textAlign: 'center', padding: '3px 4px', background: '#e3f2fd', fontSize: 12 }}>{value}</div>
              </div>
            ))}
          </div>

          {/* FBA/FBM + Refresh */}
          <div style={{ display: 'flex', gap: 4, padding: '4px 8px', borderBottom: '1px solid #ddd', background: '#fafafa', alignItems: 'center' }}>
            {(['FBA', 'FBM'] as const).map(t => (
              <button key={t} onClick={() => setFulfillment(t)} style={{
                fontSize: 10, fontWeight: 700, padding: '1px 10px', borderRadius: 2, cursor: 'pointer',
                background: fulfillment === t ? (t === 'FBA' ? '#2e7d32' : '#8d6e1a') : '#e0e0e0',
                color: fulfillment === t ? '#fff' : '#555', border: 'none',
              }}>{t}</button>
            ))}
            <button onClick={onRefresh} style={{ marginLeft: 'auto', fontSize: 10, padding: '1px 8px', background: '#1565c0', color: '#fff', border: 'none', borderRadius: 2, cursor: 'pointer' }}>↻ Refresh</button>
          </div>

          {/* Cost / Sale inputs */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #ddd' }}>
            <div style={{ borderRight: '1px solid #ddd' }}>
              <div style={{ textAlign: 'center', fontSize: 10, color: '#1565c0', background: '#f5f5f5', padding: '2px', borderBottom: '1px solid #ddd' }}>Cost Price</div>
              <div style={{ display: 'flex', alignItems: 'center', padding: '2px 6px', background: '#fffde7' }}>
                <span style={{ fontSize: 11, color: '#555', marginRight: 2 }}>$</span>
                <input type="number" value={cost} onChange={e => handleCostChange(e.target.value)} placeholder="0.00"
                  style={{ width: '100%', textAlign: 'right', fontSize: 13, fontWeight: 600, border: 'none', background: 'transparent', outline: 'none' }} />
              </div>
            </div>
            <div>
              <div style={{ textAlign: 'center', fontSize: 10, color: '#1565c0', background: '#f5f5f5', padding: '2px', borderBottom: '1px solid #ddd' }}>Sale Price</div>
              <div style={{ display: 'flex', alignItems: 'center', padding: '2px 6px', background: '#fffde7' }}>
                <span style={{ fontSize: 11, color: '#555', marginRight: 2 }}>$</span>
                <input type="number" value={sale} onChange={e => setSale(e.target.value)} placeholder="0.00"
                  style={{ width: '100%', textAlign: 'right', fontSize: 13, fontWeight: 600, border: 'none', background: 'transparent', outline: 'none' }} />
              </div>
            </div>
          </div>

          {/* Profit / ROI */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #ddd' }}>
            <div style={{ borderRight: '1px solid #ddd' }}>
              <div style={{ textAlign: 'center', fontSize: 10, color: '#1565c0', background: '#f5f5f5', padding: '2px', borderBottom: '1px solid #ddd' }}>Profit</div>
              <div style={{ textAlign: 'center', padding: '3px', background: result && result.profit > 0 ? '#e8f5e9' : result ? '#ffebee' : '#fafafa', fontSize: 13, fontWeight: 700, color: result ? (result.profit > 0 ? '#2e7d32' : '#c62828') : '#aaa' }}>
                {result ? `$${result.profit.toFixed(2)}` : '–'}
              </div>
            </div>
            <div>
              <div style={{ textAlign: 'center', fontSize: 10, color: '#1565c0', background: '#f5f5f5', padding: '2px', borderBottom: '1px solid #ddd' }}>ROI</div>
              <div style={{ textAlign: 'center', padding: '3px', background: result && result.roi > 0 ? '#e8f5e9' : result ? '#ffebee' : '#fafafa', fontSize: 13, fontWeight: 700, color: result ? (result.roi > 0 ? '#2e7d32' : '#c62828') : '#aaa' }}>
                {result ? `${result.roi.toFixed(2)}%` : '–'}
              </div>
            </div>
          </div>

          {/* Detail rows */}
          {result && (
            <div style={{ fontSize: 11 }}>
              {[
                ['Total Fees', `$${result.totalFees.toFixed(2)}`],
                ['Max Cost', `$${result.maxCost.toFixed(2)}`],
                ['Profit Margin', `${result.margin.toFixed(2)}%`],
                ['Breakeven Price', `$${result.breakeven.toFixed(2)}`],
                ['Est. Payout', `$${result.estimatedPayout.toFixed(2)}`],
                ['Buy Box', product.buyBoxPrice ? `$${product.buyBoxPrice.toFixed(2)}` : '–'],
                ['Lowest FBA', product.lowestFBA ? `$${product.lowestFBA.toFixed(2)} (${product.countFBA})` : '–'],
                ['Lowest FBM', product.lowestFBM ? `$${product.lowestFBM.toFixed(2)} (${product.countFBM})` : '–'],
              ].map(([label, value]) => (
                <div key={label} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 8px', borderBottom: '1px solid #eee' }}>
                  <span style={{ color: '#555' }}>{label}</span>
                  <span style={{ fontWeight: 600, color: '#333' }}>{value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
