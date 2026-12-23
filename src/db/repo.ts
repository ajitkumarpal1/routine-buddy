import { runsOn } from '../domain/schedule';
import type { CallState, Log, LogStatus, LogWithTask, Task, TaskInput } from '../domain/types';
import type { Db } from './schema';

export type Repo = ReturnType<typeof createRepo>;

const LOG_WITH_TASK = `l.*, t.title, t.start_time, t.duration_min, t.days,
  t.remind_before_min, t.priority`;

export function createRepo(db: Db) {
  const repo = {
    listTasks: () => db.getAllAsync<Task>('SELECT * FROM tasks ORDER BY start_time, id', []),

    getTask: (id: number) => db.getFirstAsync<Task>('SELECT * FROM tasks WHERE id = ?', [id]),

    async insertTask(t: TaskInput): Promise<number> {
      const res = await db.runAsync(
        `INSERT INTO tasks (title, start_time, duration_min, days, remind_before_min, priority)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [t.title, t.start_time, t.duration_min, t.days, t.remind_before_min, t.priority],
      );
      return res.lastInsertRowId;
    },

    async updateTask(id: number, t: TaskInput): Promise<void> {
      await db.runAsync(
        `UPDATE tasks SET title = ?, start_time = ?, duration_min = ?, days = ?,
         remind_before_min = ?, priority = ? WHERE id = ?`,
        [t.title, t.start_time, t.duration_min, t.days, t.remind_before_min, t.priority, id],
      );
    },

    /** Also removes the task's logs and ring state (ON DELETE CASCADE). */
    async deleteTask(id: number): Promise<void> {
      await db.runAsync('DELETE FROM tasks WHERE id = ?', [id]);
    },

    /** Creates the day's missing log rows as pending. Safe to call any number of times. */
    async ensureDay(date: string, now: number): Promise<void> {
      for (const task of await repo.listTasks()) {
        if (!runsOn(task, date)) continue;
        await db.runAsync(
          `INSERT OR IGNORE INTO logs (task_id, date, status, updated_at)
           VALUES (?, ?, 'pending', ?)`,
          [task.id, date, now],
        );
      }
    },

    getLog: (taskId: number, date: string) =>
      db.getFirstAsync<Log>('SELECT * FROM logs WHERE task_id = ? AND date = ?', [taskId, date]),

    listDay: (date: string) =>
      db.getAllAsync<LogWithTask>(
        `SELECT ${LOG_WITH_TASK} FROM logs l JOIN tasks t ON t.id = l.task_id
         WHERE l.date = ? ORDER BY t.start_time, t.id`,
        [date],
      ),

    listHistory: (from: string, before: string) =>
      db.getAllAsync<LogWithTask>(
        `SELECT ${LOG_WITH_TASK} FROM logs l JOIN tasks t ON t.id = l.task_id
         WHERE l.date >= ? AND l.date < ? ORDER BY l.date DESC, t.start_time, t.id`,
        [from, before],
      ),

    async setStatus(taskId: number, date: string, status: LogStatus, now: number): Promise<void> {
      await db.runAsync(
        `INSERT INTO logs (task_id, date, status, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (task_id, date)
         DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`,
        [taskId, date, status, now],
      );
    },

    async setNote(taskId: number, date: string, note: string, now: number): Promise<void> {
      await db.runAsync('UPDATE logs SET note = ?, updated_at = ? WHERE task_id = ? AND date = ?', [
        note.trim() || null,
        now,
        taskId,
        date,
      ]);
    },

    /** Drops an untouched row when a task stops running on that day. */
    async deleteOpenLog(taskId: number, date: string): Promise<void> {
      await db.runAsync(
        `DELETE FROM logs WHERE task_id = ? AND date = ?
         AND status IN ('pending', 'snoozed', 'missed') AND note IS NULL`,
        [taskId, date],
      );
    },

    /** Occurrences the user already dealt with, which must not ring. */
    listResolved: (from: string) =>
      db.getAllAsync<{ task_id: number; date: string }>(
        `SELECT task_id, date FROM logs WHERE date >= ? AND status IN ('done', 'skipped')`,
        [from],
      ),

    getCall: (taskId: number, date: string) =>
      db.getFirstAsync<CallState>('SELECT * FROM calls WHERE task_id = ? AND date = ?', [
        taskId,
        date,
      ]),

    listCalls: (from: string) =>
      db.getAllAsync<CallState>('SELECT * FROM calls WHERE date >= ?', [from]),

    async putCall(c: CallState): Promise<void> {
      await db.runAsync(
        `INSERT OR REPLACE INTO calls (task_id, date, attempt, state, last_ring_at, next_ring_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [c.task_id, c.date, c.attempt, c.state, c.last_ring_at, c.next_ring_at],
      );
    },

    /** Drops first rings that are still in the future, so that they can be planned afresh. */
    async deletePlannedCalls(now: number): Promise<void> {
      await db.runAsync('DELETE FROM calls WHERE attempt < 0 AND next_ring_at > ?', [now]);
    },

    async deleteCallsFrom(taskId: number, date: string): Promise<void> {
      await db.runAsync('DELETE FROM calls WHERE task_id = ? AND date >= ?', [taskId, date]);
    },
  };
  return repo;
}
