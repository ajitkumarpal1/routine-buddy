import type { Repo } from '../db/repo';
import { nextFirstRings, occurrenceKey, runsOn } from '../domain/schedule';
import { announcement, followUpAt } from '../domain/speech';
import { addDays, dateKey, MINUTE } from '../domain/time';
import type { CalendarTask, CallState, LogStatus, Ring, Task, TaskInput } from '../domain/types';

export const MAX_RERINGS = 3;
export const RERING_DELAY = 5 * MINUTE;
export const RING_TIMEOUT = MINUTE;
/** A ring this late (phone was off, app was force-stopped) counts as missed instead. */
const TOO_LATE = 60 * MINUTE;
/** A lost ring is repeated only this long after its time. */
const RING_OVERDUE = 10 * MINUTE;
/** `attempt` of a call whose first ring is still to come. */
const PLANNED = -1;

/** Notification and alarm side effects; faked in tests. */
export interface Alarms {
  scheduled(): Promise<Ring[]>;
  schedule(ring: Ring, task: Task): Promise<void>;
  unschedule(ring: Ring): Promise<void>;
  /** Stops ringing and removes any visible notification for this task and day. */
  dismiss(taskId: number, date: string): Promise<void>;
}

export interface CallUi {
  ringing(ring: Ring, task: Task): void;
  accepted(ring: Ring, task: Task): void;
  ended(taskId: number, date: string): void;
  /** Data changed; screens should reload. */
  changed(): void;
}

export type Engine = ReturnType<typeof createEngine>;

const isBooked = (c: CallState) => c.state === 'open' || c.state === 'followup';

const ringKey = (r: Ring) => `${occurrenceKey(r.taskId, r.date)}:${r.attempt}`;

