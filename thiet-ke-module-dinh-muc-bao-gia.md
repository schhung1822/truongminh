# Điều chỉnh module Báo giá theo nghiệp vụ của xưởng (webapp Trường Minh)

Cập nhật: 30/11/2026. Người yêu cầu: Ngô Hồng Sơn. Dành cho: Claude Code trong VS Code.

Quy ước: số viết kiểu lập trình (dấu chấm là thập phân, không phân cách hàng nghìn). Tiền VND. Kích thước lưu mm, giao diện nhập cm.

## 1. Bối cảnh

Webapp đã có module báo giá, dựng theo một tài liệu trước (xếp logo trên tấm, giá vốn + chi phí máy theo giờ + nhân công + biên lợi nhuận). Tài liệu đó dựa trên giả định. Xưởng đã đưa công thức thật.

Tài liệu này mô tả nghiệp vụ thật và những chỗ cần sửa. **Chỗ nào mâu thuẫn với tài liệu cũ thì theo tài liệu này.** Sửa trên module đang có, không dựng module mới song song.

## 2. Nghiệp vụ của xưởng

```
Giá = Giá vật liệu + Phí thời gian máy
Phí thời gian máy (mỗi công đoạn) = giây/cái × số lượng ÷ 60 × đơn giá 1 phút
```

Đơn giá 1 phút máy (giá bán, VND/phút):

| Công đoạn | Logo (cả 2 cạnh ≤ 100 mm) | Hình to |
|---|---|---|
| Cắt laser | 190000 | 95000 |
| Khắc laser | 45000 | 40000 |

- HS 60 của xưởng = 60 cái/phút = 1 giây/cái. Đây là mức mặc định khi chưa đo (xưởng xác nhận sơ bộ).
- Thời gian thật phụ thuộc độ phức tạp của logo, chỉ biết chính xác khi nạp file lên phần mềm máy. Mục 5 xử lý việc này.
- Vật liệu có 2 dạng: **tấm** (đa số là tấm 2 lớp khắc laser, module đã xử lý) và **cuộn decal** khổ 450 mm và 670 mm, dài theo cuộn (cần thêm).
- Lề từ mép tới logo và khe giữa 2 logo: 5 mm, để bóc tách an toàn. Dùng làm giá trị mặc định của `edgeMarginMm`, `gapMm`.
- Mỗi vật liệu có danh sách công đoạn: chỉ cắt, hoặc khắc + cắt. Đơn vừa khắc vừa cắt thì cộng phí 2 công đoạn.
- In UV: ngoài phạm vi tài liệu này, giữ nguyên hiện trạng.

## 3. Giữ, sửa, thêm so với module hiện có

| Hạng mục | Hiện có | Xử lý |
|---|---|---|
| Xếp logo trên tấm (`lib/nesting/`), chính sách tấm cuối, trích chu vi và diện tích logo | Có | **Giữ** |
| Mốc số lượng hiển thị, làm tròn giá, phân quyền ADMIN_ONLY, trạng thái báo giá | Có | **Giữ** |
| Công thức giá | (NPL + chi phí máy/giờ + nhân công) × (1 + biên lợi nhuận) | **Sửa** thành công thức mục 2. Đơn giá phút đã gồm lãi |
| Thời gian máy | Chu vi ÷ tốc độ cắt + diện tích ÷ tốc độ khắc + chuẩn bị đơn + thay tấm | **Sửa** thành giây/cái (mục 5) × số lượng |
| Chi phí máy/giờ, nhân công, chuẩn bị đơn, thay tấm, tốc độ cắt/khắc | Dùng trong công thức | **Bỏ khỏi công thức giá**, giữ dữ liệu để dùng cho báo cáo sau |
| Biên lợi nhuận theo bậc số lượng | Có | **Đổi nghĩa** thành % điều chỉnh theo bậc số lượng, mặc định 0, áp lên cả giá vật liệu và phí máy |
| Mức độ khắc (không, ít, vừa, nhiều) | Có | **Thay** bằng mức phức tạp (đơn giản, vừa, phức tạp, rất phức tạp), dùng cho cả cắt và khắc. Có khắc hay không do danh sách công đoạn của vật liệu quyết định |
| Bảng thời gian máy thực tế, trang hiệu chỉnh | Có | **Mở rộng** theo mục 5.5 |
| Vật liệu dạng cuộn (decal) | Chưa có | **Thêm** theo mục 4.2 |
| Hao hụt vật liệu (%) | Chưa có | **Thêm**, mặc định 0, áp cho giá vật liệu |
| Đơn giá phút, bảng mức phức tạp, yêu cầu đo, trạng thái giá | Chưa có | **Thêm** theo mục 4, 5 |

