# Lessons
<!-- One line per fix. Newest on top. Prune stale entries. -->
- [2026-06-11] all sellers missing -> `findOfferArray` returned first/smallest qualifying array -> collect ALL candidate arrays, return largest; then add direct-path `data.product.allOffers` navigation
- [2026-06-11] GamingRS missing + wrong seller list -> generic tree-walk picked sponsored/related product arrays before the real `allOffers` array -> parse `data.product.allOffers` directly first, fall back to `findOfferArray`
- [2026-06-11] stock count always null -> `orderLimit` read from top-level field (always null in API) -> read from `fulfillmentOptions[type=SHIPPING].orderLimit`
- [2026-06-11] WFS/SF detection wrong -> checking `fulfillmentType` with regex -> exact match: `fulfillmentType === 'FC'` = WFS, `=== 'MARKETPLACE'` = SF
- [2026-06-11] interceptor missed orchestra endpoints -> URL filter `/\/api\//i` too narrow -> widened to `/\/(api|orchestra|graphql)\//i`
- [2026-06-11] CSP blocked inline interceptor script -> injected INTERCEPTOR string constant inline via `<script>` tag -> moved to `src/content/interceptor.js`, loaded via `chrome.runtime.getURL`, added to `web_accessible_resources`
- [2026-06-11] `waitForIntercept` returned immediately on page load sellers -> returned when `_intercepted.length > 0` (baseline already > 0) -> `waitForMoreIntercept(baseline)` waits for count > baseline
- [2026-06-11] `GetViewAllOffersViewMore` PAGE_SIZE=40 returned 0 -> Walmart caps at 3/page -> set PAGE_SIZE=3 (ultimately removed: `GetAllSellerOffers` returns all sellers in one shot)
- [2026-06-11] orchestrator too complex, redundant fetches -> conditionGroup + offerIdSellers + deepSellers all firing -> simplified to `fetchViaGetAllSellerOffers` + `fetchViaNextData` in parallel only
- [2026-06-11] cart probe 403/slow -> 21 parallel cart requests fired per page load -> removed; `fulfillmentOptions[SHIPPING].orderLimit` is sufficient stock proxy
