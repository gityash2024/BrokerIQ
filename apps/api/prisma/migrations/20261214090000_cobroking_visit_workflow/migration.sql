-- CreateTable
CREATE TABLE "CoBrokeVisit" (
    "requestKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "networkId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "requesterOrgId" TEXT NOT NULL,
    "propertyOrgId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 60,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "dispatchMode" TEXT NOT NULL DEFAULT 'ASSISTED',
    "state" TEXT NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "payoutPaise" INTEGER NOT NULL,
    "payerOrgId" TEXT NOT NULL,
    "terms" TEXT NOT NULL,
    "requesterApprovedById" TEXT,
    "propertyApprovedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "dispatchedRounds" INTEGER NOT NULL DEFAULT 0,
    "acceptedUserId" TEXT,
    "acceptedOrgId" TEXT,
    "acceptedAt" TIMESTAMP(3),
    "clientContactApproved" BOOLEAN NOT NULL DEFAULT false,
    "proofVerifiedAt" TIMESTAMP(3),
    "outcome" TEXT,
    "outcomeNote" TEXT,
    "outcomeAt" TIMESTAMP(3),
    "ownerConfirmedAt" TIMESTAMP(3),
    "ownerConfirmedById" TEXT,
    "ownerConfirmationEvidence" TEXT,
    "disputeReason" TEXT,
    "clearedAt" TIMESTAMP(3),
    "overdueNotifiedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoBrokeVisit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoBrokeVisitOffer" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "visitRevision" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'OFFERED',
    "termsSnapshot" JSONB NOT NULL,
    "offeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "declinedAt" TIMESTAMP(3),

    CONSTRAINT "CoBrokeVisitOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoBrokeDuty" (
    "id" TEXT NOT NULL,
    "networkId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "optedIn" BOOLEAN NOT NULL DEFAULT false,
    "onDuty" BOOLEAN NOT NULL DEFAULT false,
    "breakUntil" TIMESTAMP(3),
    "maxActive" INTEGER NOT NULL DEFAULT 1,
    "maxDaily" INTEGER NOT NULL DEFAULT 6,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "locationAt" TIMESTAMP(3),
    "locationConsentAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoBrokeDuty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoBrokeVisitProof" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "visitRevision" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "challengeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "clientOtpHash" TEXT,
    "clientOtpExpiresAt" TIMESTAMP(3),
    "clientOtpAttempts" INTEGER NOT NULL DEFAULT 0,
    "otpVerifiedAt" TIMESTAMP(3),
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "accuracyMeters" DOUBLE PRECISION,
    "mediaId" TEXT,
    "livenessReference" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "exceptionById" TEXT,
    "exceptionReason" TEXT,
    "exceptionEvidence" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoBrokeVisitProof_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoBrokeVisitPayout" (
    "id" TEXT NOT NULL,
    "visitId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "payeeOrgId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'PENDING',
    "targetAt" TIMESTAMP(3) NOT NULL,
    "overdueAt" TIMESTAMP(3) NOT NULL,
    "proofMediaId" TEXT,
    "paymentReference" TEXT,
    "paidAt" TIMESTAMP(3),
    "recordedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoBrokeVisitPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CoBrokeVisit_requesterOrgId_scheduledAt_idx" ON "CoBrokeVisit"("requesterOrgId", "scheduledAt");

-- CreateIndex
CREATE INDEX "CoBrokeVisit_propertyOrgId_scheduledAt_idx" ON "CoBrokeVisit"("propertyOrgId", "scheduledAt");

-- CreateIndex
CREATE INDEX "CoBrokeVisit_state_dueAt_idx" ON "CoBrokeVisit"("state", "dueAt");

-- CreateIndex
CREATE INDEX "CoBrokeVisit_acceptedUserId_scheduledAt_idx" ON "CoBrokeVisit"("acceptedUserId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "CoBrokeVisit_requesterOrgId_requestKey_key" ON "CoBrokeVisit"("requesterOrgId", "requestKey");

-- CreateIndex
CREATE INDEX "CoBrokeVisitOffer_userId_state_expiresAt_idx" ON "CoBrokeVisitOffer"("userId", "state", "expiresAt");

-- CreateIndex
CREATE INDEX "CoBrokeVisitOffer_visitId_state_idx" ON "CoBrokeVisitOffer"("visitId", "state");

-- CreateIndex
CREATE INDEX "CoBrokeVisitOffer_userId_acceptedAt_idx" ON "CoBrokeVisitOffer"("userId", "acceptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "CoBrokeVisitOffer_visitId_visitRevision_round_userId_key" ON "CoBrokeVisitOffer"("visitId", "visitRevision", "round", "userId");

-- CreateIndex
CREATE INDEX "CoBrokeDuty_networkId_onDuty_optedIn_idx" ON "CoBrokeDuty"("networkId", "onDuty", "optedIn");

-- CreateIndex
CREATE UNIQUE INDEX "CoBrokeDuty_networkId_userId_key" ON "CoBrokeDuty"("networkId", "userId");

-- CreateIndex
CREATE INDEX "CoBrokeVisitProof_visitId_visitRevision_idx" ON "CoBrokeVisitProof"("visitId", "visitRevision");

-- CreateIndex
CREATE INDEX "CoBrokeVisitProof_userId_expiresAt_idx" ON "CoBrokeVisitProof"("userId", "expiresAt");

-- CreateIndex
CREATE INDEX "CoBrokeVisitPayout_organizationId_state_targetAt_idx" ON "CoBrokeVisitPayout"("organizationId", "state", "targetAt");

-- CreateIndex
CREATE INDEX "CoBrokeVisitPayout_payeeOrgId_state_idx" ON "CoBrokeVisitPayout"("payeeOrgId", "state");

-- CreateIndex
CREATE INDEX "CoBrokeVisitPayout_visitId_idx" ON "CoBrokeVisitPayout"("visitId");

-- AddForeignKey
ALTER TABLE "CoBrokeVisit" ADD CONSTRAINT "CoBrokeVisit_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "CoBrokeNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeVisitOffer" ADD CONSTRAINT "CoBrokeVisitOffer_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "CoBrokeVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeDuty" ADD CONSTRAINT "CoBrokeDuty_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "CoBrokeNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeVisitProof" ADD CONSTRAINT "CoBrokeVisitProof_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "CoBrokeVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoBrokeVisitPayout" ADD CONSTRAINT "CoBrokeVisitPayout_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "CoBrokeVisit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

