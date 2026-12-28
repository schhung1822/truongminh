-- AlterTable
ALTER TABLE `zalo_contacts` ADD COLUMN `memoryOn` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `memoryRanAt` DATETIME(3) NULL,
    ADD COLUMN `memoryReadAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `zalo_memories` (
    `id` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NOT NULL,
    `kind` VARCHAR(10) NOT NULL,
    `person` VARCHAR(60) NULL,
    `text` VARCHAR(500) NOT NULL,
    `source` VARCHAR(10) NOT NULL,
    `status` VARCHAR(10) NOT NULL DEFAULT 'ACTIVE',
    `byName` VARCHAR(150) NULL,
    `saidAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `zalo_memories_contactId_status_saidAt_idx`(`contactId`, `status`, `saidAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `zalo_memory_days` (
    `id` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NOT NULL,
    `day` VARCHAR(10) NOT NULL,
    `text` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `zalo_memory_days_contactId_day_key`(`contactId`, `day`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `zalo_memories` ADD CONSTRAINT `zalo_memories_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `zalo_contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `zalo_memory_days` ADD CONSTRAINT `zalo_memory_days_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `zalo_contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
