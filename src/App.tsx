import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { getEngine, restoreRingingCall } from './calls';
import { useActiveCall } from './calls/store';
import type { RefreshResult } from '../modules/routine-call';
import { getConnection, syncCalendar, syncFromGoogle, watchCalendar } from './calendar';
import { Button } from './components/ui';
import { useQuery } from './components/hooks';
import { getRepo } from './db';
import type { Task } from './domain/types';
import { CalendarScreen } from './screens/CalendarScreen';
import { CallScreen } from './screens/CallScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { TaskFormScreen } from './screens/TaskFormScreen';
import { TodayScreen } from './screens/TodayScreen';
import { formatTime, toTime } from './domain/time';
import { colors } from './theme';

type Form = { task: Task | null };

// Nothing is wrong here: the phone syncs with Google by itself too, only not at this moment.
const ON_ITS_WAY = 'New changes from Google will appear here by themselves.';
const NOT_SYNCED: Record<Exclude<RefreshResult, 'done'>, string> = {
  slow: ON_ITS_WAY,
  'no-access': 'Press Sync again and pick your Google account to allow syncing.',
  offline: 'No internet, so this may be out of date.',
  'battery-saver': 'Battery saver is stopping sync, so this may be out of date.',
  'sync-off': 'Calendar sync is off in the phone settings, so this may be out of date.',
  'not-started': ON_ITS_WAY,
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export default function App() {
  const [tab, setTab] = useState<'today' | 'history'>('today');
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [notSynced, setNotSynced] = useState<string | null>(null);
  const calendar = useQuery(getConnection, '');
  const calendarId = calendar?.id;
  const call = useActiveCall();

  useEffect(() => {
    // Creates today's log rows and repairs the alarm chain each time the app is opened.
    const refresh = () =>
      getEngine()
        .then((e) => e.sync())
        .then(restoreRingingCall)
        .then(() => setError(null))
        .catch((e) => setError(message(e)))
        .then(syncCalendar)
        .then(() => setSyncError(null))
        .catch((e) => setSyncError(message(e)));
    void refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!calendarId) return;
    return watchCalendar(() => {
      syncCalendar()
        .then(() => {
          setSyncError(null);
          setNotSynced(null);
        })
        .catch((e) => setSyncError(message(e)));
    });
  }, [calendarId]);

  const fetchFromGoogle = async () => {
    setSyncing(true);
    try {
      const result = await syncFromGoogle();
      setSyncError(null);
      setNotSynced(result === 'done' ? null : NOT_SYNCED[result]);
    } catch (e) {
      setSyncError(message(e));
    } finally {
      setSyncing(false);
    }
  };
  const sync = () => (calendar ? void fetchFromGoogle() : setCalendarOpen(true));

  const edit = (id: number) =>
    getRepo()
      .then((r) => r.getTask(id))
      .then((task) => {
        if (task?.calendar_key) {
          const [eventId] = task.calendar_key.split(':');
          return Linking.openURL(`content://com.android.calendar/events/${eventId}`);
        }
        if (task) setForm({ task });
      })
      .catch((e) => setError(String(e)));

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.heading}>{tab === 'today' ? 'Today' : 'History'}</Text>
          <Button title={syncing ? 'Syncing…' : 'Sync'} outline disabled={syncing} onPress={sync} />
          <Button title="+ Add" onPress={() => setForm({ task: null })} />
        </View>
        {error && <Text style={styles.error}>Calls are not scheduled: {error}</Text>}
        {calendar && (
          <Pressable
            accessibilityRole="button"
            style={styles.calendar}
            onPress={() => setCalendarOpen(true)}
          >
            <Text style={{ color: colors.muted }}>
              {calendar.name}
              {calendar.syncedAt && ` · read ${formatTime(toTime(new Date(calendar.syncedAt)))}`}
              {' · settings'}
            </Text>
          </Pressable>
        )}
        {syncError && <Text style={styles.error}>Calendar: {syncError}</Text>}
        {notSynced && !syncError && (
          <Pressable
            accessibilityRole="button"
            style={styles.calendar}
            onPress={() =>
              Linking.openURL(`content://com.android.calendar/time/${Date.now()}`).catch((e) =>
                setSyncError(message(e)),
              )
            }
          >
            <Text style={{ color: notSynced === ON_ITS_WAY ? colors.muted : colors.amber }}>
              {notSynced}
            </Text>
            <Text style={{ color: colors.accent }}>Something missing? Open Google Calendar, then come back</Text>
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          {tab === 'today' ? <TodayScreen onEdit={edit} /> : <HistoryScreen />}
        </View>
        <View style={styles.tabs}>
          {(['today', 'history'] as const).map((t) => (
            <Pressable
              key={t}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
              onPress={() => setTab(t)}
              style={styles.tab}
            >
              <Text style={[styles.tabLabel, tab === t && { color: colors.accent }]}>
                {t === 'today' ? 'Today' : 'History'}
              </Text>
            </Pressable>
          ))}
        </View>
      </SafeAreaView>

      {/* Plain overlays, not <Modal>: a Modal attaches to whichever activity is in front, which
          can be CallActivity. The call also has to cover a half-filled form without closing it. */}
      {form && (
        <SafeAreaView style={[StyleSheet.absoluteFill, styles.screen]}>
          <TaskFormScreen task={form.task} onClose={() => setForm(null)} />
        </SafeAreaView>
      )}
      {calendarOpen && (
        <SafeAreaView style={[StyleSheet.absoluteFill, styles.screen]}>
          <CalendarScreen
            onClose={() => setCalendarOpen(false)}
            // The phone's copy can be old, so a calendar that was just picked is fetched at once.
            onConnected={() => {
              setCalendarOpen(false);
              void fetchFromGoogle();
            }}
          />
        </SafeAreaView>
      )}
      {call && (
        <View style={StyleSheet.absoluteFill}>
          <CallScreen call={call} />
        </View>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  heading: { color: colors.text, fontSize: 28, fontWeight: '800', flex: 1 },
  error: { color: colors.red, paddingHorizontal: 16, paddingBottom: 8 },
  calendar: { paddingHorizontal: 16, paddingBottom: 10 },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { color: colors.muted, fontWeight: '700', alignSelf: 'stretch', textAlign: 'center' },
});
