-- D165: trợ lý Zalo chạy được trên tài khoản Zalo cá nhân. Chỉ thêm một cột, trống = tắt.
-- AlterTable
ALTER TABLE `zalo_accounts` ADD COLUMN `agentRole` VARCHAR(20) NULL;
