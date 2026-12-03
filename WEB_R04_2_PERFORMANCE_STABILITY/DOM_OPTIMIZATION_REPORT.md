# DOM OPTIMIZATION REPORT

## Kết quả

| Route | Initial cards | After “Xem tất cả” | DOM nodes median |
|---|---:|---:|---:|
| Category ghế văn phòng | 48 | không tải full khi mở route | 887 |
| Category tủ locker | 48 | không tải full khi mở route | 890 |
| All catalog mặc định | 48 | — | 850 |
| All catalog sau Xem tất cả | 48 | 2.606 | 23872 |

R04.2 không render 2.606 card khi category/detail mở lần đầu. Full catalog chỉ được tải khi cần; khi khách chọn “Xem tất cả”, toàn bộ card/link được dựng trong một transaction và card dùng content-visibility:auto + intrinsic size. Vì yêu cầu bảo toàn crawlable product links và truy cập đủ SKU, DOM sau explicit view-all vẫn khoảng 23,9k nodes; đây là trade-off đã ghi nhận, không tuyên bố đã window hóa toàn bộ catalog.

## Integrity

- Không quay lại full ProductDB blocking load.
- Không khôi phục chuỗi ProductData requests tuần tự.
- Listing category chỉ nạp shard cần thiết; all route mở đầu bằng 48-row shard.
- Full all shard và search/detail index chỉ tải khi route/action cần.
