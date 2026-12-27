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
  /** Fetches changes from Google. False if that did not finish in time. */
  refreshCalendar(calendarId: string): Promise<boolean>;
};

export const CALL_ACTIVITY = 'expo.modules.routinecall.CallActivity';

export default requireNativeModule<RoutineCallModule>('RoutineCall');
