import type { DealerNetResult } from '../../shared/types';

interface Props {
  result: DealerNetResult | null;
}

export function DealerNetRow({ result }: Props) {
  const style: React.CSSProperties = {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '4px 8px',
    borderTop: '1px solid #eee',
    fontSize: 11,
    background: '#f9f9f9',
  };

  if (result === null) {
    return (
      <div style={style}>
        <span style={{ color: '#888' }}>DealerNet</span>
        <span style={{ color: '#bbb', fontStyle: 'italic' }}>Checking…</span>
      </div>
    );
  }

  if (!result.found) {
    return (
      <div style={style}>
        <span style={{ color: '#888' }}>DealerNet</span>
        <span style={{ color: '#bbb', fontStyle: 'italic' }}>No Data Available</span>
      </div>
    );
  }

  const { match } = result;
  return (
    <div style={{ ...style, flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
        <span style={{ color: '#555', fontWeight: 600 }}>DealerNet</span>
        <span style={{ color: '#1565c0', fontWeight: 700 }}>
          {match.price > 0 ? `$${match.price.toFixed(2)}` : 'N/A'}
        </span>
      </div>
      <div style={{ display: 'flex', gap: 8, color: '#777' }}>
        <span>Stock: {match.stock}</span>
        <span>Cond: {match.condition}</span>
        {match.sku && <span>SKU: {match.sku}</span>}
      </div>
      <div style={{ fontSize: 10, color: '#aaa', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 300 }}>
        {match.title}
      </div>
    </div>
  );
}
