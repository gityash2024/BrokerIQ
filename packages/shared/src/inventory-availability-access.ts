/** Explicit opt-in: this never expands the default Agent grants or changes the Agent role. */
export const ASSIGNED_INVENTORY_EDIT_GRANT = 'inventory:confirm_availability';
export function hasAssignedInventoryEditGrant(actor: { role: string; rolePermissions?: readonly string[] } | null | undefined): boolean {
  return actor?.role === 'BROKER_AGENT' && !!actor.rolePermissions?.includes(ASSIGNED_INVENTORY_EDIT_GRANT);
}
export function canEditAssignedInventory(
  actor: { id?: string; role: string; rolePermissions?: readonly string[] } | null | undefined,
  item: { assignedToId?: string | null; canEdit?: boolean; detailAccessMode?: string | null } | null | undefined,
): boolean {
  return hasAssignedInventoryEditGrant(actor) && !!actor?.id && item?.assignedToId === actor.id && item.canEdit === true && item.detailAccessMode === 'FULL';
}
