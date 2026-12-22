-- AlterTable
ALTER TABLE "Result" ADD COLUMN     "calcRecord" JSONB;

-- AlterTable
ALTER TABLE "ResultRevision" ADD COLUMN     "calcRecord" JSONB;

-- CreateTable
CREATE TABLE "CalcFormula" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "constants" JSONB NOT NULL DEFAULT '{}',
    "methodIds" TEXT[],
    "changeNote" TEXT NOT NULL,
    "authoredById" TEXT,
    "authoredByName" TEXT,
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalcFormula_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CalcFormula_status_idx" ON "CalcFormula"("status");

-- CreateIndex
CREATE UNIQUE INDEX "CalcFormula_code_version_key" ON "CalcFormula"("code", "version");

