-- AlterTable
ALTER TABLE `zalo_contacts` ADD COLUMN `chatOn` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `zalo_chat_turns` (
    `id` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NOT NULL,
    `model` VARCHAR(100) NOT NULL,
    `steps` INTEGER NOT NULL,
    `tools` VARCHAR(300) NOT NULL,
    `inputTokens` INTEGER NOT NULL,
    `cachedTokens` INTEGER NOT NULL,
    `outputTokens` INTEGER NOT NULL,
    `costUsd` DOUBLE NULL,
    `ms` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `zalo_chat_turns_contactId_createdAt_idx`(`contactId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `zalo_chat_turns` ADD CONSTRAINT `zalo_chat_turns_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `zalo_contacts`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
