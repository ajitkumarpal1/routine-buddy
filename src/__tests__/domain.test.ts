import { nextFirstRings, occurrenceKey } from '../domain/schedule';
import { announcement, speechLanguage } from '../domain/speech';
import { addDays, formatMinutes, formatTime, minutesUntil } from '../domain/time';
import type { Task } from '../domain/types';

const task = (over: Partial<Task>): Task => ({
  id: 1,
  title: 'Workout',
  start_time: '07:30',
  duration_min: 30,
  days: '0123456',
  remind_before_min: 5,
  priority: 2,
  call_message: null,
  on_date: null,
  calendar_key: null,
  ...over,
});
// Wednesday
const at = (h: number, m: number, day = 23) => new Date(2026, 11, day, h, m).getTime();

describe('time', () => {
  test('crosses month and year ends', () => expect(addDays('2026-12-31', 1)).toBe('2027-01-01'));
  test('formats 12 hour times', () => {
    expect(['00:05', '12:00', '23:15'].map(formatTime)).toEqual(['12:05 AM', '12:00 PM', '11:15 PM']);
  });
  test('rounds away from zero', () => {
    expect(minutesUntil(90_000, 0)).toBe(2);
    expect(minutesUntil(0, 90_000)).toBe(-2);
  });
  test('formats durations', () => {
    expect([45, 60, 125].map(formatMinutes)).toEqual(['45 min', '1 h', '2 h 5 min']);
  });
});

describe('nextFirstRings', () => {
  test('rings remind_before_min early', () => {
    expect(nextFirstRings([task({})], new Set(), at(7, 0))).toEqual([
      { taskId: 1, date: '2026-12-23', attempt: 0, ringAt: at(7, 25) },
    ]);
  });
  test('moves to the next day once passed or resolved', () => {
    expect(nextFirstRings([task({})], new Set(), at(7, 30))[0].date).toBe('2026-12-24');
    const closed = new Set([occurrenceKey(1, '2026-12-23')]);
    expect(nextFirstRings([task({})], closed, at(7, 0))[0].date).toBe('2026-12-24');
  });
  test('rings at the start if the early ring was already too late', () => {
    expect(nextFirstRings([task({})], new Set(), at(7, 27))[0].ringAt).toBe(at(7, 30));
  });
  test('rings a dated task on its day only', () => {
    const dated = task({ days: '', on_date: '2026-12-25' });
    expect(nextFirstRings([dated], new Set(), at(7, 0))[0].ringAt).toBe(at(7, 25, 25));
    expect(nextFirstRings([dated], new Set(), at(8, 0, 25))).toEqual([]);
  });
  test('skips weekends for a weekday task', () => {
    const friday = at(12, 0, 25);
    expect(nextFirstRings([task({ days: '12345' })], new Set(), friday)[0].date).toBe('2026-12-28');
  });
  test('finds a once-a-week task whose slot just passed', () => {
    expect(nextFirstRings([task({ days: '3' })], new Set(), at(8, 0))[0].date).toBe('2026-12-30');
  });
  test('rings before midnight for a task just after it', () => {
    const [ring] = nextFirstRings([task({ start_time: '00:10', remind_before_min: 15 })], new Set(), at(20, 0));
    expect(ring).toEqual({ taskId: 1, date: '2026-12-24', attempt: 0, ringAt: at(23, 55) });
  });
  test('returns all tasks that share the moment', () => {
    const rings = nextFirstRings([task({}), task({ id: 2 }), task({ id: 3, start_time: '08:00' })], new Set(), at(7, 0));
    expect(rings.map((r) => r.taskId)).toEqual([1, 2]);
  });
});

test('announcement', () => {
  const say = (h: number, m: number) => announcement(task({}), '2026-12-23', at(h, m));
  expect(say(7, 25)).toBe(
    'Workout. 5 minutes left. Are you already on it, or should I call again at the start?',
  );
  expect(say(7, 29)).toBe('Workout. 1 minute left.');
  expect(say(7, 30)).toBe("Workout. It's time to start now.");
  expect(say(7, 40)).toBe('Workout. It was due 10 minutes ago. Start now.');
});

test('custom announcement', () => {
  const say = (call_message: string, m: number) =>
    announcement(task({ call_message }), '2026-12-23', at(7, m));
  expect(say('Up! {task} in {minutes_left}.', 29)).toBe('Up! Workout in 1.');
  expect(say('Up! {task} in {minutes_left}.', 40)).toBe('Up! Workout in 0.');
  expect(say('उठो!', 25)).toMatch(/^उठो! क्या आप/);
  expect([speechLanguage('उठो'), speechLanguage('Up')]).toEqual(['hi-IN', undefined]);
});
