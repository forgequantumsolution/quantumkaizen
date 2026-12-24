-- AlterTable
ALTER TABLE "StabilityCondition" ADD COLUMN     "kind" TEXT,
ADD COLUMN     "rhPct" DOUBLE PRECISION,
ADD COLUMN     "tempC" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "StabilityPull" ADD COLUMN     "lateReason" TEXT,
ADD COLUMN     "pulledByName" TEXT;

-- AlterTable
ALTER TABLE "StabilityStudy" ADD COLUMN     "climaticZone" TEXT,
ADD COLUMN     "proposedShelfLifeMonths" INTEGER,
ADD COLUMN     "protocolApprovedAt" TIMESTAMP(3),
ADD COLUMN     "protocolApprovedById" TEXT,
ADD COLUMN     "protocolApprovedByName" TEXT,
ADD COLUMN     "protocolNo" TEXT,
ADD COLUMN     "pullWindowDays" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "studyType" TEXT;

-- CreateTable
CREATE TABLE "StabilityExcursion" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "studyId" TEXT NOT NULL,
    "conditionId" TEXT,
    "conditionName" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "minTempC" DOUBLE PRECISION,
    "maxTempC" DOUBLE PRECISION,
    "maxRhPct" DOUBLE PRECISION,
    "description" TEXT NOT NULL,
    "impact" TEXT,
    "deviationRef" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "reportedById" TEXT,
    "reportedByName" TEXT,
    "closedById" TEXT,
    "closedByName" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StabilityExcursion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EquipmentLog" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "sampleTestId" TEXT,
    "reference" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "byId" TEXT,
    "byName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EquipmentLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringPoint" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "room" TEXT,
    "location" TEXT NOT NULL,
    "grade" TEXT,
    "waterSystem" TEXT,
    "parameters" TEXT[],
    "frequency" TEXT NOT NULL DEFAULT 'WEEKLY',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MonitoringPoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MonitoringResult" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "pointId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "parameter" TEXT NOT NULL,
    "session" TEXT,
    "value" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "alertLimit" DOUBLE PRECISION,
    "actionLimit" DOUBLE PRECISION,
    "minLimit" DOUBLE PRECISION,
    "status" TEXT NOT NULL,
    "organism" TEXT,
    "batchId" TEXT,
    "sampledAt" TIMESTAMP(3) NOT NULL,
    "lateReason" TEXT,
    "recordedById" TEXT,
    "recordedByName" TEXT,
    "excursionStatus" TEXT,
    "deviationRef" TEXT,
    "excursionNote" TEXT,
    "closedByName" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MonitoringResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaFill" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "medium" TEXT NOT NULL,
    "container" TEXT NOT NULL,
    "shift" TEXT,
    "operators" TEXT[],
    "startedOn" TIMESTAMP(3) NOT NULL,
    "unitsFilled" INTEGER NOT NULL,
    "unitsRejected" INTEGER NOT NULL,
    "unitsIncubated" INTEGER NOT NULL,
    "incubation" TEXT,
    "worstCase" TEXT,
    "interventions" TEXT[],
    "justification" TEXT,
    "status" TEXT NOT NULL DEFAULT 'INCUBATING',
    "contaminated" INTEGER,
    "readAt" TIMESTAMP(3),
    "readByName" TEXT,
    "nextDue" TIMESTAMP(3),
    "deviationRef" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaFill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StabilityExcursion_code_key" ON "StabilityExcursion"("code");

-- CreateIndex
CREATE INDEX "StabilityExcursion_studyId_idx" ON "StabilityExcursion"("studyId");

-- CreateIndex
CREATE INDEX "EquipmentLog_equipmentId_startedAt_idx" ON "EquipmentLog"("equipmentId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringPoint_code_key" ON "MonitoringPoint"("code");

-- CreateIndex
CREATE INDEX "MonitoringPoint_kind_idx" ON "MonitoringPoint"("kind");

-- CreateIndex
CREATE UNIQUE INDEX "MonitoringResult_code_key" ON "MonitoringResult"("code");

-- CreateIndex
CREATE INDEX "MonitoringResult_pointId_sampledAt_idx" ON "MonitoringResult"("pointId", "sampledAt");

-- CreateIndex
CREATE INDEX "MonitoringResult_status_idx" ON "MonitoringResult"("status");

-- CreateIndex
CREATE UNIQUE INDEX "MediaFill_code_key" ON "MediaFill"("code");

-- CreateIndex
CREATE INDEX "MediaFill_line_idx" ON "MediaFill"("line");

-- AddForeignKey
ALTER TABLE "StabilityExcursion" ADD CONSTRAINT "StabilityExcursion_studyId_fkey" FOREIGN KEY ("studyId") REFERENCES "StabilityStudy"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EquipmentLog" ADD CONSTRAINT "EquipmentLog_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MonitoringResult" ADD CONSTRAINT "MonitoringResult_pointId_fkey" FOREIGN KEY ("pointId") REFERENCES "MonitoringPoint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

