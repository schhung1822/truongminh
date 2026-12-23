-- AlterTable
ALTER TABLE `zalo_bot_tasks` ADD COLUMN `askerUid` VARCHAR(100) NULL,
    ADD COLUMN `askerName` VARCHAR(150) NULL,
    ADD COLUMN `askerGuest` BOOLEAN NOT NULL DEFAULT false;
