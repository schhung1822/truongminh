-- Bài của kịch bản chăm sóc nhóm lấy ảnh từ kho mẫu Pinterest đã đồng bộ (D139). Chỉ thêm một cột được phép trống:
-- bài đang có giữ nguyên ảnh của nó. Pin bị xóa (ngắt kết nối Pinterest) thì bài chỉ mất ảnh đính kèm, không mất bài.
-- AlterTable
ALTER TABLE `zalo_posts` ADD COLUMN `pinId` VARCHAR(191) NULL;

-- CreateIndex
CREATE INDEX `zalo_posts_pinId_idx` ON `zalo_posts`(`pinId`);

-- AddForeignKey
ALTER TABLE `zalo_posts` ADD CONSTRAINT `zalo_posts_pinId_fkey` FOREIGN KEY (`pinId`) REFERENCES `pinterest_pins`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
