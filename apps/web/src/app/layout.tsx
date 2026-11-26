import type { Metadata, Viewport } from 'next';
import { PwaRegister } from '@/components/pwa-register';
import './globals.css';

export const metadata: Metadata = {
  title: 'OfficeMeet – Nền tảng họp trực tuyến tự vận hành',
  description: 'Nền tảng họp âm thanh, hình ảnh và chia sẻ màn hình tự vận hành (Self-hosted).',
  applicationName: 'OfficeMeet',
};

export const viewport: Viewport = {
  themeColor: '#2563eb',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="vi" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-zinc-50 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
