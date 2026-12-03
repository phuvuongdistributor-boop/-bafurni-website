# REGRESSION TEST REPORT

## Browser QA

Browser QA local production-like đã kiểm tra desktop/mobile, menu, category, filter state, detail TQ05 và all catalog. Kết quả trong BROWSER_QA.json:

| Check | Result |
|---|---|
| Homepage 8 featured cards | PASS |
| Desktop menu mở và có nhóm taxonomy | PASS (12 nhóm) |
| Mobile menu mở | PASS |
| Office category loaded | PASS |
| Locker category loaded | PASS |
| TQ05 found / 4 related cards | PASS |
| Live filter + URL state | PASS (ghe-luoi; http://127.0.0.1:4179/danh-muc/ghe-van-phong?function=ghe-luoi) |
| All mặc định 48 cards | PASS |
| All sau Xem tất cả 2.606 cards / unique | PASS (2606/2606) |
| Mobile horizontal overflow | PASS |
| Console/page errors | PASS (0) |

## Preservation checks

- 2.606 website SKU: PASS trong all view; không thêm/xóa ProductDB.
- 12 nhóm taxonomy: giữ nguyên dữ liệu R04.1; R04.2 chỉ đổi cách tải/render.
- Homepage featured: 8/8 PASS.
- TQ05 related: 4/4 PASS.
- Lead context TQ05, route/category link, SEO shell: PASS trong browser QA.
- TQ05 gallery: hiện kiểm chứng được 1 ảnh approved local, không phải 7 ảnh như acceptance baseline. Đây là NOT VERIFIED/inherited data gap; R04.2 không tự thêm ảnh.
- Telegram/Google Sheet/lead integrations: code path không bị thay đổi; production delivery chưa được thực hiện trong READ-ONLY/experimental scope.

## Không làm

Không sửa main, không deploy, không sửa ProductDB, không đổi taxonomy gốc, không triển khai Compare UI.
