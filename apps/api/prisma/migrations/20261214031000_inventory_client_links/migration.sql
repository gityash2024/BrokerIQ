-- CreateTable
CREATE TABLE "InventoryClientLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "clientMutationId" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "mediaMode" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryClientLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryClientLinkItem" (
    "linkId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "InventoryClientLinkItem_pkey" PRIMARY KEY ("linkId","inventoryId")
);

-- CreateIndex
CREATE INDEX "InventoryClientLink_organizationId_createdAt_idx" ON "InventoryClientLink"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryClientLink_createdById_clientMutationId_key" ON "InventoryClientLink"("createdById", "clientMutationId");

-- CreateIndex
CREATE INDEX "InventoryClientLinkItem_inventoryId_idx" ON "InventoryClientLinkItem"("inventoryId");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryClientLinkItem_linkId_position_key" ON "InventoryClientLinkItem"("linkId", "position");

-- AddForeignKey
ALTER TABLE "InventoryClientLinkItem" ADD CONSTRAINT "InventoryClientLinkItem_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "InventoryClientLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryClientLinkItem" ADD CONSTRAINT "InventoryClientLinkItem_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

