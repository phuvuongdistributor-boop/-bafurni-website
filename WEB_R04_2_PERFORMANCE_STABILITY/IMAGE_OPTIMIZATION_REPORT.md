# IMAGE OPTIMIZATION REPORT

## Đã kiểm tra

- Logo cũ trong trace baseline: khoảng 2.303.764 bytes. R04.2 dùng lại asset đã xử lý assets/brand/ba-furniture-approved-v2-512.png khoảng 137.448 bytes.
- Category hero desktop category-office-desk.webp: 122.876 bytes; mobile dùng category-office-desk-800.webp: 42.610 bytes qua picture/source.
- TQ05 dùng asset approved local assets/products/approved/TQ05.webp khoảng 28.448 bytes, preload có điều kiện theo SKU và eager/high priority cho ảnh chính.
- Product card đầu tiên được eager/high priority; card ngoài viewport dùng lazy loading. Category hero giữ kích thước 1600×1200 để tránh shift nhưng hạ priority để listing không bị tranh bandwidth.
- Ảnh ngoài domain vẫn bị giữ theo nguồn ProductDB; không tự tải lại/đổi ảnh gốc. Cache/CDN production chưa được xác nhận trong local static server.

## Waterfall sau tối ưu

Performance gate ghi nhận image bytes theo từng route trong PERFORMANCE_GATE.json. Không có request failure; các request ngoài domain có thể không trả dữ liệu trong môi trường local và không được coi là bằng chứng CDN production.

## Residual

LCP mobile TQ05 và all-after-view-all có trường hợp vượt 2,5 giây dù first product không bị chặn. Đây là NOT PASS đo được, cần xử lý tiếp ở bước riêng nếu muốn chứng nhận gate nghiêm ngặt cho post-interaction LCP; R04.2 không thay đổi ảnh gốc ProductDB.
