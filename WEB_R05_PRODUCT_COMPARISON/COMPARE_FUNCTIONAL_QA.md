# Compare functional QA

Generated: 2026-12-03T11:04:51.794Z

| Scenario | Requested | Selected | Result |
|---|---|---|---|
| 2-ghế-cùng-công-năng | TQ01, TQ05 | TQ01, TQ05 | PASS |
| 4-ghế-cùng-công-năng | TQ01, TQ05, TQ22, TQ23 | TQ01, TQ05, TQ22, TQ23 | PASS |
| 2-bàn | DT1890V2, DT2010V2 | DT1890V2, DT2010V2 | PASS |
| 2-locker | TU983-3KS, TU982-2K | TU983-3KS, TU982-2K | PASS |
| 2-kệ-kho | TK60, TK100 | TK60, TK100 | PASS |

## Edge cases

| Check | Evidence | Result |
|---|---|---|
| Incompatible function | Sản phẩm này không cùng công năng tương thích với lựa chọn hiện tại.; chips=1 | PASS |
| Duplicate SKU | chips=1 | PASS |
| Fifth SKU | disabled=true; chips 4 → 4 | PASS |
| Clear all | chips after clear=4 | PASS |
| Persistence | 2 codes retained in localStorage before navigation | PASS |
| Share URL | /compare.html?sku=TQ01&sku=TQ05; 2 products, 12 rows | PASS |
| Lead context | TQ01 | PASS; no lead submitted |
| Product detail + related selection | TQ05 + TQ01; chips=2 | PASS |
| Stale SKU | NOT-REAL: SKU không còn tồn tại hoặc chưa có Compare Data. | PASS |

Blockers: 0; errors: 0.
