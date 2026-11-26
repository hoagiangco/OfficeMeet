import { AuthPanel } from '@/features/auth/auth-panel';
import { getDictionary } from '@/i18n';

export default function HomePage() {
  const t = getDictionary('vi');

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-10 px-6 py-16 md:flex-row md:justify-between">
      <div className="max-w-md space-y-4">
        <span className="inline-block rounded-full bg-blue-600/10 px-3 py-1 text-xs font-medium text-blue-600 dark:text-blue-400">
          Self-hosted • WebRTC • LiveKit
        </span>
        <h1 className="text-4xl font-bold tracking-tight">{t.app.name}</h1>
        <p className="text-lg font-medium text-zinc-700 dark:text-zinc-300">{t.app.tagline}</p>
        <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
          {t.app.description}
        </p>
      </div>
      <AuthPanel />
    </main>
  );
}
