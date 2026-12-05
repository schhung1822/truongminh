-- AlterTable
ALTER TABLE `pinterest_accounts` ADD COLUMN `autoSync` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `pinterest_boards` ADD COLUMN `isHidden` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `useForCare` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `useForDesign` BOOLEAN NOT NULL DEFAULT true;
