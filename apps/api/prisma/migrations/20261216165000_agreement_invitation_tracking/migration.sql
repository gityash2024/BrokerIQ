ALTER TABLE "AgreementSignature"
ADD COLUMN "invitedAt" TIMESTAMP(3),
ADD COLUMN "inviteExpiresAt" TIMESTAMP(3),
ADD COLUMN "invitationStatus" TEXT;