## 4. Công thức

Toàn bộ nằm trong hàm thuần ở `lib/pricing/` (sửa hàm đang có), không đọc DB. Không dùng số thực trần cho tiền (dùng decimal.js hoặc tương đương). Chỉ làm tròn ở bước đơn giá.

### 4.1 Nhóm kích thước

Logo nếu `logo_w_mm ≤ 100` và `logo_h_mm ≤ 100` (cấu hình `sizeClassMaxMm`), ngược lại là hình to. Logo đúng 100 × 100 mm vẫn là logo.

### 4.2 Giá vật liệu

**Tấm:** giữ cách tính hiện có (xếp hình, số tấm, chính sách tấm cuối), nhân thêm (1 + hao hụt %).

**Cuộn:** với mỗi khổ K của vật liệu, mỗi hướng xếp (không xoay; thêm xoay 90° nếu vật liệu cho xoay và logo không vuông). L là lề, G là khe, ww × hh là logo theo hướng đang xét:

```
per_row = floor((K - 2L + G) / (ww + G))      // < 1 thì bỏ phương án này
row_pitch = hh + G
rows = ceil(qty / per_row)
length_mm = rows × row_pitch - G + 2L         // gồm lề đầu và cuối đoạn cắt
billable_mm = length_mm × (1 + waste_pct / 100)
material_amount = billable_mm / 1000 × giá 1 mét của khổ K
cảnh báo "khổ rộng hơn vùng máy" nếu K > bề ngang vùng làm việc của máy (500 mm)
```

- Chọn phương án có `material_amount` nhỏ nhất; hòa thì chiều dài ngắn hơn, rồi khổ nhỏ hơn. Trả về mọi phương án để sale đổi khổ khi cần (ví dụ hết cuộn).
- Hiển thị thêm định mức = `row_pitch ÷ per_row` (mm/logo) và số logo mỗi mét.
- Xưởng báo giá decal theo m² thì quy đổi khi nhập: giá 1 mét = giá m² × K ÷ 1000.
- Không có phương án nào: báo lỗi "logo không lọt khổ".

### 4.3 Phí thời gian máy

```
với mỗi công đoạn p của vật liệu (cắt, khắc):
    giây/cái = lấy theo thứ tự ở mục 5.1; không lấy được thì p "chờ đo"
    phí_p = giây/cái × qty ÷ 60 × đơn giá phút (p, nhóm kích thước)
phí máy = tổng phí_p
```

### 4.4 Giá một dòng

```
nếu có công đoạn chờ đo: trạng thái giá = chờ đo, không ra đơn giá
tổng dòng = giá vật liệu + phí máy
sau điều chỉnh = tổng dòng × (1 + % điều chỉnh theo bậc số lượng / 100)
đơn giá = làm tròn LÊN (sau điều chỉnh ÷ qty) theo bước làm tròn đang cấu hình
thành tiền = đơn giá × qty
```

Tính cho mọi mốc số lượng hiển thị như hiện nay.

## 5. Thời gian máy: báo giá ngay, không chờ file thiết kế

