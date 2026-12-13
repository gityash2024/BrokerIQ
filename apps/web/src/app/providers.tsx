'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { hasDelegatedAccess, moduleAllowed, type PublicConfig } from '@brokeriq/shared';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ConfigProvider, useConfig } from '@/lib/config';
import { ApiError, registerAuthCacheReset } from '@/lib/api';
import { FeedbackWidget } from '@/components/feedback/feedback-widget';
import { AssistantWidget } from '@/components/assistant/assistant';
import { I18nProvider } from '@/lib/i18n';
import { installNavigationHistory } from '@/lib/navigation';
import { installGlobalErrorHandlers } from '@/lib/report-error';
import { captureReferral } from '@/lib/referral';
import { WorkspaceListJump } from '@/components/ui/list-jump';
import { RequestLoader } from '@/components/ui/request-loader';
import { WebPushPrompt } from '@/components/site/web-push';

export function Providers({ children, config }: { children: React.ReactNode; config: PublicConfig | null }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            refetchOnWindowFocus: false,
            retry: (count, err) => !(err instanceof ApiError && [401, 403, 404, 424].includes(err.status)) && count < 2,
          },
        },
      }),
  );
  useEffect(() => {
    installGlobalErrorHandlers();
    captureReferral();
    return installNavigationHistory();
  }, []);
  useEffect(() => {
    const reset = () => qc.clear();
    const unregister = registerAuthCacheReset(reset);
    const crossTab = (event: StorageEvent) => {
      if (event.key === 'biq.auth') reset();
    };
    window.addEventListener('storage', crossTab);
    return () => {
      unregister();
      window.removeEventListener('storage', crossTab);
    };
  }, [qc]);
  return (
    <QueryClientProvider client={qc}>
      <ConfigProvider initial={config}>
        <AuthProvider>
          <I18nProvider>
            {children}
            <RequestLoader />
            <WorkspaceListJump />
            <OptionalWidgets />
            <Toaster position="top-center" richColors closeButton />
          </I18nProvider>
        </AuthProvider>
      </ConfigProvider>
    </QueryClientProvider>
  );
}

function OptionalWidgets() {
  const pathname = usePathname();
  const config = useConfig();
  const { user } = useAuth();
  const role = user?.role ?? '';
  const assistantRole = role === 'PROPERTY_OWNER' ? 'USER' : role === 'SUB_BROKER_ADMIN' ? 'BROKER_ADMIN' : role;
  const assistantScope = JSON.stringify([user?.id, role, user?.organization?.id, user?.delegatedPermissions, user?.rolePermissions]);

  if (pathname.startsWith('/client-properties/')) return null;
  return (
    <>
      {user && hasDelegatedAccess(user, 'assistant', 'view') && moduleAllowed(config.modules, 'assistant', assistantRole) && (
        <AssistantWidget key={assistantScope} />
      )}
      {moduleAllowed(config.modules, 'web_push', role) && <WebPushPrompt />}
      {moduleAllowed(config.modules, 'legacy', role) && <FeedbackWidget />}
    </>
  );
}
