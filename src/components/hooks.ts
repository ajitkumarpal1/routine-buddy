import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useDataVersion } from '../calls/store';
import { getRepo } from '../db';
import type { Repo } from '../db/repo';

/** Current time, refreshed on an interval and when the app comes back to the front. */
export function useNow(intervalMs = 10_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, intervalMs);
    const sub = AppState.addEventListener('change', tick);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [intervalMs]);
  return now;
}

/** Runs a query, and again whenever the data or `key` changes. Undefined while loading. */
export function useQuery<T>(query: (repo: Repo) => Promise<T>, key: string): T | undefined {
  const version = useDataVersion();
  const [result, setResult] = useState<T>();
  useEffect(() => {
    let live = true;
    getRepo()
      .then(query)
      .then((r) => live && setResult(r))
      .catch((e) => console.error('Query failed', e));
    return () => {
      live = false;
    };
    // `query` is an inline function; `key` stands for everything it depends on.
  }, [version, key]);
  return result;
}
