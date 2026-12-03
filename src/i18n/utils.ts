import {
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  type SupportedLanguage,
} from '@/config/site';
import { locales, ui } from './config';

export function languageOf(locale: string | undefined): SupportedLanguage {
  return (
    SUPPORTED_LANGUAGES.find((lang) => lang === locale) ?? DEFAULT_LANGUAGE
  );
}

export function useTranslations(lang: SupportedLanguage) {
  return (key: keyof (typeof ui)[SupportedLanguage]): string => ui[lang][key];
}

export function getLocale(lang: SupportedLanguage): string {
  return locales[lang];
}

export function formatDate(date: Date, lang: SupportedLanguage): string {
  return date.toLocaleDateString(getLocale(lang), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function getOgLocale(lang: SupportedLanguage): string {
  return getLocale(lang).replace('-', '_');
}
