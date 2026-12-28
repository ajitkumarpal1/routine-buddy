import { MINUTE, minutesUntil, startAt } from './time';
import type { Task } from './types';

const plural = (n: number) => `${n} minute${n === 1 ? '' : 's'}`;

/** Accepted this early, a call is repeated at the start unless the user says it is not needed. */
export const followUpAt = (task: Task, date: string, now: number): number | null => {
  const start = startAt(date, task.start_time);
  return start - now >= 2 * MINUTE ? start : null;
};

const isHindi = (text: string) => /[\u0900-\u097F]/.test(text);
/** Devanagari needs a Hindi voice; anything else uses the phone's default. */
export const speechLanguage = (text: string) => (isHindi(text) ? 'hi-IN' : undefined);

export function announcement(task: Task, date: string, now: number): string {
  const text = task.call_message ? customMessage(task, date, now) : defaultMessage(task, date, now);
  if (followUpAt(task, date, now) === null) return text;
  return isHindi(text)
    ? `${text} क्या आप शुरू कर चुके हैं, या मैं समय पर फिर से कॉल करूँ?`
    : `${text} Are you already on it, or should I call again at the start?`;
}

function customMessage(task: Task, date: string, now: number): string {
  const left = Math.max(0, minutesUntil(startAt(date, task.start_time), now));
  return task
    .call_message!.replaceAll('{task}', task.title)
    .replaceAll('{minutes_left}', String(left));
}

function defaultMessage(task: Task, date: string, now: number): string {
  const left = minutesUntil(startAt(date, task.start_time), now);
  if (left > 0) return `${task.title}. ${plural(left)} left.`;
  if (left >= -1) return `${task.title}. It's time to start now.`;
  return `${task.title}. It was due ${plural(-left)} ago. Start now.`;
}
