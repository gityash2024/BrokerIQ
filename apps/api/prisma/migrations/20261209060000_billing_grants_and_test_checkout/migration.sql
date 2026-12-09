-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "checkoutKey" TEXT,
ADD COLUMN     "provider" TEXT NOT NULL DEFAULT 'RAZORPAY',
ADD COLUMN     "stripeCheckoutSessionId" TEXT,
ADD COLUMN     "stripePaymentIntentId" TEXT;

-- CreateTable
CREATE TABLE "PlanGrant" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "requestKey" TEXT,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanGrant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrganizationTrial" (
    "organizationId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrganizationTrial_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "BillingActivation" (
    "id" TEXT NOT NULL,
    "activatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cutoffAt" TIMESTAMP(3) NOT NULL,
    "actorId" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "BillingActivation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanGrant_organizationId_startsAt_endsAt_idx" ON "PlanGrant"("organizationId", "startsAt", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlanGrant_organizationId_requestKey_key" ON "PlanGrant"("organizationId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_stripeCheckoutSessionId_key" ON "Payment"("stripeCheckoutSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_organizationId_checkoutKey_key" ON "Payment"("organizationId", "checkoutKey");

-- AddForeignKey
ALTER TABLE "PlanGrant" ADD CONSTRAINT "PlanGrant_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanGrant" ADD CONSTRAINT "PlanGrant_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrganizationTrial" ADD CONSTRAINT "OrganizationTrial_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Known historical trials are claims, not fresh launch-trial eligibility.
INSERT INTO "OrganizationTrial" ("organizationId", "startsAt", "endsAt", "source", "createdAt")
SELECT "organizationId", "currentPeriodStart", "trialEndsAt", 'LEGACY_TRIAL', CURRENT_TIMESTAMP
FROM "Subscription" WHERE "trialEndsAt" IS NOT NULL
ON CONFLICT ("organizationId") DO NOTHING;
ALTER TABLE "PlanGrant" ADD CONSTRAINT "PlanGrant_interval_check" CHECK ("endsAt" > "startsAt");
ALTER TABLE "PlanGrant" ADD CONSTRAINT "PlanGrant_source_check" CHECK ("source" IN ('MANUAL', 'ACTIVATION_TRIAL'));
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_provider_check" CHECK ("provider" IN ('RAZORPAY', 'STRIPE_TEST'));
