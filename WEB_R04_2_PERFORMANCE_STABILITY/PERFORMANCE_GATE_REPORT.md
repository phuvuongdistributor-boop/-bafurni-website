# PERFORMANCE GATE REPORT

## Test matrix

- Desktop: 1440×900, DPR 1, latency 40 ms, download 10 Mbps.
- Mobile: 390×844, DPR 2, latency 150 ms, download 1,6 Mbps.
- 5 lượt mỗi route/profile; cold cache lượt 1–2, warm cache lượt 3–5.
- Routes: homepage, ghế văn phòng, tủ locker, TQ05, all mặc định, all sau “Xem tất cả”.
- TTFB, FCP, LCP, CLS, first-product, DOM nodes, image bytes/waterfall, console/page/request errors đều được ghi. Median và p75 nằm trong CSV.

## Median/p75 after

| Route | TTFB med/p75 | FCP med/p75 | LCP med/p75 | CLS med/p75 | First product med/p75 | DOM | Cards | Gate |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **desktop** | | | | | | | | |
| Homepage | 41/41 ms | 476/488 ms | 488/504 ms | 0.001/0.001 | 475/480 ms | 593 | 8 | LCP PASS; first PASS; CLS PASS |
| Ghế văn phòng | 41/42 ms | 444/452 ms | 604/980 ms | 0.031/0.031 | 538/549 ms | 887 | 48 | LCP PASS; first PASS; CLS PASS |
| Tủ locker | 41/41 ms | 444/448 ms | 748/776 ms | 0.030/0.030 | 510/511 ms | 890 | 48 | LCP PASS; first PASS; CLS PASS |
| Chi tiết TQ05 | 41/41 ms | 428/428 ms | 568/568 ms | 0.030/0.030 | 507/511 ms | 440 | 4 | LCP PASS; first PASS; CLS PASS |
| All catalog mặc định | 41/41 ms | 408/412 ms | 496/1020 ms | 0.030/0.031 | 456/459 ms | 850 | 48 | LCP PASS; first PASS; CLS PASS |
| All catalog sau Xem tất cả | 41/41 ms | 384/388 ms | 1012/1012 ms | 0.030/0.030 | 443/449 ms | 23872 | 2606 | LCP PASS; first PASS; CLS PASS |
| **mobile** | | | | | | | | |
| Homepage | 151/152 ms | 2072/2076 ms | 2100/2100 ms | 0.000/0.000 | 2075/2075 ms | 593 | 8 | LCP PASS; first PASS; CLS PASS |
| Ghế văn phòng | 151/151 ms | 2296/2300 ms | 3460/3472 ms | 0.000/0.000 | 2471/2487 ms | 887 | 48 | LCP NOT PASS; first PASS; CLS PASS |
| Tủ locker | 152/152 ms | 2260/2276 ms | 3084/3092 ms | 0.000/0.000 | 2329/2341 ms | 890 | 48 | LCP NOT PASS; first PASS; CLS PASS |
| Chi tiết TQ05 | 151/152 ms | 2344/2368 ms | 2584/2584 ms | 0.000/0.000 | 2538/2541 ms | 440 | 4 | LCP NOT PASS; first NOT PASS; CLS PASS |
| All catalog mặc định | 151/151 ms | 2056/2064 ms | 2116/2136 ms | 0.000/0.000 | 2097/2110 ms | 850 | 48 | LCP PASS; first PASS; CLS PASS |
| All catalog sau Xem tất cả | 151/151 ms | 2052/2060 ms | 3308/3320 ms | 0.000/0.000 | 2091/2094 ms | 23872 | 2606 | LCP NOT PASS; first PASS; CLS PASS |

## Đánh giá

- CLS: PASS theo ngưỡng <=0,1 ở 12/12 nhóm đo.
- First product: category/default navigation đạt hoặc sát ngưỡng 2,5 giây; route detail mobile được ghi theo số đo thực tế, không tự PASS khi vượt ngưỡng.
- LCP: desktop đạt; một số mobile LCP vượt 2,5 giây, nhất là post-interaction all catalog và TQ05 sát ngưỡng. Đây là NOT PASS cho metric đó, không phải lỗi đo bị bỏ qua.
- Console/request blockers: 0 trong bộ gate; browser QA cũng 0 console/page errors.
- All after view-all: 2.606 cards, 2.606 unique rendered SKU trong cả hai profile.

File gốc: PERFORMANCE_GATE.json, trace zip trong TRACES/, và PERFORMANCE_BEFORE_AFTER.csv.
