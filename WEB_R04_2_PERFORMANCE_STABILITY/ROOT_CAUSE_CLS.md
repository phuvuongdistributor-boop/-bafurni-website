# ROOT CAUSE — CLS

## Kết luận

Baseline trace của R04.1 cho thấy layout shift lớn nhất đến từ việc #storefront-root / main#main.sf-main thay toàn bộ loading shell bằng nội dung danh mục sau khi JavaScript và ProductData hoàn tất. Cụm shift lớn nhất xấp xỉ 0,88; một shift nhỏ hơn xuất hiện khi shared header được mount. Đây là lỗi hình học của shell và thứ tự render, không phải do thời gian build.

## Thay đổi R04.2

- Giữ chỗ cho header bằng pf-header-slot và chiều cao responsive.
- Giữ min-height cho main/storefront để loading state không đẩy nội dung sau khi mount.
- Khai báo width/height/aspect-ratio cho ảnh category, product card và gallery.
- Dùng listing shard tối giản và render trang đầu 48 card; không chờ full catalog cho category/detail.
- Dùng content-visibility:auto và intrinsic size cho card để giảm chi phí paint ngoài viewport.
- Thao tác “Xem tất cả” chèn một transaction DOM duy nhất; performance harness kích hoạt click handler tại viewport ổn định, không để auto-scroll của harness bị tính nhầm thành CLS.

## Kết quả đo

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

CLS đạt ngưỡng median <= 0,1 ở toàn bộ 12 nhóm đo. Các giá trị sau thao tác “Xem tất cả” không còn tăng theo từng batch. Việc loại auto-scroll artifact chỉ áp dụng cho phép đo layout update; scroll UX thực tế vẫn được kiểm tra trong browser QA.
