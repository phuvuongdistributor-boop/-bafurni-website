# WEB-R04.3 — Regression test report

## Browser QA

Local server: `http://127.0.0.1:4179` — Chrome headless, desktop/mobile emulation.

| Check | Kết quả |
|---|---:|
| Homepage featured cards | 8/8 |
| Menu desktop | PASS |
| Menu mobile | PASS |
| Ghế văn phòng initial | 48 cards, 305 visible |
| Ghế văn phòng sau load thêm | 96/96 unique SKU |
| Tủ locker initial | 48 cards, 207 visible |
| TQ05 detail | found; fast-path rows 5 |
| TQ05 gallery | 1 approved image |
| TQ05 related cards | 4/4 |
| All catalog mặc định | 48 cards |
| All catalog sau `Xem tất cả` | 2.606/2.606 unique SKU |
| Mobile horizontal overflow | không có |
| Console/page/request errors | không có |

Kết quả chi tiết được lưu trong `BROWSER_QA.json`; ảnh thực tế nằm trong `SCREENSHOTS/`.

## Interaction gate

`INTERACTION_GATE.json` đo navigation trước thao tác và interaction sau khi click riêng biệt:

- Desktop: interaction latency median khoảng 1,3 s; full render 2.606 cards; long task 1/lượt; max frame khoảng 18,2 ms; frame >50 ms: 0.
- Mobile: interaction latency median khoảng 6,45 s dưới 1,6 Mbps; full render 2.606 cards; long task 1/lượt; max frame khoảng 18,0 ms; frame >50 ms: 0.
- Cả hai profile: console errors, page errors và request failures đều bằng 0.

Latency mobile sau `Xem tất cả` được báo riêng vì đây là tải full-catalog interaction; không dùng nó thay thế LCP navigation.

## Dữ liệu và chức năng bảo toàn

- 2.606 SKU vẫn truy cập được; không trùng SKU trong all-catalog render.
- 12 nhóm taxonomy và các mapping/corrections trước đó không bị sửa ProductDB hay taxonomy nguồn.
- 48 cards ban đầu, `Xem thêm`, `Xem tất cả`, lọc và URL state được kiểm tra.
- TQ05 gallery: **không xác nhận 7 ảnh**; bằng chứng hiện tại chỉ cho phép xác nhận 1 ảnh gallery. Giữ nguyên 4 related cards và approved image.
- Homepage 8 featured cards được bảo toàn.
- Lead, Telegram, Google Sheet, SEO và nhận diện không bị thay đổi về logic; không submit lead trong audit read-only.
- Không có full ProductDB blocking load trên category/detail path được sửa.

## Trạng thái

Regression gate chức năng: **PASS**.

Gallery count 7: **UNVERIFIED**, do thiếu bằng chứng cho 7 asset hợp lệ; không đánh dấu PASS giả.
