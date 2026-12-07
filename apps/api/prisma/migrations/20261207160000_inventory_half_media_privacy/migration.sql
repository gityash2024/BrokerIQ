ALTER TABLE "InventoryItem" ADD COLUMN "privacyRevision" INTEGER NOT NULL DEFAULT 1;
CREATE TABLE "InventoryHalfMedia" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "inventoryId" TEXT NOT NULL,
  "sourceUrl" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('PHOTO', 'VIDEO')),
  "privacyRevision" INTEGER NOT NULL,
  "approvedById" TEXT NOT NULL,
  "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  CONSTRAINT "InventoryHalfMedia_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "InventoryHalfMedia_inventoryId_privacyRevision_idx" ON "InventoryHalfMedia"("inventoryId", "privacyRevision");
