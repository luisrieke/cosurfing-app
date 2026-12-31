export type ContentLanguage = 'de' | 'en';
export type LanguagePreference = 'auto' | ContentLanguage;

/** German for a German locale ("de", "de-AT"), English for everything else. */
export function contentLanguageOf(locale: string | null | undefined): ContentLanguage {
  return /^de\b/i.test(locale ?? '') ? 'de' : 'en';
}

export function parseLanguagePreference(raw: string | null | undefined): LanguagePreference {
  return raw === 'de' || raw === 'en' ? raw : 'auto';
}

/** The first language of the browser or device. */
export function deviceLanguage(): ContentLanguage {
  const browser = typeof navigator === 'undefined' ? undefined : (navigator.languages?.[0] ?? navigator.language);
  return contentLanguageOf(browser ?? Intl.DateTimeFormat().resolvedOptions().locale);
}
