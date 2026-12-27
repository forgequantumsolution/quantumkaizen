-- Quality tools on CAPA, change control and deviation records.
-- Additive only: nine new tables with their indexes, and two foreign keys
-- between the new tables. No existing table, column or row is altered; tickets,
-- sites, users, documents and batches are referenced by id without a database
-- foreign key.
--   QtInvestigation, QtWhyStep, QtFishboneCause
--   QtDeviationAssessment, QtBatchImpact
--   QtAction
--   QtImpactArea, QtChangeAssessment
--   QtEffectivenessCheck

-- CreateTable
CREATE TABLE "QtInvestigation" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "fishboneCategories" TEXT[],
    "faultTreeNotes" TEXT,
    "rootCauseStatement" TEXT,
    "rootCauseCategory" TEXT,
    "conclusion" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "signatureId" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenedById" TEXT,
    "reopenReason" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtInvestigation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtWhyStep" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "position" INTEGER NOT NULL,
    "why" TEXT NOT NULL,
    "because" TEXT NOT NULL,
    "evidence" TEXT,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtWhyStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtFishboneCause" (
    "id" TEXT NOT NULL,
    "investigationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "category" TEXT NOT NULL,
    "cause" TEXT NOT NULL,
    "mark" TEXT NOT NULL DEFAULT 'CONTRIBUTING',
    "evidence" TEXT,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtFishboneCause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtDeviationAssessment" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "answers" JSONB,
    "computedClass" TEXT,
    "computedReasons" TEXT[],
    "classifiedAt" TIMESTAMP(3),
    "classifiedById" TEXT,
    "overrideClass" TEXT,
    "overrideReason" TEXT,
    "overriddenAt" TIMESTAMP(3),
    "overriddenById" TEXT,
    "equipment" TEXT,
    "productName" TEXT,
    "area" TEXT,
    "recurrence" BOOLEAN,
    "recurrenceJustification" TEXT,
    "recurrenceDecidedAt" TIMESTAMP(3),
    "recurrenceDecidedById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtDeviationAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtBatchImpact" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "batchId" TEXT,
    "batchNo" TEXT NOT NULL,
    "productId" TEXT,
    "productName" TEXT,
    "disposition" TEXT NOT NULL DEFAULT 'PENDING',
    "rationale" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtBatchImpact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtAction" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "ownerId" TEXT,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "evidence" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verificationNote" TEXT,
    "statusReason" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtImpactArea" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "area" TEXT NOT NULL,
    "impacted" TEXT,
    "assessorId" TEXT,
    "assessment" TEXT,
    "detail" TEXT,
    "documents" JSONB,
    "assessedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtImpactArea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtChangeAssessment" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "computedClass" TEXT,
    "computedReasons" TEXT[],
    "overrideClass" TEXT,
    "overrideReason" TEXT,
    "overriddenAt" TIMESTAMP(3),
    "overriddenById" TEXT,
    "impactSignedAt" TIMESTAMP(3),
    "impactSignedById" TEXT,
    "impactSignatureId" TEXT,
    "impactReopenedAt" TIMESTAMP(3),
    "impactReopenReason" TEXT,
    "reviewEffective" BOOLEAN,
    "reviewUnintendedEffects" BOOLEAN,
    "reviewUnintendedDetails" TEXT,
    "reviewSummary" TEXT,
    "reviewSignedAt" TIMESTAMP(3),
    "reviewSignedById" TEXT,
    "reviewSignatureId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtChangeAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QtEffectivenessCheck" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "siteId" TEXT,
    "round" INTEGER NOT NULL DEFAULT 1,
    "measure" TEXT,
    "successCriteria" TEXT,
    "dueType" TEXT,
    "dueDate" TIMESTAMP(3),
    "afterBatches" INTEGER,
    "result" TEXT,
    "conclusion" TEXT,
    "followUpType" TEXT,
    "followUpReference" TEXT,
    "concludedAt" TIMESTAMP(3),
    "concludedById" TEXT,
    "signatureId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QtEffectivenessCheck_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "QtInvestigation_ticketId_key" ON "QtInvestigation"("ticketId");

-- CreateIndex
CREATE INDEX "QtInvestigation_siteId_idx" ON "QtInvestigation"("siteId");

-- CreateIndex
CREATE INDEX "QtInvestigation_rootCauseCategory_idx" ON "QtInvestigation"("rootCauseCategory");

-- CreateIndex
CREATE INDEX "QtWhyStep_investigationId_position_idx" ON "QtWhyStep"("investigationId", "position");

-- CreateIndex
CREATE INDEX "QtWhyStep_ticketId_idx" ON "QtWhyStep"("ticketId");

-- CreateIndex
CREATE INDEX "QtFishboneCause_investigationId_category_idx" ON "QtFishboneCause"("investigationId", "category");

-- CreateIndex
CREATE INDEX "QtFishboneCause_ticketId_idx" ON "QtFishboneCause"("ticketId");

-- CreateIndex
CREATE UNIQUE INDEX "QtDeviationAssessment_ticketId_key" ON "QtDeviationAssessment"("ticketId");

-- CreateIndex
CREATE INDEX "QtDeviationAssessment_siteId_idx" ON "QtDeviationAssessment"("siteId");

-- CreateIndex
CREATE INDEX "QtDeviationAssessment_createdAt_idx" ON "QtDeviationAssessment"("createdAt");

-- CreateIndex
CREATE INDEX "QtBatchImpact_ticketId_idx" ON "QtBatchImpact"("ticketId");

-- CreateIndex
CREATE INDEX "QtBatchImpact_batchNo_idx" ON "QtBatchImpact"("batchNo");

-- CreateIndex
CREATE INDEX "QtAction_ticketId_kind_idx" ON "QtAction"("ticketId", "kind");

-- CreateIndex
CREATE INDEX "QtAction_status_dueDate_idx" ON "QtAction"("status", "dueDate");

-- CreateIndex
CREATE INDEX "QtAction_ownerId_status_idx" ON "QtAction"("ownerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "QtImpactArea_ticketId_area_key" ON "QtImpactArea"("ticketId", "area");

-- CreateIndex
CREATE UNIQUE INDEX "QtChangeAssessment_ticketId_key" ON "QtChangeAssessment"("ticketId");

-- CreateIndex
CREATE INDEX "QtChangeAssessment_siteId_idx" ON "QtChangeAssessment"("siteId");

-- CreateIndex
CREATE UNIQUE INDEX "QtEffectivenessCheck_ticketId_round_key" ON "QtEffectivenessCheck"("ticketId", "round");

-- CreateIndex
CREATE INDEX "QtEffectivenessCheck_conclusion_dueDate_idx" ON "QtEffectivenessCheck"("conclusion", "dueDate");

-- AddForeignKey
ALTER TABLE "QtWhyStep" ADD CONSTRAINT "QtWhyStep_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "QtInvestigation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QtFishboneCause" ADD CONSTRAINT "QtFishboneCause_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "QtInvestigation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
