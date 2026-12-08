-- Nullable creation keys retain existing invitations and legacy clients.
ALTER TABLE "BrokerInvite" ADD COLUMN "creationKey" TEXT, ADD COLUMN "creationHash" TEXT;
CREATE UNIQUE INDEX "BrokerInvite_createdById_creationKey_key" ON "BrokerInvite"("createdById", "creationKey");
-- Existing identities retain their verification policy. New bound-email signup sets this flag explicitly.
ALTER TABLE "User" ADD COLUMN "inviteEmailVerificationRequired" BOOLEAN NOT NULL DEFAULT false;
