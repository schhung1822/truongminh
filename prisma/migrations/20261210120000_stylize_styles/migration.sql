-- D162: gu cách điệu học từ ảnh mẫu Pinterest. Chỉ thêm một bảng mới.
-- CreateTable
CREATE TABLE `stylize_styles` (
    `id` VARCHAR(191) NOT NULL,
    `pinId` VARCHAR(191) NULL,
    `imageUrl` VARCHAR(500) NOT NULL,
    `boardName` VARCHAR(200) NULL,
    `usable` BOOLEAN NOT NULL DEFAULT true,
    `name` VARCHAR(100) NOT NULL,
    `description` TEXT NOT NULL,
    `recipe` TEXT NOT NULL,
    `forCut` BOOLEAN NOT NULL DEFAULT true,
    `fine` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `stylize_styles_pinId_key`(`pinId`),
    INDEX `stylize_styles_usable_isActive_idx`(`usable`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `stylize_styles` ADD CONSTRAINT `stylize_styles_pinId_fkey` FOREIGN KEY (`pinId`) REFERENCES `pinterest_pins`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