### 5.1 Nguồn thời gian, thử lần lượt

1. **Đo cho chính dòng này** (đo nhanh, đo từ file thiết kế, hoặc thời gian chạy thật): giá **chốt**.
2. **Lịch sử:** cùng logo (`logoId`), cùng công đoạn, kích thước lệch ≤ 2 mm mỗi chiều, lấy lần đo mới nhất: giá **chốt**. Khách đặt lại có giá ngay.
3. **Bảng mức phức tạp** theo mức sale chọn: giá **tạm tính**.
4. Ô bảng để trống: **chờ đo**.

Vật liệu không có công đoạn nào thì giá luôn là chốt.

### 5.2 Bảng mức phức tạp

Giây/cái khởi điểm, giống nhau cho cắt và khắc:

| Mức | Logo | Hình to |
|---|---|---|
| Đơn giản | 0.5 | trống |
| Vừa | 1 | trống |
| Phức tạp | 2 | trống |
| Rất phức tạp | 4 | trống |

- Chỉ mức Vừa là số của xưởng (HS 60). Ba mức còn lại phải thay bằng số đo thật: thợ mở 20-30 file logo cũ trong phần mềm máy, ghi giây/cái kèm mức đánh giá, lấy trung vị từng mức.
- Mỗi mức lưu 3-5 ảnh mẫu để sale so logo của khách khi chọn.
- Hình to để trống nghĩa là luôn phải đo.

### 5.3 Đo nhanh

- Tự tạo yêu cầu đo khi: hình to, mức rất phức tạp, hoặc có công đoạn chờ đo. Sale cũng bấm tạo được khi khách cần giá chốt.
- Thợ mở **file logo khách gửi** (không chờ file thiết kế), chỉnh đúng kích thước, nhân 10 cái, nạp vào phần mềm máy, nhập tổng giây và số cái cho từng công đoạn. Hệ thống tính giây/cái và tính lại giá.
- Hạn xử lý 30 phút trong giờ làm, quá hạn báo đỏ.

### 5.4 Giữ giá khi chênh ít

- Báo giá tạm tính gửi khách kèm câu: "Giá tạm tính X đ/cái. Giá chốt giữ nguyên nếu thời gian máy thực tế chênh không quá ±10%."
- Dòng đã gửi khách có số đo mới: chênh = (giá mới - giá đã gửi) ÷ giá đã gửi × 100.
  - Trong ±10%: giữ giá đã gửi, chuyển chốt.
  - Ngoài ±10%: trạng thái "cần báo lại", sale báo lại khách.
- Phiếu nháp chưa gửi: cập nhật thẳng giá mới.
- Lưu cả giá đã gửi, giá sau đo và % chênh.

### 5.5 Hiệu chỉnh

Mở rộng bảng thời gian máy thực tế và trang hiệu chỉnh đang có:

- Mỗi lần đo lưu: `logoId`, công đoạn, cỡ logo, nhóm kích thước, mức sale đã chọn, giây/cái đã dùng lúc báo, tổng giây, số cái, giây/cái thật, nguồn (đo nhanh, file thiết kế, sản xuất).
- Trang hiệu chỉnh hiện trung vị giây/cái thật và sai số của từng ô trong bảng mức phức tạp. Admin bấm áp dụng thì bảng mới đổi.
- Để sau: khi có từ 30 số đo mỗi công đoạn, tự ước lượng giây/cái từ chu vi và diện tích logo (module đang trích sẵn) bằng hồi quy tuyến tính. Chỉ bật khi sai số ≤ 15%.

## 6. Dữ liệu cần thêm

Đối chiếu schema hiện có, chỉ thêm cột hoặc bảng còn thiếu. Migration chỉ thêm, backup trước.

