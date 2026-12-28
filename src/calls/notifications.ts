import notifee, {
  AlarmType,
  AndroidCategory,
  AndroidImportance,
  AndroidVisibility,
  TriggerType,
  type Notification,
} from '@notifee/react-native';
import { CALL_ACTIVITY } from '../../modules/routine-call';
import { formatTime } from '../domain/time';
import type { Ring } from '../domain/types';
import { RING_TIMEOUT, type Alarms } from './engine';

// Android freezes a channel's sound and importance once created: change the id to change them.
const CHANNEL_ID = 'routine-calls-v1';
const PREFIX = 'call';

export const ACTION_ACCEPT = 'accept';
export const ACTION_DECLINE = 'decline';

// The attempt is part of the id on purpose. Notifee deletes a trigger's stored row by id after
// showing it, which would race with a re-ring booked under the same id.
const ringId = (r: Ring) => `${PREFIX}:${r.taskId}:${r.date}:${r.attempt}`;

export function ringOf(n: Notification | undefined): Ring | null {
  const d = n?.data;
  if (!n?.id?.startsWith(`${PREFIX}:`) || !d) return null;
  return {
    taskId: Number(d.taskId),
    date: String(d.date),
    attempt: Number(d.attempt),
    ringAt: Number(d.ringAt),
  };
}

let channel: Promise<string> | null = null;
export function ensureChannel(): Promise<string> {
  channel ??= notifee
    .createChannel({
      id: CHANNEL_ID,
      name: 'Routine calls',
      description: 'Incoming calls for your tasks',
      importance: AndroidImportance.HIGH,
      visibility: AndroidVisibility.PUBLIC,
      // The phone's own ringtone.
      sound: 'content://settings/system/ringtone',
      vibration: true,
      vibrationPattern: [500, 1000, 500, 1000],
    })
    .catch((e) => {
      channel = null;
      throw e;
    });
  return channel;
}

export async function displayedRings(): Promise<Ring[]> {
  const shown = await notifee.getDisplayedNotifications();
  return shown.flatMap((d) => ringOf(d.notification) ?? []);
}

export const notifeeAlarms: Alarms = {
  async scheduled() {
    const triggers = await notifee.getTriggerNotifications();
    return triggers.flatMap((t) => ringOf(t.notification) ?? []);
  },

  async schedule(ring, task) {
    const channelId = await ensureChannel();
    const openCall = { id: 'open-call', launchActivity: CALL_ACTIVITY };
    await notifee.createTriggerNotification(
      {
        id: ringId(ring),
        title: task.title,
        body: `Starts at ${formatTime(task.start_time)}`,
        data: {
          taskId: String(ring.taskId),
          date: ring.date,
          attempt: String(ring.attempt),
          ringAt: String(ring.ringAt),
        },
        android: {
          channelId,
          category: AndroidCategory.CALL,
          importance: AndroidImportance.HIGH,
          visibility: AndroidVisibility.PUBLIC,
          smallIcon: 'ic_routine_call',
          color: '#22c55e',
          ongoing: true,
          autoCancel: false,
          loopSound: true,
          timeoutAfter: RING_TIMEOUT,
          fullScreenAction: openCall,
          pressAction: openCall,
          actions: [
            { title: 'Decline', pressAction: { id: ACTION_DECLINE } },
            { title: 'Accept', pressAction: { id: ACTION_ACCEPT } },
          ],
        },
      },
      {
        type: TriggerType.TIMESTAMP,
        // createTriggerNotification rejects a timestamp that passed while we were getting here.
        timestamp: Math.max(ring.ringAt, Date.now() + 500),
        // The alarm clock's own kind of alarm. Android holds back every other kind, exact ones too,
        // while the app is closed and its battery use is restricted, until the app is opened.
        alarmManager: { type: AlarmType.SET_ALARM_CLOCK },
      },
    );
  },

  unschedule: (ring) => notifee.cancelTriggerNotification(ringId(ring)),

  async dismiss(taskId, date) {
    for (const ring of await displayedRings()) {
      if (ring.taskId === taskId && ring.date === date) {
        await notifee.cancelDisplayedNotification(ringId(ring));
      }
    }
  },
};
