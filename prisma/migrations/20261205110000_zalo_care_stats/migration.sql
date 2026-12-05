-- AlterTable
ALTER TABLE `zalo_messages` ADD COLUMN `senderId` VARCHAR(100) NULL,
    ADD COLUMN `senderName` VARCHAR(150) NULL;

-- AlterTable
ALTER TABLE `zalo_posts` ADD COLUMN `topic` VARCHAR(20) NULL;
