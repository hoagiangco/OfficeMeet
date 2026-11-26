import { en } from './en';
import { vi, type Dictionary } from './vi';

export type Locale = 'vi' | 'en';

const dictionaries: Record<Locale, Dictionary> = {
  vi,
  en: en as unknown as Dictionary,
};

export function getDictionary(locale: Locale = 'vi'): Dictionary {
  return dictionaries[locale] ?? vi;
}
