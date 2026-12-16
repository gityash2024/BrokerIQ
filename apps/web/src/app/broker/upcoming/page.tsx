'use client';
import { ProductCatalog } from '@/components/panel/product-catalog';
import { PageHeader } from '@/components/panel/shell';

export default function Upcoming() {
  return (
    <>
      <PageHeader title="Product features" />
      <section aria-label="Workspace catalogue">
        <ProductCatalog embedded />
      </section>
    </>
  );
}
