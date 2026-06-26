import type { ProductData } from '../../shared/types';

interface Props {
  product: ProductData;
  onRefresh: () => void;
}

function fmt(n: number | null, prefix = '$') {
  if (n === null) return '–';
  return `${prefix}${n.toFixed(2)}`;
}

function bsrColor(pct: number) {
  if (pct <= 1) return 'text-green-600';
  if (pct <= 5) return 'text-yellow-600';
  return 'text-red-500';
}

interface RowProps {
  label: string;
  value: React.ReactNode;
}

function Row({ label, value }: RowProps) {
  return (
    <div className="flex justify-between items-center py-1 border-b border-gray-50 last:border-0">
      <span className="text-blue-600 text-xs">{label}</span>
      <span className="text-xs font-medium text-gray-800">{value}</span>
    </div>
  );
}

export function RanksAndPrices({ product, onRefresh }: Props) {
  const bsrPct = product.bsrTopPercent;

  return (
    <section className="border-b border-gray-200">
      <div className="px-3 py-1.5 bg-gray-50 border-b border-gray-200">
        <span className="font-semibold text-xs text-gray-700">■ Ranks &amp; Prices</span>
      </div>

      <div className="px-3 py-1">
        <div className="flex justify-end gap-1 mb-1 text-2xs text-gray-500">
          {['Current', '30', '90', '180', 'All'].map((t) => (
            <button
              key={t}
              className={`px-1.5 py-0.5 rounded border ${
                t === 'Current'
                  ? 'bg-blue-100 border-blue-300 text-blue-700'
                  : 'border-gray-200 hover:bg-gray-100'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <Row
          label="🇺🇸 BSR (Top %)"
          value={
            <span className={bsrColor(bsrPct)}>
              {product.bsr.toLocaleString()} ({bsrPct.toFixed(2)}%) 👍
            </span>
          }
        />
        <Row label="Buy Box" value={fmt(product.buyBoxPrice)} />
        <Row label="Amazon" value={fmt(product.amazonPrice)} />
        <Row
          label="Lowest FBA (Sellers)"
          value={
            product.lowestFBA !== null
              ? `$${product.lowestFBA.toFixed(2)} (${product.countFBA})`
              : '–'
          }
        />
        <Row
          label="Lowest FBM (Sellers)"
          value={
            product.lowestFBM !== null
              ? `$${product.lowestFBM.toFixed(2)} (${product.countFBM})`
              : '–'
          }
        />
        <Row
          label="Estimated Sales"
          value={
            product.estimatedSalesPerMonth !== null
              ? `${product.estimatedSalesPerMonth}+/mo`
              : 'Not enough data'
          }
        />
      </div>

      <div className="px-3 py-1.5 flex justify-between items-center text-2xs text-gray-400">
        <span>Last checked just now</span>
        <button
          onClick={onRefresh}
          className="bg-blue-600 text-white px-2 py-0.5 rounded text-2xs hover:bg-blue-700"
        >
          Refresh
        </button>
      </div>
    </section>
  );
}
