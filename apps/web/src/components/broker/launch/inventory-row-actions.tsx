'use client';

import * as DM from '@radix-ui/react-dropdown-menu';
import { MoreHorizontal } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { hasDelegatedAccess, type LedgerItem } from '@brokeriq/shared';
import { useAuth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { InventoryStatusActions } from './inventory-status-actions';
import { InventoryRecordActions } from './inventory-record-actions';

/** Portal keeps row actions usable even inside a horizontally scrolling table. */
export function InventoryRowActions({
  item,
  basePath,
  isSuper,
  canPublish,
  canReviewPublication,
}: {
  item: LedgerItem;
  basePath: string;
  isSuper: boolean;
  canPublish: boolean;
  canReviewPublication: boolean;
}) {
  const { user } = useAuth();
  const router = useRouter();
  const publishLabel = item.deletedAt
    ? 'Archived'
    : item.publishedListing?.status === 'ACTIVE'
      ? 'Live · update ↗'
      : item.publishedListing?.status === 'PENDING_REVIEW'
        ? 'Pending review'
        : item.publishedListing?.status === 'REJECTED'
          ? 'Rejected · resubmit'
          : 'Publish ↗';
  return (
    <DM.Root>
      <DM.Trigger asChild>
        <Button size="sm" variant="secondary" aria-label={`Actions for ${item.propertyCode || item.houseNo || 'property'}`}>
          <MoreHorizontal className="size-4" aria-hidden /> Actions
        </Button>
      </DM.Trigger>
      <DM.Portal>
        <DM.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="inventory-row-menu z-[80] min-w-48 rounded-xl border border-line bg-surface p-1.5 text-sm text-fg shadow-xl"
          onClick={(event) => event.stopPropagation()}
        >
          <DM.Item className="inventory-menu-item" onSelect={() => router.push(`${basePath}/${encodeURIComponent(item.id)}`)}>
            View details
          </DM.Item>
          <DM.Item
            className="inventory-menu-item"
            disabled={!!item.deletedAt || !(canPublish || (canReviewPublication && item.publishedListing?.status === 'PENDING_REVIEW'))}
            onSelect={() => router.push(`${basePath}/${encodeURIComponent(item.id)}/publish`)}
          >
            {publishLabel}
          </DM.Item>
          {!isSuper && !item.deletedAt && (
            <InventoryStatusActions menu item={item} disabled={item.canEdit === false || !hasDelegatedAccess(user, 'inventory', 'edit')} />
          )}
          {!isSuper && <InventoryRecordActions menu item={item} />}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}
