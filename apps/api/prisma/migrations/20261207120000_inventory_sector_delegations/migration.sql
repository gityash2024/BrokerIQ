-- CreateTable
CREATE TABLE "InventorySectorDelegation" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "sector" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'SECTOR',
    "selectionVersion" TEXT NOT NULL,
    "reviewedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "editAllowed" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "InventorySectorDelegation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventorySectorAccessItem" (
    "delegationId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "inventoryRevision" INTEGER NOT NULL,

    CONSTRAINT "InventorySectorAccessItem_pkey" PRIMARY KEY ("delegationId","inventoryId")
);

-- CreateIndex
CREATE INDEX "InventorySectorDelegation_organizationId_sector_idx" ON "InventorySectorDelegation"("organizationId", "sector");

-- CreateIndex
CREATE INDEX "InventorySectorDelegation_agentId_expiresAt_idx" ON "InventorySectorDelegation"("agentId", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "InventorySectorDelegation_batchId_agentId_key" ON "InventorySectorDelegation"("batchId", "agentId");

-- CreateIndex
CREATE INDEX "InventorySectorAccessItem_inventoryId_idx" ON "InventorySectorAccessItem"("inventoryId");

-- AddForeignKey
ALTER TABLE "InventorySectorDelegation" ADD CONSTRAINT "InventorySectorDelegation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventorySectorDelegation" ADD CONSTRAINT "InventorySectorDelegation_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventorySectorAccessItem" ADD CONSTRAINT "InventorySectorAccessItem_delegationId_fkey" FOREIGN KEY ("delegationId") REFERENCES "InventorySectorDelegation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventorySectorAccessItem" ADD CONSTRAINT "InventorySectorAccessItem_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "InventoryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
