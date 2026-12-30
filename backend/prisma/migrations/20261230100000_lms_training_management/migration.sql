-- AlterTable
ALTER TABLE "LmsClassroomSession" ADD COLUMN     "agenda" TEXT,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "closedById" TEXT,
ADD COLUMN     "meetingUrl" TEXT,
ADD COLUMN     "mode" TEXT NOT NULL DEFAULT 'CLASSROOM',
ADD COLUMN     "passingScore" INTEGER,
ADD COLUMN     "sessionNo" TEXT,
ADD COLUMN     "signatureId" TEXT,
ADD COLUMN     "trainerId" TEXT;

-- AlterTable
ALTER TABLE "LmsSessionAttendance" ADD COLUMN     "feedbackAt" TIMESTAMP(3),
ADD COLUMN     "feedbackComment" TEXT,
ADD COLUMN     "feedbackRating" INTEGER,
ADD COLUMN     "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "registeredById" TEXT,
ADD COLUMN     "remarks" TEXT,
ADD COLUMN     "score" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "LmsEnrollmentControl" (
    "enrollmentId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "cycleStartedAt" TIMESTAMP(3),
    "extraAttempts" INTEGER NOT NULL DEFAULT 0,
    "remindersSent" INTEGER[],
    "lastOverdueNoticeAt" TIMESTAMP(3),
    "escalatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsEnrollmentControl_pkey" PRIMARY KEY ("enrollmentId")
);

