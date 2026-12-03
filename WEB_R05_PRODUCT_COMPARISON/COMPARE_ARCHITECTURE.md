# Compare architecture

- Branch scope: WEB-R05 only; no main, production, ProductDB or taxonomy mutation.
- Source: the existing R04.1 Compare Data Readiness index is transformed into 2,606 per-SKU static shards under data/web-r05/compare/.
- Category/detail pages load compare-loader.js but do not load the full compare catalog or ProductDB. The engine is lazy-loaded on the first compare action, then fetches only the selected SKU shard(s).
- The selection state is stored in localStorage.ba_compare_selection; the shareable page uses repeated sku parameters. Stale records are rejected with an explicit message.
- The compare bar is fixed above the existing contact area and has reserved visual space without adding a page-wide layout shift. Mobile comparison uses a bounded horizontal table wrapper; the body itself does not overflow horizontally.
- The compare table has a verified-data schema, an “only differences” view, detail links, remove/replace actions, and SKU-specific quote context. It does not rank products without verified criteria.

## Load boundary

| Route state | Compare engine | Compare data | Full ProductDB |
|---|---:|---:|---:|
| Category/detail with no selection | Not requested | 0 records | Not requested by compare feature |
| First selection | Lazy-loaded | 1 SKU shard | Not requested |
| Two-product compare | Already loaded | 2 SKU shards | Not requested |
| Four-product compare | Already loaded | 4 SKU shards | Not requested |
