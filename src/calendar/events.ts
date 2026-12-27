import { runsOn } from '../domain/schedule';
import { addDays, dateKey, MINUTE, startAt, toTime } from '../domain/time';
import type { CalendarTask, LogStatus, Task } from '../domain/types';

/** One occurrence of an event, as the phone's calendar has it. Times are timestamps. */
export type Occurrence = {
  eventId: string;
  title: string;
  description: string;
  begin: number;
  end: number;
  /** Shortest pop-up reminder of the event; null if it has none. */
  reminderMin: number | null;
};

const DEFAULT_REMINDER = 5;

const plainText = (html: string) =>
  html
    .replace(/<br\s*\/?>|<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

/** A "Say: ..." line in the event's description is what the call says. */
const callMessage = (description: string) =>
  plainText(description).match(/^[ \t]*say[ \t]*:[ \t]*(\S.*)$/im)?.[1].trim() ?? null;

export function toCalendarTasks(occurrences: Occurrence[]): CalendarTask[] {
  const seen = new Map<string, number>();
  return [...occurrences]
    .sort((a, b) => a.begin - b.begin)
    .map((o) => {
      const on_date = dateKey(new Date(o.begin));
      const key = `${o.eventId}:${on_date}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return {
        title: o.title.trim() || '(No title)',
        start_time: toTime(new Date(o.begin)),
        duration_min: Math.max(1, Math.round((o.end - o.begin) / MINUTE)),
        days: '',
        remind_before_min: Math.min(o.reminderMin ?? DEFAULT_REMINDER, 1439),
        priority: 2,
        call_message: callMessage(o.description),
        on_date,
        // The same event twice on one day is rare, but both have to ring.
        calendar_key: n === 1 ? key : `${key}#${n}`,
      };
    });
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** The calendar event for a repeating task. Today counts only if its call is still to come. */
export function toEvent(task: Task, todayStatus: LogStatus | undefined, now: number) {
  const today = dateKey(new Date(now));
  const todayOpen =
    startAt(today, task.start_time) > now && (!todayStatus || todayStatus === 'pending');
  let date = todayOpen ? today : addDays(today, 1);
  while (!runsOn(task, date)) date = addDays(date, 1);
  return {
    startsToday: date === today,
    event: {
      title: task.title,
      description: task.call_message ? `Say: ${task.call_message.replace(/\s+/g, ' ')}` : '',
      begin: startAt(date, task.start_time),
      durationMin: task.duration_min,
      rrule:
        task.days.length === 7
          ? 'FREQ=DAILY'
          : `FREQ=WEEKLY;BYDAY=${[...task.days].map((d) => WEEKDAYS[Number(d)]).join(',')}`,
      reminderMin: task.remind_before_min,
    },
  };
}
