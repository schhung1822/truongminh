-- D171: mỗi nhóm của tài khoản Zalo cá nhân được bật trợ lý có một "thư mục khách" (một khách hàng mang tên nhóm), kèm bài học của nhóm.
-- AlterTable
ALTER TABLE `zalo_contacts` ADD COLUMN `customerId` VARCHAR(191) NULL,
    ADD COLUMN `learnedInsight` TEXT NULL,
    ADD COLUMN `learnedAt` DATETIME(3) NULL,
    ADD COLUMN `learnedMsgs` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `nameCheckedAt` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `zalo_contacts_customerId_idx` ON `zalo_contacts`(`customerId`);

-- AddForeignKey
ALTER TABLE `zalo_contacts` ADD CONSTRAINT `zalo_contacts_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `customers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
