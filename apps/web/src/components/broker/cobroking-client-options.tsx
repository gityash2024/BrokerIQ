'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, MapPin, ShieldCheck, RefreshCw } from 'lucide-react';
import { coBrokePriceLabel, formatUiDate, readableValue, type CoBrokeClientOptions } from '@brokeriq/shared';
import { API_URL } from '@/lib/utils';
import { Button } from '@/components/ui/button';
const API = API_URL;
export function CoBrokeClientOptionsPage({ token }: { token: string }) {
  const [data, setData] = useState<CoBrokeClientOptions | null>(null),
    [selected, setSelected] = useState<string[]>([]),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const generation = useRef(0),
    mounted = useRef(false);
  const endpoint = API + '/api/public/cobroking-options/' + encodeURIComponent(token);
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    setLoading(true);
    setError('');
    try {
      if (!/^[a-f0-9]{48}$/.test(token)) throw Error('This link has ended. Ask your broker for a new link.');
      const r = await fetch(endpoint, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!r.ok) throw Error('This link has ended or is unavailable. Ask your broker for a new link.');
      const d = (await r.json()) as CoBrokeClientOptions;
      if (!mounted.current || id !== generation.current) return;
      setData(d);
      setSelected(d.items.filter((x) => x.selected).map((x) => x.key));
    } catch (e) {
      if (mounted.current && id === generation.current) {
        setData(null);
        setError((e as Error).message);
      }
    } finally {
      if (mounted.current && id === generation.current) setLoading(false);
    }
  }, [endpoint, token]);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);
  const save = async () => {
    if (!data || busy) return;
    const id = ++generation.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const r = await fetch(endpoint + '/choices', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys: selected, expectedRevision: data.revision }),
      });
      if (!r.ok) {
        if (r.status === 409) {
          await refresh();
          throw Error('Your choices changed in another window. Review the latest selection and save again.');
        }
        throw Error('Could not save your choices. Refresh to check current availability.');
      }
      const saved = await r.json();
      if (!mounted.current || id !== generation.current) return;
      setData({ ...data, ...saved });
      setSelected(saved.items.filter((x: { selected: boolean }) => x.selected).map((x: { key: string }) => x.key));
      setNotice('Choices saved. Your broker can now review them.');
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <main className="min-h-dvh bg-bg px-4 py-6 pb-28 sm:px-6">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-brand-600">BrokerIQ</p>
            <h1 className="mt-1 text-2xl font-semibold">Your property options</h1>
            <p className="mt-2 text-sm text-muted">Choose the properties you would like to discuss with your broker.</p>
          </div>
          <Button type="button" variant="secondary" onClick={() => void refresh()} disabled={loading || busy}>
            <RefreshCw className="size-4" /> Refresh
          </Button>
        </header>
        {loading && <p role="status">Loading current options…</p>}
        {error && (
          <div role="alert" className="card p-4 text-sm text-danger">
            {error}
          </div>
        )}
        {notice && (
          <p role="status" className="card p-4 text-sm">
            {notice}
          </p>
        )}
        {data && (
          <>
            <p className="text-xs text-muted">Available until {formatUiDate(data.expiresAt)} · Availability may change.</p>
            {!data.items.length && <p className="card p-6 text-sm text-muted">No properties are currently available here. Please check with your broker.</p>}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.items.map((p) => (
                <label
                  key={p.key}
                  className={
                    'card flex min-w-0 cursor-pointer flex-col gap-3 border p-4 ' + (selected.includes(p.key) ? 'border-brand-500 bg-brand-50' : 'border-line')
                  }
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="rounded-md bg-surface-2 px-2 py-1 text-xs font-semibold" data-no-i18n>
                      {p.propertyCode}
                    </span>
                    <input
                      type="checkbox"
                      aria-label={'Select ' + p.propertyCode}
                      checked={selected.includes(p.key)}
                      disabled={busy || loading}
                      onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, p.key] : prev.filter((k) => k !== p.key)))}
                      className="size-5 accent-brand-600"
                    />
                  </div>
                  <p className="text-xl font-semibold leading-8" data-no-i18n>
                    {coBrokePriceLabel(p.price, p.purpose)}
                  </p>
                  <p className="flex items-center gap-2 text-sm">
                    <MapPin className="size-4 shrink-0" />
                    {p.locality}
                  </p>
                  <div className="flex flex-wrap gap-2 text-xs">
                    {[
                      p.bedrooms ? `${p.bedrooms} BHK` : null,
                      readableValue(p.propertyType),
                      p.furnishing ? readableValue(p.furnishing) : null,
                      p.builtUpArea ? `${p.builtUpArea} sq ft` : null,
                    ]
                      .filter(Boolean)
                      .map((v) => (
                        <span key={v} className="rounded-md bg-surface-2 px-2 py-1">
                          {v}
                        </span>
                      ))}
                  </div>
                </label>
              ))}
            </div>
            <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 py-3 shadow-sm">
              <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
                <span className="text-sm font-medium">{selected.length} selected</span>
                <Button type="button" disabled={busy || loading} onClick={() => void save()}>
                  <Check className="size-4" />
                  {busy ? 'Saving…' : 'Save choices'}
                </Button>
              </div>
            </footer>
          </>
        )}
        <p className="flex items-start gap-2 text-xs text-muted">
          <ShieldCheck className="size-4 shrink-0" />
          Shared privately. Contact your broker to arrange a visit.
        </p>
      </div>
    </main>
  );
}
