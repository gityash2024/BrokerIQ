-- Additive: keep every existing Deal/listing/history field unchanged.
ALTER TABLE "Deal" ADD COLUMN "inventoryId" TEXT;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE TABLE "DealDocument" (
 "id" TEXT PRIMARY KEY, "dealId" TEXT NOT NULL REFERENCES "Deal"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "documentId" TEXT NOT NULL, "version" INTEGER NOT NULL CHECK ("version" > 0), "title" TEXT NOT NULL,
 "documentKey" TEXT NOT NULL, "contentType" TEXT NOT NULL, "bytes" INTEGER NOT NULL CHECK ("bytes" > 0),
 "sha256" TEXT NOT NULL, "inventoryScopeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "createdById" TEXT NOT NULL, "supersedesId" TEXT,
 "idempotencyKey" TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "DealDocument_documentKey_key" ON "DealDocument"("documentKey");
CREATE UNIQUE INDEX "DealDocument_dealId_documentId_version_key" ON "DealDocument"("dealId","documentId","version");
CREATE UNIQUE INDEX "DealDocument_dealId_idempotencyKey_key" ON "DealDocument"("dealId","idempotencyKey");
CREATE INDEX "DealDocument_dealId_createdAt_id_idx" ON "DealDocument"("dealId","createdAt","id");
CREATE INDEX "Deal_inventoryId_idx" ON "Deal"("inventoryId");
