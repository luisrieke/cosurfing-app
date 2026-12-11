import { useCallback, useEffect, useRef, useState } from 'react';

interface QueryState<T> {
  data: T | undefined;
  error: Error | null;
  loading: boolean;
}

interface QueryOptions {
  /**
   * Reuse a result fetched under the same key within this many milliseconds instead of fetching again,
   * shared by every component. For lookups that are asked again and again, like search-as-you-type,
   * where deleting a letter brings back a query just seen.
   */
  cacheMs?: number;
}

const MAX_CACHED = 300;
const cache = new Map<string, { data: unknown; at: number }>();

function cached<T>(key: string, maxAge: number): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > maxAge) {
    cache.delete(key);
    return undefined;
  }
  return hit.data as T;
}

function remember(key: string, data: unknown) {
  cache.delete(key);
  cache.set(key, { data, at: Date.now() });
  // A Map keeps insertion order, so the first key is the oldest.
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
}

/**
 * Minimal data hook: runs `fn` when `key` changes, exposes loading/error/refetch.
 * Good enough for this MVP; swap for TanStack Query if caching needs grow.
 */
export function useQuery<T>(key: string, fn: () => Promise<T>, enabled = true, options: QueryOptions = {}) {
  const cacheMs = options.cacheMs ?? 0;
  const [state, setState] = useState<QueryState<T>>(() => {
    const hit = enabled && cacheMs > 0 ? cached<T>(key, cacheMs) : undefined;
    return { data: hit, error: null, loading: enabled && hit === undefined };
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const keyRef = useRef(key);
  keyRef.current = key;
  const cacheMsRef = useRef(cacheMs);
  cacheMsRef.current = cacheMs;
  const runId = useRef(0);

  const run = useCallback(async (silent = false) => {
    const id = ++runId.current;
    const runKey = keyRef.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fnRef.current();
      if (cacheMsRef.current > 0) remember(runKey, data);
      if (id === runId.current) setState({ data, error: null, loading: false });
    } catch (e) {
      if (id === runId.current) {
        setState((s) => ({ ...s, error: e instanceof Error ? e : new Error(String(e)), loading: false }));
      }
    }
  }, []);

  // `key` is the query identity: callers change it to request a new fetch, while `fn`
  // itself is read through a ref so inline closures do not refetch on every render.
  useEffect(() => {
    if (!enabled) {
      runId.current++;
      setState({ data: undefined, error: null, loading: false });
      return;
    }
    if (cacheMs > 0) {
      const hit = cached<T>(key, cacheMs);
      if (hit !== undefined) {
        // Answers still on their way for an older key must not overwrite this one.
        runId.current++;
        setState({ data: hit, error: null, loading: false });
        return;
      }
    }
    void run();
  }, [key, enabled, run, cacheMs]);

  const setData = useCallback((updater: (prev: T | undefined) => T | undefined) => {
    setState((s) => ({ ...s, data: updater(s.data) }));
  }, []);

  return { ...state, refetch: run, setData };
}
