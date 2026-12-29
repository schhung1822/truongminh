-- Bài kiến thức đầu tiên của danh mục "Lưu ý kỹ thuật khi tư vấn mẫu" (D229): decal chân đen khắc mảng lớn dễ ám muội.
-- Chỉ thêm khi chưa có bài trùng tiêu đề, nên máy nào đã nạp bằng "npm run db:seed-knowledge" thì không bị thêm trùng.
-- Admin sửa, tắt hay xóa bài này ở Kiến thức xưởng như mọi bài khác; migration chỉ chạy một lần nên không ghi đè.
INSERT INTO `knowledge_articles` (`id`, `title`, `category`, `body`, `visibility`, `tags`, `status`, `priority`, `alwaysInclude`, `updatedAt`)
SELECT 'kb_decal_chan_den_am_muoi', 'Decal chân đen: khắc mảng lớn dễ ám muội, làm bẩn sản phẩm sáng màu', 'luu-y-ky-thuat',
    'Áp dụng cho decal chân đen (mặt sau, tức lớp chân, màu đen) khi làm bằng khắc laser.
- Khắc quá nhiều, khắc nét to hay khắc mảng lớn trên decal chân đen thì sinh muội đen (ám muội). Khi đưa lên sản phẩm sáng màu, muội làm bẩn sản phẩm.
- Chỉ khắc nét mỏng, chi tiết nhỏ thì ổn.
- Logo phải khắc nét lớn, mảng to trên decal chân đen: báo trước rủi ro ám muội, nhất là khi sản phẩm sáng màu, và nêu hai phương án thay thế dưới đây.
Phương án 1: cắt decal rồi ép lên đề can nền đen thay cho việc khắc mảng lớn. Giải quyết được ám muội, nhưng logo thành phẩm dày hơn và chi phí sản xuất cao hơn.
Phương án 2: phun hoặc in UV lên mặt phẳng decal. Chi phí sản xuất cũng tăng, và phần in là một lớp nổi trên mặt decal, không chìm xuống như nét khắc.',
    'PUBLIC', '["chân đen", "mặt sau đen", "ám muội", "muội đen", "bẩn áo", "áo sáng màu", "sản phẩm sáng màu", "khắc mảng lớn", "khắc nét to", "đề can nền đen", "in UV", "phun UV", "decal", "khắc laser"]', 'ACTIVE', 70, false, CURRENT_TIMESTAMP(3)
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `knowledge_articles` WHERE `title` = 'Decal chân đen: khắc mảng lớn dễ ám muội, làm bẩn sản phẩm sáng màu');

-- Vai AI được đọc bài: trợ lý cho sale và AI soạn nháp trả lời khách (bài ở mức Công khai).
INSERT IGNORE INTO `knowledge_article_roles` (`articleId`, `role`)
SELECT `id`, 'SALE_ASSISTANT' FROM `knowledge_articles` WHERE `id` = 'kb_decal_chan_den_am_muoi';
INSERT IGNORE INTO `knowledge_article_roles` (`articleId`, `role`)
SELECT `id`, 'DRAFT_REPLY' FROM `knowledge_articles` WHERE `id` = 'kb_decal_chan_den_am_muoi';
