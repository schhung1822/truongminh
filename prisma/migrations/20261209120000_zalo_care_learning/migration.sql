-- AlterTable
ALTER TABLE `zalo_groups` ADD COLUMN `fixedTimes` VARCHAR(60) NULL,
    ADD COLUMN `learnedAt` DATETIME(3) NULL,
    ADD COLUMN `learnedInsight` TEXT NULL,
    ADD COLUMN `learnedPosts` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `scheduleMode` VARCHAR(10) NOT NULL DEFAULT 'AUTO';

-- AlterTable
ALTER TABLE `zalo_posts` ADD COLUMN `firstReplyMin` INTEGER NULL,
    ADD COLUMN `measuredAt` DATETIME(3) NULL,
    ADD COLUMN `repliers` INTEGER NULL,
    ADD COLUMN `replies` INTEGER NULL;
