-- D166: trợ lý trên tài khoản Zalo cá nhân chỉ làm việc trong các nhóm được bật. Thêm một cột, trống = tắt.
-- AlterTable
ALTER TABLE `zalo_contacts` ADD COLUMN `agentMode` VARCHAR(20) NULL;
