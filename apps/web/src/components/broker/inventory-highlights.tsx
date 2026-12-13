'use client';
import type { ReactNode } from 'react';
import { inventoryHighlights, type LedgerItem } from '@brokeriq/shared';
import { ArrowUpDown, BadgeCheck, Images, UsersRound, Video } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
export function InventoryHighlights({ item, children, compact = false }: { item: LedgerItem; children?: ReactNode; compact?: boolean }) {
  const { t } = useI18n();
  const highlights = inventoryHighlights(item, t);
  if (!highlights.length && !children) return null;
  return (
    <div className={`mt-2 flex min-w-0 flex-wrap ${compact ? 'gap-1' : 'gap-1.5'}`}>
      {highlights.map(({ key, label, description }) => {
        const Icon =
          key === 'grade'
            ? BadgeCheck
            : key === 'lift'
              ? ArrowUpDown
              : key === 'tenant'
                ? UsersRound
                : item.videoUrls?.length && !item.photoUrls?.length
                  ? Video
                  : Images;
        return (
          <span
            key={key}
            aria-label={description ?? label}
            title={description ?? label}
            className="inline-flex max-w-full items-center gap-1 rounded-lg bg-brand-500/8 px-2 py-1 text-xs font-medium leading-4 text-brand-700 dark:text-brand-200"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            <span className="break-words">{label}</span>
          </span>
        );
      })}
      {children}
    </div>
  );
}
