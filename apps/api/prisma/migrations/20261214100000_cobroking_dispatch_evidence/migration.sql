-- AlterTable
ALTER TABLE "CoBrokeNetwork" ADD COLUMN     "dispatchPolicy" JSONB;

-- AlterTable
ALTER TABLE "CoBrokeVisit" ADD COLUMN     "commissionSharePct" DOUBLE PRECISION,
ADD COLUMN     "propertyContactApproved" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CoBrokeVisitDocument" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoBrokeVisitDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoBrokeVisitDocument_visitId_createdAt_idx" ON "CoBrokeVisitDocument"("visitId", "createdAt");

-- AddForeignKey
ALTER TABLE "CoBrokeVisitDocument" ADD CONSTRAINT "CoBrokeVisitDocument_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "CoBrokeVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Snapshot the already agreed request share on isolated pre-dispatch drafts; no existing firm grants change.
UPDATE "CoBrokeVisit" v SET "commissionSharePct"=COALESCE((SELECT r."sharePct" FROM "CoBrokeRequest" r WHERE r.id=v."requestId"),50) WHERE v."commissionSharePct" IS NULL;
ALTER TABLE "CoBrokeVisit" ALTER COLUMN "commissionSharePct" SET NOT NULL;
