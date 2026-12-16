-- CreateTable
CREATE TABLE "ProjectSellerAccount" (
    "projectId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "sellerName" TEXT NOT NULL,
    "liveMode" BOOLEAN NOT NULL,
    "verifiedById" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectSellerAccount_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "ProjectBookingPayment" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "liveMode" BOOLEAN NOT NULL,
    "amountPaise" BIGINT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CREATING',
    "checkoutId" TEXT,
    "intentId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectBookingPayment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBookingPayment_checkoutId_key" ON "ProjectBookingPayment"("checkoutId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectBookingPayment_intentId_key" ON "ProjectBookingPayment"("intentId");

-- CreateIndex
CREATE INDEX "ProjectBookingPayment_reservationId_createdAt_idx" ON "ProjectBookingPayment"("reservationId", "createdAt");

-- AddForeignKey
ALTER TABLE "ProjectSellerAccount" ADD CONSTRAINT "ProjectSellerAccount_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectBookingPayment" ADD CONSTRAINT "ProjectBookingPayment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "ProjectReservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


CREATE UNIQUE INDEX "ProjectBookingPayment_single_checkout"
ON "ProjectBookingPayment" ("reservationId")
WHERE "status" IN ('CREATING', 'OPEN', 'PAID', 'REVIEW');
