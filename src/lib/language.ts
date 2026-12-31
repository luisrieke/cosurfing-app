export type ContentLanguage = 'de' | 'en';

/** German for a German locale ("de", "de-AT"), English for everything else. */
export function contentLanguageOf(locale: string | null | undefined): ContentLanguage {
  return /^de\b/i.test(locale ?? '') ? 'de' : 'en';
}

/** Language for texts stored in German and English: the first language of the browser or device. */
export function contentLanguage(): ContentLanguage {
  const browser = typeof navigator === 'undefined' ? undefined : (navigator.languages?.[0] ?? navigator.language);
  return contentLanguageOf(browser ?? Intl.DateTimeFormat().resolvedOptions().locale);
}
