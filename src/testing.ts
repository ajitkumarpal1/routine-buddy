import { createEngine, type Alarms } from './calls/engine';
import { createRepo } from './db/repo';
import { migrate, type Db } from './db/schema';
import type { Ring, TaskInput } from './domain/types';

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

const row = (
  title: string,
  start_time: string,
  duration_min: number,
  remind_before_min: number,
  priority: 1 | 2 | 3,
  days = '0123456',
): TaskInput => ({ title, start_time, duration_min, days, remind_before_min, priority, call_message: null });

const ROUTINE: TaskInput[] = [
  row('Wake up', '07:00', 10, 0, 1),
  row('Workout', '07:30', 45, 5, 1),
  row('Protein', '08:15', 10, 0, 2),
  row('Bath', '08:30', 20, 0, 2),
  row('Leave home', '09:30', 30, 10, 1, '12345'),
  row('English practice', '20:30', 30, 5, 2),
  row('Project work', '21:00', 120, 5, 1),
  row('Supplements', '23:00', 5, 0, 2),
  row('Lights off', '23:15', 5, 5, 1),
];

const key = (r: Ring) => `${r.taskId}:${r.date}:${r.attempt}`;

/** Engine on a real database holding a sample routine, with a fake clock and a fake phone. */
export async function setup(start: Date) {
  const db = memoryDb();
  await migrate(db);
  const repo = createRepo(db);
  for (const task of ROUTINE) await repo.insertTask(task);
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
