-- Mẫu mới gửi nhóm (D230): thư mục khách chưa có logo thì gửi nguyên ảnh pin, không vẽ lại.
ALTER TABLE `pinterest_group_deliveries` ADD COLUMN `rawPin` BOOLEAN NOT NULL DEFAULT false;
