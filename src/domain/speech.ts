import { minutesUntil, startAt } from './time';
import type { Task } from './types';

const plural = (n: number) => `${n} minute${n === 1 ? '' : 's'}`;

export function announcement(task: Task, date: string, now: number): string {
  const left = minutesUntil(startAt(date, task.start_time), now);
  if (left > 0) return `${task.title}. ${plural(left)} left.`;
  if (left >= -1) return `${task.title}. It's time to start now.`;
  return `${task.title}. It was due ${plural(-left)} ago. Start now.`;
}
