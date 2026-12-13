import { Suspense } from 'react';
import { InventoryClientLinksPage } from '@/components/broker/inventory-client-links';
export default function ClientLinks() {
  return (
    <Suspense>
      <InventoryClientLinksPage />
    </Suspense>
  );
}
