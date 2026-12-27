import { toCalendarTasks, toEvent, type Occurrence } from '../calendar/events';
import { migrate } from '../db/schema';
import { memoryDb, setup } from '../testing';

const at = (h: number, m: number, day = 23) => new Date(2026, 11, day, h, m).getTime();
const TODAY = '2026-12-23';
const event = (over: Partial<Occurrence> = {}): Occurrence => ({
  eventId: '7',
  title: 'Gym',
  description: '',
  begin: at(6, 30),
  end: at(7, 15),
  reminderMin: 10,
  ...over,
});

async function withCalendar(...events: Occurrence[]) {
  const s = await setup(new Date(at(6, 0)));
  for (const t of await s.repo.listLocalTasks()) await s.engine.retireTask(t.id, false);
  const load = (...list: Occurrence[]) => s.engine.importCalendar(toCalendarTasks(list));
  await load(...events);
  return { ...s, load };
}

describe('reading events', () => {
  test('maps reminder, length and message', () => {
    const [t] = toCalendarTasks([event({ description: 'legs<br>Say: Uth ja &amp; chal!<br>x' })]);
    expect(t).toMatchObject({
      title: 'Gym',
      start_time: '06:30',
      duration_min: 45,
      remind_before_min: 10,
      call_message: 'Uth ja & chal!',
      on_date: TODAY,
      calendar_key: `7:${TODAY}`,
    });
  });
  test('defaults to 5 minutes and no message', () => {
    const [t] = toCalendarTasks([event({ reminderMin: null, description: 'I say: hi' })]);
    expect(t).toMatchObject({ remind_before_min: 5, call_message: null });
  });
  test('keeps two occurrences on one day apart', () => {
    const keys = toCalendarTasks([event(), event({ begin: at(9, 0) })]).map((t) => t.calendar_key);
    expect(new Set(keys).size).toBe(2);
  });
});

test('moved events move their alarm, deleted ones lose it', async () => {
  const s = await withCalendar(event(), event({ eventId: '8', title: 'Bank', begin: at(16, 0) }));
  expect(await s.upcoming()).toEqual(['Gym 0 @ 06:20']);
  await s.load(event({ begin: at(8, 0) }), event({ eventId: '8', title: 'Bank', begin: at(16, 0) }));
  expect(await s.upcoming()).toEqual(['Gym 0 @ 07:50']);
  await s.load(event({ eventId: '8', title: 'Bank', begin: at(16, 0) }));
  expect(await s.upcoming()).toEqual(['Bank 0 @ 15:50']);
  expect(await s.repo.listDay(TODAY)).toHaveLength(1);
});

test('syncing again does not disturb a call in progress', async () => {
  const s = await withCalendar(event());
  await s.engine.decline(await s.ringNext());
  await s.load(event());
  expect(await s.upcoming()).toEqual(['Gym 1 @ 06:25']);
  expect((await s.repo.listDay(TODAY))[0].status).toBe('snoozed');
});

test('finished tasks survive their event being deleted', async () => {
  const s = await withCalendar(event());
  const [log] = await s.repo.listDay(TODAY);
  await s.engine.setStatus(log.task_id, TODAY, 'done');
  await s.load();
  expect((await s.repo.listDay(TODAY)).map((l) => l.status)).toEqual(['done']);
});

test('an event made minutes before its start still rings', async () => {
  const s = await withCalendar(event({ begin: at(6, 4), reminderMin: 10 }));
  expect(await s.upcoming()).toEqual(['Gym 0 @ 06:04']);
});

describe('after accepting an early call', () => {
  test('it calls again at the start by default, and only once', async () => {
    const s = await withCalendar(event());
    const first = await s.ringNext();
    await s.engine.accept(first);
    expect(s.spoken[0]).toMatch('10 minutes left. Are you already on it');
    expect(await s.upcoming()).toEqual(['Gym 1 @ 06:30']);
    await s.engine.delivered(first); // late duplicate event
    await s.engine.decline(first);
    expect(await s.upcoming()).toEqual(['Gym 1 @ 06:30']);
    await s.engine.accept(await s.ringNext());
    expect(s.spoken[1]).toBe("Gym. It's time to start now.");
    expect(await s.upcoming()).toEqual([]);
  });
  test('"on it" cancels the second call', async () => {
    const s = await withCalendar(event());
    const ring = await s.ringNext();
    await s.engine.accept(ring);
    await s.engine.onIt(ring);
    expect(await s.upcoming()).toEqual([]);
    expect(await s.status(ring)).toBe('pending');
  });
  test('"already done" cancels it too', async () => {
    const s = await withCalendar(event());
    const ring = await s.ringNext();
    await s.engine.accept(ring);
    await s.engine.setStatus(ring.taskId, ring.date, 'done');
    expect(await s.upcoming()).toEqual([]);
  });
  test('a declined second call re-rings like any other', async () => {
    const s = await withCalendar(event());
    await s.engine.accept(await s.ringNext());
    await s.engine.decline(await s.ringNext());
    expect(await s.upcoming()).toEqual(['Gym 2 @ 06:35']);
  });
  test('at the start, "call again" means in 5 minutes', async () => {
    const s = await withCalendar(event({ reminderMin: 0 }));
    const ring = await s.ringNext();
    await s.engine.accept(ring);
    await s.engine.callAgain(ring);
    expect(await s.upcoming()).toEqual(['Gym 1 @ 06:35']);
  });
});

