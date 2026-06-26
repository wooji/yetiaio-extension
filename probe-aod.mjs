const ASIN = 'B0G75M31DJ';
const headers = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

// Check what offer-listing redirects to
const r1 = await fetch(`https://www.amazon.com/gp/offer-listing/${ASIN}?ref=olp_f_new&ie=UTF8&f_new=true`, { headers, redirect: 'manual' });
console.log('offer-listing redirect location:', r1.headers.get('location'));

// 503 URL — check body (may have CAPTCHA page or error detail)
const r2 = await fetch(`https://www.amazon.com/gp/aod/ajax/ref=aod_f_new?asin=${ASIN}&pc=dp&isonlyrenderingatf=1&pageno=1`, { headers });
const html2 = await r2.text();
console.log('503 body first 300:', html2.slice(0, 300));

// Try the aod ajax with additional headers Amazon needs
const r3 = await fetch(`https://www.amazon.com/gp/aod/ajax/ref=aod_f_new?asin=${ASIN}&pc=dp&isonlyrenderingatf=1&pageno=1`, {
  headers: {
    ...headers,
    'x-requested-with': 'XMLHttpRequest',
    'Referer': `https://www.amazon.com/dp/${ASIN}`,
  }
});
console.log('AOD with XHR headers status:', r3.status);
if (r3.status === 200) {
  const html3 = await r3.text();
  console.log('AOD html sample:', html3.slice(0, 500));
}
