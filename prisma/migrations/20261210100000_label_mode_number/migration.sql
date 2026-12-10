-- D155: ảnh catalog chỉ đánh số trên từng ô (số chạy liên tục qua mọi ảnh của phiên), bỏ bảng chú giải mã và tên dưới ảnh.
-- Xưởng đang dùng kiểu "Đánh số + chú giải" thì chuyển sang kiểu mới "Chỉ đánh số"; các kiểu thẻ nhãn khác giữ nguyên.
-- Không đổi cấu trúc bảng. Muốn dùng lại chú giải: Quản trị > Cấu hình > Cách ghi nhãn chất liệu trên ảnh.
UPDATE `settings`
SET `value` = '"number"', `updatedAt` = NOW(3)
WHERE `key` = 'labelMode' AND JSON_UNQUOTE(JSON_EXTRACT(`value`, '$')) = 'legend';
