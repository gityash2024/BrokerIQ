-- Additive property provenance. Relinking a Deal cannot disclose notes from an earlier private property.
ALTER TABLE "Deal" ADD COLUMN "privacyInventoryIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "Deal" d SET "privacyInventoryIds" = ARRAY(SELECT DISTINCT scope.id FROM (
  SELECT d."inventoryId" AS id WHERE d."inventoryId" IS NOT NULL
  UNION ALL
  SELECT i.id FROM "InventoryItem" i WHERE i."publishedListingId"=d."listingId" AND i."organizationId"=d."organizationId"
) scope WHERE scope.id IS NOT NULL);
