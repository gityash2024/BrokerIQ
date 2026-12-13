import type { Metadata } from 'next';
import { isPropertyGalleryToken } from '@brokeriq/shared';
import { sget } from '@/lib/server';
import { API_URL, SITE_URL } from '@/lib/utils';
import { PhotoGallery } from './gallery';

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const gallery = isPropertyGalleryToken(token)
    ? await sget<{ caption: string; photos: string[]; videos?: string[] }>(`/public/photo-galleries/${encodeURIComponent(token)}`, 0)
    : null;
  const lines = gallery?.caption?.split('\n') ?? [];
  const config = lines
    .find((line) => line.includes('Config:'))
    ?.split('Config:')[1]
    ?.trim();
  const title = config ? `${config} | BrokerIQ` : 'Property media | BrokerIQ';
  const description = gallery?.caption?.replace(/\s*\n\s*/g, ' · ').slice(0, 300) || 'View the property photos and videos shared by your broker.';
  const image =
    gallery && (gallery.photos.length || gallery.videos?.length) ? `${API_URL}/api/public/photo-galleries/${encodeURIComponent(token)}/preview.jpg` : null;
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      type: 'website',
      url: `${SITE_URL}/photos/${encodeURIComponent(token)}`,
      images: image ? [{ url: image, width: 1200, height: 630, type: 'image/jpeg', alt: 'Shared property preview' }] : [],
    },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, images: image ? [image] : [] },
  };
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  return <PhotoGallery token={token} />;
}
