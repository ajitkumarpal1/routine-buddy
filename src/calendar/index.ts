import { PermissionsAndroid } from 'react-native';
import RoutineCall, { type PhoneCalendar, type RefreshResult } from '../../modules/routine-call';
import { getEngine } from '../calls';
import { getRepo } from '../db';
import { addDays, dateKey, startAt } from '../domain/time';
import { toCalendarTasks } from './events';

const CALENDAR = 'calendar';
const SYNCED_AT = 'calendar_synced_at';
/** As far ahead as the call engine looks for the next ring. */
const DAYS_AHEAD = 9;

export type Connection = { id: string; name: string };

export async function getConnection(): Promise<(Connection & { syncedAt: number | null }) | null> {
  const repo = await getRepo();
  const saved = await repo.getSetting(CALENDAR);
  if (!saved) return null;
  const syncedAt = await repo.getSetting(SYNCED_AT);
  return { ...(JSON.parse(saved) as Connection), syncedAt: syncedAt ? Number(syncedAt) : null };
}

export async function requestCalendarAccess(): Promise<boolean> {
  // Reading only: the calendar is the routine, and the app must never add to it.
  const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CALENDAR);
  return res === PermissionsAndroid.RESULTS.GRANTED;
}

export const listCalendars = () => RoutineCall.getCalendars();

export async function connect({ id, name }: PhoneCalendar): Promise<void> {
  await (await getRepo()).setSetting(CALENDAR, JSON.stringify({ id, name }));
  await syncCalendar();
}

export async function disconnect(): Promise<void> {
  const repo = await getRepo();
  await repo.setSetting(CALENDAR, null);
  await repo.setSetting(SYNCED_AT, null);
  await (await getEngine()).importCalendar([]);
}

/** Turns the phone's copy of the calendar into calls. Does nothing if none is connected. */
export async function syncCalendar(): Promise<void> {
  const calendar = await getConnection();
  if (!calendar) return;
  const now = Date.now();
  const today = dateKey(new Date(now));
  const from = startAt(today, '00:00');
  const to = startAt(addDays(today, DAYS_AHEAD), '00:00');
  // Throws rather than returning nothing if the calendar or the permission is gone, because an
  // empty list deletes every call.
  const found = await RoutineCall.getOccurrences(calendar.id, from, to);
  const tasks = toCalendarTasks(found.filter((o) => o.begin >= from && o.begin < to));
  await (await getRepo()).setSetting(SYNCED_AT, String(now));
  await (await getEngine()).importCalendar(tasks); // also makes screens reload
}

/** Calls back when Google's changes reach the phone, however late. Returns a function that stops it. */
export function watchCalendar(onChange: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // One sync reports many changes; read once they stop.
  const sub = RoutineCall.addListener('onCalendarChanged', () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, 1500);
  });
  return () => {
    clearTimeout(timer);
    sub.remove();
  };
}

/** The Sync button: fetches changes from Google, then reads the phone's copy either way. */
export async function syncFromGoogle(): Promise<RefreshResult> {
  const calendar = await getConnection();
  if (!calendar) return 'done';
  let result = await RoutineCall.refreshCalendar(calendar.id);
  // Once only: Android remembers the choice until the app is uninstalled.
  if (result === 'no-access' && (await RoutineCall.requestAccountAccess(calendar.id))) {
    result = await RoutineCall.refreshCalendar(calendar.id);
  }
  await syncCalendar();
  return result;
}

/** For a routine that is already in the calendar: stops the app's own copy, so nothing rings twice. */
export async function removeLocalRoutine(): Promise<void> {
  const [repo, engine] = [await getRepo(), await getEngine()];
  for (const task of await repo.listLocalTasks()) await engine.retireTask(task.id);
}
