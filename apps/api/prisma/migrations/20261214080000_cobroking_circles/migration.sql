-- AlterTable
ALTER TABLE "CoBrokeRequest" ADD COLUMN     "networkId" TEXT;

-- CreateTable
CREATE TABLE "CoBrokeNetwork" (
    "id" TEXT NOT NULL,
    "ownerOrgId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoBrokeNetwork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoBrokeMember" (
    "id" TEXT NOT NULL,
    "networkId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "invitedById" TEXT NOT NULL,
    "acceptedById" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoBrokeMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoBrokeSubmission" (
    "id" TEXT NOT NULL,
    "networkId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "submittedById" TEXT NOT NULL,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoBrokeSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoBrokeNetwork_ownerOrgId_status_idx" ON "CoBrokeNetwork"("ownerOrgId", "status");

-- CreateIndex
CREATE INDEX "CoBrokeMember_organizationId_status_idx" ON "CoBrokeMember"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CoBrokeMember_networkId_organizationId_key" ON "CoBrokeMember"("networkId", "organizationId");

-- CreateIndex
CREATE INDEX "CoBrokeSubmission_networkId_status_idx" ON "CoBrokeSubmission"("networkId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CoBrokeSubmission_networkId_listingId_key" ON "CoBrokeSubmission"("networkId", "listingId");

-- AddForeignKey
ALTER TABLE "CoBrokeRequest" ADD CONSTRAINT "CoBrokeRequest_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "CoBrokeNetwork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeNetwork" ADD CONSTRAINT "CoBrokeNetwork_ownerOrgId_fkey" FOREIGN KEY ("ownerOrgId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeMember" ADD CONSTRAINT "CoBrokeMember_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "CoBrokeNetwork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeMember" ADD CONSTRAINT "CoBrokeMember_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeSubmission" ADD CONSTRAINT "CoBrokeSubmission_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "CoBrokeNetwork"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeSubmission" ADD CONSTRAINT "CoBrokeSubmission_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeSubmission" ADD CONSTRAINT "CoBrokeSubmission_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

