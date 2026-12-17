ALTER TABLE "Campaign"
    ADD COLUMN "agentGrantById" TEXT,
    ADD COLUMN "agentEmailSender" TEXT,
    ADD COLUMN "agentWaSender" TEXT,
    ADD COLUMN "agentDispatched" BOOLEAN NOT NULL DEFAULT false;
