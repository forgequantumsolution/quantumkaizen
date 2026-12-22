-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "materialType" TEXT,
ADD COLUMN     "retestMonths" INTEGER,
ADD COLUMN     "shelfLifeMonths" INTEGER,
ADD COLUMN     "storageCondition" TEXT;

-- AlterTable
ALTER TABLE "Sample" ADD COLUMN     "batchId" TEXT;

-- CreateTable
CREATE TABLE "Batch" (
    "id" TEXT NOT NULL,
    "batchNo" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "mfgDate" TIMESTAMP(3) NOT NULL,
    "expDate" TIMESTAMP(3) NOT NULL,
    "retestDate" TIMESTAMP(3),
    "size" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "status" TEXT NOT NULL DEFAULT 'QUARANTINE',
    "stockStatus" TEXT NOT NULL DEFAULT 'QUALITY_INSPECTION',
    "markets" TEXT,
    "supplierId" TEXT,
    "mfrBatchNo" TEXT,
    "mfgSite" TEXT,
    "grnNo" TEXT,
    "receivedAt" TIMESTAMP(3),
    "containers" INTEGER,
    "remarks" TEXT,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BatchComponent" (
    "parentId" TEXT NOT NULL,
    "componentId" TEXT NOT NULL,

    CONSTRAINT "BatchComponent_pkey" PRIMARY KEY ("parentId","componentId")
);

-- CreateIndex
CREATE INDEX "Batch_status_idx" ON "Batch"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Batch_productId_batchNo_key" ON "Batch"("productId", "batchNo");

-- CreateIndex
CREATE INDEX "BatchComponent_componentId_idx" ON "BatchComponent"("componentId");

-- AddForeignKey
ALTER TABLE "Sample" ADD CONSTRAINT "Sample_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchComponent" ADD CONSTRAINT "BatchComponent_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BatchComponent" ADD CONSTRAINT "BatchComponent_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

