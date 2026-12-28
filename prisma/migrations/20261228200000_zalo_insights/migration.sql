-- AlterTable
ALTER TABLE `zalo_contacts` ADD COLUMN `insightAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `zalo_insights` (
    `id` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NOT NULL,
    `aspect` VARCHAR(10) NOT NULL,
    `text` VARCHAR(500) NOT NULL,
    `source` VARCHAR(10) NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    `basis` JSON NOT NULL,
    `byName` VARCHAR(150) NULL,
    `saidAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `zalo_insights_contactId_status_idx`(`contactId`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `zalo_insights` ADD CONSTRAINT `zalo_insights_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `zalo_contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
