-- Supplier qualification (docs/PHARMA-feature-completion-plan.md, item 4).
-- Additive only: thirteen new tables with their indexes and foreign keys.
-- No existing table, column or row is altered. In particular nothing is added
-- to "Supplier": the extended profile lives in "SupplierProfile" (one to one).
-- The only statements that name an existing table are the foreign keys from the
-- new tables to "Supplier"("id").
--   SupplierProfile, SupplierSite, SupplierContact      (profile, addresses, contacts)
--   SupplierMaterial, SupplierApproval                  (materials and the approved supplier list)
--   SupplierQualification, SupplierQualificationStep    (qualification record and its steps)
--   SupplierCertificate, SupplierAgreement              (certificates with expiry, quality agreements)
--   SupplierAuditLink                                   (link to AuditRegister.id; no foreign key)
--   SupplierCorrectiveAction                            (SCAR)
--   SupplierScorecard, SupplierQualityConfig            (period scorecards, module settings)

-- CreateTable
CREATE TABLE "SupplierProfile" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierType" TEXT NOT NULL DEFAULT 'OTHER',
    "riskClass" TEXT,
    "riskReasoning" TEXT,
    "regulatoryNotes" TEXT,
    "website" TEXT,
    "phone" TEXT,
    "ownerId" TEXT,
    "ownerName" TEXT,
    "siteId" TEXT,
    "lastQualifiedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierSite" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "siteType" TEXT NOT NULL DEFAULT 'MANUFACTURING',
    "addressLine" TEXT,
    "city" TEXT,
    "state" TEXT,
    "country" TEXT,
    "postalCode" TEXT,
    "licenceNo" TEXT,
    "siteId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierSite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierContact" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "siteId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierMaterial" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "materialCode" TEXT NOT NULL,
    "materialName" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'OTHER',
    "productId" TEXT,
    "supplierSiteId" TEXT,
    "specification" TEXT,
    "siteId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierApproval" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "siteId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "effectiveDate" TIMESTAMP(3),
    "conditions" TEXT,
    "nextRequalificationAt" TIMESTAMP(3),
    "qualificationId" TEXT,
    "lastDecisionAt" TIMESTAMP(3),
    "lastDecisionById" TEXT,
    "lastDecisionByName" TEXT,
    "lastDecisionReason" TEXT,
    "lastSignatureId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierQualification" (
    "id" TEXT NOT NULL,
    "qualNo" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'INITIAL',
    "riskClass" TEXT NOT NULL,
    "scope" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "conditions" TEXT,
    "decisionReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "decidedByName" TEXT,
    "signatureId" TEXT,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierQualification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierQualificationStep" (
    "id" TEXT NOT NULL,
    "qualificationId" TEXT NOT NULL,
    "stepKey" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "result" TEXT,
    "ownerId" TEXT,
    "ownerName" TEXT,
    "dueDate" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "completedByName" TEXT,
    "evidenceNote" TEXT,
    "auditRegisterId" TEXT,
    "details" JSONB,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierQualificationStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCertificate" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierSiteId" TEXT,
    "certType" TEXT NOT NULL,
    "title" TEXT,
    "certificateNo" TEXT,
    "issuedBy" TEXT,
    "issueDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "documentRef" TEXT,
    "notes" TEXT,
    "lastNoticeDays" INTEGER,
    "lastNoticeAt" TIMESTAMP(3),
    "siteId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "withdrawnReason" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierCertificate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierAgreement" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "agreementNo" TEXT,
    "title" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "effectiveDate" TIMESTAMP(3),
    "reviewDueDate" TIMESTAMP(3),
    "documentRef" TEXT,
    "notes" TEXT,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierAuditLink" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "auditRegisterId" TEXT NOT NULL,
    "note" TEXT,
    "siteId" TEXT,
    "removedAt" TIMESTAMP(3),
    "removedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierAuditLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierCorrectiveAction" (
    "id" TEXT NOT NULL,
    "scarNo" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "materialId" TEXT,
    "siteId" TEXT,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "severity" TEXT NOT NULL DEFAULT 'MAJOR',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "ownerId" TEXT,
    "ownerName" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "responseReceivedAt" TIMESTAMP(3),
    "rootCause" TEXT,
    "correctiveAction" TEXT,
    "preventiveAction" TEXT,
    "responseReview" TEXT,
    "verificationNote" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verifiedByName" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "closedByName" TEXT,
    "closureSignatureId" TEXT,
    "cancelReason" TEXT,
    "capaTicketId" TEXT,
    "capaTicketUniqueId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierCorrectiveAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierScorecard" (
    "id" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "lotsReceived" INTEGER,
    "lotsRejected" INTEGER,
    "complaints" INTEGER,
    "scarsOpen" INTEGER,
    "scarsOverdue" INTEGER,
    "auditFindingsCritical" INTEGER,
    "auditFindingsMajor" INTEGER,
    "auditFindingsMinor" INTEGER,
    "deliveriesTotal" INTEGER,
    "deliveriesOnTime" INTEGER,
    "sources" JSONB,
    "weights" JSONB,
    "components" JSONB,
    "score" DOUBLE PRECISION,
    "grade" TEXT,
    "notes" TEXT,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierScorecard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupplierQualityConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "requalYears" JSONB NOT NULL,
    "scoreWeights" JSONB NOT NULL,
    "certNoticeDays" JSONB NOT NULL,
    "siteId" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SupplierQualityConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SupplierProfile_supplierId_key" ON "SupplierProfile"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierProfile_riskClass_idx" ON "SupplierProfile"("riskClass");

-- CreateIndex
CREATE INDEX "SupplierProfile_supplierType_idx" ON "SupplierProfile"("supplierType");

-- CreateIndex
CREATE INDEX "SupplierSite_supplierId_idx" ON "SupplierSite"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierContact_supplierId_idx" ON "SupplierContact"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierMaterial_materialCode_idx" ON "SupplierMaterial"("materialCode");

-- CreateIndex
CREATE INDEX "SupplierMaterial_productId_idx" ON "SupplierMaterial"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierMaterial_supplierId_materialCode_key" ON "SupplierMaterial"("supplierId", "materialCode");

-- CreateIndex
CREATE INDEX "SupplierApproval_supplierId_idx" ON "SupplierApproval"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierApproval_materialId_idx" ON "SupplierApproval"("materialId");

-- CreateIndex
CREATE INDEX "SupplierApproval_siteId_idx" ON "SupplierApproval"("siteId");

-- CreateIndex
CREATE INDEX "SupplierApproval_status_idx" ON "SupplierApproval"("status");

-- CreateIndex
CREATE INDEX "SupplierApproval_nextRequalificationAt_idx" ON "SupplierApproval"("nextRequalificationAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQualification_qualNo_key" ON "SupplierQualification"("qualNo");

-- CreateIndex
CREATE INDEX "SupplierQualification_supplierId_idx" ON "SupplierQualification"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierQualification_status_idx" ON "SupplierQualification"("status");

-- CreateIndex
CREATE INDEX "SupplierQualificationStep_dueDate_idx" ON "SupplierQualificationStep"("dueDate");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierQualificationStep_qualificationId_stepKey_key" ON "SupplierQualificationStep"("qualificationId", "stepKey");

-- CreateIndex
CREATE INDEX "SupplierCertificate_supplierId_idx" ON "SupplierCertificate"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierCertificate_expiryDate_idx" ON "SupplierCertificate"("expiryDate");

-- CreateIndex
CREATE INDEX "SupplierAgreement_supplierId_idx" ON "SupplierAgreement"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierAgreement_reviewDueDate_idx" ON "SupplierAgreement"("reviewDueDate");

-- CreateIndex
CREATE INDEX "SupplierAuditLink_auditRegisterId_idx" ON "SupplierAuditLink"("auditRegisterId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierAuditLink_supplierId_auditRegisterId_key" ON "SupplierAuditLink"("supplierId", "auditRegisterId");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierCorrectiveAction_scarNo_key" ON "SupplierCorrectiveAction"("scarNo");

-- CreateIndex
CREATE INDEX "SupplierCorrectiveAction_supplierId_idx" ON "SupplierCorrectiveAction"("supplierId");

-- CreateIndex
CREATE INDEX "SupplierCorrectiveAction_status_idx" ON "SupplierCorrectiveAction"("status");

-- CreateIndex
CREATE INDEX "SupplierCorrectiveAction_dueDate_idx" ON "SupplierCorrectiveAction"("dueDate");

-- CreateIndex
CREATE INDEX "SupplierCorrectiveAction_siteId_idx" ON "SupplierCorrectiveAction"("siteId");

-- CreateIndex
CREATE INDEX "SupplierScorecard_periodEnd_idx" ON "SupplierScorecard"("periodEnd");

-- CreateIndex
CREATE UNIQUE INDEX "SupplierScorecard_supplierId_periodLabel_key" ON "SupplierScorecard"("supplierId", "periodLabel");

-- AddForeignKey
ALTER TABLE "SupplierProfile" ADD CONSTRAINT "SupplierProfile_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierSite" ADD CONSTRAINT "SupplierSite_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierContact" ADD CONSTRAINT "SupplierContact_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierMaterial" ADD CONSTRAINT "SupplierMaterial_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierApproval" ADD CONSTRAINT "SupplierApproval_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierApproval" ADD CONSTRAINT "SupplierApproval_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "SupplierMaterial"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQualification" ADD CONSTRAINT "SupplierQualification_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierQualificationStep" ADD CONSTRAINT "SupplierQualificationStep_qualificationId_fkey" FOREIGN KEY ("qualificationId") REFERENCES "SupplierQualification"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCertificate" ADD CONSTRAINT "SupplierCertificate_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierAgreement" ADD CONSTRAINT "SupplierAgreement_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierAuditLink" ADD CONSTRAINT "SupplierAuditLink_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierCorrectiveAction" ADD CONSTRAINT "SupplierCorrectiveAction_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupplierScorecard" ADD CONSTRAINT "SupplierScorecard_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

