import type { Metadata } from 'next';
import { Building2 } from 'lucide-react';
import { requireSaleListings, sget } from '@/lib/server';
import { PageShell } from '@/components/site/page-shell';
import { ProjectCard } from '@/components/site/cards';
import { Empty } from '@/components/ui/misc';

export const metadata: Metadata = {
  title: 'New projects in Gurgaon',
  description: 'New launch and under-construction residential & commercial projects in Gurgaon with prices, configurations, RERA details and brochures.',
};

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ q?: string; locality?: string }> }) {
  await requireSaleListings();
  const query = await searchParams;
  const params = new URLSearchParams();
  if (typeof query.q === 'string') params.set('q', query.q.slice(0, 100));
  if (typeof query.locality === 'string') params.set('locality', query.locality.slice(0, 100));
  const projects = (await sget<any[]>(`/public/projects?${params}`, 0)) ?? [];
  return (
    <PageShell>
      <section className="mesh-hero py-16 text-white">
        <div className="container-x">
          <h1 className="font-display text-4xl font-semibold tracking-tight">New projects in Gurgaon</h1>
          <p className="mt-2 text-white/75">Browse builders, prices, availability and possession dates.</p>
        </div>
      </section>
      <div className="container-x space-y-5 py-10">
        <form className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="project-search">
            Search by project or builder
          </label>
          <input
            id="project-search"
            name="q"
            type="search"
            className="min-h-11 flex-1 rounded-lg border border-line bg-surface px-3"
            defaultValue={params.get('q') ?? ''}
            placeholder="Search by project or builder"
          />
          {!!params.get('locality') && <input name="locality" type="hidden" value={params.get('locality')!} />}
          <button className="min-h-11 rounded-lg bg-brand-600 px-4 font-semibold text-white">Search</button>
        </form>
        {projects.length ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {projects.map((p) => (
              <ProjectCard key={p.id} p={p} />
            ))}
          </div>
        ) : (
          <Empty icon={<Building2 className="size-6" />} title="No matching projects" />
        )}
      </div>
    </PageShell>
  );
}
