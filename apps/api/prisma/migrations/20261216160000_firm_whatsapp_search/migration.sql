ALTER TABLE "Listing" ADD COLUMN "whatsappBotEnabledAt" TIMESTAMP(3);

CREATE TABLE "FirmWhatsAppSearch" (
  "conversationId" TEXT NOT NULL,
  "filters" JSONB NOT NULL,
  "label" TEXT,
  "page" INTEGER NOT NULL DEFAULT 1,
  "shownIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "shortlistedIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "stoppedAt" TIMESTAMP(3),
  "handoffAt" TIMESTAMP(3),
  "alerts" BOOLEAN NOT NULL DEFAULT false,
  "lastAlertAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FirmWhatsAppSearch_pkey" PRIMARY KEY ("conversationId"),
  CONSTRAINT "FirmWhatsAppSearch_conversationId_fkey" FOREIGN KEY ("conversationId")
    REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "FirmWhatsAppSearch_alerts_updatedAt_idx" ON "FirmWhatsAppSearch"("alerts", "updatedAt");
