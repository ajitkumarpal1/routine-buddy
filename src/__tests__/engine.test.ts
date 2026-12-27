import { migrate } from '../db/schema';
import { MINUTE } from '../domain/time';
import { setup } from '../testing';

const wed = (h: number, m: number) => new Date(2026, 11, 23, h, m);
const TODAY = '2026-12-23';

test('seeds the routine once and creates pending rows for the day', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  await s.engine.sync();
  await migrate(s.db);
  const day = await s.repo.listDay(TODAY);
  expect(day.map((l) => `${l.start_time} ${l.title}`)).toEqual([
    '07:00 Wake up',
    '07:30 Workout',
    '08:15 Protein',
    '08:30 Bath',
    '09:30 Leave home',
    '20:30 English practice',
    '21:00 Project work',
    '23:00 Supplements',
    '23:15 Lights off',
  ]);
  expect(day.every((l) => l.status === 'pending')).toBe(true);
});

test('leaves the weekday task out on Saturday', async () => {
  const s = await setup(new Date(2026, 11, 26, 6, 0));
  await s.engine.sync();
  const day = await s.repo.listDay('2026-12-26');
  expect(day).toHaveLength(8);
  expect(day.some((l) => l.title === 'Leave home')).toBe(false);
});

test('each ring schedules the next task', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  expect(await s.upcoming()).toEqual(['Wake up 0 @ 07:00']);
  const ring = await s.ringNext();
  expect(s.screen.value).toBe('ringing Wake up');
  // The re-ring is booked at once, in case nobody answers.
  expect(await s.upcoming()).toEqual(['Wake up 1 @ 07:05', 'Workout 0 @ 07:25']);
  await s.engine.accept(ring);
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('a whole day of accepted calls reaches the next morning', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  for (let i = 0; i < 9; i++) {
    const ring = await s.ringNext();
    await s.engine.accept(ring);
    await s.engine.onIt(ring);
  }
  expect(s.spoken).toHaveLength(9);
  expect(s.spoken[1]).toMatch('Workout. 5 minutes left.');
  const next = await s.ringNext();
  expect(next.date).toBe('2026-12-24');
  expect(await s.repo.listDay('2026-12-24')).toHaveLength(9);
});

test('decline re-rings 3 times, 5 minutes apart, then marks missed', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const times: string[] = [];
  let ring = await s.ringNext();
  for (let i = 0; i < 4; i++) {
    times.push(new Date(s.clock.now).toTimeString().slice(0, 5));
    expect(ring.attempt).toBe(i);
    await s.engine.decline(ring);
    expect(s.displayed.size).toBe(0);
    expect(await s.status(ring)).toBe(i < 3 ? 'snoozed' : 'missed');
    if (i < 3) ring = await s.ringNext();
  }
  expect(times).toEqual(['07:00', '07:05', '07:10', '07:15']);
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('re-ring counts from the moment of declining', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = await s.ringNext();
  s.clock.now += 40_000;
  await s.engine.decline(ring);
  s.clock.now += 1;
  const again = await s.ringNext();
  expect(again.ringAt - ring.ringAt).toBe(5 * MINUTE + 40_000);
});

test('ignored calls re-ring too, and end as missed', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  let ring = await s.ringNext();
  for (let i = 0; i < 3; i++) ring = await s.ringNext();
  expect(ring.attempt).toBe(3);
  expect(await s.status(ring)).toBe('pending');
  await s.ringNext(); // Workout
  expect(await s.status(ring)).toBe('missed');
});

test('accepting a re-ring clears snoozed', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  await s.engine.decline(await s.ringNext());
  const ring = await s.ringNext();
  await s.engine.accept(ring);
  expect(await s.status(ring)).toBe('pending');
  expect(s.spoken).toEqual(['Wake up. It was due 5 minutes ago. Start now.']);
});