export function createEngine(deps: {
  repo: Repo;
  alarms: Alarms;
  ui: CallUi;
  speak: (text: string) => Promise<void>;
  now: () => number;
}) {
  const { repo, alarms, ui, speak, now } = deps;

  // Events and UI actions overlap, so state changes run strictly one after another.
  let queue: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  }

  async function markMissed(taskId: number, date: string) {
    const [call, log] = [await repo.getCall(taskId, date), await repo.getLog(taskId, date)];
    if (call) await repo.putCall({ ...call, state: 'missed', next_ring_at: null });
    if (!log || log.status === 'pending' || log.status === 'snoozed') {
      await repo.setStatus(taskId, date, 'missed', now());
    }
  }

  async function answer(ring: Ring, t: number, nextRingAt: number | null) {
    await repo.putCall({
      task_id: ring.taskId,
      date: ring.date,
      attempt: ring.attempt,
      state: nextRingAt === null ? 'accepted' : 'followup',
      last_ring_at: t,
      next_ring_at: nextRingAt,
    });
  }

  async function change(before: Task, input: TaskInput) {
    const { id } = before;
    await repo.updateTask(id, input);
    const moved =
      before.start_time !== input.start_time ||
      before.remind_before_min !== input.remind_before_min ||
      before.days !== input.days;
    if (!moved) return;
    // Forget today's rings so that the new time rings afresh.
    const today = dateKey(new Date(now()));
    await alarms.dismiss(id, today);
    ui.ended(id, today);
    await repo.deleteCallsFrom(id, today);
    const log = await repo.getLog(id, today);
    if (!runsOn({ ...before, ...input }, today)) await repo.deleteOpenLog(id, today);
    else if (log?.status === 'snoozed' || log?.status === 'missed') {
      await repo.setStatus(id, today, 'pending', now());
    }
  }

  /** Makes the scheduled alarms match the database: open re-rings plus the next task. */
  async function sync() {
    const t = now();
    const today = dateKey(new Date(t));
    // Yesterday still matters for calls that run past midnight.
    const from = addDays(today, -1);
    await repo.ensureDay(today, t);

    for (const c of await repo.listCalls(from)) {
      if (c.state === 'followup' && c.next_ring_at! + RING_OVERDUE < t) {
        await repo.putCall({ ...c, state: 'accepted', next_ring_at: null });
      }
      if (c.state !== 'open') continue;
      const lastRingIgnored = c.next_ring_at === null && c.last_ring_at + RING_TIMEOUT <= t;
      const overdue = c.next_ring_at !== null && c.next_ring_at + RING_OVERDUE < t;
      if (lastRingIgnored || overdue) await markMissed(c.task_id, c.date);
    }

    // Plan the next task's first ring. It is written down before it rings, so that a ring whose
    // event never reached us (crash, app still starting) is noticed here and not just lost.
    await repo.deletePlannedCalls(t);
    const tasks = await repo.listTasks();
    const handled = [...(await repo.listResolved(from)), ...(await repo.listCalls(from))];
    const closed = new Set(handled.map((o) => occurrenceKey(o.task_id, o.date)));
    for (const ring of nextFirstRings(tasks, closed, t)) {
      await repo.putCall({
        task_id: ring.taskId,
        date: ring.date,
        attempt: PLANNED,
        state: 'open',
        last_ring_at: 0,
        next_ring_at: ring.ringAt,
      });
    }

    const keep = new Set<string>();
    const toSchedule: Ring[] = [];
    for (const c of await repo.listCalls(from)) {
      if (!isBooked(c) || c.next_ring_at === null) continue;
      const ring: Ring = {
        taskId: c.task_id,
        date: c.date,
        attempt: c.attempt + 1,
        ringAt: c.next_ring_at,
      };
      keep.add(ringKey(ring));
      const late = t - ring.ringAt;
      if (late < 0) toSchedule.push(ring);
      // Due within the last minute: it is being delivered right now. Later than that it got lost.
      else if (late > RING_TIMEOUT) toSchedule.push({ ...ring, ringAt: t + 1000 });
    }

    for (const ring of await alarms.scheduled()) {
      if (!keep.has(ringKey(ring))) await alarms.unschedule(ring);
    }
    // Always written again: Android drops alarms on force-stop while Notifee still lists them.
    const byId = new Map(tasks.map((task) => [task.id, task]));
    for (const ring of toSchedule) await alarms.schedule(ring, byId.get(ring.taskId)!);
    ui.changed();
  }

  return {
    sync: () => serial(sync),

    /** The phone started ringing. Safe to call again for the same ring. */
    delivered: (ring: Ring) =>
      serial(async () => {
        const t = now();
        const task = await repo.getTask(ring.taskId);
        const log = await repo.getLog(ring.taskId, ring.date);
        const call = await repo.getCall(ring.taskId, ring.date);
        const resolved = log?.status === 'done' || log?.status === 'skipped';
        const settled = call?.state === 'accepted' || call?.state === 'closed';
        if (!task || resolved || settled) {
          await alarms.dismiss(ring.taskId, ring.date);
        } else if (call && call.attempt >= ring.attempt) {
          if (call.state === 'open' && call.attempt === ring.attempt) ui.ringing(ring, task);
        } else {
          // An unanswered ring behaves like a declined one, so book the re-ring up front.
          await repo.putCall({
            task_id: ring.taskId,
            date: ring.date,
            attempt: ring.attempt,
            state: 'open',
            last_ring_at: t,
            next_ring_at: ring.attempt < MAX_RERINGS ? t + RERING_DELAY : null,
          });
          if (t - ring.ringAt > TOO_LATE) {
            await alarms.dismiss(ring.taskId, ring.date);
            await markMissed(ring.taskId, ring.date);
          } else {
            ui.ringing(ring, task);
          }
        }
        await sync();
      }),

    async accept(ring: Ring) {
      const text = await serial(async () => {
        const t = now();
        await alarms.dismiss(ring.taskId, ring.date);
        const task = await repo.getTask(ring.taskId);
        if (!task) {
          ui.ended(ring.taskId, ring.date);
          return null;
        }
        // Until the user says it is not needed, an early call is repeated at the start.
        await answer(ring, t, followUpAt(task, ring.date, t));
        const log = await repo.getLog(ring.taskId, ring.date);
        if (!log || log.status === 'snoozed' || log.status === 'missed') {
          await repo.setStatus(ring.taskId, ring.date, 'pending', t);
        }
        ui.accepted(ring, task);
        await sync();
        return announcement(task, ring.date, t);
      });
      if (text) await speak(text);
    },

    /** The user is on it: no more calls for this one. */
    onIt: (ring: Ring) =>
      serial(async () => {
        await answer(ring, now(), null);
        await sync();
      }),

    /** The user asked for one more call: at the start, or in 5 minutes once that has passed. */
    callAgain: (ring: Ring) =>
      serial(async () => {
        const t = now();
        const task = await repo.getTask(ring.taskId);
        if (task) await answer(ring, t, followUpAt(task, ring.date, t) ?? t + RERING_DELAY);
        await sync();
      }),

    decline: (ring: Ring) =>
      serial(async () => {
        const t = now();
        await alarms.dismiss(ring.taskId, ring.date);
        ui.ended(ring.taskId, ring.date);
        const call = await repo.getCall(ring.taskId, ring.date);
        const stale = call && (call.attempt > ring.attempt || call.state !== 'open');
        if (!stale && (await repo.getTask(ring.taskId))) {
          const last = ring.attempt >= MAX_RERINGS;
          await repo.putCall({
            task_id: ring.taskId,
            date: ring.date,
            attempt: ring.attempt,
            state: 'open',
            last_ring_at: t,
            next_ring_at: last ? null : t + RERING_DELAY,
          });
          if (last) await markMissed(ring.taskId, ring.date);
          else await repo.setStatus(ring.taskId, ring.date, 'snoozed', t);
        }
        await sync();
      }),

    setStatus: (taskId: number, date: string, status: LogStatus) =>
      serial(async () => {
        await repo.setStatus(taskId, date, status, now());
        const call = await repo.getCall(taskId, date);
        if (call?.attempt === PLANNED) {
          await repo.deleteCallsFrom(taskId, date); // undoing the status plans it again
        } else if (call && isBooked(call)) {
          await repo.putCall({ ...call, state: 'closed', next_ring_at: null });
        }
        await alarms.dismiss(taskId, date);
        ui.ended(taskId, date);
        await sync();
      }),

    setNote: (taskId: number, date: string, note: string) =>
      serial(async () => {
        await repo.setNote(taskId, date, note, now());
        ui.changed();
      }),

    saveTask: (id: number | null, input: TaskInput) =>
      serial(async () => {
        const before = id === null ? null : await repo.getTask(id);
        if (id === null || !before) {
          await repo.insertTask(input);
        } else {
          await change(before, input);
        }
        await sync();
      }),

    /**
     * Makes the calendar's tasks from today on match `events`. Past days stay as they were, and so
     * does what the user already finished today, even if its event is gone.
     */
    importCalendar: (events: CalendarTask[]) =>
      serial(async () => {
        const today = dateKey(new Date(now()));
        const wanted = new Map(events.map((e) => [e.calendar_key, e]));
        for (const task of await repo.listCalendarTasks(today)) {
          const event = wanted.get(task.calendar_key);
          if (event) {
            wanted.delete(task.calendar_key);
            const fields = Object.keys(event) as (keyof CalendarTask)[];
            if (fields.some((f) => event[f] !== task[f])) await change(task, event);
            continue;
          }
          const log = await repo.getLog(task.id, task.on_date);
          if (log && !['pending', 'snoozed'].includes(log.status)) continue;
          await alarms.dismiss(task.id, task.on_date);
          ui.ended(task.id, task.on_date);
          await repo.deleteTask(task.id);
        }
        for (const event of wanted.values()) await repo.insertTask(event);
        await sync();
      }),

    /** Stops a repeating task but keeps its history, and today's row if `keepToday`. */
    retireTask: (id: number, keepToday: boolean) =>
      serial(async () => {
        const task = await repo.getTask(id);
        if (!task) return;
        if (keepToday) await repo.updateTask(id, { ...task, days: '' });
        else await change(task, { ...task, days: '' });
        await sync();
      }),

    deleteTask: (id: number) =>
      serial(async () => {
        const today = dateKey(new Date(now()));
        for (const date of [addDays(today, -1), today]) {
          await alarms.dismiss(id, date);
          ui.ended(id, date);
        }
        await repo.deleteTask(id);
        await sync();
      }),
  };
}
