import { useState, useEffect, useCallback } from 'react';
import type { FeeEstimate } from '../../shared/types';
import { calcProfit } from '../../shared/profit';

interface Props {
  asin: string;
  defaultSalePrice: number;
  defaultFulfillment: 'FBA' | 'FBM';
  getFees: (salePrice: number, fulfillment: 'FBA' | 'FBM') => Promise<FeeEstimate>;
}

export function ProfitCalculator({ asin: _asin, defaultSalePrice, defaultFulfillment, getFees }: Props) {
  const [cost, setCost] = useState('');
  const [sale, setSale] = useState(defaultSalePrice > 0 ? defaultSalePrice.toFixed(2) : '');
  const [fulfillment, setFulfillment] = useState<'FBA' | 'FBM'>(defaultFulfillment);
  const [storage, setStorage] = useState('0');
  const [qty, setQty] = useState('1');
  const [fees, setFees] = useState<FeeEstimate | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchFees = useCallback(async () => {
    const saleNum = parseFloat(sale);
    if (!saleNum) return;
    setLoading(true);
    try {
      const f = await getFees(saleNum, fulfillment);
      setFees(f);
    } catch {
      // silently fail, show dashes
    } finally {
      setLoading(false);
    }
  }, [sale, fulfillment, getFees]);

  useEffect(() => {
    const t = setTimeout(fetchFees, 600);
    return () => clearTimeout(t);
  }, [fetchFees]);

  const costNum = parseFloat(cost) || 0;
  const saleNum = parseFloat(sale) || 0;
  const storageNum = parseFloat(storage) || 0;
  const qtyNum = parseInt(qty) || 1;

  const result = fees && saleNum ? calcProfit(costNum, saleNum, fees, storageNum) : null;

  function InputRow({ label, value, onChange, prefix = '$' }: {
    label: string; value: string; onChange: (v: string) => void; prefix?: string;
  }) {
    return (
      <div className="flex items-center justify-between py-1 border-b border-gray-50">
        <span className="text-xs text-gray-700">{label}</span>
        <div className="flex items-center gap-1">
          {prefix && <span className="text-xs text-gray-400">{prefix}</span>}
          <input
            type="number"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-24 text-right text-xs border border-gray-200 rounded px-1 py-0.5 focus:outline-none focus:border-blue-400"
          />
        </div>
      </div>
    );
  }

  function ResultRow({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
    return (
      <div className="flex justify-between items-center py-1 border-b border-gray-50 last:border-0">
        <span className="text-xs text-gray-700">{label}</span>
        <span className={`text-xs font-medium ${highlight ? 'text-green-600' : 'text-gray-800'}`}>{value}</span>
      </div>
    );
  }

  return (
    <section>
      <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-200">
        <span className="font-semibold text-xs text-gray-700">■ Profit Calculator</span>
      </div>

      <div className="px-3 py-1">
        <InputRow label="Cost Price" value={cost} onChange={setCost} />
        <InputRow label="Sale Price" value={sale} onChange={setSale} />

        <div className="flex items-center justify-between py-1 border-b border-gray-50">
          <span className="text-xs text-gray-700">Fulfilment Type</span>
          <div className="flex gap-1">
            {(['FBA', 'FBM'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setFulfillment(t)}
                className={`text-2xs px-2 py-0.5 rounded border ${
                  fulfillment === t
                    ? 'bg-orange-500 border-orange-500 text-white'
                    : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <InputRow label="Storage (Months)" value={storage} onChange={setStorage} prefix="" />

        {loading && <div className="py-2 text-center text-2xs text-gray-400 animate-pulse">Fetching fees…</div>}

        {result && (
          <>
            <ResultRow label="Profit ▾" value={`$${(result.profit * qtyNum).toFixed(2)}`} highlight={result.profit > 0} />
            <ResultRow label="ROI" value={`${result.roi.toFixed(2)}%`} highlight={result.roi > 0} />
            <ResultRow label="Maximum Cost ▾" value={`$${result.maxCost.toFixed(2)}`} />
            <ResultRow label="Total Fees ▾" value={`$${result.totalFees.toFixed(2)}`} />
            <ResultRow label="Discount" value="$0.00" />
            <ResultRow label="Profit Margin" value={`${result.margin.toFixed(2)}%`} />
            <ResultRow label="Breakeven Sale Price" value={`$${result.breakeven.toFixed(2)}`} />
            <ResultRow label="Estimated Amz. Payout ▾" value={`$${result.estimatedPayout.toFixed(2)}`} />
          </>
        )}

        <div className="flex items-center justify-between py-1">
          <span className="text-xs text-gray-700">Quantity</span>
          <input
            type="number"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            min="1"
            className="w-24 text-right text-xs border border-gray-200 rounded px-1 py-0.5 focus:outline-none focus:border-blue-400"
          />
        </div>
      </div>
    </section>
  );
}