test('a repeated delivery changes nothing', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = await s.ringNext();
  await s.engine.accept(ring);
  s.clock.now += MINUTE;
  await s.engine.delivered(ring);
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
  await s.engine.decline(ring);
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('done or skipped tasks do not ring', async () => {
  const s = await setup(wed(7, 10));
  await s.engine.sync();
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
  const workout = (await s.repo.listDay(TODAY)).find((l) => l.title === 'Workout')!;
  await s.engine.setStatus(workout.task_id, TODAY, 'done');
  expect(await s.upcoming()).toEqual(['Protein 0 @ 08:15']);
  await s.engine.setStatus(workout.task_id, TODAY, 'pending');
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('marking done stops the re-rings', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = await s.ringNext();
  await s.engine.setStatus(ring.taskId, ring.date, 'done');
  expect(s.displayed.size).toBe(0);
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('keeps an alarm that is due but not delivered yet', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  s.clock.now = wed(7, 0).getTime() + 5000;
  await s.engine.sync();
  expect(await s.upcoming()).toEqual(['Wake up 0 @ 07:00', 'Workout 0 @ 07:25']);
});

test('a first ring over an hour late is missed, not rung', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = await s.ringNext(3 * 60 * MINUTE);
  expect(s.screen.value).toBeNull();
  expect(s.displayed.size).toBe(0);
  expect(await s.status(ring)).toBe('missed');
  expect(await s.upcoming()).toEqual(['English practice 0 @ 20:25']);
});

test('editing the time after a call rings again today', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = await s.ringNext();
  await s.engine.decline(ring);
  const { id, ...wake } = (await s.repo.getTask(ring.taskId))!;
  await s.engine.saveTask(id, { ...wake, start_time: '07:20' });
  expect(await s.status(ring)).toBe('pending');
  expect(await s.upcoming()).toEqual(['Wake up 0 @ 07:20']);
});

test('adding and deleting a task reschedules', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.saveTask(null, {
    title: 'Water',
    start_time: '06:30',
    duration_min: 1,
    days: '3',
    remind_before_min: 0,
    priority: 3,
    call_message: null,
  });
  expect(await s.upcoming()).toEqual(['Water 0 @ 06:30']);
  const water = (await s.repo.listDay(TODAY)).find((l) => l.title === 'Water')!;
  await s.engine.deleteTask(water.task_id);
  expect(await s.upcoming()).toEqual(['Wake up 0 @ 07:00']);
  expect(await s.repo.getLog(water.task_id, TODAY)).toBeNull();
});

test('a ring whose event was lost rings again', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  s.loseNext();
  s.clock.now += 2 * MINUTE;
  await s.engine.sync();
  expect(await s.upcoming()).toEqual(['Wake up 0 @ 07:02', 'Workout 0 @ 07:25']);
  await s.engine.accept(await s.ringNext());
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('a lost ring found much later is missed', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = s.loseNext();
  s.clock.now += 11 * MINUTE;
  await s.engine.sync();
  expect(await s.status(ring)).toBe('missed');
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('tasks from before the app was installed are not marked missed', async () => {
  const s = await setup(wed(12, 0));
  await s.engine.sync();
  expect((await s.repo.listDay(TODAY)).every((l) => l.status === 'pending')).toBe(true);
});

test('retiring the local routine stops its calls but keeps what was done', async () => {
  const s = await setup(wed(6, 0));
  await s.engine.sync();
  const ring = await s.ringNext();
  await s.engine.accept(ring);
  await s.engine.setStatus(ring.taskId, TODAY, 'done');
  for (const task of await s.repo.listLocalTasks()) await s.engine.retireTask(task.id, false);
  expect(await s.upcoming()).toEqual([]);
  expect((await s.repo.listDay(TODAY)).map((l) => `${l.title} ${l.status}`)).toEqual([
    'Wake up done',
  ]);
  expect(await s.repo.listLocalTasks()).toEqual([]);
});
