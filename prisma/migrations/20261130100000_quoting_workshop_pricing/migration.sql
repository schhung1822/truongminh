-- Báo giá theo nghiệp vụ thật của xưởng (D135, thiet-ke-module-dinh-muc-bao-gia.md).
-- Giá = giá vật liệu + phí thời gian máy (giây/cái x số lượng / 60 x đơn giá 1 phút).
-- Migration CHỈ THÊM cột và bảng, trừ một chỗ: quote_lines.unitPrice và totalPrice được phép trống (báo giá "chờ đo" chưa có
-- đơn giá). Lệnh đó không đổi kiểu, không mất dữ liệu. Sao lưu CSDL trước khi chạy.

-- AlterTable
ALTER TABLE `machine_time_logs` ADD COLUMN `complexity` VARCHAR(20) NULL,
    ADD COLUMN `logoHeightMm` DOUBLE NULL,
    ADD COLUMN `logoId` VARCHAR(191) NULL,
    ADD COLUMN `logoWidthMm` DOUBLE NULL,
    ADD COLUMN `measureRequestId` VARCHAR(191) NULL,
    ADD COLUMN `pieces` INTEGER NULL,
    ADD COLUMN `process` VARCHAR(20) NULL,
    ADD COLUMN `quotedSecPerPiece` DOUBLE NULL,
    ADD COLUMN `secPerPiece` DOUBLE NULL,
    ADD COLUMN `sizeClass` VARCHAR(20) NULL,
    ADD COLUMN `source` VARCHAR(20) NULL,
    ADD COLUMN `totalSeconds` DOUBLE NULL;

-- AlterTable
ALTER TABLE `materials` ADD COLUMN `processes` VARCHAR(40) NULL,
    ADD COLUMN `stockForm` VARCHAR(10) NOT NULL DEFAULT 'SHEET',
    ADD COLUMN `wastePct` DOUBLE NULL;

-- AlterTable
ALTER TABLE `quote_lines` ADD COLUMN `adjustPct` DOUBLE NULL,
    ADD COLUMN `diffPct` DOUBLE NULL,
    ADD COLUMN `machineFee` DECIMAL(16, 2) NULL,
    ADD COLUMN `manualUnitPrice` INTEGER NULL,
    ADD COLUMN `materialAmount` DECIMAL(16, 2) NULL,
    ADD COLUMN `materialExact` VARCHAR(80) NULL,
    ADD COLUMN `measuredUnitPrice` INTEGER NULL,
    ADD COLUMN `priceStatus` VARCHAR(20) NULL,
    ADD COLUMN `processFees` JSON NULL,
    ADD COLUMN `rollOption` JSON NULL,
    ADD COLUMN `rollOptions` JSON NULL,
    ADD COLUMN `sentUnitPrice` INTEGER NULL,
    MODIFY `unitPrice` INTEGER NULL,
    MODIFY `totalPrice` INTEGER NULL;

-- AlterTable
ALTER TABLE `quote_settings` ADD COLUMN `adjustTiers` JSON NULL,
    ADD COLUMN `defaultEdgeMarginMm` DOUBLE NULL,
    ADD COLUMN `machineWorkHeightMm` DOUBLE NULL,
    ADD COLUMN `machineWorkWidthMm` DOUBLE NULL,
    ADD COLUMN `measureDeadlineMinutes` INTEGER NULL,
    ADD COLUMN `priceTolerancePct` DOUBLE NULL,
    ADD COLUMN `sizeClassMaxMm` DOUBLE NULL,
    ADD COLUMN `workDays` JSON NULL,
    ADD COLUMN `workEndMinute` INTEGER NULL,
    ADD COLUMN `workStartMinute` INTEGER NULL;

-- AlterTable
ALTER TABLE `quotes` ADD COLUMN `complexity` VARCHAR(20) NULL,
    ADD COLUMN `priceStatus` VARCHAR(20) NULL,
    ADD COLUMN `processDetail` JSON NULL,
    ADD COLUMN `roundTo` INTEGER NULL,
    ADD COLUMN `sizeClass` VARCHAR(20) NULL,
    ADD COLUMN `stockForm` VARCHAR(10) NOT NULL DEFAULT 'SHEET',
    ADD COLUMN `tolerancePct` DOUBLE NULL;

