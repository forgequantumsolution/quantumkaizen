-- Regulatory inspection management.
-- Additive only: five new tables with their indexes, and foreign keys between
-- the new tables only. No existing table, column or row is altered; users,
-- sites, documents and tickets are referenced by id without a database
-- foreign key.
--   Inspection, InspectionRequest, InspectionObservation,
--   InspectionCommitment, InspectionReadinessItem

-- CreateTable
CREATE TABLE "Inspection" (
    "id" TEXT NOT NULL,
    "inspectionNo" TEXT NOT NULL,
    "siteId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "title" TEXT NOT NULL,
    "authority" TEXT NOT NULL,
    "authorityName" TEXT,
    "inspectionType" TEXT NOT NULL,
    "announced" BOOLEAN NOT NULL DEFAULT true,
    "scopeSites" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scopeProducts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scopeSystems" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "scopeNotes" TEXT,
    "plannedStart" TIMESTAMP(3) NOT NULL,
    "plannedEnd" TIMESTAMP(3),
    "actualStart" TIMESTAMP(3),
    "actualEnd" TIMESTAMP(3),
    "leadInspector" TEXT,
    "inspectors" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "hostId" TEXT,
    "coordinatorId" TEXT,
    "scribeId" TEXT,
    "backRoomLeadId" TEXT,
    "requestTargetMinutes" INTEGER NOT NULL DEFAULT 30,
    "outcome" TEXT,
    "outcomeNotes" TEXT,
    "authorityReference" TEXT,
    "responseDays" INTEGER,
    "responseWorkingDays" BOOLEAN,
    "responseDueAt" TIMESTAMP(3),
    "responseApprovedAt" TIMESTAMP(3),
    "responseApprovedById" TEXT,
    "responseSubmittedAt" TIMESTAMP(3),
    "responseReference" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closureSummary" TEXT,
    "cancelReason" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Inspection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionRequest" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "siteId" TEXT,
    "requestNo" INTEGER NOT NULL,
    "askedAt" TIMESTAMP(3) NOT NULL,
    "inspectorName" TEXT,
    "description" TEXT NOT NULL,
    "assignedToId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "providedAt" TIMESTAMP(3),
    "declinedAt" TIMESTAMP(3),
    "providedDescription" TEXT,
    "documentId" TEXT,
    "documentNumber" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "declineReason" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionObservation" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "siteId" TEXT,
    "observationNo" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "classification" TEXT NOT NULL,
    "authorityReference" TEXT,
    "area" TEXT,
    "requestIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rootCauseSummary" TEXT,
    "responseText" TEXT,
    "responseUpdatedAt" TIMESTAMP(3),
    "responseUpdatedById" TEXT,
    "isWithdrawn" BOOLEAN NOT NULL DEFAULT false,
    "withdrawnReason" TEXT,
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnById" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionCommitment" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "siteId" TEXT,
    "commitmentNo" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "ownerId" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "completionNote" TEXT,
    "cancelReason" TEXT,
    "ticketId" TEXT,
    "ticketNumber" TEXT,
    "lastNoticeKey" TEXT,
    "lastNoticeAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionCommitment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InspectionReadinessItem" (
    "id" TEXT NOT NULL,
    "inspectionId" TEXT NOT NULL,
    "siteId" TEXT,
    "area" TEXT NOT NULL,
    "item" TEXT NOT NULL,
    "ownerId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "evidenceNote" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InspectionReadinessItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Inspection_inspectionNo_key" ON "Inspection"("inspectionNo");

-- CreateIndex
CREATE INDEX "Inspection_status_idx" ON "Inspection"("status");

-- CreateIndex
CREATE INDEX "Inspection_siteId_status_idx" ON "Inspection"("siteId", "status");

-- CreateIndex
CREATE INDEX "Inspection_plannedStart_idx" ON "Inspection"("plannedStart");

-- CreateIndex
CREATE INDEX "Inspection_responseDueAt_idx" ON "Inspection"("responseDueAt");

-- CreateIndex
CREATE INDEX "InspectionRequest_inspectionId_status_idx" ON "InspectionRequest"("inspectionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "InspectionRequest_inspectionId_requestNo_key" ON "InspectionRequest"("inspectionId", "requestNo");

-- CreateIndex
CREATE INDEX "InspectionObservation_classification_idx" ON "InspectionObservation"("classification");

-- CreateIndex
CREATE UNIQUE INDEX "InspectionObservation_inspectionId_observationNo_key" ON "InspectionObservation"("inspectionId", "observationNo");

-- CreateIndex
CREATE INDEX "InspectionCommitment_status_dueAt_idx" ON "InspectionCommitment"("status", "dueAt");

-- CreateIndex
CREATE INDEX "InspectionCommitment_ownerId_status_idx" ON "InspectionCommitment"("ownerId", "status");

-- CreateIndex
CREATE INDEX "InspectionCommitment_observationId_idx" ON "InspectionCommitment"("observationId");

-- CreateIndex
CREATE UNIQUE INDEX "InspectionCommitment_inspectionId_commitmentNo_key" ON "InspectionCommitment"("inspectionId", "commitmentNo");

-- CreateIndex
CREATE INDEX "InspectionReadinessItem_inspectionId_area_idx" ON "InspectionReadinessItem"("inspectionId", "area");

-- AddForeignKey
ALTER TABLE "InspectionRequest" ADD CONSTRAINT "InspectionRequest_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionObservation" ADD CONSTRAINT "InspectionObservation_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionCommitment" ADD CONSTRAINT "InspectionCommitment_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionCommitment" ADD CONSTRAINT "InspectionCommitment_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "InspectionObservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InspectionReadinessItem" ADD CONSTRAINT "InspectionReadinessItem_inspectionId_fkey" FOREIGN KEY ("inspectionId") REFERENCES "Inspection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
