-- Connected records. Additive only: one new table.

-- CreateTable
CREATE TABLE "RecordLink" (
    "id" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecordLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecordLink_targetType_targetId_idx" ON "RecordLink"("targetType", "targetId");

-- CreateIndex
CREATE UNIQUE INDEX "RecordLink_sourceType_sourceId_targetType_targetId_key" ON "RecordLink"("sourceType", "sourceId", "targetType", "targetId");
