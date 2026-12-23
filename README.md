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
- `modules/routine-call` is a small native module: the lock-screen `CallActivity`, and the
  full-screen and battery permissions that Notifee does not cover.
- While the phone is unlocked and in use, Android shows a heads-up with Accept and Decline instead
  of the full screen.

The routine is seeded on first start from `SEED_TASKS` in `src/db/schema.ts`.

## Notifee

`@notifee/react-native` is archived; 9.1.8 is its last release. That is why the app stays on Expo
SDK 54, which still uses Gradle 8. `react-native-notify-kit` is a maintained fork with the same API,
and the likely way forward when upgrading Expo.
