'use client';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import type { LedgerItem } from '@brokeriq/shared';

export function useInventoryAccessClock(items: readonly LedgerItem[]) {
  const [, tick] = useState(0);
  const now = Date.now();
  const deadlines = items.map((item) => Date.parse(item.detailAccessExpiresAt ?? '')).filter((value) => Number.isFinite(value) && value > now);
  const deadline = Math.min(...deadlines);
  useEffect(() => {
    const refresh = () => tick((value) => value + 1);
    const timer = Number.isFinite(deadline) && deadline > Date.now() ? setTimeout(refresh, Math.min(2147483647, deadline - Date.now() + 1)) : undefined;
    const subscription = AppState.addEventListener('change', refresh);
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [deadline]);
  return Date.now();
}
