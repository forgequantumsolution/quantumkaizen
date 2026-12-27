-- Market complaints and product recall.
-- Additive only: nine new tables with their indexes, and foreign keys between
-- the new tables only. No existing table, column or row is altered; products,
-- batches, retained samples, tickets and sites are referenced by id without a
-- database foreign key.
--   Complaint, ComplaintLink
--   Recall, RecallBatch, RecallDistribution, RecallReturn,
--   RecallAuthorityNotification, RecallEffectivenessCheck, RecallLink

-- CreateTable
CREATE TABLE "Complaint" (
    "id" TEXT NOT NULL,
    "complaintNo" TEXT NOT NULL,
    "siteId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECEIVED',
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "channel" TEXT,
    "reporterName" TEXT,
    "reporterOrganisation" TEXT,
    "reporterEmail" TEXT,
    "reporterPhone" TEXT,
    "country" TEXT,
    "productId" TEXT,
    "productName" TEXT NOT NULL,
    "strength" TEXT,
    "packSize" TEXT,
    "batchId" TEXT,
    "batchNo" TEXT,
    "expiryDate" TIMESTAMP(3),
    "description" TEXT NOT NULL,
    "sampleAvailable" BOOLEAN NOT NULL DEFAULT false,
    "sampleReceivedAt" TIMESTAMP(3),
    "severity" TEXT,
    "category" TEXT,
    "defectType" TEXT,
    "classifiedAt" TIMESTAMP(3),
    "classifiedById" TEXT,
    "ackDueAt" TIMESTAMP(3),
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "ackMethod" TEXT,
    "ackNotes" TEXT,
    "investigationDueAt" TIMESTAMP(3),
    "ownerId" TEXT,
    "batchRecordReview" TEXT,
    "batchRecordNotes" TEXT,
    "retainedSampleId" TEXT,
    "retainedSampleResult" TEXT,
    "retainedSampleNotes" TEXT,
    "labReference" TEXT,
    "rootCause" TEXT,
    "rootCauseCategory" TEXT,
    "justified" TEXT,
    "investigationSummary" TEXT,
    "investigationCompletedAt" TIMESTAMP(3),
    "investigationCompletedBy" TEXT,
    "otherBatchesAffected" BOOLEAN,
    "otherMarketsAffected" BOOLEAN,
    "impactAssessment" TEXT,
    "reportable" BOOLEAN,
    "reportAuthority" TEXT,
    "reportDeadline" TIMESTAMP(3),
    "reportSubmittedAt" TIMESTAMP(3),
    "reportReference" TEXT,
    "reportabilityNotes" TEXT,
    "reportabilityDecidedAt" TIMESTAMP(3),
    "reportabilityDecidedBy" TEXT,
    "respondedAt" TIMESTAMP(3),
    "responseSummary" TEXT,
    "respondedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closureSummary" TEXT,
    "cancelReason" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "isRepeat" BOOLEAN NOT NULL DEFAULT false,
    "repeatSameBatch" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "repeatSameDefect" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Complaint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplaintLink" (
    "id" TEXT NOT NULL,
    "complaintId" TEXT NOT NULL,
    "siteId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "label" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplaintLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recall" (
    "id" TEXT NOT NULL,
    "recallNo" TEXT NOT NULL,
    "siteId" TEXT,
    "isMock" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'INITIATED',
    "title" TEXT NOT NULL,
    "triggerType" TEXT NOT NULL,
    "triggerReference" TEXT,
    "recallClass" TEXT,
    "depth" TEXT,
    "recallType" TEXT,
    "productId" TEXT,
    "productName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "healthHazardSummary" TEXT,
    "markets" TEXT,
    "coordinatorId" TEXT,
    "initiatedAt" TIMESTAMP(3) NOT NULL,
    "targetCompletionAt" TIMESTAMP(3),
    "traceCompletedAt" TIMESTAMP(3),
    "traceCompletedBy" TEXT,
    "decisionRationale" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "unaccountedJustification" TEXT,
    "closureSummary" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "cancelReason" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallBatch" (
    "id" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "siteId" TEXT,
    "batchId" TEXT,
    "batchNo" TEXT NOT NULL,
    "expiryDate" TIMESTAMP(3),
    "qtyManufactured" DOUBLE PRECISION NOT NULL,
    "qtyDistributed" DOUBLE PRECISION NOT NULL,
    "qtyInStock" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL,
    "remarks" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallDistribution" (
    "id" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "recallBatchId" TEXT NOT NULL,
    "siteId" TEXT,
    "consigneeName" TEXT NOT NULL,
    "consigneeType" TEXT,
    "country" TEXT,
    "contact" TEXT,
    "qtyShipped" DOUBLE PRECISION NOT NULL,
    "shippedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "notifyChannel" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "remarks" TEXT,
    "isWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "withdrawnReason" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallDistribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallReturn" (
    "id" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "distributionId" TEXT NOT NULL,
    "siteId" TEXT,
    "kind" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "recordedOn" TIMESTAMP(3) NOT NULL,
    "reference" TEXT,
    "remarks" TEXT,
    "isWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "withdrawnReason" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallAuthorityNotification" (
    "id" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "siteId" TEXT,
    "authority" TEXT NOT NULL,
    "country" TEXT,
    "deadlineAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "reference" TEXT,
    "method" TEXT,
    "remarks" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallAuthorityNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallEffectivenessCheck" (
    "id" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "siteId" TEXT,
    "level" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "consigneesTotal" INTEGER NOT NULL,
    "consigneesContacted" INTEGER NOT NULL,
    "consigneesConfirmed" INTEGER NOT NULL,
    "result" TEXT NOT NULL,
    "method" TEXT,
    "remarks" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallEffectivenessCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecallLink" (
    "id" TEXT NOT NULL,
    "recallId" TEXT NOT NULL,
    "siteId" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "label" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecallLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Complaint_complaintNo_key" ON "Complaint"("complaintNo");

-- CreateIndex
CREATE INDEX "Complaint_status_idx" ON "Complaint"("status");

-- CreateIndex
CREATE INDEX "Complaint_siteId_status_idx" ON "Complaint"("siteId", "status");

-- CreateIndex
CREATE INDEX "Complaint_receivedAt_idx" ON "Complaint"("receivedAt");

-- CreateIndex
CREATE INDEX "Complaint_productId_idx" ON "Complaint"("productId");

-- CreateIndex
CREATE INDEX "Complaint_batchId_idx" ON "Complaint"("batchId");

-- CreateIndex
CREATE INDEX "Complaint_batchNo_idx" ON "Complaint"("batchNo");

-- CreateIndex
CREATE INDEX "Complaint_investigationDueAt_idx" ON "Complaint"("investigationDueAt");

-- CreateIndex
CREATE INDEX "ComplaintLink_entityType_entityId_idx" ON "ComplaintLink"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "ComplaintLink_complaintId_entityType_entityId_key" ON "ComplaintLink"("complaintId", "entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "Recall_recallNo_key" ON "Recall"("recallNo");

-- CreateIndex
CREATE INDEX "Recall_status_idx" ON "Recall"("status");

-- CreateIndex
CREATE INDEX "Recall_siteId_status_idx" ON "Recall"("siteId", "status");

-- CreateIndex
CREATE INDEX "Recall_isMock_status_idx" ON "Recall"("isMock", "status");

-- CreateIndex
CREATE INDEX "Recall_initiatedAt_idx" ON "Recall"("initiatedAt");

-- CreateIndex
CREATE INDEX "RecallBatch_batchId_idx" ON "RecallBatch"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "RecallBatch_recallId_batchNo_key" ON "RecallBatch"("recallId", "batchNo");

-- CreateIndex
CREATE INDEX "RecallDistribution_recallId_idx" ON "RecallDistribution"("recallId");

-- CreateIndex
CREATE INDEX "RecallDistribution_recallBatchId_idx" ON "RecallDistribution"("recallBatchId");

-- CreateIndex
CREATE INDEX "RecallReturn_recallId_idx" ON "RecallReturn"("recallId");

-- CreateIndex
CREATE INDEX "RecallReturn_distributionId_idx" ON "RecallReturn"("distributionId");

-- CreateIndex
CREATE INDEX "RecallAuthorityNotification_recallId_idx" ON "RecallAuthorityNotification"("recallId");

-- CreateIndex
CREATE INDEX "RecallAuthorityNotification_deadlineAt_idx" ON "RecallAuthorityNotification"("deadlineAt");

-- CreateIndex
CREATE INDEX "RecallEffectivenessCheck_recallId_idx" ON "RecallEffectivenessCheck"("recallId");

-- CreateIndex
CREATE INDEX "RecallLink_entityType_entityId_idx" ON "RecallLink"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "RecallLink_recallId_entityType_entityId_key" ON "RecallLink"("recallId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "ComplaintLink" ADD CONSTRAINT "ComplaintLink_complaintId_fkey" FOREIGN KEY ("complaintId") REFERENCES "Complaint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallBatch" ADD CONSTRAINT "RecallBatch_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallDistribution" ADD CONSTRAINT "RecallDistribution_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallDistribution" ADD CONSTRAINT "RecallDistribution_recallBatchId_fkey" FOREIGN KEY ("recallBatchId") REFERENCES "RecallBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallReturn" ADD CONSTRAINT "RecallReturn_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallReturn" ADD CONSTRAINT "RecallReturn_distributionId_fkey" FOREIGN KEY ("distributionId") REFERENCES "RecallDistribution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallAuthorityNotification" ADD CONSTRAINT "RecallAuthorityNotification_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallEffectivenessCheck" ADD CONSTRAINT "RecallEffectivenessCheck_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecallLink" ADD CONSTRAINT "RecallLink_recallId_fkey" FOREIGN KEY ("recallId") REFERENCES "Recall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