test('moving a task to the calendar starts today only if it is still to come', async () => {
  const s = await setup(new Date(at(8, 0)));
  const tasks = await s.repo.listLocalTasks();
  const find = (title: string) => tasks.find((t) => t.title === title)!;
  const leave = toEvent(find('Leave home'), 'pending', at(8, 0));
  expect(leave).toMatchObject({
    startsToday: true,
    event: { begin: at(9, 30), rrule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', reminderMin: 10 },
  });
  expect(toEvent(find('Bath'), 'done', at(8, 0)).event.begin).toBe(at(8, 30, 24));
  expect(toEvent(find('Wake up'), 'pending', at(8, 0)).event).toMatchObject({
    begin: at(7, 0, 24),
    rrule: 'FREQ=DAILY',
  });
});

test('retiring keeps history but stops the calls', async () => {
  const s = await setup(new Date(at(6, 0)));
  await s.engine.sync();
  const id = (await s.repo.listLocalTasks())[0].id;
  await s.engine.setStatus(id, TODAY, 'done');
  await s.engine.retireTask(id, true);
  expect((await s.repo.getLog(id, TODAY))?.status).toBe('done');
  expect((await s.repo.listLocalTasks()).some((t) => t.id === id)).toBe(false);
  expect(await s.upcoming()).toEqual(['Workout 0 @ 07:25']);
});

test('upgrading version 1 keeps history and own tasks but retires the old default routine', async () => {
  const db = memoryDb();
  await migrate(db);
  // Rebuild what version 1 left behind.
  await db.execAsync(`
    DROP TABLE settings; DROP TABLE calls; DROP INDEX tasks_calendar_key;
    ALTER TABLE tasks DROP COLUMN call_message; ALTER TABLE tasks DROP COLUMN on_date;
    ALTER TABLE tasks DROP COLUMN calendar_key;
    CREATE TABLE calls (task_id INTEGER, date TEXT, attempt INTEGER, state TEXT,
      last_ring_at INTEGER, next_ring_at INTEGER);
    INSERT INTO tasks (id, title, start_time, duration_min, days) VALUES
      (1, 'Wake up', '07:00', 10, '0123456'), (2, 'Bath', '08:30', 20, '0123456'),
      (3, 'Workout', '06:45', 45, '0123456'), (4, 'Medicine', '10:00', 5, '0123456');
    INSERT INTO calls VALUES (1, '${TODAY}', 0, 'accepted', 5, NULL), (2, '${TODAY}', 0, 'open', 5, 9);
    INSERT INTO logs (task_id, date, status, updated_at) VALUES
      (1, '${TODAY}', 'done', 5), (2, '${TODAY}', 'snoozed', 5), (4, '${TODAY}', 'pending', 5);
    PRAGMA user_version = 1;`);
  await migrate(db);
  // An edited default counts as the user's own.
  expect(await db.getAllAsync("SELECT title FROM tasks WHERE days <> '' ORDER BY id", [])).toEqual([
    { title: 'Workout' },
    { title: 'Medicine' },
  ]);
  expect(await db.getAllAsync('SELECT task_id, status FROM logs ORDER BY task_id', [])).toEqual([
    { task_id: 1, status: 'done' },
    { task_id: 4, status: 'pending' },
  ]);
  expect(await db.getAllAsync('SELECT task_id, state FROM calls', [])).toEqual([
    { task_id: 1, state: 'accepted' },
  ]);
});

test('a new install has no tasks', async () => {
  const db = memoryDb();
  await migrate(db);
  expect(await db.getAllAsync('SELECT * FROM tasks', [])).toEqual([]);
});
