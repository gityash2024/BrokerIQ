-- Keep a paid conversion's original trial as a separate dated grant. No row is rewritten.
BEGIN;
ALTER TABLE "PlanGrant" DROP CONSTRAINT "PlanGrant_source_check";
ALTER TABLE "PlanGrant" ADD CONSTRAINT "PlanGrant_source_check" CHECK ("source" IN ('MANUAL', 'ACTIVATION_TRIAL', 'SIGNUP_TRIAL'));
COMMIT;
