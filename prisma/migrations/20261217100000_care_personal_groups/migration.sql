-- AlterTable
ALTER TABLE `zalo_groups` ADD COLUMN `contactId` VARCHAR(191) NULL,
    ADD COLUMN `logoPosts` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `postsPerWeek` INTEGER NULL,
    ADD COLUMN `requireApproval` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `zalo_posts` ADD COLUMN `approvedAt` DATETIME(3) NULL,
    ADD COLUMN `approvedByUserId` VARCHAR(191) NULL,
    ADD COLUMN `sessionId` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `zalo_groups_contactId_key` ON `zalo_groups`(`contactId`);

-- CreateIndex
CREATE INDEX `zalo_posts_sessionId_idx` ON `zalo_posts`(`sessionId`);

-- AddForeignKey
ALTER TABLE `zalo_groups` ADD CONSTRAINT `zalo_groups_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `zalo_contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
