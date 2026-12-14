-- AlterTable
ALTER TABLE `zalo_contacts` ADD COLUMN `sampleFeed` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `zalo_bot_tasks` ADD COLUMN `feedId` VARCHAR(191) NULL;

-- AlterTable
ALTER TABLE `pinterest_boards` ADD COLUMN `groupFeed` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `pinterest_group_deliveries` (
    `id` VARCHAR(191) NOT NULL,
    `pinId` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    `error` TEXT NULL,
    `logos` INTEGER NOT NULL DEFAULT 0,
    `introSentAt` DATETIME(3) NULL,
    `queuedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `startedAt` DATETIME(3) NULL,
    `finishedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `pinterest_group_deliveries_status_queuedAt_idx`(`status`, `queuedAt`),
    INDEX `pinterest_group_deliveries_contactId_idx`(`contactId`),
    UNIQUE INDEX `pinterest_group_deliveries_pinId_contactId_key`(`pinId`, `contactId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `zalo_bot_tasks_feedId_idx` ON `zalo_bot_tasks`(`feedId`);

-- AddForeignKey
ALTER TABLE `zalo_bot_tasks` ADD CONSTRAINT `zalo_bot_tasks_feedId_fkey` FOREIGN KEY (`feedId`) REFERENCES `pinterest_group_deliveries`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pinterest_group_deliveries` ADD CONSTRAINT `pinterest_group_deliveries_pinId_fkey` FOREIGN KEY (`pinId`) REFERENCES `pinterest_pins`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `pinterest_group_deliveries` ADD CONSTRAINT `pinterest_group_deliveries_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `zalo_contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

