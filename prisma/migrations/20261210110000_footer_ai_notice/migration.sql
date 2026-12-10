-- D156: chân ảnh là dải đen có logo của xưởng và dòng cảnh báo hình do AI tạo.
-- Xưởng còn để dòng ghi chú mặc định cũ "Hình minh họa" thì đổi sang câu cảnh báo mới; câu xưởng tự sửa thì giữ nguyên.
-- Không đổi cấu trúc bảng. Sửa lại ở Quản trị > Cấu hình > Dòng cảnh báo ở chân ảnh.
UPDATE `settings`
SET `value` = '"Hình do AI tạo, chỉ mang tính chất minh họa"', `updatedAt` = NOW(3)
WHERE `key` = 'footerDisclaimer' AND JSON_UNQUOTE(JSON_EXTRACT(`value`, '$')) = 'Hình minh họa';
