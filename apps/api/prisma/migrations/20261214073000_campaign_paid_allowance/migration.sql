-- Explicit firm-approved WhatsApp attempt allowance; never claims to change provider prices or bank spending limits.
ALTER TABLE "Campaign" ADD COLUMN "paidBudgetPaise" INTEGER, ADD COLUMN "paidUnitPaise" INTEGER, ADD COLUMN "paidReservedPaise" INTEGER NOT NULL DEFAULT 0;
