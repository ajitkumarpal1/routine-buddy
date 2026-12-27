import { requireNativeModule } from 'expo';
import type { Occurrence } from '../../src/calendar/events';

export type PhoneCalendar = { id: string; name: string; account: string; canWrite: boolean };
export type NewEvent = {
  title: string;
  description: string;
  begin: number;
  durationMin: number;
  rrule: string;
  reminderMin: number;
};

export type RefreshResult =
  'done' | 'slow' | 'no-access' | 'offline' | 'battery-saver' | 'sync-off' | 'not-started';

type RoutineCallModule = {
  /** Android 14+ can withhold full-screen intents; always true before that. */
  canUseFullScreenIntent(): boolean;
  openFullScreenIntentSettings(): Promise<void>;
  /** Shows the system's "ignore battery optimizations" dialog. */
  requestIgnoreBatteryOptimizations(): Promise<void>;
  /** Closes CallActivity if it is on top; does nothing over the normal app. */
  finishCallActivity(): Promise<void>;

  // The phone's calendar storage. All of these reject without the calendar permission.
  getCalendars(): Promise<PhoneCalendar[]>;
  /** Timed occurrences between two timestamps. Rejects if the calendar no longer exists. */
  getOccurrences(calendarId: string, from: number, to: number): Promise<Occurrence[]>;
  addEvent(calendarId: string, event: NewEvent): Promise<void>;
  /** Shows Android's account picker. True if the calendar's account may now be synced. */
  requestAccountAccess(calendarId: string): Promise<boolean>;
  /** Fetches changes from Google, or says why that did not work. */
  refreshCalendar(calendarId: string): Promise<RefreshResult>;
  /** Fires when anything in the phone's calendars changes. Needs the calendar permission. */
  addListener(event: 'onCalendarChanged', listener: () => void): { remove(): void };
};

export const CALL_ACTIVITY = 'expo.modules.routinecall.CallActivity';

export default requireNativeModule<RoutineCallModule>('RoutineCall');