-- CreateTable
CREATE TABLE "LmsTrainingRecord" (
    "id" TEXT NOT NULL,
    "recordNo" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "enrollmentId" TEXT,
    "courseId" TEXT,
    "courseCode" TEXT,
    "title" TEXT NOT NULL,
    "courseVersion" INTEGER,
    "cycle" INTEGER,
    "completedAt" TIMESTAMP(3) NOT NULL,
    "score" DOUBLE PRECISION,
    "certificateId" TEXT,
    "expiresAt" TIMESTAMP(3),
    "provider" TEXT,
    "hours" DOUBLE PRECISION,
    "remarks" TEXT,
    "status" TEXT NOT NULL DEFAULT 'VERIFIED',
    "createdById" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifyNote" TEXT,
    "signatureId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LmsTrainingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsTrainer" (
    "id" TEXT NOT NULL,
    "trainerNo" TEXT NOT NULL,
    "userId" TEXT,
    "name" TEXT NOT NULL,
    "organisation" TEXT,
    "qualification" TEXT,
    "experienceYears" INTEGER,
    "subjects" TEXT[],
    "courseCodes" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "validUntil" TIMESTAMP(3),
    "remarks" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "signatureId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsTrainer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsJobDescription" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "isLatestVersion" BOOLEAN NOT NULL DEFAULT true,
    "title" TEXT NOT NULL,
    "departmentId" TEXT,
    "reportsTo" TEXT,
    "purpose" TEXT,
    "responsibilities" TEXT[],
    "qualification" TEXT,
    "experience" TEXT,
    "courseIds" TEXT[],
    "curriculumIds" TEXT[],
    "dueWithinDays" INTEGER NOT NULL DEFAULT 30,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "signatureId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsJobDescription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsJobAssignment" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "assignedById" TEXT,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acceptedAt" TIMESTAMP(3),
    "signatureId" TEXT,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,

    CONSTRAINT "LmsJobAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsInductionTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "departmentId" TEXT,
    "items" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsInductionTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsInduction" (
    "id" TEXT NOT NULL,
    "inductionNo" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "templateName" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "createdById" TEXT,
    "completedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "signatureId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LmsInduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsInductionItem" (
    "id" TEXT NOT NULL,
    "inductionId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "area" TEXT,
    "courseId" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "remarks" TEXT,
    "acknowledgedAt" TIMESTAMP(3),

    CONSTRAINT "LmsInductionItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsBankQuestion" (
    "id" TEXT NOT NULL,
    "questionNo" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL DEFAULT 'MEDIUM',
    "type" "LmsQuestionType" NOT NULL DEFAULT 'SINGLE',
    "prompt" TEXT NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 1,
    "explanation" TEXT,
    "options" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "timesUsed" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsBankQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsTrainingNeed" (
    "id" TEXT NOT NULL,
    "needNo" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'REQUEST',
    "sourceId" TEXT,
    "sourceNumber" TEXT,
    "courseId" TEXT,
    "userIds" TEXT[],
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "neededBy" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionReason" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsTrainingNeed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsAnnualPlan" (
    "id" TEXT NOT NULL,
    "planNo" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "departmentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "signatureId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsAnnualPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsAnnualPlanItem" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "courseId" TEXT,
    "needId" TEXT,
    "audience" TEXT,
    "month" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "sessionId" TEXT,
    "completedOn" TIMESTAMP(3),
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LmsAnnualPlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsEffectivenessCheck" (
    "id" TEXT NOT NULL,
    "checkNo" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "userId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "evaluatorId" TEXT,
    "dueDate" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "method" TEXT,
    "findings" TEXT,
    "evaluatedById" TEXT,
    "evaluatedAt" TIMESTAMP(3),
    "signatureId" TEXT,
    "lastNoticeAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LmsEffectivenessCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LmsCourseRule" (
    "courseCode" TEXT NOT NULL,
    "effectivenessDays" INTEGER,
    "effectivenessFrom" TIMESTAMP(3),
    "retrainOnRevision" BOOLEAN NOT NULL DEFAULT true,
    "retrainDays" INTEGER NOT NULL DEFAULT 15,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LmsCourseRule_pkey" PRIMARY KEY ("courseCode")
);

-- CreateIndex
CREATE UNIQUE INDEX "LmsTrainingRecord_recordNo_key" ON "LmsTrainingRecord"("recordNo");

-- CreateIndex
CREATE INDEX "LmsTrainingRecord_userId_completedAt_idx" ON "LmsTrainingRecord"("userId", "completedAt");

-- CreateIndex
CREATE INDEX "LmsTrainingRecord_enrollmentId_idx" ON "LmsTrainingRecord"("enrollmentId");

-- CreateIndex
CREATE INDEX "LmsTrainingRecord_status_idx" ON "LmsTrainingRecord"("status");

-- CreateIndex
CREATE UNIQUE INDEX "LmsTrainer_trainerNo_key" ON "LmsTrainer"("trainerNo");

-- CreateIndex
CREATE UNIQUE INDEX "LmsTrainer_userId_key" ON "LmsTrainer"("userId");

-- CreateIndex
CREATE INDEX "LmsTrainer_status_idx" ON "LmsTrainer"("status");

-- CreateIndex
CREATE INDEX "LmsJobDescription_status_idx" ON "LmsJobDescription"("status");

-- CreateIndex
CREATE UNIQUE INDEX "LmsJobDescription_code_version_key" ON "LmsJobDescription"("code", "version");

-- CreateIndex
CREATE INDEX "LmsJobAssignment_userId_status_idx" ON "LmsJobAssignment"("userId", "status");

-- CreateIndex
CREATE INDEX "LmsJobAssignment_jobId_idx" ON "LmsJobAssignment"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "LmsInduction_inductionNo_key" ON "LmsInduction"("inductionNo");

-- CreateIndex
CREATE INDEX "LmsInduction_userId_idx" ON "LmsInduction"("userId");

-- CreateIndex
CREATE INDEX "LmsInduction_status_idx" ON "LmsInduction"("status");

-- CreateIndex
CREATE INDEX "LmsInductionItem_inductionId_idx" ON "LmsInductionItem"("inductionId");

-- CreateIndex
CREATE UNIQUE INDEX "LmsBankQuestion_questionNo_key" ON "LmsBankQuestion"("questionNo");

-- CreateIndex
CREATE INDEX "LmsBankQuestion_status_topic_idx" ON "LmsBankQuestion"("status", "topic");

-- CreateIndex
CREATE UNIQUE INDEX "LmsTrainingNeed_needNo_key" ON "LmsTrainingNeed"("needNo");

-- CreateIndex
CREATE INDEX "LmsTrainingNeed_status_idx" ON "LmsTrainingNeed"("status");

-- CreateIndex
CREATE INDEX "LmsTrainingNeed_sourceId_idx" ON "LmsTrainingNeed"("sourceId");

-- CreateIndex
CREATE UNIQUE INDEX "LmsAnnualPlan_planNo_key" ON "LmsAnnualPlan"("planNo");

-- CreateIndex
CREATE INDEX "LmsAnnualPlan_year_idx" ON "LmsAnnualPlan"("year");

-- CreateIndex
CREATE INDEX "LmsAnnualPlanItem_planId_idx" ON "LmsAnnualPlanItem"("planId");

-- CreateIndex
CREATE UNIQUE INDEX "LmsEffectivenessCheck_checkNo_key" ON "LmsEffectivenessCheck"("checkNo");

-- CreateIndex
CREATE INDEX "LmsEffectivenessCheck_status_dueDate_idx" ON "LmsEffectivenessCheck"("status", "dueDate");

-- CreateIndex
CREATE INDEX "LmsEffectivenessCheck_evaluatorId_idx" ON "LmsEffectivenessCheck"("evaluatorId");

-- CreateIndex
CREATE UNIQUE INDEX "LmsEffectivenessCheck_enrollmentId_cycle_key" ON "LmsEffectivenessCheck"("enrollmentId", "cycle");

-- CreateIndex
CREATE UNIQUE INDEX "LmsClassroomSession_sessionNo_key" ON "LmsClassroomSession"("sessionNo");

-- AddForeignKey
ALTER TABLE "LmsJobAssignment" ADD CONSTRAINT "LmsJobAssignment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "LmsJobDescription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LmsInductionItem" ADD CONSTRAINT "LmsInductionItem_inductionId_fkey" FOREIGN KEY ("inductionId") REFERENCES "LmsInduction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LmsAnnualPlanItem" ADD CONSTRAINT "LmsAnnualPlanItem_planId_fkey" FOREIGN KEY ("planId") REFERENCES "LmsAnnualPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

