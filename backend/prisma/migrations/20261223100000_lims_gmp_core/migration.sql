-- LIMS GMP core: result history, raw-data files, batch release, retained samples, A.R. number + receipt, alert limits, method control. Additive.
-- AlterTable
ALTER TABLE "OosInvestigation" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'OOS',
ADD COLUMN     "phase1Checklist" JSONB;

-- AlterTable
ALTER TABLE "Result" ADD COLUMN     "alertMax" DOUBLE PRECISION,
ADD COLUMN     "alertMin" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Sample" ADD COLUMN     "arNumber" TEXT,
ADD COLUMN     "containersSampled" INTEGER,
ADD COLUMN     "containersTotal" INTEGER,
ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "receiptAt" TIMESTAMP(3),
ADD COLUMN     "receiptById" TEXT,
ADD COLUMN     "receiptChecklist" JSONB,
ADD COLUMN     "receiptRemarks" TEXT,
ADD COLUMN     "receiptStatus" TEXT,
ADD COLUMN     "receiptTempC" DOUBLE PRECISION,
ADD COLUMN     "samplingPlan" TEXT;

-- AlterTable
ALTER TABLE "SpecLine" ADD COLUMN     "alertMax" DOUBLE PRECISION,
ADD COLUMN     "alertMin" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "SpecVersion" ADD COLUMN     "pharmacopoeiaEdition" TEXT;

-- AlterTable
ALTER TABLE "TestMethod" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "approvedById" TEXT,
ADD COLUMN     "pharmacopoeiaRef" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'APPROVED',
ADD COLUMN     "validUntil" TIMESTAMP(3),
ADD COLUMN     "validatedOn" TIMESTAMP(3),
ADD COLUMN     "validationStatus" TEXT,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "ResultRevision" (
    "id" TEXT NOT NULL,
    "resultId" TEXT NOT NULL,
    "numericValue" DOUBLE PRECISION,
    "textValue" TEXT,
    "evaluation" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" TEXT,
    "changedByName" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResultRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LimsFile" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'RAW_DATA',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "withdrawnReason" TEXT,
    "withdrawnById" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "uploadedById" TEXT,
    "uploadedByName" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LimsFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchRelease" (
    "id" TEXT NOT NULL,
    "certNo" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_QC',
    "market" TEXT,
    "qtyReleased" DOUBLE PRECISION,
    "unit" TEXT,
    "coaId" TEXT,
    "remarks" TEXT,
    "qcDecisionById" TEXT,
    "qcDecisionAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "rejectedById" TEXT,
    "rejectedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BatchRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetainedSample" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "sampleId" TEXT,
    "qty" DOUBLE PRECISION NOT NULL,
    "qtyRemaining" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "storageLocationId" TEXT,
    "position" TEXT,
    "retainUntil" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RETAINED',
    "holdReason" TEXT,
    "destroyedById" TEXT,
    "destroyWitnessId" TEXT,
    "destroyedAt" TIMESTAMP(3),
    "destroyMethod" TEXT,
    "remarks" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RetainedSample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RetainedWithdrawal" (
    "id" TEXT NOT NULL,
    "retainedSampleId" TEXT NOT NULL,
    "qty" DOUBLE PRECISION NOT NULL,
    "purpose" TEXT NOT NULL,
    "reference" TEXT,
    "byId" TEXT,
    "byName" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetainedWithdrawal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResultRevision_resultId_idx" ON "ResultRevision"("resultId");

-- CreateIndex
CREATE INDEX "LimsFile_entityType_entityId_idx" ON "LimsFile"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "BatchRelease_certNo_key" ON "BatchRelease"("certNo");

-- CreateIndex
CREATE INDEX "BatchRelease_batchId_idx" ON "BatchRelease"("batchId");

-- CreateIndex
CREATE INDEX "BatchRelease_status_idx" ON "BatchRelease"("status");

-- CreateIndex
CREATE UNIQUE INDEX "RetainedSample_code_key" ON "RetainedSample"("code");

-- CreateIndex
CREATE INDEX "RetainedSample_batchId_idx" ON "RetainedSample"("batchId");

-- CreateIndex
CREATE INDEX "RetainedSample_status_idx" ON "RetainedSample"("status");

-- CreateIndex
CREATE INDEX "RetainedWithdrawal_retainedSampleId_idx" ON "RetainedWithdrawal"("retainedSampleId");

-- CreateIndex
CREATE UNIQUE INDEX "Sample_arNumber_key" ON "Sample"("arNumber");

-- AddForeignKey
ALTER TABLE "ResultRevision" ADD CONSTRAINT "ResultRevision_resultId_fkey" FOREIGN KEY ("resultId") REFERENCES "Result"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchRelease" ADD CONSTRAINT "BatchRelease_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetainedSample" ADD CONSTRAINT "RetainedSample_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetainedSample" ADD CONSTRAINT "RetainedSample_sampleId_fkey" FOREIGN KEY ("sampleId") REFERENCES "Sample"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetainedSample" ADD CONSTRAINT "RetainedSample_storageLocationId_fkey" FOREIGN KEY ("storageLocationId") REFERENCES "StorageLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RetainedWithdrawal" ADD CONSTRAINT "RetainedWithdrawal_retainedSampleId_fkey" FOREIGN KEY ("retainedSampleId") REFERENCES "RetainedSample"("id") ON DELETE CASCADE ON UPDATE CASCADE;

