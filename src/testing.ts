import { createEngine, type Alarms } from './calls/engine';
import { createRepo } from './db/repo';
import { migrate, type Db } from './db/schema';
import type { Ring } from './domain/types';

type SQLite = typeof import('node:sqlite');

// Jest cannot resolve node:sqlite through require().
const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as SQLite;

export function memoryDb(): Db {
  const db = new DatabaseSync(':memory:');
  return {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, params) => ({
      lastInsertRowId: Number(db.prepare(sql).run(...params).lastInsertRowid),
    }),
    getAllAsync: async <T>(sql: string, params: (string | number | null)[]) =>
      db.prepare(sql).all(...params) as T[],
    getFirstAsync: async <T>(sql: string, params: (string | number | null)[]) =>
      (db.prepare(sql).get(...params) as T | undefined) ?? null,
  };
}

const key = (r: Ring) => `${r.taskId}:${r.date}:${r.attempt}`;

/** Engine on a real database, with a fake clock and a fake phone. */
export async function setup(start: Date) {
  const db = memoryDb();
  await migrate(db);
  const repo = createRepo(db);
  const clock = { now: start.getTime() };
  const scheduled = new Map<string, Ring>();
  const displayed = new Map<string, Ring>();
  const spoken: string[] = [];
  const screen: { value: string | null } = { value: null };

  const alarms: Alarms = {
    scheduled: async () => [...scheduled.values()],
    schedule: async (r) => void scheduled.set(key(r), r),
    unschedule: async (r) => void scheduled.delete(key(r)),
    dismiss: async (taskId, date) => {
      for (const [k, r] of displayed) {
        if (r.taskId === taskId && r.date === date) displayed.delete(k);
      }
    },
  };
  const engine = createEngine({
    repo,
    alarms,
    now: () => clock.now,
    speak: async (text) => void spoken.push(text),
    ui: {
      ringing: (_, task) => (screen.value = `ringing ${task.title}`),
      accepted: (_, task) => (screen.value = `accepted ${task.title}`),
      ended: () => (screen.value = null),
      changed: () => {},
    },
  });

  return {
    db,
    repo,
    engine,
    clock,
    displayed,
    spoken,
    screen,
    /** Scheduled rings as "title attempt @ HH:MM", soonest first. */
    async upcoming() {
      const titles = new Map((await repo.listTasks()).map((t) => [t.id, t.title]));
      return [...scheduled.values()]
        .sort((a, b) => a.ringAt - b.ringAt)
        .map((r) => {
          const at = new Date(r.ringAt).toTimeString().slice(0, 5);
          return `${titles.get(r.taskId)} ${r.attempt} @ ${at}`;
        });
    },
    /** Moves the clock to the next alarm and lets it ring. */
    async ringNext(lateBy = 0): Promise<Ring> {
      const [ring] = [...scheduled.values()].sort((a, b) => a.ringAt - b.ringAt);
      clock.now = Math.max(clock.now, ring.ringAt + lateBy);
      scheduled.delete(key(ring));
      displayed.set(key(ring), ring);
      await engine.delivered(ring);
      return ring;
    },
    /** The next alarm goes off, but the app never hears about it. */
    loseNext() {
      const [ring] = [...scheduled.values()].sort((a, b) => a.ringAt - b.ringAt);
      scheduled.delete(key(ring));
      clock.now = ring.ringAt;
      return ring;
    },
    async status(ring: Pick<Ring, 'taskId' | 'date'>) {
      return (await repo.getLog(ring.taskId, ring.date))?.status;
    },
  };
}