- **Vật liệu:** dạng (tấm, cuộn); với cuộn: các khổ đang dùng và giá 1 mét của từng khổ; hao hụt %; danh sách công đoạn (cắt, khắc).
- **Đơn giá phút** theo (công đoạn, nhóm kích thước).
- **Bảng mức phức tạp** theo (công đoạn, nhóm kích thước, mức): giây/cái, để trống nghĩa là bắt buộc đo; ảnh mẫu từng mức.
- **Cấu hình:** ngưỡng logo 100 mm, dung sai 10%, hạn đo 30 phút, vùng làm việc máy laser 500 × 500 mm.
- **Báo giá:** `logoId`, mức phức tạp, nhóm kích thước, chi tiết từng công đoạn (giây/cái, nguồn, phí), trạng thái giá (tạm tính, chốt, chờ đo, cần báo lại), giá đã gửi, giá sau đo, % chênh, giá sale tính tay theo cách cũ (để so khi chạy song song).
- **Yêu cầu đo** (bảng mới): dòng báo giá, file logo, kích thước, số lượng, công đoạn, người yêu cầu, người xử lý, hạn, trạng thái.

Giá vật liệu, đơn giá phút, bảng mức phức tạp có lịch sử thay đổi như các thông số đang có. Báo giá đã lưu giữ nguyên số lúc báo, không tự tính lại khi bảng giá đổi.

## 7. Màn hình

- **Tính giá (sale):** thay ô mức độ khắc bằng mức phức tạp (chọn bằng ảnh mẫu, mặc định Vừa). Vật liệu cuộn hiện bảng phương án khổ. Hiện phí từng công đoạn, giây/cái, nguồn thời gian, nhãn Tạm tính, Chốt, Chờ đo, Cần báo lại. Nút Yêu cầu đo. Nút sao chép câu báo giá.
- **Hàng chờ đo (sản xuất, mới):** danh sách yêu cầu, đếm ngược hạn, nhập tổng giây và số cái.
- **Nhập thời gian thực tế (đang có):** thêm các trường ở mục 5.5.
- **Quản trị:** vật liệu cuộn (khổ, giá 1 mét), công đoạn của vật liệu, đơn giá phút, bảng mức phức tạp và ảnh mẫu.
- **Hiệu chỉnh (đang có):** thêm báo cáo theo bảng mức phức tạp.

## 8. Test bắt buộc

Viết test cho hàm tính trước khi sửa giao diện. Test xếp hình đang có giữ nguyên và vẫn phải pass.

Dữ liệu test (giá vật liệu là số giả định):

- Máy laser: bề ngang vùng làm việc 500 mm. Đơn giá làm tròn lên bội số 10. % điều chỉnh theo bậc = 0.
- `CUON`: vật liệu cuộn, khổ 450 giá 100000/m, khổ 670 giá 150000/m, lề 5, khe 5, cho xoay, hao hụt 0, không có công đoạn.
- `CUON-45`: như `CUON`, chỉ có khổ 450.
- `CUON-CAT`: như `CUON`, công đoạn [cắt]. `CUON-KHAC-CAT`: như `CUON`, công đoạn [khắc, cắt].
- `TAM-KHAC-CAT`: vật liệu tấm 600 × 400 mm, giá 50000/tấm, lề 5, khe 5, tấm cuối tính cả tấm, công đoạn [khắc, cắt].
- Đơn giá phút và bảng mức phức tạp như mục 2 và 5.2.

Kích thước logo ghi rộng × cao, mm.

### 8.1 Giá vật liệu cuộn

