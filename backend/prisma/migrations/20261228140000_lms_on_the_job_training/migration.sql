-- LMS: on-the-job training / task qualification.
-- Additive only: five new tables with their indexes. CREATE TABLE and CREATE
-- INDEX statements only; no existing table, column or row is altered. Foreign
-- keys exist only between the new tables (declared inside CREATE TABLE); users,
-- roles, departments, courses, documents and sites are referenced by id
-- without a database foreign key.
--   LmsOjtTask, LmsOjtTaskStep, LmsOjtRequirement,
--   LmsOjtQualification, LmsOjtObservation

-- CreateTable
CREATE TABLE "LmsOjtTask" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isLatestVersion" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "departmentId" TEXT,
    "area" TEXT,
    "gxpCritical" BOOLEAN NOT NULL DEFAULT false,
    "prerequisiteCourseIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "prerequisiteDocumentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requiredObservations" INTEGER NOT NULL DEFAULT 3,
    "requiredDemonstrations" INTEGER NOT NULL DEFAULT 1,
    "trainerRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "trainerUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "validityMonths" INTEGER NOT NULL DEFAULT 24,
    "requalRule" TEXT NOT NULL DEFAULT 'FULL',
    "requalObservations" INTEGER NOT NULL DEFAULT 1,
    "requalDemonstrations" INTEGER NOT NULL DEFAULT 1,
    "changeSummary" TEXT,
    "publishedAt" TIMESTAMP(3),
    "publishedById" TEXT,
    "retiredAt" TIMESTAMP(3),
    "retiredById" TEXT,
    "retireReason" TEXT,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsOjtTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsOjtTaskStep" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "critical" BOOLEAN NOT NULL DEFAULT false,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsOjtTaskStep_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LmsOjtTaskStep_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "LmsOjtTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LmsOjtRequirement" (
    "id" TEXT NOT NULL,
    "taskCode" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "dueWithinDays" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsOjtRequirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsOjtQualification" (
    "id" TEXT NOT NULL,
    "qualificationNo" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "taskCode" TEXT NOT NULL,
    "taskVersion" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "siteId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "previousStatus" TEXT,
    "reducedProgramme" BOOLEAN NOT NULL DEFAULT false,
    "requiredObservations" INTEGER NOT NULL,
    "requiredDemonstrations" INTEGER NOT NULL,
    "supervisorId" TEXT,
    "dueDate" TIMESTAMP(3),
    "source" TEXT NOT NULL DEFAULT 'DIRECT',
    "sourceRef" TEXT,
    "startedAt" TIMESTAMP(3),
    "sentForAssessmentAt" TIMESTAMP(3),
    "assessmentComments" TEXT,
    "qualifiedAt" TIMESTAMP(3),
    "qualifiedById" TEXT,
    "expiresAt" TIMESTAMP(3),
    "expiredAt" TIMESTAMP(3),
    "disqualifiedAt" TIMESTAMP(3),
    "disqualifiedById" TEXT,
    "disqualifyReason" TEXT,
    "expiryNoticesSent" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "lastOverdueNoticeAt" TIMESTAMP(3),
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsOjtQualification_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LmsOjtQualification_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "LmsOjtTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LmsOjtObservation" (
    "id" TEXT NOT NULL,
    "qualificationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL,
    "context" TEXT NOT NULL,
    "comments" TEXT,
    "result" TEXT NOT NULL,
    "steps" JSONB NOT NULL,
    "trainerId" TEXT NOT NULL,
    "trainerName" TEXT NOT NULL,
    "trainerBasis" TEXT NOT NULL,
    "trainerSignedAt" TIMESTAMP(3) NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedById" TEXT,
    "traineeComment" TEXT,
    "lastAckNoticeAt" TIMESTAMP(3),
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsOjtObservation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LmsOjtObservation_qualificationId_fkey" FOREIGN KEY ("qualificationId") REFERENCES "LmsOjtQualification"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "LmsOjtTask_code_version_key" ON "LmsOjtTask"("code", "version");

-- CreateIndex
CREATE INDEX "LmsOjtTask_status_idx" ON "LmsOjtTask"("status");

-- CreateIndex
CREATE INDEX "LmsOjtTask_isLatestVersion_idx" ON "LmsOjtTask"("isLatestVersion");

-- CreateIndex
CREATE INDEX "LmsOjtTask_departmentId_idx" ON "LmsOjtTask"("departmentId");

-- CreateIndex
CREATE INDEX "LmsOjtTask_siteId_idx" ON "LmsOjtTask"("siteId");

-- CreateIndex
CREATE INDEX "LmsOjtTaskStep_taskId_seq_idx" ON "LmsOjtTaskStep"("taskId", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "LmsOjtRequirement_taskCode_targetType_targetId_key" ON "LmsOjtRequirement"("taskCode", "targetType", "targetId");

-- CreateIndex
CREATE INDEX "LmsOjtRequirement_targetType_targetId_idx" ON "LmsOjtRequirement"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "LmsOjtRequirement_isActive_idx" ON "LmsOjtRequirement"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "LmsOjtQualification_qualificationNo_key" ON "LmsOjtQualification"("qualificationNo");

-- CreateIndex
CREATE UNIQUE INDEX "LmsOjtQualification_userId_taskCode_cycle_key" ON "LmsOjtQualification"("userId", "taskCode", "cycle");

-- CreateIndex
CREATE INDEX "LmsOjtQualification_userId_status_idx" ON "LmsOjtQualification"("userId", "status");

-- CreateIndex
CREATE INDEX "LmsOjtQualification_taskCode_status_idx" ON "LmsOjtQualification"("taskCode", "status");

-- CreateIndex
CREATE INDEX "LmsOjtQualification_taskId_idx" ON "LmsOjtQualification"("taskId");

-- CreateIndex
CREATE INDEX "LmsOjtQualification_status_expiresAt_idx" ON "LmsOjtQualification"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "LmsOjtQualification_siteId_idx" ON "LmsOjtQualification"("siteId");

-- CreateIndex
CREATE INDEX "LmsOjtObservation_qualificationId_seq_idx" ON "LmsOjtObservation"("qualificationId", "seq");

-- CreateIndex
CREATE INDEX "LmsOjtObservation_trainerId_idx" ON "LmsOjtObservation"("trainerId");

-- CreateIndex
CREATE INDEX "LmsOjtObservation_acknowledgedAt_idx" ON "LmsOjtObservation"("acknowledgedAt");
