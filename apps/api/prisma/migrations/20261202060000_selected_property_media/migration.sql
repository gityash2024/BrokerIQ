CREATE TABLE "InventoryMediaGallery" (
  "id" TEXT NOT NULL,
  "inventoryId" TEXT NOT NULL,
  "mediaMode" TEXT NOT NULL,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryMediaGallery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InventoryMediaGallery_inventoryId_mediaMode_key" ON "InventoryMediaGallery"("inventoryId", "mediaMode");
ALTER TABLE "InventoryMediaGallery" ADD CONSTRAINT "InventoryMediaGallery_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
