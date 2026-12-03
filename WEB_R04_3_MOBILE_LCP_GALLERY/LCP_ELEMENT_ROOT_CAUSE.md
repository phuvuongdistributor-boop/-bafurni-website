# WEB-R04.3 — LCP element và nguyên nhân gốc

## Phạm vi và điều kiện đo

Đo local production-like bằng Chrome/Playwright, 5 lượt mỗi route, gồm cold và warm cache. Cấu hình giữ nguyên R04.1/R04.2:

- Desktop: 1440×900, DPR 1, latency 40 ms, download 10 Mbps.
- Mobile: 390×844, DPR 2, latency 150 ms, download 1,6 Mbps.
- LCP, FCP, CLS, TTFB và first-product đo cho navigation mặc định.
- `Xem tất cả` đo riêng interaction latency, post-interaction LCP, long task và scroll frame; không dùng các số này thay cho navigation LCP.

## Kết quả sau sửa

| Route | Thiết bị | LCP median / p75 | First product median / p75 | CLS median | LCP element chính xác |
|---|---|---:|---:|---:|---|
| Homepage | mobile | 2.124 / 2.128 s | 2.095 / 2.102 s | 0,0000 | homepage hero image |
| Ghế văn phòng | mobile | 2.336 / 2.340 s | 2.301 / 2.309 s | 0,0004 | `section.sf-category-hero > figure.sf-category-media > picture > img` |
| Tủ locker | mobile | 2.296 / 2.304 s | 2.276 / 2.279 s | 0,0004 | `section.sf-category-hero > figure.sf-category-media > picture > img` |
| TQ05 | mobile | 2.212 / 2.212 s | 2.172 / 2.173 s | 0,0005 | `article.sf-product-layout > div.sf-gallery > div.sf-gallery-main > img` |
| All mặc định | mobile | 2.328 / 2.336 s | 2.309 / 2.311 s | 0,0004 | category hero image |
| All sau `Xem tất cả` | mobile navigation | 2.328 / 2.332 s | — | 0,0004 | category hero image |

Toàn bộ số liệu đầy đủ trước/sau nằm trong `PERFORMANCE_BEFORE_AFTER.csv`; trace zip nằm trong `TRACES/`.

## Nguyên nhân gốc đã xác định

### Ghế văn phòng và tủ locker

Trace R04.2 xác định LCP là ảnh hero của category, không phải product thumbnail. Ở baseline, hero và route data cùng chịu ảnh hưởng bởi chuỗi tải JavaScript/category data lớn; first product xuất hiện sau khi route data và storefront hoàn tất.

R04.3 đã áp dụng các thay đổi có quan hệ trực tiếp với trace:

1. preload hero đúng route ở mobile với `fetchpriority="high"`;
2. preload runtime/storefront dùng bởi route;
3. tách first shard theo category, chỉ chứa 48 listing đầu và facet counts tối giản;
4. chỉ tải full category khi lọc, tìm kiếm, sort, `Xem thêm` hoặc `Xem tất cả` cần toàn bộ rows.

Không chuyển 12 request tuần tự thành 12 request song song và không khôi phục full ProductDB blocking load.

### TQ05

Trace xác định LCP là ảnh main gallery. Nguyên nhân chính của độ trễ R04.2 là chain data detail: `product-detail-index.js` và shard detail được tải trước khi detail DOM hoàn thiện. Ảnh TQ05 đã có preload, vì vậy trace không chứng minh cần thay ảnh.

R04.3 tạo fast path theo SKU `/data/web-r04-2/product-detail-tq05.js` có 5 rows: TQ05 và 4 sản phẩm related. Payload fast path khoảng 2.972 bytes; gallery vẫn dùng asset approved hiện có và không thêm ảnh giả.

### All catalog

Navigation mặc định vẫn chỉ render 48 cards. `Xem tất cả` là interaction riêng: full catalog 2.606 rows được tải và render, sau đó đo riêng trong `INTERACTION_GATE.json`.

- Desktop interaction latency median khoảng 1,3 s; 1 long task/lượt; scroll không có frame trên 50 ms.
- Mobile interaction latency median khoảng 6,45 s dưới mạng 1,6 Mbps; nguyên nhân chính là tải full payload catalog, không phải navigation LCP. Có 1 long task/lượt, và scroll không có frame trên 50 ms.

## Gate và giới hạn diễn giải

- Mobile default-route LCP median/p75 đều ≤2.500 ms.
- Mobile default-route first product median/p75 đều ≤2.500 ms.
- CLS tất cả route đo được ≤0,1.
- Performance gate không có request failure, console error hoặc page error.
- Đây là lab measurement local production-like, không phải chứng nhận Core Web Vitals production.
- `imageCount` của TQ05 có thể là 0 trong một số mobile run vì ảnh main được tải qua preload link và được tái sử dụng; detail QA vẫn xác nhận ảnh hiện diện, natural size 600×600 và status 200.
