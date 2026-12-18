-- CreateTable
CREATE TABLE `customer_favorites` (
    `id` VARCHAR(191) NOT NULL,
    `customerId` VARCHAR(191) NOT NULL,
    `kind` ENUM('STYLIZE', 'MATERIAL', 'DESIGN') NOT NULL,
    `itemKey` VARCHAR(120) NOT NULL,
    `imageId` VARCHAR(191) NULL,
    `panel` INTEGER NULL,
    `number` INTEGER NULL,
    `materialId` VARCHAR(191) NULL,
    `logoId` VARCHAR(191) NULL,
    `title` VARCHAR(200) NOT NULL,
    `detail` TEXT NULL,
    `recipe` TEXT NULL,
    `thumbPath` VARCHAR(500) NULL,
    `source` VARCHAR(10) NOT NULL DEFAULT 'WEB',
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `customer_favorites_customerId_kind_createdAt_idx`(`customerId`, `kind`, `createdAt`),
    INDEX `customer_favorites_imageId_idx`(`imageId`),
    INDEX `customer_favorites_materialId_idx`(`materialId`),
    INDEX `customer_favorites_logoId_idx`(`logoId`),
    UNIQUE INDEX `customer_favorites_customerId_itemKey_key`(`customerId`, `itemKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `customer_favorites` ADD CONSTRAINT `customer_favorites_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_favorites` ADD CONSTRAINT `customer_favorites_imageId_fkey` FOREIGN KEY (`imageId`) REFERENCES `generated_images`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_favorites` ADD CONSTRAINT `customer_favorites_materialId_fkey` FOREIGN KEY (`materialId`) REFERENCES `materials`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_favorites` ADD CONSTRAINT `customer_favorites_logoId_fkey` FOREIGN KEY (`logoId`) REFERENCES `logos`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `customer_favorites` ADD CONSTRAINT `customer_favorites_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
