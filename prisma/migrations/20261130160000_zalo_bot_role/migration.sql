-- Vai trò của từng bot Zalo (D138). Bot đang có giữ vai trò Đầy đủ nên không đổi hành vi.
-- AlterTable
ALTER TABLE `zalo_bots` ADD COLUMN `role` VARCHAR(20) NOT NULL DEFAULT 'FULL';
