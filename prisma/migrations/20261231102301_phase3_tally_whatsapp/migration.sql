-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "tallyCompanyName" TEXT,
ADD COLUMN     "tallyLiveEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tallyUrl" TEXT,
ADD COLUMN     "waAdminNumbers" TEXT,
ADD COLUMN     "waEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waLang" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "waLive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "waTemplate" TEXT;

-- CreateTable
CREATE TABLE "TallyLedgerMap" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "ledgerName" TEXT NOT NULL,

    CONSTRAINT "TallyLedgerMap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TallyVoucher" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "voucherType" TEXT NOT NULL,
    "voucherNumber" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "narration" TEXT NOT NULL,
    "xml" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "response" TEXT,
    "postedAt" TIMESTAMP(3),
    "postedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TallyVoucher_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "toName" TEXT,
    "event" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "response" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TallyLedgerMap_companyId_key_key" ON "TallyLedgerMap"("companyId", "key");

-- CreateIndex
CREATE INDEX "TallyVoucher_companyId_status_idx" ON "TallyVoucher"("companyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TallyVoucher_companyId_kind_sourceType_sourceId_key" ON "TallyVoucher"("companyId", "kind", "sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_companyId_createdAt_idx" ON "WhatsAppMessage"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "TallyLedgerMap" ADD CONSTRAINT "TallyLedgerMap_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TallyVoucher" ADD CONSTRAINT "TallyVoucher_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
