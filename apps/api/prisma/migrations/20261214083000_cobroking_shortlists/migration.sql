-- Independent additive client options; existing sharing routes/tables remain intact.
CREATE TABLE "CoBrokeShortlist" (
 "requestKey" TEXT NOT NULL, "fingerprint" TEXT NOT NULL, "id" TEXT NOT NULL, "networkId" TEXT NOT NULL, "organizationId" TEXT NOT NULL,
 "createdById" TEXT NOT NULL, "leadId" TEXT NOT NULL, "title" TEXT NOT NULL,
 "expiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "CoBrokeShortlist_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "CoBrokeShortlistItem" (
 "id" TEXT NOT NULL,"shortlistId" TEXT NOT NULL,"listingId" TEXT NOT NULL,
 "position" INTEGER NOT NULL,"selected" BOOLEAN NOT NULL DEFAULT false,
 CONSTRAINT "CoBrokeShortlistItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CoBrokeShortlist_organizationId_createdAt_idx" ON "CoBrokeShortlist"("organizationId","createdAt");
CREATE INDEX "CoBrokeShortlist_networkId_idx" ON "CoBrokeShortlist"("networkId");
CREATE UNIQUE INDEX "CoBrokeShortlistItem_shortlistId_listingId_key" ON "CoBrokeShortlistItem"("shortlistId","listingId");
CREATE INDEX "CoBrokeShortlistItem_listingId_idx" ON "CoBrokeShortlistItem"("listingId");
ALTER TABLE "CoBrokeShortlist" ADD CONSTRAINT "CoBrokeShortlist_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "CoBrokeNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CoBrokeShortlistItem" ADD CONSTRAINT "CoBrokeShortlistItem_shortlistId_fkey" FOREIGN KEY ("shortlistId") REFERENCES "CoBrokeShortlist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "CoBrokeShortlist_organizationId_requestKey_key" ON "CoBrokeShortlist"("organizationId","requestKey");
