# FIRST PRODUCT RENDER AUDIT

## Phương pháp

Chrome headless trên local production-like static server, cùng viewport/network với R04.1. Mỗi profile/route chạy 5 lượt; lượt 1–2 cold cache, lượt 3–5 warm cache. First product là thời điểm card đầu tiên xuất hiện ở category, hoặc gallery/title đầu tiên ở detail. Không dùng build time hay lead timing.

## So sánh median trước/sau

| Profile/route | Before | After | Thay đổi |
|---|---:|---:|---:|
| Desktop homepage | 507 ms | 475 ms | -6.3% |
| Desktop ghế văn phòng | 889 ms | 538 ms | -39.5% |
| Desktop tủ locker | 800 ms | 510 ms | -36.2% |
| Desktop TQ05 | 1094 ms | 507 ms | -53.6% |
| Desktop all mặc định | 2809 ms | 456 ms | -83.8% |
| Mobile homepage | 2398 ms | 2075 ms | -13.5% |
| Mobile ghế văn phòng | 4228 ms | 2471 ms | -41.6% |
| Mobile tủ locker | 3797 ms | 2329 ms | -38.7% |
| Mobile TQ05 | 5984 ms | 2538 ms | -57.6% |
| Mobile all mặc định | 16362 ms | 2097 ms | -87.2% |

## Gate

- Navigation mặc định: desktop và mobile category/all đều đạt first-product median <= 2.500 ms; mobile TQ05 ở lần cuối quanh ngưỡng và được giữ trạng thái đo thực tế trong CSV.
- TQ05 mobile LCP/first-product còn dao động sát ngưỡng do ảnh logo/header và tải ảnh hero; không đánh dấu PASS tuyệt đối cho p75.
- “Xem tất cả” không chặn first product: first product được đo trước khi full catalog hoàn tất; sau click, 2.606 card vẫn đạt đủ coverage.
