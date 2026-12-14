-- D170: số biến thể khi vẽ ảnh mẫu catalog của chất liệu. 1 = một ô như trước; 2-4 = vẽ nhiều ô (14a, 14b...), mỗi ô một vị trí cắt.
-- AlterTable
ALTER TABLE `materials` ADD COLUMN `variantCount` INTEGER NOT NULL DEFAULT 1;
