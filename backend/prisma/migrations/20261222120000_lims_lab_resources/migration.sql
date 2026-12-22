-- CreateTable
CREATE TABLE "LimsCounter" (
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LimsCounter_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Reagent" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "grade" TEXT,
    "lotNo" TEXT NOT NULL,
    "supplierName" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "expiryAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUARANTINE',
    "isGxp" BOOLEAN NOT NULL DEFAULT true,
    "releasedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "remarks" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reagent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceStandard" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT,
    "lotNo" TEXT NOT NULL,
    "potency" DOUBLE PRECISION NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiryAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUARANTINE',
    "storage" TEXT,
    "releasedById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReferenceStandard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StandardIssuance" (
    "id" TEXT NOT NULL,
    "referenceStandardId" TEXT NOT NULL,
    "quantity" DOUBLE PRECISION NOT NULL,
    "issuedTo" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "issuedById" TEXT,
    "issuedByName" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StandardIssuance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkingStandard" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "referenceStandardId" TEXT NOT NULL,
    "potency" DOUBLE PRECISION NOT NULL,
    "amountUsed" DOUBLE PRECISION NOT NULL,
    "preparedById" TEXT,
    "preparedByName" TEXT,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiryAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "verifiedById" TEXT,
    "verifiedByName" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkingStandard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolutionRecipe" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "instructions" TEXT NOT NULL,
    "shelfLifeDays" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "updatedById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolutionRecipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Solution" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "volume" TEXT NOT NULL,
    "preparationRecord" TEXT NOT NULL,
    "preparedById" TEXT,
    "preparedByName" TEXT,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiryAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN_USE',
    "discardedById" TEXT,
    "discardedAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Solution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SolutionReagent" (
    "id" TEXT NOT NULL,
    "solutionId" TEXT NOT NULL,
    "reagentId" TEXT NOT NULL,
    "quantityUsed" DOUBLE PRECISION,

    CONSTRAINT "SolutionReagent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabColumn" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "chemistry" TEXT NOT NULL,
    "dimensions" TEXT,
    "serialNo" TEXT NOT NULL,
    "manufacturer" TEXT,
    "status" TEXT NOT NULL DEFAULT 'AVAILABLE',
    "injections" INTEGER NOT NULL DEFAULT 0,
    "maxInjections" INTEGER NOT NULL,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabColumn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabColumnMethod" (
    "columnId" TEXT NOT NULL,
    "methodId" TEXT NOT NULL,

    CONSTRAINT "LabColumnMethod_pkey" PRIMARY KEY ("columnId","methodId")
);

-- CreateTable
CREATE TABLE "LabColumnEvent" (
    "id" TEXT NOT NULL,
    "columnId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "byId" TEXT,
    "byName" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LabColumnEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalystAuthorisation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userName" TEXT NOT NULL,
    "methodId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AUTHORISED',
    "authorisedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "grantedById" TEXT,
    "grantedByName" TEXT,
    "revokedById" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalystAuthorisation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Reagent_code_key" ON "Reagent"("code");

-- CreateIndex
CREATE INDEX "Reagent_status_idx" ON "Reagent"("status");

-- CreateIndex
CREATE INDEX "Reagent_expiryAt_idx" ON "Reagent"("expiryAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceStandard_code_key" ON "ReferenceStandard"("code");

-- CreateIndex
CREATE INDEX "ReferenceStandard_status_idx" ON "ReferenceStandard"("status");

-- CreateIndex
CREATE INDEX "ReferenceStandard_expiryAt_idx" ON "ReferenceStandard"("expiryAt");

-- CreateIndex
CREATE INDEX "StandardIssuance_referenceStandardId_idx" ON "StandardIssuance"("referenceStandardId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkingStandard_code_key" ON "WorkingStandard"("code");

-- CreateIndex
CREATE INDEX "WorkingStandard_status_idx" ON "WorkingStandard"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SolutionRecipe_code_key" ON "SolutionRecipe"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Solution_code_key" ON "Solution"("code");

-- CreateIndex
CREATE INDEX "Solution_status_idx" ON "Solution"("status");

-- CreateIndex
CREATE INDEX "SolutionReagent_reagentId_idx" ON "SolutionReagent"("reagentId");

-- CreateIndex
CREATE UNIQUE INDEX "SolutionReagent_solutionId_reagentId_key" ON "SolutionReagent"("solutionId", "reagentId");

-- CreateIndex
CREATE UNIQUE INDEX "LabColumn_code_key" ON "LabColumn"("code");

-- CreateIndex
CREATE INDEX "LabColumn_status_idx" ON "LabColumn"("status");

-- CreateIndex
CREATE INDEX "LabColumnEvent_columnId_idx" ON "LabColumnEvent"("columnId");

-- CreateIndex
CREATE INDEX "AnalystAuthorisation_methodId_idx" ON "AnalystAuthorisation"("methodId");

-- CreateIndex
CREATE UNIQUE INDEX "AnalystAuthorisation_userId_methodId_key" ON "AnalystAuthorisation"("userId", "methodId");

-- AddForeignKey
ALTER TABLE "StandardIssuance" ADD CONSTRAINT "StandardIssuance_referenceStandardId_fkey" FOREIGN KEY ("referenceStandardId") REFERENCES "ReferenceStandard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkingStandard" ADD CONSTRAINT "WorkingStandard_referenceStandardId_fkey" FOREIGN KEY ("referenceStandardId") REFERENCES "ReferenceStandard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Solution" ADD CONSTRAINT "Solution_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "SolutionRecipe"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionReagent" ADD CONSTRAINT "SolutionReagent_solutionId_fkey" FOREIGN KEY ("solutionId") REFERENCES "Solution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SolutionReagent" ADD CONSTRAINT "SolutionReagent_reagentId_fkey" FOREIGN KEY ("reagentId") REFERENCES "Reagent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabColumnMethod" ADD CONSTRAINT "LabColumnMethod_columnId_fkey" FOREIGN KEY ("columnId") REFERENCES "LabColumn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabColumnMethod" ADD CONSTRAINT "LabColumnMethod_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "TestMethod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LabColumnEvent" ADD CONSTRAINT "LabColumnEvent_columnId_fkey" FOREIGN KEY ("columnId") REFERENCES "LabColumn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalystAuthorisation" ADD CONSTRAINT "AnalystAuthorisation_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "TestMethod"("id") ON DELETE CASCADE ON UPDATE CASCADE;

