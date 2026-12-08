import { getConfig } from '@/lib/server';
import { productGalleries } from '@/lib/product-gallery';
import { getRelease } from '@/lib/release';
import { BrokerIQLanding } from '@brokeriq/landing';
import type { Metadata } from 'next';
import { LanguagePicker } from '@/components/i18n/language-picker';
import { ThemeToggle } from '@/components/ui/theme-toggle';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'BrokerIQ — Properties, people, one workspace',
  description: 'Private inventory, Survey, PDF review, client requirements, Inbox, team access and native Android workflows for Gurugram real estate.',
};

export default async function Home() {
  const config = await getConfig();
  const release = await getRelease();

  return (
    <BrokerIQLanding
      preferences={
        <>
          <LanguagePicker />
          <ThemeToggle />
        </>
      }
      contact={{ email: config?.app.supportEmail, phone: config?.app.supportPhone, address: config?.app.officeAddress }}
      galleries={productGalleries}
      apkUrl={release?.android.url}
      checksum={release?.android.sha256}
      releaseUpdates={
        release
          ? {
              user: release.portals.publishedAt,
              broker: release.portals.publishedAt,
              android: release.android.publishedAt,
              androidBuiltAt: release.android.builtAt,
              androidVersion: release.android.version,
              androidBuild: release.android.versionCode,
            }
          : undefined
      }
    />
  );
}
