ALTER TABLE "InventoryDetailAccess" ADD COLUMN "accessMode" TEXT NOT NULL DEFAULT 'FULL';
ALTER TABLE "InventoryDetailAccess" ADD CONSTRAINT "InventoryDetailAccess_accessMode_check" CHECK ("accessMode" IN ('HALF', 'FULL'));
