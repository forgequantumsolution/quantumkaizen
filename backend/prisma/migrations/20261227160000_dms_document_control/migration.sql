-- DMS document control: controlled copies, print log, document types, change
-- requests, distribution and scheduled effectivity.
-- Additive only: eight new tables and their indexes. No existing table is touched.

-- CreateTable
CREATE TABLE "DocumentTypeConfig" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" TEXT NOT NULL DEFAULT 'SOP',
    "numberPrefix" TEXT NOT NULL,
    "numberPerYear" BOOLEAN NOT NULL DEFAULT true,
    "numberPad" INTEGER NOT NULL DEFAULT 4,
    "reviewPeriodDays" INTEGER NOT NULL DEFAULT 365,
    "approverRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "trainingRequired" BOOLEAN NOT NULL DEFAULT false,
    "templateContentType" TEXT,
    "templateContent" TEXT,
    "templateFileName" TEXT,
    "templateFileMime" TEXT,
    "templateFileSize" INTEGER,
    "templateFileData" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentTypeConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentControlProfile" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "typeConfigId" TEXT,
    "reviewPeriodDays" INTEGER NOT NULL DEFAULT 365,
    "approverRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "trainingRequired" BOOLEAN NOT NULL DEFAULT false,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentControlProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentControlledCopy" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "copyNumber" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "holderUserId" TEXT,
    "holderName" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "purpose" TEXT,
    "requestedById" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedReason" TEXT,
    "issuedById" TEXT,
    "issuedAt" TIMESTAMP(3),
    "retrievalDueAt" TIMESTAMP(3),
    "retrievalFlaggedAt" TIMESTAMP(3),
    "retrievalReason" TEXT,
    "closedById" TEXT,
    "closedAt" TIMESTAMP(3),
    "destructionMethod" TEXT,
    "destructionWitness" TEXT,
    "closureNote" TEXT,
    "siteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentControlledCopy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentPrintLog" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "stamped" BOOLEAN NOT NULL DEFAULT true,
    "versionStatus" TEXT NOT NULL,
    "copyId" TEXT,
    "copyNumber" INTEGER,
    "stampText" TEXT NOT NULL,
    "userId" TEXT,
    "userName" TEXT NOT NULL,
    "siteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentPrintLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentChangeRequest" (
    "id" TEXT NOT NULL,
    "dcrNumber" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "changeType" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "ticketId" TEXT,
    "requestedById" TEXT,
    "submittedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "signatureId" TEXT,
    "implementedAt" TIMESTAMP(3),
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentChangeRequestItem" (
    "id" TEXT NOT NULL,
    "changeRequestId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "changeDescription" TEXT,
    "revisionVersionId" TEXT,
    "revisionOpenedAt" TIMESTAMP(3),
    "implementedAt" TIMESTAMP(3),
    "siteId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentChangeRequestItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentDistribution" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3),
    "siteId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentDistribution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentEffectivity" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "effectiveAt" TIMESTAMP(3) NOT NULL,
    "reviewPeriodDays" INTEGER NOT NULL DEFAULT 365,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "scheduledById" TEXT,
    "executedAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "siteId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentEffectivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentTypeConfig_code_key" ON "DocumentTypeConfig"("code");

-- CreateIndex
CREATE INDEX "DocumentTypeConfig_isActive_idx" ON "DocumentTypeConfig"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentControlProfile_documentId_key" ON "DocumentControlProfile"("documentId");

-- CreateIndex
CREATE INDEX "DocumentControlProfile_typeConfigId_idx" ON "DocumentControlProfile"("typeConfigId");

-- CreateIndex
CREATE INDEX "DocumentControlledCopy_documentId_status_idx" ON "DocumentControlledCopy"("documentId", "status");

-- CreateIndex
CREATE INDEX "DocumentControlledCopy_versionId_idx" ON "DocumentControlledCopy"("versionId");

-- CreateIndex
CREATE INDEX "DocumentControlledCopy_status_retrievalDueAt_idx" ON "DocumentControlledCopy"("status", "retrievalDueAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentControlledCopy_documentId_copyNumber_key" ON "DocumentControlledCopy"("documentId", "copyNumber");

-- CreateIndex
CREATE INDEX "DocumentPrintLog_documentId_createdAt_idx" ON "DocumentPrintLog"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "DocumentPrintLog_copyId_idx" ON "DocumentPrintLog"("copyId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChangeRequest_dcrNumber_key" ON "DocumentChangeRequest"("dcrNumber");

-- CreateIndex
CREATE INDEX "DocumentChangeRequest_status_idx" ON "DocumentChangeRequest"("status");

-- CreateIndex
CREATE INDEX "DocumentChangeRequest_ticketId_idx" ON "DocumentChangeRequest"("ticketId");

-- CreateIndex
CREATE INDEX "DocumentChangeRequestItem_documentId_idx" ON "DocumentChangeRequestItem"("documentId");

-- CreateIndex
CREATE INDEX "DocumentChangeRequestItem_revisionVersionId_idx" ON "DocumentChangeRequestItem"("revisionVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentChangeRequestItem_changeRequestId_documentId_key" ON "DocumentChangeRequestItem"("changeRequestId", "documentId");

-- CreateIndex
CREATE INDEX "DocumentDistribution_documentId_isActive_idx" ON "DocumentDistribution"("documentId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentDistribution_documentId_targetType_targetId_key" ON "DocumentDistribution"("documentId", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "DocumentEffectivity_status_effectiveAt_idx" ON "DocumentEffectivity"("status", "effectiveAt");

-- CreateIndex
CREATE INDEX "DocumentEffectivity_documentId_idx" ON "DocumentEffectivity"("documentId");

