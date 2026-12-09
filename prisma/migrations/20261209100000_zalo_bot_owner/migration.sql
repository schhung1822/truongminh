-- AlterTable
ALTER TABLE `zalo_bots` ADD COLUMN `lockedAt` DATETIME(3) NULL,
    ADD COLUMN `lockedNote` VARCHAR(200) NULL,
    ADD COLUMN `ownerId` VARCHAR(191) NULL,
    ADD COLUMN `tagName` VARCHAR(100) NULL;

-- CreateIndex
CREATE INDEX `zalo_bots_ownerId_idx` ON `zalo_bots`(`ownerId`);

-- AddForeignKey
ALTER TABLE `zalo_bots` ADD CONSTRAINT `zalo_bots_ownerId_fkey` FOREIGN KEY (`ownerId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
