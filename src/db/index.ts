import { openDatabaseAsync } from 'expo-sqlite';
import { createRepo, type Repo } from './repo';
import { migrate } from './schema';

let repo: Promise<Repo> | null = null;

/** One connection shared by the UI and Notifee's headless events (same JS context). */
export function getRepo(): Promise<Repo> {
  repo ??= (async () => {
    const db = await openDatabaseAsync('routine.db');
    await migrate(db);
    return createRepo(db);
  })().catch((e) => {
    repo = null;
    throw e;
  });
  return repo;
}
