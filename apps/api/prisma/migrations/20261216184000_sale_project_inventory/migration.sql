-- CreateEnum
CREATE TYPE "ProjectReservationStatus" AS ENUM ('REQUESTED', 'HELD', 'BOOKED', 'EXPIRED', 'DECLINED', 'CANCELLED', 'SOLD');

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "organizationId" TEXT;

-- CreateTable
CREATE TABLE "ProjectTower" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,

    CONSTRAINT "ProjectTower_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectUnit" (
    "id" TEXT NOT NULL,
    "towerId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "labelKey" TEXT NOT NULL,
    "configuration" TEXT NOT NULL,
    "floor" TEXT,
    "areaSqFt" DOUBLE PRECISION,
    "pricePaise" BIGINT NOT NULL,
    "bookingPaise" BIGINT NOT NULL,
    "isListed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProjectUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectReservation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "dealId" TEXT,
    "requestKey" TEXT NOT NULL,
    "status" "ProjectReservationStatus" NOT NULL DEFAULT 'REQUESTED',
    "pricePaise" BIGINT NOT NULL,
    "bookingPaise" BIGINT NOT NULL,
    "holdUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectReservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectTower_projectId_nameKey_key" ON "ProjectTower"("projectId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectUnit_towerId_labelKey_key" ON "ProjectUnit"("towerId", "labelKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectReservation_dealId_key" ON "ProjectReservation"("dealId");

-- CreateIndex
CREATE INDEX "ProjectReservation_organizationId_status_createdAt_idx" ON "ProjectReservation"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "ProjectReservation_unitId_status_idx" ON "ProjectReservation"("unitId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectReservation_customerId_requestKey_key" ON "ProjectReservation"("customerId", "requestKey");

-- CreateIndex
CREATE INDEX "Project_organizationId_isActive_idx" ON "Project"("organizationId", "isActive");

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectTower" ADD CONSTRAINT "ProjectTower_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectUnit" ADD CONSTRAINT "ProjectUnit_towerId_fkey" FOREIGN KEY ("towerId") REFERENCES "ProjectTower"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReservation" ADD CONSTRAINT "ProjectReservation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReservation" ADD CONSTRAINT "ProjectReservation_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "ProjectUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReservation" ADD CONSTRAINT "ProjectReservation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReservation" ADD CONSTRAINT "ProjectReservation_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectReservation" ADD CONSTRAINT "ProjectReservation_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The application expires stale holds under the unit lock before a new approval.
CREATE UNIQUE INDEX "ProjectReservation_single_allocated_unit"
ON "ProjectReservation" ("unitId")
WHERE "status" IN ('HELD', 'BOOKED', 'SOLD');
