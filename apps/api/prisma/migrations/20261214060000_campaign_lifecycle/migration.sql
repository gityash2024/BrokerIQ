-- Existing campaigns and recipient history remain intact. New states are used only by explicit campaign actions.
ALTER TYPE "CampaignStatus" ADD VALUE 'SCHEDULED';
ALTER TYPE "CampaignStatus" ADD VALUE 'PAUSED';
ALTER TYPE "RecipientStatus" ADD VALUE 'SENDING';
ALTER TYPE "RecipientStatus" ADD VALUE 'REVIEW';
ALTER TABLE "Campaign" ADD COLUMN "scheduledAt" TIMESTAMP(3), ADD COLUMN "pausedAt" TIMESTAMP(3), ADD COLUMN "pauseReason" TEXT;
ALTER TABLE "CampaignRecipient" ADD COLUMN "claimedAt" TIMESTAMP(3);
