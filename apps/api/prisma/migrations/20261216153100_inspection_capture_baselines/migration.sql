UPDATE "TenancyInspection" AS outgoing
SET "moveInSnapshot" = jsonb_build_object('rooms', incoming.rooms, 'meters', incoming.meters,
  'keys', incoming.keys, 'createdAt', incoming."createdAt", 'version', incoming.version)
FROM "TenancyInspection" AS incoming
WHERE outgoing.kind = 'MOVE_OUT' AND incoming.kind = 'MOVE_IN'
  AND incoming."tenancyId" = outgoing."tenancyId" AND outgoing."moveInSnapshot" IS NULL;
