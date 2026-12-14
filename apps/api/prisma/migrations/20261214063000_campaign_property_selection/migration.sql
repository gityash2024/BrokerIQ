-- Optional reviewed client-link reference; no property details or media are copied. Existing campaigns retain their5000-recipient limit.
ALTER TABLE "Campaign" ADD COLUMN "clientLinkId" TEXT, ADD COLUMN "recipientLimit" INTEGER NOT NULL DEFAULT 5000;
