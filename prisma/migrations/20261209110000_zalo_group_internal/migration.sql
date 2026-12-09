-- AlterTable
ALTER TABLE `zalo_bot_tasks` ADD COLUMN `notifyChatId` VARCHAR(100) NULL;

-- AlterTable
ALTER TABLE `zalo_groups` ADD COLUMN `isInternal` BOOLEAN NOT NULL DEFAULT false;
