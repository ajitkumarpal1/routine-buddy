import notifee, { EventType, type Event } from '@notifee/react-native';
import * as Speech from 'expo-speech';
import { AppState } from 'react-native';
import { getRepo } from '../db';
import { speechLanguage } from '../domain/speech';
import { syncCalendar } from '../calendar';
import { createEngine, RING_TIMEOUT, type Engine } from './engine';
import {
  ACTION_ACCEPT,
  ACTION_DECLINE,
  displayedRings,
  notifeeAlarms,
  ringOf,
} from './notifications';
import { activeCall, dataVersion } from './store';

const SPEECH_TIMEOUT = 20_000;

/** Resolves when speech ends, so a headless task stays alive until the user heard it. */
function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, SPEECH_TIMEOUT);
    const finish = () => {
      clearTimeout(timer);
      resolve();
    };
    Speech.stop()
      .catch(() => {})
      .then(() =>
        Speech.speak(text, {
          language: speechLanguage(text),
          rate: 0.95,
          onDone: finish,
          onStopped: finish,
          onError: finish,
        }),
      );
  });
}

let engine: Promise<Engine> | null = null;
export function getEngine(): Promise<Engine> {
  engine ??= getRepo()
    .then((repo) =>
      createEngine({
        repo,
        alarms: notifeeAlarms,
        speak,
        now: Date.now,
        ui: {
          ringing: (ring, task) => activeCall.set({ ring, task, phase: 'ringing' }),
          accepted: (ring, task) =>
            // Accepted from the notification with the app closed: speech only, no screen.
            activeCall.set(
              AppState.currentState === 'active' ? { ring, task, phase: 'accepted' } : null,
            ),
          ended: (taskId, date) => {
            const current = activeCall.get()?.ring;
            if (current?.taskId === taskId && current.date === date) activeCall.set(null);
          },
          changed: () => dataVersion.set(dataVersion.get() + 1),
        },
      }),
    )
    .catch((e) => {
      engine = null;
      throw e;
    });
  return engine;
}

async function handleEvent({ type, detail }: Event): Promise<void> {
  const ring = ringOf(detail.notification);
  if (!ring) return;
  const e = await getEngine();
  if (type === EventType.DELIVERED) {
    await e.delivered(ring);
    // Every ring is a chance to pick up calendar changes without the app being opened.
    await syncCalendar().catch((err) => console.error('Calendar sync failed', err));
  } else if (type === EventType.ACTION_PRESS && detail.pressAction?.id === ACTION_ACCEPT) {
    await e.accept(ring);
  } else if (type === EventType.ACTION_PRESS && detail.pressAction?.id === ACTION_DECLINE) {
    await e.decline(ring);
  }
}

/** Must run at bundle load: Notifee starts the bundle without any UI to deliver events. */
export function registerCallEvents() {
  notifee.onBackgroundEvent(handleEvent);
  notifee.onForegroundEvent((event) => {
    handleEvent(event).catch((e) => console.error('Call event failed', e));
  });
}

/**
 * Picks up a call that is ringing right now but has no screen yet. Notifee drops an event that
 * arrives while the app is starting, so the visible notification is the source of truth.
 */
export async function restoreRingingCall(): Promise<boolean> {
  const e = await getEngine();
  for (const ring of await displayedRings()) await e.delivered(ring);
  return activeCall.get() !== null;
}

/** Closes the call screen, then shows another call if one is still ringing. */
export async function closeCall() {
  Speech.stop().catch(() => {});
  activeCall.set(null);
  await restoreRingingCall();
}

export { RING_TIMEOUT };
