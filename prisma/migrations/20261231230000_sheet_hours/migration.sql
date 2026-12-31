-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "roundSalary" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "PayAdjustment" ADD COLUMN     "advance" DECIMAL(12,2),
ADD COLUMN     "lessHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
ADD COLUMN     "otHours" DECIMAL(6,2),
ADD COLUMN     "sundayNote" TEXT,
ADD COLUMN     "workingDays" DECIMAL(5,1);

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "lessHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
ADD COLUMN     "sheetDays" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sundayNote" TEXT;

-- AlterTable
ALTER TABLE "Staff" ADD COLUMN     "dutyHours" DECIMAL(4,1);
