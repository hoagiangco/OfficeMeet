'use client';

import { useSyncExternalStore } from 'react';
import { getDictionary, type Locale } from '@/i18n';

const STORAGE_KEY = 'om_locale';
const listeners = new Set<() => void>();

function getSnapshot(): Locale {
  if (typeof window === 'undefined') return 'vi';
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw === 'en' ? 'en' : 'vi';
}

function getServerSnapshot(): Locale {
  return 'vi';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLocale(next: Locale): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, next);
  document.documentElement.lang = next;
  for (const listener of listeners) {
    listener();
  }
}

export function useLocale() {
  const locale = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return {
    locale,
    t: getDictionary(locale),
    setLocale,
  };
}

export function LanguageSwitcher({ className = '' }: { className?: string }) {
  const { locale } = useLocale();

  return (
    <div
      className={`inline-flex items-center rounded-lg border border-zinc-300 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-700 dark:bg-zinc-900 ${className}`}
      role="group"
      aria-label="Language switcher"
    >
      <button
        type="button"
        onClick={() => setLocale('vi')}
        className={`rounded-md px-2 py-0.5 font-medium transition ${
          locale === 'vi'
            ? 'bg-blue-600 text-white'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
        }`}
      >
        VI
      </button>
      <button
        type="button"
        onClick={() => setLocale('en')}
        className={`rounded-md px-2 py-0.5 font-medium transition ${
          locale === 'en'
            ? 'bg-blue-600 text-white'
            : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
        }`}
      >
        EN
      </button>
    </div>
  );
}
