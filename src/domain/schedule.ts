import { addDays, dateKey, MINUTE, parseDateKey, startAt } from './time';
import type { Ring, Task } from './types';

export const occurrenceKey = (taskId: number, date: string) => `${taskId}:${date}`;

export function runsOn(task: Pick<Task, 'days' | 'on_date'>, date: string): boolean {
  if (task.on_date) return task.on_date === date;
  return task.days.includes(String(parseDateKey(date).getDay()));
}

export function firstRingAt(task: Task, date: string): number {
  return startAt(date, task.start_time) - task.remind_before_min * MINUTE;
}

/**
 * First rings for the next moment at which any task has to ring. More than one is returned only
 * when several tasks share that exact moment. `closed` holds occurrences that must not ring.
 * A task added too late for its early ring rings at its start instead.
 */
export function nextFirstRings(tasks: Task[], closed: ReadonlySet<string>, now: number): Ring[] {
  const today = dateKey(new Date(now));
  let best: Ring[] = [];
  // 8 days ahead covers a once-a-week task whose slot today has already passed.
  for (let offset = 0; offset <= 8; offset++) {
    const date = addDays(today, offset);
    for (const task of tasks) {
      if (!runsOn(task, date) || closed.has(occurrenceKey(task.id, date))) continue;
      const early = firstRingAt(task, date);
      const ringAt = early > now ? early : startAt(date, task.start_time);
      if (ringAt <= now) continue;
      const ring: Ring = { taskId: task.id, date, attempt: 0, ringAt };
      if (!best.length || ringAt < best[0].ringAt) best = [ring];
      else if (ringAt === best[0].ringAt) best.push(ring);
    }
  }
  return best;
}
