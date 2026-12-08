-- Existing invitation grants stay month-based; only newly reviewed grants set grantDays.
ALTER TABLE "BrokerInvite" ADD COLUMN "grantDays" INTEGER;
ALTER TABLE "BrokerInvite" ADD CONSTRAINT "BrokerInvite_grantDays_check" CHECK ("grantDays" IS NULL OR "grantDays" BETWEEN 1 AND 1825);
CREATE TABLE "BrokerInviteDelivery" (
  "id" TEXT NOT NULL,
  "inviteId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'SENDING',
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "errorCode" TEXT,
  CONSTRAINT "BrokerInviteDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BrokerInviteDelivery_status_check" CHECK ("status" IN ('SENDING','ACCEPTED','FAILED','UNCERTAIN')),
  CONSTRAINT "BrokerInviteDelivery_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "BrokerInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BrokerInviteDelivery_inviteId_idempotencyKey_key" ON "BrokerInviteDelivery"("inviteId", "idempotencyKey");
CREATE INDEX "BrokerInviteDelivery_inviteId_requestedAt_idx" ON "BrokerInviteDelivery"("inviteId", "requestedAt");
