import type { ScrapedData } from '../shared/types';

function parsePrice(el: Element | null): number | null {
  if (!el) return null;
  // .a-offscreen contains "$XX.XX"
  const offscreen = el.querySelector('.a-offscreen');
  const raw = (offscreen ?? el).textContent ?? '';
  const n = parseFloat(raw.replace(/[^0-9.]/g, ''));
  return isNaN(n) ? null : n;
}

function parseBsr(text: string): { rank: number; category: string } | null {
  // Matches: "#64,831 in Electronics" or "64,831 in Electronics"
  const m = text.match(/#?([\d,]+)\s+in\s+([^(#\n]+)/);
  if (!m) return null;
  const rank = parseInt(m[1].replace(/,/g, ''), 10);
  const category = m[2].trim();
  return isNaN(rank) ? null : { rank, category };
}

export function scrapeAmazonPage(): ScrapedData {
  // Title
  const titleEl = document.getElementById('productTitle');
  const title = titleEl?.textContent?.trim() ?? '';

  // BSR — multiple possible locations
  let bsr = 0;
  let bsrCategory = '';

  // 1. Detail bullets (most common)
  const allText = document.body.innerText;
  const bsrMatches = [...allText.matchAll(/#?([\d,]+)\s+in\s+([A-Za-z &]+)\s*(?:\(|#|\n)/g)];
  if (bsrMatches.length > 0) {
    // Pick highest rank number = root category
    let best = { rank: 0, category: '' };
    for (const m of bsrMatches) {
      const rank = parseInt(m[1].replace(/,/g, ''), 10);
      const category = m[2].trim();
      if (!isNaN(rank) && rank > best.rank) best = { rank, category };
    }
    bsr = best.rank;
    bsrCategory = best.category;
  }

  // 2. Fallback: #SalesRank element
  if (!bsr) {
    const salesRankEl = document.getElementById('SalesRank');
    if (salesRankEl) {
      const parsed = parseBsr(salesRankEl.textContent ?? '');
      if (parsed) { bsr = parsed.rank; bsrCategory = parsed.category; }
    }
  }

  // 3. Fallback: product detail table rows
  if (!bsr) {
    document.querySelectorAll('.prodDetTable tr, #productDetails_db_sections tr').forEach((row) => {
      const label = row.querySelector('th')?.textContent ?? '';
      if (label.toLowerCase().includes('best seller')) {
        const val = row.querySelector('td')?.textContent ?? '';
        const parsed = parseBsr(val);
        if (parsed) { bsr = parsed.rank; bsrCategory = parsed.category; }
      }
    });
  }

  // Buy box price
  const buyBoxEl =
    document.querySelector('#corePriceDisplay_desktop_feature_div .a-price') ??
    document.querySelector('#price_inside_buybox') ??
    document.querySelector('#priceblock_ourprice') ??
    document.querySelector('.a-price[data-a-size="xl"]');
  const buyBoxPrice = parsePrice(buyBoxEl);

  // Amazon price (same element typically; separate if sold by Amazon badge present)
  const amazonEl = document.querySelector('#price_inside_buybox') ?? buyBoxEl;
  const amazonPrice = parsePrice(amazonEl);

  return { title, bsr, bsrCategory, buyBoxPrice, amazonPrice };
}
