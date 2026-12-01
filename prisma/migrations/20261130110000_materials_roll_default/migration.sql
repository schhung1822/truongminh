-- Vật liệu của xưởng là dạng CUỘN, không phải tấm (bổ sung D135): khổ tính bằng cm (45, 67...), giá tính theo 1 mét dài.
-- Cột stockForm vừa được thêm ở migration trước với mặc định 'SHEET'; nay đổi mặc định sang 'ROLL' và chuyển các vật liệu
-- CHƯA TỪNG nhập thông số tấm sang dạng cuộn. Vật liệu đã có kích thước tấm hoặc giá tấm thì giữ nguyên dạng tấm.
-- Không đụng tới dữ liệu nào có trước module báo giá mới.

-- AlterTable
ALTER TABLE `materials` MODIFY `stockForm` VARCHAR(10) NOT NULL DEFAULT 'ROLL';

UPDATE `materials`
SET `stockForm` = 'ROLL'
WHERE `stockForm` = 'SHEET'
  AND `stockWidthMm` IS NULL
  AND `stockHeightMm` IS NULL
  AND `stockPrice` IS NULL;

-- Các khổ cuộn phổ biến (mm) để điền sẵn khi nhập giá 1 mét; trống = dùng mặc định trong mã (450 và 670, tức 45 cm và 67 cm).
-- AlterTable
ALTER TABLE `quote_settings` ADD COLUMN `commonRollWidthsMm` JSON NULL;
