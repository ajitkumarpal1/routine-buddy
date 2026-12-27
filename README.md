# Routine Buddy

A daily routine app for Android that calls you when it is time to start something. Accept, and it
says the task and the minutes left. Decline, and it calls again.

Expo SDK 54 dev build, expo-sqlite, Notifee, expo-speech. It does not run in Expo Go.

## Run it

You need Android Studio's SDK and JDK 17.

```sh
npm install
npx expo run:android                    # dev build, needs Metro running
npx expo run:android --variant release  # standalone build for daily use
npm test && npm run typecheck
```

Use the release variant on the phone you rely on. A dev build loads its JavaScript from your
computer, so when Metro is off the phone still rings but nothing happens after that: no speech, no
re-ring, no next alarm.

On first start, allow everything in the yellow card on the Today screen. Xiaomi, Oppo, Vivo and
similar phones also have an "Autostart" setting that has to be on.

## How calls work

- `src/calls/engine.ts` holds the rules, with no Android code in it. Its state is in the `calls`
  table, so it survives the process being killed between rings.
- When a call rings, its re-ring and the next task's first ring are scheduled. Opening the app
  rebuilds both, which repairs the chain after a force-stop.
- A ring that Android never delivered to the app rings again when the app next wakes up, up to 10
  minutes late. After that it is `missed`.
- Decline rings again after 5 minutes, at most 3 times, then the log becomes `missed`. An unanswered
  call stops after a minute and counts as declined.
- A first ring delivered over an hour late, for example because the phone was off, is `missed`.
- Accepting a call before the start asks whether another one is needed. "I'm on it" and "Already
  done" end it. Without an answer the phone calls once more at the start.
- `modules/routine-call` is a small native module: the lock-screen `CallActivity`, the full-screen
  and battery permissions that Notifee does not cover, and access to the phone's calendars.
- While the phone is unlocked and in use, Android shows a heads-up with Accept and Decline instead
  of the full screen.

The app starts empty. Connect a calendar with **Sync**, or add tasks with **+ Add**.

## Google Calendar

Events can be calls, so anything that edits your calendar (Claude, ChatGPT, you) can plan them.
There is no server and no Google sign-in in the app: it reads the calendars Android already syncs.

1. Make a separate calendar on calendar.google.com, for example "Routine", and turn it on in the
   Google Calendar app on the phone.
2. In Routine Buddy press **Sync** and pick it. The first Sync after that asks for the Google account;
   Android ignores sync requests from an app that has not been given one. Then either move the app's own repeating
   tasks into it, or remove them if the calendar already has them (otherwise both ring).
3. After a change, press **Sync**. Opening the app and every incoming call also read the phone's copy,
   and while the app is open it picks up changes as they reach the phone. If Android does not start
   the sync (battery saver, sync turned off), the app says so; opening Google Calendar fetches them.

| In the event | In the app |
| --- | --- |
| Start time, repeat rule | When it calls. All-day events are ignored |
| Pop-up reminder | How early it calls; 5 minutes without one |
| A `Say: ...` line in the description | What the call says; may hold `{task}` and `{minutes_left}` |

The sync is one way: done, skipped and missed stay in the app. The next 9 days are loaded each time.
`src/calendar/events.ts` holds the mapping.

## Notifee

`@notifee/react-native` is archived; 9.1.8 is its last release. That is why the app stays on Expo
SDK 54, which still uses Gradle 8. `react-native-notify-kit` is a maintained fork with the same API,
and the likely way forward when upgrading Expo.
