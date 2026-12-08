import type { Metadata, Viewport } from 'next';

export const metadata: Metadata = {
  title: 'Plan Familie',
  robots: { index: false, follow: false },
  manifest: '/f-manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Familie', statusBarStyle: 'default' },
  icons: { apple: '/api/f/icon?s=180' },
};

export const viewport: Viewport = {
  themeColor: '#6D28D9',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
