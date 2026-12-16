'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BellRing, X } from 'lucide-react';
import { api, captureAccountContext } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useConfig, useFlag } from '@/lib/config';
import { moduleAllowed } from '@brokeriq/shared';
import { browserPushOwner, browserPushSupported, disableBrowserPush, enableBrowserPush } from '@/lib/browser-push';
import { Button } from '../ui/button';

function useBrowserPush() {
  const { user, ready } = useAuth();
  const cfg = useConfig();
  const flag = useFlag('web_push');
  const role = user?.role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : (user?.role ?? '');
  const enabled = ready && !!user && flag && moduleAllowed(cfg.modules, 'web_push', role);
  const context = captureAccountContext();
  const key = ['browser-push-state', context.scope, context.revision];
  const state = useQuery({
    queryKey: key,
    queryFn: () => api<{ enabled: boolean }>('/me/push-tokens/web-state', { ownerContext: context }),
    enabled: enabled && browserPushSupported(),
    refetchOnWindowFocus: true,
  });
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  async function change(allow: boolean) {
    setBusy(true);
    setStatus('');
    try {
      await (allow ? enableBrowserPush() : disableBrowserPush());
      await client.invalidateQueries({ queryKey: key });
      setStatus(allow ? 'Browser notifications enabled.' : 'Browser notifications disabled.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Browser notifications could not be updated.');
    } finally {
      setBusy(false);
    }
  }
  return { userId: user?.id, ready, enabled, active: !!state.data?.enabled, loaded: state.isSuccess, busy, status, change };
}

export function BrowserPushSettings() {
  const push = useBrowserPush();
  if (!push.enabled) return null;
  if (!browserPushSupported()) return <p className="text-sm text-muted">This browser does not support website notifications.</p>;
  const denied = Notification.permission === 'denied';
  return (
    <section className="card mb-4 space-y-2 p-4">
      <h2 className="flex items-center gap-2 font-semibold">
        <BellRing className="size-4 text-brand-600" /> Browser notifications
      </h2>
      <p className="text-sm text-muted">
        {denied
          ? 'Allow notifications for this site in your browser settings.'
          : push.active
            ? 'Enabled for this account on this browser.'
            : 'Get your BrokerIQ notifications on this browser.'}
      </p>
      <Button
        size="sm"
        variant="secondary"
        disabled={(!push.active && denied) || !push.loaded}
        loading={push.busy}
        onClick={() => void push.change(!push.active)}
      >
        {push.active ? 'Turn off' : 'Enable on this browser'}
      </Button>
      {push.status && (
        <p role="status" className="text-sm">
          {push.status}
        </p>
      )}
    </section>
  );
}

export function WebPushPrompt() {
  const push = useBrowserPush();
  const { ready, enabled, loaded, active, userId } = push;
  const [show, setShow] = useState(false);
  const dismissKey = userId ? 'biq_push_dismissed:' + userId : '';
  useEffect(() => {
    if (!ready) return;
    // Keep this worker gate current even when the feature is disabled or the viewer logs out.
    if (!enabled || (loaded && !active)) void browserPushOwner().catch(() => undefined);
    else if (loaded && active && browserPushSupported() && Notification.permission === 'granted') void browserPushOwner(userId).catch(() => undefined);
  }, [ready, enabled, loaded, active, userId]);
  useEffect(() => {
    if (!enabled || !loaded || active || !browserPushSupported() || Notification.permission !== 'default') return;
    try {
      if (Date.now() - Number(localStorage.getItem(dismissKey)) < 14 * 86400_000) return;
    } catch {
      /* Storage can be disabled. */
    }
    const timer = setTimeout(() => setShow(true), 20000);
    return () => clearTimeout(timer);
  }, [enabled, loaded, active, dismissKey]);
  if (!enabled || !show || active) return null;
  const dismiss = () => {
    try {
      localStorage.setItem(dismissKey, String(Date.now()));
    } catch {
      /* Storage can be disabled. */
    }
    setShow(false);
  };
  return (
    <div className="fixed right-4 bottom-4 left-4 z-50 mx-auto max-w-md rounded-2xl border border-line bg-surface p-4 shadow-xl sm:left-auto">
      <button onClick={dismiss} className="absolute top-3 right-3 text-muted" aria-label="Close">
        <X className="size-4" />
      </button>
      <p className="flex items-center gap-2 font-semibold">
        <BellRing className="size-5 text-brand-600" /> Turn on browser notifications?
      </p>
      <p className="mt-1 text-sm text-muted">Get matching properties, messages and visit reminders for this account.</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" loading={push.busy} onClick={() => void push.change(true)}>
          Enable
        </Button>
        <Button size="sm" variant="ghost" onClick={dismiss}>
          Later
        </Button>
      </div>
      {push.status && (
        <p role="status" className="mt-2 text-sm">
          {push.status}
        </p>
      )}
    </div>
  );
}