| Mã | Đầu vào | Kết quả kỳ vọng |
|---|---|---|
| A1 | CUON, 50 × 50, qty 1000 | Khổ 450: per_row 8, rows 125, length 6880, vật liệu 688000. Khổ 670: per_row 12, rows 84, length 4625, vật liệu 693750, có cảnh báo khổ. **Chọn 450.** Định mức 6.875 mm/logo, 145 logo/mét. Đơn giá 690, thành tiền 690000 |
| A2 | CUON, 60 × 60, qty 500 | Khổ 450: per_row 6, rows 84, length 5465, vật liệu 546500. Khổ 670: per_row 10, rows 50, length 3255, vật liệu 488250. **Chọn 670**, có cảnh báo. Đơn giá 980, thành tiền 490000 |
| A3 | CUON, 50 × 50, qty 10 | Khổ 450: rows 2, length 115, vật liệu 11500. Khổ 670: rows 1, length 60, vật liệu 9000. **Chọn 670.** Đơn giá 900, thành tiền 9000 |
| A4 | CUON-45, 40 × 80, qty 200 | Không xoay: per_row 9, rows 23, length 1960, vật liệu 196000. Xoay: per_row 5, rows 40, length 1805, vật liệu 180500. **Chọn xoay.** Đơn giá 910, thành tiền 182000 |
| A5 | CUON có hao hụt 5%, 50 × 50, qty 1000 | Khổ 450: billable 7224, vật liệu 722400. Khổ 670: billable 4856.25, vật liệu 728437.5. **Chọn 450.** Đơn giá 730, thành tiền 730000 |
| A6 | CUON-45 không cho xoay, 500 × 100, qty 100 | Lỗi logo không lọt khổ |

### 8.2 Phí máy và thời gian

| Mã | Đầu vào | Kết quả kỳ vọng |
|---|---|---|
| B1 | CUON-CAT, 50 × 50, qty 1000, mức Vừa | Nhóm logo. Vật liệu 688000 (khổ 450). Cắt 1 giây/cái, nguồn bảng mức, 1000 giây, phí 3166666.67. Tổng dòng 3854666.67, **tạm tính**. Đơn giá 3860, thành tiền 3860000 |
| B2 | Dòng B1 đã gửi khách giá 3860, sau đó đo nhanh | (a) 10 cái hết 8.4 giây: 0.84 giây/cái, phí cắt 2660000, đơn giá mới 3350, chênh -13.21% → **cần báo lại**. (b) 10 cái hết 10.5 giây: 1.05 giây/cái, phí cắt 3325000, đơn giá mới 4020, chênh 4.15% → **giữ 3860, chốt** |
| B3 | CUON-KHAC-CAT, 50 × 50, qty 500, mức Phức tạp | Vật liệu 347000 (khổ 450, rows 63, length 3470). Khắc 2 giây/cái, phí 750000. Cắt 2 giây/cái, phí 3166666.67. Tổng dòng 4263666.67. Đơn giá 8530, thành tiền 4265000 |
| B4 | CUON-CAT, 150 × 120, qty 100 | Hình to, **chờ đo**, không ra đơn giá, tự tạo yêu cầu đo. Vật liệu vẫn tính: khổ 670 xoay, per_row 5, rows 20, length 3105, vật liệu 465750. Sau khi đo 10 cái hết 60 giây: 6 giây/cái, đơn giá phút 95000, phí 950000, tổng 1415750, chốt, đơn giá 14160, thành tiền 1416000 |
| B5 | CUON-CAT, logo L-001 50 × 50, qty 2000; đã có lần đo L-001 cắt 50 × 50 là 0.84 giây/cái | Nguồn lịch sử, **chốt**. Cắt 1680 giây, phí 5320000. Vật liệu 1375500 (khổ 450, rows 250, length 13755). Đơn giá 3350, thành tiền 6700000. Cùng logo nhưng cỡ 60 × 60: không dùng lịch sử, tạm tính mức Vừa, đơn giá 4150, thành tiền 8300000 |
| B6 | Nhóm kích thước | 100 × 100: logo. 101 × 50: hình to. 50 × 101: hình to |
| B7 | CUON-CAT, 50 × 50, qty 1000, mức Rất phức tạp | 4 giây/cái, phí cắt 12666666.67, tổng 13354666.67, tạm tính và tự tạo yêu cầu đo. Đơn giá 13360, thành tiền 13360000 |
| B8 | Như B1, % điều chỉnh bậc từ 1000 cái = -10 | Áp lên cả vật liệu và phí máy: sau điều chỉnh 3469200. Đơn giá 3470, thành tiền 3470000 |
| B9 | TAM-KHAC-CAT, 50 × 50, qty 1000, mức Vừa | 70 logo/tấm (10 × 7), 15 tấm, vật liệu 750000. Phí khắc 750000, phí cắt 3166666.67. Tổng 4666666.67. Đơn giá 4670, thành tiền 4670000 |

