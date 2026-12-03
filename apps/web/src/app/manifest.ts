import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'BrokerIQ — Gurgaon Property',
    short_name: 'BrokerIQ',
    start_url: '/',
    display: 'standalone',
    background_color: '#071d1c',
    theme_color: '#0f766e',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
