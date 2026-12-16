CREATE TYPE "RentClaimStatus" AS ENUM ('DRAFT', 'PENDING', 'VERIFIED', 'REJECTED');
ALTER TABLE "Tenancy" ADD COLUMN "rentTrackingMonth" TEXT,
  ADD COLUMN "rentOpeningPaise" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "RentPaymentClaim" (
  "id" TEXT NOT NULL,
  "tenancyId" TEXT NOT NULL,
  "tenantUserId" TEXT NOT NULL,
  "clientKey" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "amountPaise" INTEGER NOT NULL,
  "paidOn" TIMESTAMP(3) NOT NULL,
  "mode" TEXT NOT NULL,
  "reference" TEXT,
  "status" "RentClaimStatus" NOT NULL DEFAULT 'DRAFT',
  "proofMediaId" TEXT,
  "proofSha256" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RentPaymentClaim_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RentPaymentClaim_tenancyId_fkey" FOREIGN KEY ("tenancyId")
    REFERENCES "Tenancy"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "RentPaymentClaim_tenancyId_tenantUserId_clientKey_key"
ON "RentPaymentClaim"("tenancyId", "tenantUserId", "clientKey");
CREATE INDEX "RentPaymentClaim_tenancyId_status_month_idx" ON "RentPaymentClaim"("tenancyId", "status", "month");

ALTER TABLE "RentPayment" ADD COLUMN "claimId" TEXT,
  ADD CONSTRAINT "RentPayment_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "RentPaymentClaim"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "RentPayment_claimId_key" ON "RentPayment"("claimId");
DROP INDEX "RentPayment_tenancyId_month_key";
CREATE INDEX "RentPayment_tenancyId_month_idx" ON "RentPayment"("tenancyId", "month");
CREATE UNIQUE INDEX "RentPayment_legacy_entry_per_month" ON "RentPayment"("tenancyId", "month") WHERE "claimId" IS NULL;
