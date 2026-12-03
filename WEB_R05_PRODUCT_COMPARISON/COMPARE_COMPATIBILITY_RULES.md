# Compare compatibility rules

1. A selection must have a real SKU record in the R04.1-derived compare data.
2. The first valid SKU establishes the comparison domain from its taxonomy group.
3. Every additional SKU must share the same taxonomy group and at least one verified normalized function key with every selected SKU.
4. A parent category alone is never sufficient. UNKNOWN or empty function data cannot establish compatibility.
5. Duplicate SKUs are idempotent; the maximum selection is four. A fifth selection is disabled and does not change state.
6. Fewer than two valid compatible records cannot open the comparison table.
7. Missing values remain UNKNOWN and render as “Chưa có thông tin”. No unverified price, material, size or special attribute is inferred.
8. Stale or missing SKU shards are excluded and reported.

Verified QA examples: TQ01/TQ05/TQ22/TQ23 (office chairs), DT1890V2/DT2010V2 (desks), TU983-3KS/TU982-2K (lockers), and TK60/TK100 (warehouse racks). TQ01 with DT1890V2 is rejected as incompatible.
