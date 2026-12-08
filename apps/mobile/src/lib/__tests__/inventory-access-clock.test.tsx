import React, { useLayoutEffect } from 'react';
import { inventoryAccessNeedsRefresh, type LedgerItem } from '@brokeriq/shared';
import { useInventoryAccessClock } from '../use-inventory-access-clock';
const { act, create } = require('react-test-renderer');

let tree: any;
afterEach(() => {
  act(() => tree?.unmount());
  jest.useRealTimers();
});

it('hides timed data when the deadline passes between render and effect setup', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(1000);
  const item = { detailAccessExpiresAt: new Date(1001).toISOString() } as LedgerItem;
  let hidden = false;
  function Screen() {
    const now = useInventoryAccessClock([item]);
    hidden = inventoryAccessNeedsRefresh(item, now);
    // React can commit after the deadline used by this render.
    useLayoutEffect(() => jest.setSystemTime(1002), []);
    return null;
  }
  act(() => {
    tree = create(<Screen />);
  });
  expect(hidden).toBe(false);
  await act(async () => jest.advanceTimersByTime(0));
  expect(hidden).toBe(true);
});

it('ignores an expired cached row when scheduling the next live row deadline', async () => {
  jest.useFakeTimers();
  jest.setSystemTime(1000);
  const items = [{ detailAccessExpiresAt: new Date(999).toISOString() }, { detailAccessExpiresAt: new Date(2000).toISOString() }] as LedgerItem[];
  let hidden = false;
  function Screen() {
    const now = useInventoryAccessClock(items);
    hidden = inventoryAccessNeedsRefresh(items[1], now);
    return null;
  }
  act(() => {
    tree = create(<Screen />);
  });
  expect(hidden).toBe(false);
  await act(async () => jest.advanceTimersByTime(1001));
  expect(hidden).toBe(true);
});
