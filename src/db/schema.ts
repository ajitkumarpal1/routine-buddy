/** The part of expo-sqlite's async API that we use, so tests can run on node:sqlite. */
export interface Db {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: (string | number | null)[]): Promise<{ lastInsertRowId: number }>;
  getAllAsync<T>(sql: string, params: (string | number | null)[]): Promise<T[]>;
  getFirstAsync<T>(sql: string, params: (string | number | null)[]): Promise<T | null>;
}

const V1 = `
CREATE TABLE tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  start_time TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  days TEXT NOT NULL,
  remind_before_min INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 2
);
CREATE TABLE logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'done', 'skipped', 'snoozed', 'missed')),
  note TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE (task_id, date)
);
CREATE INDEX logs_date ON logs(date);
CREATE TABLE checkins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  transcript TEXT,
  summary TEXT
);
-- Ring state, kept in the database because the process can die between two rings.
CREATE TABLE calls (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'accepted', 'missed', 'closed')),
  last_ring_at INTEGER NOT NULL,
  next_ring_at INTEGER,
  PRIMARY KEY (task_id, date)
);
`;

const V2 = `
ALTER TABLE tasks ADD COLUMN call_message TEXT;
ALTER TABLE tasks ADD COLUMN on_date TEXT;
ALTER TABLE tasks ADD COLUMN calendar_key TEXT;
CREATE UNIQUE INDEX tasks_calendar_key ON tasks(calendar_key);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- SQLite cannot change a CHECK in place; 'followup' is new.
CREATE TABLE calls_v2 (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  attempt INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('open', 'followup', 'accepted', 'missed', 'closed')),
  last_ring_at INTEGER NOT NULL,
  next_ring_at INTEGER,
  PRIMARY KEY (task_id, date)
);
INSERT INTO calls_v2 SELECT task_id, date, attempt, state, last_ring_at, next_ring_at FROM calls;
DROP TABLE calls;
ALTER TABLE calls_v2 RENAME TO calls;
`;

// The app used to come with a ready-made routine. Copies that were never edited are retired: they keep
// their history but do not call again.
const DEFAULTS = `calendar_key IS NULL AND call_message IS NULL AND (title, start_time, days) IN (VALUES
  ('Wake up', '07:00', '0123456'), ('Workout', '07:30', '0123456'), ('Protein', '08:15', '0123456'),
  ('Bath', '08:30', '0123456'), ('Leave home', '09:30', '12345'),
  ('English practice', '20:30', '0123456'), ('Project work', '21:00', '0123456'),
  ('Supplements', '23:00', '0123456'), ('Lights off', '23:15', '0123456'))`;

const V3 = `
DELETE FROM calls WHERE next_ring_at IS NOT NULL
  AND task_id IN (SELECT id FROM tasks WHERE ${DEFAULTS});
DELETE FROM logs WHERE status IN ('pending', 'snoozed') AND note IS NULL
  AND task_id IN (SELECT id FROM tasks WHERE ${DEFAULTS});
UPDATE tasks SET days = '' WHERE ${DEFAULTS};
`;

export async function migrate(db: Db): Promise<void> {
  // foreign_keys is per connection and cannot be changed inside a transaction.
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  const version = row?.user_version ?? 0;
  if (version < 1) await step(db, 1, V1);
  if (version < 2) await step(db, 2, V2);
  if (version < 3) await step(db, 3, V3);
}

async function step(db: Db, version: number, sql: string) {
  await db.execAsync('BEGIN');
  try {
    await db.execAsync(sql);
    await db.execAsync(`PRAGMA user_version = ${version}`);
    await db.execAsync('COMMIT');
  } catch (e) {
    await db.execAsync('ROLLBACK');
    throw e;
  }
}