Thêm ca biên: số lượng hoặc kích thước bằng 0 hay âm, vật liệu thiếu giá, công đoạn thiếu đơn giá phút, đo với số cái bằng 0. Tất cả báo lỗi rõ ràng, không ra giá 0.

## 9. Triển khai

1. Sửa hàm tính và viết test mục 8.
2. Thêm dữ liệu và sửa màn hình theo mục 6, 7.
3. Thợ đo 20-30 logo cũ để thay số khởi điểm trong bảng mức phức tạp.
4. Chạy song song 2-4 tuần: sale vẫn báo giá cách cũ, đồng thời ghi giá tính tay vào hệ thống để so. Chỉnh bảng mức, hao hụt cho tới khi khớp, rồi mới dùng giá hệ thống chính thức.

## 10. Câu hỏi còn mở

Hệ thống chạy với giá trị mặc định. Xưởng trả lời thì chỉ sửa cấu hình hoặc dữ liệu.

| # | Câu hỏi | Mặc định đang dùng |
|---|---|---|
| 1 | Đơn giá phút (190000, 95000, 45000, 40000) là giá bán đã gồm lãi? | Đúng, % điều chỉnh = 0 |
| 2 | Phần mềm máy có hiện thời gian dự kiến khi nạp file? | Có. Nếu không thì thợ bấm giờ khi chạy thử |
| 3 | Có sẵn 20-30 file logo cũ để dựng bảng mức phức tạp? | Cần có trước khi chạy chính thức |
| 4 | Chênh bao nhiêu % thì giữ giá đã báo? | 10% |
| 5 | Giá decal tính theo mét dài hay m²? | Mét dài (m² thì quy đổi) |
| 6 | % hao hụt của từng vật liệu? | 0, phải điền |
| 7 | Lề, khe có khác nhau theo vật liệu? | 5 mm, 5 mm |
| 8 | Có giảm giá theo số lượng, có giá tối thiểu mỗi đơn? | Không |
| 9 | Vùng làm việc thật của máy laser, khổ 670 đang chạy thế nào? | 500 mm, chỉ cảnh báo |
| 10 | Vật liệu nào cho xoay; vật liệu nào chỉ cắt, vật liệu nào khắc + cắt? | Theo dữ liệu từng vật liệu |

## 11. Lời nhắc cho Claude Code

> Đọc `docs/thiet-ke-module-dinh-muc-bao-gia.md`. Module báo giá trong dự án đã được dựng theo một tài liệu trước, còn nhiều giả định; tài liệu này là nghiệp vụ thật của xưởng và được ưu tiên khi mâu thuẫn. Trước khi code: (1) đọc module báo giá hiện có (`lib/nesting/`, `lib/pricing/`, schema, các trang quản trị và trang tính giá); (2) đối chiếu với mục 3, liệt kê cụ thể giữ gì, sửa gì, thêm gì, và chỗ nào code hiện tại khác mô tả trong tài liệu; (3) đề xuất kế hoạch theo từng bước nhỏ, mỗi bước chạy thử được. Chờ tôi duyệt rồi mới code. Làm hàm tính và test mục 8 trước. Không dựng module song song; migration chỉ thêm và backup trước. Thấy công thức vô lý hoặc test mâu thuẫn thì dừng lại hỏi tôi.
