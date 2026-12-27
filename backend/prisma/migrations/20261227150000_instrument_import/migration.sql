-- Integrations: instrument result import and outbound webhooks.
-- Additive only: four new tables with their indexes and two foreign keys between
-- the new tables. No existing table, column or row is altered.
--   InstrumentImport, InstrumentImportRow  (file import record + one row per file line)
--   WebhookEndpoint, WebhookDelivery       (registered endpoints + delivery log / retry queue)

-- CreateTable
CREATE TABLE "InstrumentImport" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileSha256" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "content" BYTEA NOT NULL,
    "encoding" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'UPLOAD',
    "instrumentType" TEXT,
    "mapping" JSONB NOT NULL,
    "options" JSONB,
    "status" TEXT NOT NULL DEFAULT 'COMMITTING',
    "rowsTotal" INTEGER NOT NULL DEFAULT 0,
    "rowsMatched" INTEGER NOT NULL DEFAULT 0,
    "rowsImported" INTEGER NOT NULL DEFAULT 0,
    "rowsSkipped" INTEGER NOT NULL DEFAULT 0,
    "rowsFailed" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "signatureId" TEXT,
    "importedById" TEXT,
    "importedByName" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "InstrumentImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstrumentImportRow" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "sampleNumber" TEXT,
    "testName" TEXT,
    "parameter" TEXT,
    "rawValue" TEXT,
    "numericValue" DOUBLE PRECISION,
    "unit" TEXT,
    "instrumentCode" TEXT,
    "analysedAtRaw" TEXT,
    "analysedAt" TIMESTAMP(3),
    "analyst" TEXT,
    "status" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'SKIPPED',
    "message" TEXT,
    "sampleId" TEXT,
    "sampleTestId" TEXT,
    "resultId" TEXT,
    "evaluation" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstrumentImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEndpoint" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "secretHint" TEXT,
    "events" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "WebhookEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookDelivery" (
    "id" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "lastStatusCode" INTEGER,
    "lastError" TEXT,
    "lastDurationMs" INTEGER,
    "deliveredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstrumentImport_code_key" ON "InstrumentImport"("code");

-- CreateIndex
CREATE INDEX "InstrumentImport_fileSha256_idx" ON "InstrumentImport"("fileSha256");

-- CreateIndex
CREATE INDEX "InstrumentImport_importedAt_idx" ON "InstrumentImport"("importedAt");

-- CreateIndex
CREATE INDEX "InstrumentImport_instrumentType_importedAt_idx" ON "InstrumentImport"("instrumentType", "importedAt");

-- CreateIndex
CREATE INDEX "InstrumentImportRow_importId_idx" ON "InstrumentImportRow"("importId");

-- CreateIndex
CREATE INDEX "InstrumentImportRow_resultId_idx" ON "InstrumentImportRow"("resultId");

-- CreateIndex
CREATE INDEX "InstrumentImportRow_sampleTestId_idx" ON "InstrumentImportRow"("sampleTestId");

-- CreateIndex
CREATE INDEX "WebhookEndpoint_isActive_isDeleted_idx" ON "WebhookEndpoint"("isActive", "isDeleted");

-- CreateIndex
CREATE INDEX "WebhookDelivery_status_nextAttemptAt_idx" ON "WebhookDelivery"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "WebhookDelivery_endpointId_createdAt_idx" ON "WebhookDelivery"("endpointId", "createdAt");

-- AddForeignKey
ALTER TABLE "InstrumentImportRow" ADD CONSTRAINT "InstrumentImportRow_importId_fkey" FOREIGN KEY ("importId") REFERENCES "InstrumentImport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "WebhookEndpoint"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

