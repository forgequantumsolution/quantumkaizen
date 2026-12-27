-- LIMS column register and usage log (docs/PHARMA-feature-completion-plan.md, item 10).
-- Additive only: four new tables and their indexes. CREATE TABLE and CREATE
-- INDEX statements only; no existing table, column or row is altered.
--   LabColumnProfile   extended register record of a column, one per "LabColumn" row
--                      (identity, dedication, life and performance limits, status)
--   LabColumnUsage     insert-only usage log of a column (one row per run; a
--                      correction is a new row naming the row it replaces)
--   LabRunConsumable   reagents, standards and solutions used in a test run
--   LabColumnConfig    settings of the register (one row, id 'default')
-- The only foreign key is between two of the new tables
-- ("LabColumnUsage"."profileId" -> "LabColumnProfile"."id"), declared inside the
-- CREATE TABLE. "LabColumn", "SampleTest", "Equipment", "Product", "TestMethod",
-- "TestDefinition", "Reagent", "ReferenceStandard", "WorkingStandard" and
-- "Solution" are referenced by plain indexed id, with no foreign key.

-- CreateTable
CREATE TABLE "LabColumnProfile" (
    "id" TEXT NOT NULL,
    "columnId" TEXT NOT NULL,
    "columnType" TEXT NOT NULL DEFAULT 'HPLC',
    "phase" TEXT NOT NULL DEFAULT 'OTHER',
    "partNo" TEXT,
    "lotNo" TEXT,
    "lengthMm" DOUBLE PRECISION,
    "innerDiameterMm" DOUBLE PRECISION,
    "particleSizeUm" DOUBLE PRECISION,
    "receivedAt" TIMESTAMP(3),
    "certificateRef" TEXT,
    "storageSolvent" TEXT,
    "storageLocation" TEXT,
    "instrumentId" TEXT,
    "instrumentCode" TEXT,
    "isDedicated" BOOLEAN NOT NULL DEFAULT false,
    "dedicatedProductId" TEXT,
    "dedicatedProductName" TEXT,
    "dedicatedMethodId" TEXT,
    "dedicatedMethodName" TEXT,
    "dedicatedTestDefinitionId" TEXT,
    "dedicatedTestName" TEXT,
    "dedicationNote" TEXT,
    "lifecycle" TEXT NOT NULL DEFAULT 'NEW',
    "statusReason" TEXT,
    "statusChangedAt" TIMESTAMP(3),
    "openingInjections" INTEGER NOT NULL DEFAULT 0,
    "maxAgeMonths" INTEGER,
    "firstUsedAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "minPlates" DOUBLE PRECISION,
    "maxTailing" DOUBLE PRECISION,
    "maxPressure" DOUBLE PRECISION,
    "pressureUnit" TEXT NOT NULL DEFAULT 'bar',
    "minResolution" DOUBLE PRECISION,
    "performanceFlagged" BOOLEAN NOT NULL DEFAULT false,
    "performanceReasons" JSONB,
    "performanceFlaggedAt" TIMESTAMP(3),
    "lifeWarningSentAt" TIMESTAMP(3),
    "siteId" TEXT,
    "createdById" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabColumnProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabColumnUsage" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "columnId" TEXT NOT NULL,
    "correctsId" TEXT,
    "correctionReason" TEXT,
    "usedAt" TIMESTAMP(3) NOT NULL,
    "analystId" TEXT,
    "analystName" TEXT,
    "instrumentId" TEXT,
    "instrumentCode" TEXT,
    "methodId" TEXT,
    "methodCode" TEXT,
    "testDefinitionId" TEXT,
    "testName" TEXT,
    "productId" TEXT,
    "productName" TEXT,
    "batchNo" TEXT,
    "sampleRef" TEXT,
    "sampleTestId" TEXT,
    "mobilePhase" TEXT,
    "injections" INTEGER NOT NULL,
    "pressureStart" DOUBLE PRECISION,
    "pressureEnd" DOUBLE PRECISION,
    "plates" DOUBLE PRECISION,
    "tailing" DOUBLE PRECISION,
    "resolution" DOUBLE PRECISION,
    "rsdPct" DOUBLE PRECISION,
    "washPerformed" BOOLEAN NOT NULL DEFAULT false,
    "washDetails" TEXT,
    "storageSolventAfter" TEXT,
    "remarks" TEXT,
    "dedicationOverride" BOOLEAN NOT NULL DEFAULT false,
    "overrideJustification" TEXT,
    "breaches" JSONB,
    "siteId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabColumnUsage_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "LabColumnUsage_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "LabColumnProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LabRunConsumable" (
    "id" TEXT NOT NULL,
    "sampleTestId" TEXT NOT NULL,
    "itemType" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "itemCode" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "lotNo" TEXT,
    "quantity" DOUBLE PRECISION,
    "unit" TEXT,
    "expiryAt" TIMESTAMP(3),
    "stockAfter" DOUBLE PRECISION,
    "purpose" TEXT,
    "withdrawsId" TEXT,
    "reason" TEXT,
    "usedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usedById" TEXT,
    "usedByName" TEXT,
    "siteId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabRunConsumable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabColumnConfig" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "phaseDefaults" JSONB NOT NULL,
    "dedicationPolicy" TEXT NOT NULL DEFAULT 'REFUSE',
    "warnPct" DOUBLE PRECISION NOT NULL DEFAULT 90,
    "trendRuns" INTEGER NOT NULL DEFAULT 5,
    "trendChangePct" DOUBLE PRECISION NOT NULL DEFAULT 10,
    "methodLimits" JSONB NOT NULL,
    "siteId" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabColumnConfig_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LabColumnProfile_columnId_key" ON "LabColumnProfile"("columnId");

-- CreateIndex
CREATE INDEX "LabColumnProfile_lifecycle_idx" ON "LabColumnProfile"("lifecycle");

-- CreateIndex
CREATE INDEX "LabColumnProfile_phase_idx" ON "LabColumnProfile"("phase");

-- CreateIndex
CREATE INDEX "LabColumnProfile_instrumentId_idx" ON "LabColumnProfile"("instrumentId");

-- CreateIndex
CREATE INDEX "LabColumnProfile_dedicatedProductId_idx" ON "LabColumnProfile"("dedicatedProductId");

-- CreateIndex
CREATE INDEX "LabColumnProfile_performanceFlagged_idx" ON "LabColumnProfile"("performanceFlagged");

-- CreateIndex
CREATE UNIQUE INDEX "LabColumnUsage_correctsId_key" ON "LabColumnUsage"("correctsId");

-- CreateIndex
CREATE INDEX "LabColumnUsage_profileId_usedAt_idx" ON "LabColumnUsage"("profileId", "usedAt");

-- CreateIndex
CREATE INDEX "LabColumnUsage_columnId_usedAt_idx" ON "LabColumnUsage"("columnId", "usedAt");

-- CreateIndex
CREATE INDEX "LabColumnUsage_sampleTestId_idx" ON "LabColumnUsage"("sampleTestId");

-- CreateIndex
CREATE INDEX "LabColumnUsage_instrumentId_idx" ON "LabColumnUsage"("instrumentId");

-- CreateIndex
CREATE UNIQUE INDEX "LabRunConsumable_withdrawsId_key" ON "LabRunConsumable"("withdrawsId");

-- CreateIndex
CREATE INDEX "LabRunConsumable_sampleTestId_idx" ON "LabRunConsumable"("sampleTestId");

-- CreateIndex
CREATE INDEX "LabRunConsumable_itemType_itemId_idx" ON "LabRunConsumable"("itemType", "itemId");

