import { Prisma } from '@prisma/client';
import { hasDelegatedAccess, visitShortlistStops, type VisitPropertySnapshot } from '@brokeriq/shared';
import type { RequestUser } from '../../common/decorators';
import { requireOrg } from '../../common/utils';
import { inventoryDetailScope } from '../inventory/inventory-access.service';

type Visit = { propertySnapshot: Prisma.JsonValue; address: string | null; inventoryId?: string | null };

/** Re-check persisted visit facts against current access before returning any snapshot. */
export async function projectVisitPropertyPrivacy<T extends Visit>(
  db: Pick<Prisma.TransactionClient, 'inventoryItem'>,
  visits: T[],
  user: RequestUser,
  enrich = false,
): Promise<Array<T & { inventoryDetailsRestricted?: boolean }>> {
  const agent = user.role === 'BROKER_AGENT';
  const limited = !hasDelegatedAccess(user, 'inventory', 'view') || (!!user.delegatedActor && !user.delegatedPermissions?.includes('inventory:view'));
  if (!agent && !limited && !enrich) return visits;
  const snapshots = visits.map((visit) => visit.propertySnapshot as (VisitPropertySnapshot & { kind?: string }) | null);
  const ids = [
    ...new Set(
      visits
        .flatMap((visit, i) => [
          ...(visit.inventoryId ? [visit.inventoryId] : []),
          ...(snapshots[i]?.kind === 'INVENTORY' ? [snapshots[i]?.id, ...visitShortlistStops(snapshots[i]).map((stop) => stop.id)] : []),
        ])
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const rows =
    limited || !ids.length
      ? []
      : await db.inventoryItem.findMany({
          where: { id: { in: ids }, organizationId: requireOrg(user), deletedAt: null },
          select: { id: true, sector: true, houseNo: true, directionsUrl: true },
        });
  const permitted =
    agent && ids.length && !limited
      ? await db.inventoryItem.findMany({
          where: { id: { in: ids }, organizationId: requireOrg(user), deletedAt: null, ...inventoryDetailScope(user.id) },
          select: { id: true },
        })
      : rows;
  const fullIds = new Set(permitted.map((row) => row.id));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const hidden = (id?: string | null) => limited || (agent && (!id || !fullIds.has(id)));
  const projectStop = (stop: Record<string, any>) => {
    const row = byId.get(stop.id);
    if (hidden(stop.id)) {
      // A whitelist also removes unknown historical fields, notes, media and coordinates.
      return {
        kind: stop.kind,
        id: stop.id,
        title: row?.sector || 'Property',
        sector: row?.sector ?? null,
        purpose: stop.purpose,
        bhk: stop.bhk,
        price: stop.price,
        availability: stop.availability,
        address: null,
        houseNo: null,
        unitLabel: null,
        floor: null,
        directionsUrl: null,
      };
    }
    return enrich && row ? { ...stop, houseNo: row.houseNo, directionsUrl: row.directionsUrl || stop.directionsUrl } : stop;
  };
  return visits.map((visit, i) => {
    const snapshot = snapshots[i];
    const inventoryLinked = snapshot?.kind === 'INVENTORY' || Boolean(visit.inventoryId);
    if (!inventoryLinked) return visit;
    const stops = snapshot?.kind === 'INVENTORY' ? visitShortlistStops(snapshot) : [];
    const hideVisit = hidden(visit.inventoryId ?? snapshot?.id) || stops.some((stop) => hidden(stop.id));
    return {
      ...visit,
      inventoryDetailsRestricted: hideVisit,
      ...(hideVisit ? { address: null, listing: null } : {}),
      ...(snapshot
        ? {
            propertySnapshot: {
              ...projectStop({ ...snapshot, id: snapshot.id ?? visit.inventoryId }),
              ...(Array.isArray(snapshot.shortlistedPropertyIds) &&
              snapshot.shortlistedPropertyIds.length <= 20 &&
              snapshot.shortlistedPropertyIds.every((id) => typeof id === 'string' && id.trim().length > 0 && id.length <= 100)
                ? { shortlistedPropertyIds: snapshot.shortlistedPropertyIds }
                : {}),
              ...(snapshot.stops ? { stops: snapshot.stops.map((stop) => projectStop(stop)) } : {}),
            },
          }
        : {}),
    } as T;
  });
}
