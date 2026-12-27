-- Module licensing and toggles. Additive only: two new tables, nothing altered.
CREATE TABLE "ModuleSetting" (
    "moduleKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ModuleSetting_pkey" PRIMARY KEY ("moduleKey")
);

CREATE TABLE "License" (
    "id" TEXT NOT NULL,
    "raw" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "licenceId" TEXT NOT NULL,
    "customer" TEXT NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "uploadedById" TEXT,
    "uploadedByName" TEXT,
    "reason" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "License_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "License_isCurrent_idx" ON "License"("isCurrent");
