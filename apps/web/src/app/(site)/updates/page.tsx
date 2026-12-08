import Link from 'next/link';
import type { Metadata } from 'next';
import { formatUiDateTime } from '@brokeriq/shared';
import { getRelease } from '@/lib/release';
import { PageShell } from '@/components/site/page-shell';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Release updates | BrokerIQ' };
export default async function ReleaseUpdates() {
  const release = await getRelease();
  return (
    <PageShell>
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        <header className="space-y-2">
          <h1 className="font-display text-3xl font-semibold">Release updates</h1>
          <p className="text-muted">Verified releases for Web and Android. Availability is shown separately for each platform.</p>
        </header>
        {!release ? (
          <p role="status">Release information is not available yet.</p>
        ) : (
          <>
            <dl className="grid gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-muted">Web</dt>
                <dd className="font-semibold">v{release.portals.version}</dd>
                <dd className="text-sm text-muted">Published {formatUiDateTime(release.portals.publishedAt)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted">Android</dt>
                <dd className="font-semibold">
                  v{release.android.version} · Build {release.android.versionCode}
                </dd>
                <dd className="text-sm text-muted">Published {formatUiDateTime(release.android.publishedAt)}</dd>
                <dd>
                  <a href={release.android.url} className="text-sm font-semibold text-brand-600 underline">
                    Download verified APK
                  </a>
                </dd>
              </div>
            </dl>
            {release.moduleUpdates?.length ? (
              <div className="divide-y divide-line rounded-2xl border border-line bg-surface px-4">
                {[...release.moduleUpdates].reverse().map((update, index) => (
                  <article key={`${update.moduleKey}:${index}`} className="space-y-3 py-4">
                    <h2 className="font-display text-xl font-semibold" data-no-i18n>
                      {update.title}
                    </h2>
                    <div className="flex flex-wrap gap-2 text-xs text-muted">
                      {update.web && (
                        <span className="rounded-lg bg-surface-2 px-2 py-1">
                          Web v{update.web.version} · {formatUiDateTime(update.web.publishedAt)}
                        </span>
                      )}
                      {update.android && (
                        <span className="rounded-lg bg-surface-2 px-2 py-1">
                          Android Build {update.android.versionCode} · {formatUiDateTime(update.android.publishedAt)}
                        </span>
                      )}
                    </div>
                    <ul className="list-disc space-y-1 pl-5 text-sm">
                      {update.changes.map((change) => (
                        <li key={change} data-no-i18n>
                          {change}
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            ) : (
              <p className="rounded-xl bg-surface-2 p-4 text-sm text-muted">
                Module release notes will appear here after their verified deployment. No newer module release has been recorded.
              </p>
            )}
          </>
        )}
        <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-brand-600 underline">
          Back to BrokerIQ
        </Link>
      </div>
    </PageShell>
  );
}
