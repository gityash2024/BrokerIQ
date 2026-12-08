-- Additive only: historical PAID invoices already credited their linked commission.
ALTER TABLE "ClientInvoice" ADD COLUMN "paidAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
UPDATE "ClientInvoice" SET "paidAmount" = "total" WHERE status = 'PAID';
CREATE TABLE "ClientInvoicePayment" (
 "id" TEXT PRIMARY KEY,
 "invoiceId" TEXT NOT NULL REFERENCES "ClientInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "amount" DOUBLE PRECISION NOT NULL CHECK ("amount" > 0),
 "mode" TEXT NOT NULL,
 "reference" TEXT,
 "proofMediaId" TEXT,
 "proofSha256" TEXT,
 "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','VERIFIED','REJECTED','VOIDED')),
 "idempotencyKey" TEXT NOT NULL,
 "createdById" TEXT NOT NULL,
 "verifiedById" TEXT,
 "reviewReason" TEXT,
 "commissionDelta" DOUBLE PRECISION NOT NULL DEFAULT 0,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "verifiedAt" TIMESTAMP(3),
 "reviewedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "ClientInvoicePayment_invoiceId_idempotencyKey_key" ON "ClientInvoicePayment"("invoiceId","idempotencyKey");
CREATE UNIQUE INDEX "ClientInvoicePayment_proofMediaId_key" ON "ClientInvoicePayment"("proofMediaId");
CREATE INDEX "ClientInvoicePayment_invoiceId_createdAt_idx" ON "ClientInvoicePayment"("invoiceId","createdAt");
