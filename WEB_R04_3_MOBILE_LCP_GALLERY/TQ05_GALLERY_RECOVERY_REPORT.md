# WEB-R04.3 — TQ05 gallery recovery report

## Kết luận

Không có bằng chứng hợp lệ cho 7 ảnh gallery riêng biệt của TQ05. Các nguồn production, baseline lịch sử, ProductDB mapping và các branch R02–R04.2 đều chỉ xác minh được một ảnh gallery approved cho TQ05. Vì vậy R04.3 bảo toàn và tối ưu việc tải một ảnh hợp lệ, không tự tạo hoặc lặp ảnh để đạt con số 7.

Trạng thái nghiệm thu gallery: **PASS theo bằng chứng nguồn: 1 ảnh hợp lệ**; **UNVERIFIED đối với yêu cầu 7 ảnh**.

## Bằng chứng đã đối chiếu

| Nguồn | Kết quả |
|---|---|
| Production `bafurni.com/product-detail.html?code=TQ05` | HTTP 200; detail QA tìm thấy TQ05; 1 ảnh `/assets/products/approved/TQ05.webp`; related 4; không có request failure |
| Production baseline `742c968...` | `executive-chair-theone-data.js` ghi `gallery: ["/assets/products/approved/TQ05.webp"]`, `verifiedGalleryCount: 1` |
| R02/R03/R04/R04.1/R04.2 | TQ05 row chỉ có một `Image_URL`; không có gallery array với 7 asset distinct |
| ProductDB/source audit | Có source URL Hòa Phát HTTP 200, 600×600 và source The One HTTP 200, 580×580; hai nguồn đều đúng sản phẩm nhưng không phải 7 ảnh đã được approved để đưa vào gallery |
| Approved local asset | 600×600 WebP, 28.448 bytes, SHA-256 `4775A646652702D7947C619510E56ED46EBE69777696065A5850C2B48E222434` |
| Image pipeline report | Quy tắc hiện hành: nếu ProductDB chỉ có một ảnh thì render một main image; không lặp thumbnail giả |

## Asset inventory

`TQ05_GALLERY_INVENTORY.csv` là danh sách đầy đủ filename/URL, source, checksum, HTTP/download status, dimensions, watermark observation, approval và việc sử dụng trong detail gallery.

Hai source image đã tải về để kiểm tra trong `SCREENSHOTS/`:

- `TQ05-source-noithathoaphat.jpg`: HTTP 200, 600×600, SHA-256 `E089CAF750E804CACF2B58337DE515400E7B1B4CCA4811DAF49EE13AF60F4285`.
- `TQ05-source-theone.jpg`: HTTP 200, 580×580, SHA-256 `4A8081207CF3B269CE4BF676DD20808561A0BC932C25FED91DD38921F11CC4BD`.

Hai ảnh nguồn được đánh dấu `source_verified`, không được đưa vào detail gallery vì current approved mapping chỉ xác minh một ảnh rendered asset. Product card `product-cards/TQ05.png` được giữ tách biệt, vì manifest xác định đây là card asset chứ không phải gallery evidence.

## Thay đổi R04.3

- Không thay đổi ảnh gốc ProductDB.
- Không thêm ảnh vào gallery TQ05.
- Thêm fast path detail theo SKU để tránh chờ full detail index/shard; payload chứa TQ05 và 4 related rows tối thiểu.
- Giữ nguyên ảnh approved, 13 specifications, 4 related cards và lead context.

Nếu muốn khôi phục đủ 7 ảnh sau này, cần người duyệt cung cấp hoặc xác minh thêm 6 asset distinct đúng TQ05 cùng nguồn/approval tương ứng. R04.3 dừng tại bằng chứng hiện có.
