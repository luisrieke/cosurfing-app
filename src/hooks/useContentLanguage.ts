import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import { type ContentLanguage, deviceLanguage, type LanguagePreference, parseLanguagePreference } from '@/lib/language';

const KEY = 'cosurfing.contentLanguage';

let preference: LanguagePreference = 'auto';
let load: Promise<void> | null = null;
const listeners = new Set<() => void>();

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const current = () => preference;

function apply(next: LanguagePreference) {
  preference = next;
  listeners.forEach((fn) => fn());
}

function loadOnce() {
  load ??= AsyncStorage.getItem(KEY)
    .then((raw) => {
      // A choice made while this was loading wins.
      if (preference === 'auto') apply(parseLanguagePreference(raw));
    })
    .catch(() => undefined);
}

/** Kept on this device only; "auto" follows the browser or device. */
export function setLanguagePreference(next: LanguagePreference): void {
  apply(next);
  (next === 'auto' ? AsyncStorage.removeItem(KEY) : AsyncStorage.setItem(KEY, next)).catch(() => undefined);
}

export function useLanguagePreference(): LanguagePreference {
  useEffect(loadOnce, []);
  return useSyncExternalStore(subscribe, current, current);
}

/** Language for texts stored in German and English, such as the About text of a place. */
export function useContentLanguage(): ContentLanguage {
  const chosen = useLanguagePreference();
  return chosen === 'auto' ? deviceLanguage() : chosen;
}
