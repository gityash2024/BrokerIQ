import type { Metadata } from 'next';
import { ShieldCheck, Clock3 } from 'lucide-react';
import type { PublicInventoryClientLink } from '@brokeriq/shared';
import { sget } from '@/lib/server';
import { ClientLinkRefresh } from '@/components/broker/client-link-refresh';
export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const metadata: Metadata = { title: 'Selected properties | BrokerIQ', robots: { index: false, follow: false }, referrer: 'no-referrer' };
export default async function ClientProperties({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = /^[a-f0-9]{48}$/.test(token) ? await sget<PublicInventoryClientLink>('/public/inventory-client-links/' + token, 0) : null;
  return (
    <main className="min-h-dvh bg-bg px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <ClientLinkRefresh />
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="mb-1 text-sm font-semibold text-brand-600">BrokerIQ</p>
            <h1 className="font-display text-2xl font-semibold sm:text-3xl">{data ? 'Your selected properties' : 'This link has ended'}</h1>
            <p className="mt-2 text-sm text-muted">
              {data ? 'Explore the properties shared with you. Details stay up to date.' : 'Ask your broker for a new property link.'}
            </p>
          </div>
          {data && (
            <p className="flex items-center gap-2 text-xs text-muted">
              <Clock3 className="size-4" /> Valid until {new Date(data.expiresAt).toLocaleDateString('en-GB')}
            </p>
          )}
        </header>
        {data && !data.properties.length && (
          <div className="card p-8 text-center text-muted">No properties are currently available on this link. Please check with your broker.</div>
        )}
        <div className="grid items-start gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {data?.properties.map((property) => (
            <article key={property.key} className="card min-w-0 overflow-hidden">
              {!!property.photos.length && (
                <div className="grid grid-cols-2 gap-1 bg-surface-2">
                  {property.photos.map((src, index) => (
                    <a key={src} href={src} target="_blank" rel="noopener noreferrer" className={index === 0 ? 'col-span-2' : ''}>
                      {/* Approved same-origin rendition; no image optimizer receives the private link. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={src}
                        alt={'Property photograph ' + (index + 1)}
                        referrerPolicy="no-referrer"
                        loading={index ? 'lazy' : 'eager'}
                        className={'w-full object-cover ' + (index === 0 ? 'aspect-[4/3]' : 'aspect-video')}
                      />
                    </a>
                  ))}
                </div>
              )}
              {!!property.videos.length && (
                <div className="space-y-2 p-3">
                  {property.videos.map((src) => (
                    <video
                      key={src}
                      src={src}
                      controls
                      playsInline
                      preload="metadata"
                      aria-label="Reviewed property video"
                      className="aspect-video w-full rounded-lg bg-black"
                    />
                  ))}
                </div>
              )}
              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="rounded-full bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700" data-no-i18n>
                    {property.propertyCode}
                  </p>
                  <span className="text-xs text-muted">Available</span>
                </div>
                <p className="text-xl font-semibold leading-8" data-no-i18n>
                  {property.caption.match(/^💰 Price: (.+)$/m)?.[1] ?? 'Price on request'}
                </p>
                <div className="space-y-2 text-sm">
                  {property.caption
                    .split('\n')
                    .filter((line) => !line.startsWith('Property ID:') && !line.startsWith('💰'))
                    .map((line) => (
                      <p key={line} data-no-i18n>
                        {line}
                      </p>
                    ))}
                </div>
                {!!property.facts.length && (
                  <details className="border-t border-line pt-3">
                    <summary className="cursor-pointer text-sm font-semibold">More property details</summary>
                    <dl className="mt-3 space-y-2 text-sm">
                      {property.facts.map((fact) => (
                        <div key={fact.label} className="flex flex-wrap justify-between gap-2">
                          <dt className="text-muted">{fact.label}</dt>
                          <dd data-no-i18n>{fact.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}
                {!property.photos.length && !property.videos.length && <p className="text-xs text-muted">Property details · Ask your broker about media</p>}
              </div>
            </article>
          ))}
        </div>
        <footer className="flex items-start gap-2 border-t border-line pt-4 text-xs text-muted">
          <ShieldCheck className="size-4 shrink-0" />
          <p>Shared privately by your broker. Availability and access may change. Please contact your broker to arrange a visit.</p>
        </footer>
      </div>
    </main>
  );
}
