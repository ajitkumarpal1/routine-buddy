import { useSyncExternalStore } from 'react';
import type { Ring, Task } from '../domain/types';

export type ActiveCall = { ring: Ring; task: Task; phase: 'ringing' | 'accepted' };

function createStore<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

/** The call on screen, shared by the app and the lock-screen CallActivity. */
export const activeCall = createStore<ActiveCall | null>(null);
export const useActiveCall = () => useSyncExternalStore(activeCall.subscribe, activeCall.get);

/** Bumped whenever tasks or logs change. */
export const dataVersion = createStore(0);
export const useDataVersion = () => useSyncExternalStore(dataVersion.subscribe, dataVersion.get);
