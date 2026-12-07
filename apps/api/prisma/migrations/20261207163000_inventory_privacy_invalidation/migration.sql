
-- All write paths (including imports/workers) invalidate old approvals when private facts or media change.
CREATE FUNCTION brokeriq_inventory_privacy_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."houseNo", NEW."unitLabel", NEW."ownerName", NEW."ownerPhone", NEW."address", NEW."notes", NEW."directionsUrl", NEW."photoUrls", NEW."videoUrls", NEW."details", NEW."sourceEntryId", NEW."sourceUnitKey", NEW."sector", NEW."floor", NEW."connectSurveyFields")
    IS DISTINCT FROM ROW(OLD."houseNo", OLD."unitLabel", OLD."ownerName", OLD."ownerPhone", OLD."address", OLD."notes", OLD."directionsUrl", OLD."photoUrls", OLD."videoUrls", OLD."details", OLD."sourceEntryId", OLD."sourceUnitKey", OLD."sector", OLD."floor", OLD."connectSurveyFields") THEN
    NEW."privacyRevision" = OLD."privacyRevision" + 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brokeriq_inventory_privacy_revision BEFORE UPDATE ON "InventoryItem" FOR EACH ROW EXECUTE FUNCTION brokeriq_inventory_privacy_revision();

CREATE FUNCTION brokeriq_inventory_contact_privacy_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() > 1 THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN
    UPDATE "InventoryItem" SET "privacyRevision" = "privacyRevision" + 1 WHERE id = OLD."inventoryId";
    RETURN OLD;
  END IF;
  UPDATE "InventoryItem" SET "privacyRevision" = "privacyRevision" + 1 WHERE id = NEW."inventoryId";
  IF TG_OP = 'UPDATE' AND OLD."inventoryId" <> NEW."inventoryId" THEN
    UPDATE "InventoryItem" SET "privacyRevision" = "privacyRevision" + 1 WHERE id = OLD."inventoryId";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER brokeriq_inventory_contact_privacy_revision AFTER INSERT OR UPDATE OR DELETE ON "InventoryContact" FOR EACH ROW EXECUTE FUNCTION brokeriq_inventory_contact_privacy_revision();