-- CreateTable
CREATE TABLE `material_roll_widths` (
    `id` VARCHAR(191) NOT NULL,
    `materialId` VARCHAR(191) NOT NULL,
    `widthMm` DOUBLE NOT NULL,
    `pricePerMeter` DECIMAL(14, 2) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `material_roll_widths_materialId_widthMm_key`(`materialId`, `widthMm`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quote_minute_rates` (
    `id` VARCHAR(191) NOT NULL,
    `process` VARCHAR(20) NOT NULL,
    `sizeClass` VARCHAR(20) NOT NULL,
    `pricePerMinute` DECIMAL(14, 2) NULL,
    `updatedById` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `quote_minute_rates_process_sizeClass_key`(`process`, `sizeClass`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quote_complexity_times` (
    `id` VARCHAR(191) NOT NULL,
    `process` VARCHAR(20) NOT NULL,
    `sizeClass` VARCHAR(20) NOT NULL,
    `level` VARCHAR(20) NOT NULL,
    `secondsPerPiece` DOUBLE NULL,
    `updatedById` VARCHAR(191) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `quote_complexity_times_process_sizeClass_level_key`(`process`, `sizeClass`, `level`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quote_complexity_samples` (
    `id` VARCHAR(191) NOT NULL,
    `level` VARCHAR(20) NOT NULL,
    `imagePath` VARCHAR(500) NOT NULL,
    `caption` VARCHAR(200) NULL,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdById` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `quote_complexity_samples_level_sortOrder_idx`(`level`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `quote_measure_requests` (
    `id` VARCHAR(191) NOT NULL,
    `quoteId` VARCHAR(191) NOT NULL,
    `logoId` VARCHAR(191) NOT NULL,
    `logoWidthMm` DOUBLE NOT NULL,
    `logoHeightMm` DOUBLE NOT NULL,
    `quantity` INTEGER NOT NULL,
    `processes` VARCHAR(40) NOT NULL,
    `reason` VARCHAR(300) NULL,
    `auto` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('OPEN', 'DONE', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    `requestedById` VARCHAR(191) NOT NULL,
    `handledById` VARCHAR(191) NULL,
    `dueAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `doneAt` DATETIME(3) NULL,
    `note` TEXT NULL,

    INDEX `quote_measure_requests_status_dueAt_idx`(`status`, `dueAt`),
    INDEX `quote_measure_requests_quoteId_idx`(`quoteId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `machine_time_logs_logoId_process_idx` ON `machine_time_logs`(`logoId`, `process`);

-- AddForeignKey
ALTER TABLE `material_roll_widths` ADD CONSTRAINT `material_roll_widths_materialId_fkey` FOREIGN KEY (`materialId`) REFERENCES `materials`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `quote_measure_requests` ADD CONSTRAINT `quote_measure_requests_quoteId_fkey` FOREIGN KEY (`quoteId`) REFERENCES `quotes`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;


-- Số khởi điểm của xưởng (mục 2 và 5.2 của tài liệu). Admin sửa ở Quản trị > Báo giá > Đơn giá và mức phức tạp.
-- Đơn giá 1 phút máy (giá bán, đồng/phút).
INSERT INTO `quote_minute_rates` (`id`, `process`, `sizeClass`, `pricePerMinute`, `updatedAt`) VALUES
    ('qmr_cut_logo', 'CUT', 'LOGO', 190000, CURRENT_TIMESTAMP(3)),
    ('qmr_cut_hinh_to', 'CUT', 'HINH_TO', 95000, CURRENT_TIMESTAMP(3)),
    ('qmr_engrave_logo', 'ENGRAVE', 'LOGO', 45000, CURRENT_TIMESTAMP(3)),
    ('qmr_engrave_hinh_to', 'ENGRAVE', 'HINH_TO', 40000, CURRENT_TIMESTAMP(3));

-- Bảng mức phức tạp (giây/cái), giống nhau cho cắt và khắc. Chỉ mức Vừa là số của xưởng (HS 60 = 1 giây/cái); ba mức còn lại
-- là số tạm, phải thay bằng số đo thật. Nhóm Hình to để trống: luôn phải đo.
INSERT INTO `quote_complexity_times` (`id`, `process`, `sizeClass`, `level`, `secondsPerPiece`, `updatedAt`) VALUES
    ('qct_cut_logo_don_gian', 'CUT', 'LOGO', 'DON_GIAN', 0.5, CURRENT_TIMESTAMP(3)),
    ('qct_cut_logo_vua', 'CUT', 'LOGO', 'VUA', 1, CURRENT_TIMESTAMP(3)),
    ('qct_cut_logo_phuc_tap', 'CUT', 'LOGO', 'PHUC_TAP', 2, CURRENT_TIMESTAMP(3)),
    ('qct_cut_logo_rat_phuc_tap', 'CUT', 'LOGO', 'RAT_PHUC_TAP', 4, CURRENT_TIMESTAMP(3)),
    ('qct_cut_hinh_to_don_gian', 'CUT', 'HINH_TO', 'DON_GIAN', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_cut_hinh_to_vua', 'CUT', 'HINH_TO', 'VUA', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_cut_hinh_to_phuc_tap', 'CUT', 'HINH_TO', 'PHUC_TAP', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_cut_hinh_to_rat_phuc_tap', 'CUT', 'HINH_TO', 'RAT_PHUC_TAP', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_logo_don_gian', 'ENGRAVE', 'LOGO', 'DON_GIAN', 0.5, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_logo_vua', 'ENGRAVE', 'LOGO', 'VUA', 1, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_logo_phuc_tap', 'ENGRAVE', 'LOGO', 'PHUC_TAP', 2, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_logo_rat_phuc_tap', 'ENGRAVE', 'LOGO', 'RAT_PHUC_TAP', 4, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_hinh_to_don_gian', 'ENGRAVE', 'HINH_TO', 'DON_GIAN', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_hinh_to_vua', 'ENGRAVE', 'HINH_TO', 'VUA', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_hinh_to_phuc_tap', 'ENGRAVE', 'HINH_TO', 'PHUC_TAP', NULL, CURRENT_TIMESTAMP(3)),
    ('qct_engrave_hinh_to_rat_phuc_tap', 'ENGRAVE', 'HINH_TO', 'RAT_PHUC_TAP', NULL, CURRENT_TIMESTAMP(3));
