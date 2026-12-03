# WEB-R04.3 QA handoff

## Branch và baseline

- Repository: `phuvuongdistributor-boop/-bafurni-website`
- Baseline: `codex/web-r04-2-performance-stability-20261203`
- Baseline commit: `04be3e08db863634602c9d0b83d88f829e4e2f39`
- Experimental branch: `codex/web-r04-3-mobile-lcp-gallery-20261203`
- Production: không deploy; main không sửa; ProductDB không sửa.

## Gate summary

| Gate | Status | Evidence |
|---|---|---|
| Mobile default LCP median/p75 ≤2,5 s | PASS | `PERFORMANCE_GATE.json`, `PERFORMANCE_BEFORE_AFTER.csv` |
| Mobile default first product ≤2,5 s | PASS | `PERFORMANCE_GATE.json`, `PERFORMANCE_BEFORE_AFTER.csv` |
| CLS ≤0,1 | PASS | Performance gate, tất cả route đo được |
| Không full ProductDB blocking category/detail | PASS | `catalogQa` và source files trong performance gate |
| 2.606 SKU, không trùng khi xem tất cả | PASS | `BROWSER_QA.json`, `INTERACTION_GATE.json` |
| Console/request/page errors | PASS | browser QA và interaction gate đều 0 |
| TQ05 related cards | PASS, 4/4 | `BROWSER_QA.json` |
| TQ05 gallery 7 ảnh | UNVERIFIED | Chỉ 1 ảnh được xác minh từ tất cả nguồn |

## Thay đổi có kiểm soát

- Category route preload và first-shard compact theo category.
- Filter facets được tạo từ dữ liệu taxonomy/runtime hiện có, không tạo giá hoặc thuộc tính mới.
- Detail TQ05 fast path theo SKU, giữ 4 related cards và data cần cho detail.
- Không thay đổi màu sắc, bố cục, taxonomy nguồn, ProductDB, compare UI hoặc production.

## Artifacts

- `LCP_ELEMENT_ROOT_CAUSE.md`
- `PERFORMANCE_BEFORE_AFTER.csv`
- `TQ05_GALLERY_INVENTORY.csv`
- `TQ05_GALLERY_RECOVERY_REPORT.md`
- `REGRESSION_TEST_REPORT.md`
- `PERFORMANCE_GATE.json`
- `INTERACTION_GATE.json`
- `BROWSER_QA.json`
- `SCREENSHOTS/`
- `TRACES/`

## Quyết định bàn giao

R04.3 đủ điều kiện để người dùng duyệt phần mobile LCP và gallery theo bằng chứng hiện có. Không tiếp tục mở rộng sang Compare hoặc triển khai production trong bước này. TQ05 chỉ được ghi nhận 1 gallery image hợp lệ; yêu cầu 7 ảnh cần nguồn bổ sung trước khi có thể khôi phục.
