-- Additive links only: no existing owner, listing, tenancy or financial history is rewritten.
ALTER TABLE "InventoryItem" ADD COLUMN "ownerRecordId" TEXT;
ALTER TABLE "Tenancy" ADD COLUMN "inventoryId" TEXT, ADD COLUMN "terms" JSONB, ADD COLUMN "operations" JSONB, ADD COLUMN "privacyInventoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "InventoryItem_organizationId_ownerRecordId_idx" ON "InventoryItem"("organizationId", "ownerRecordId");
CREATE INDEX "Tenancy_organizationId_inventoryId_status_idx" ON "Tenancy"("organizationId", "inventoryId", "status");
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_ownerRecordId_fkey" FOREIGN KEY ("ownerRecordId") REFERENCES "Owner"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Tenancy" ADD CONSTRAINT "Tenancy_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
