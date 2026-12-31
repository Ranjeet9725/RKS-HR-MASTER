-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "tallyConnectorHash" TEXT,
ADD COLUMN     "tallyConnectorInfo" JSONB,
ADD COLUMN     "tallyConnectorSeenAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "Company_tallyConnectorHash_key" ON "Company"("tallyConnectorHash");
