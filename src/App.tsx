import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { getEngine, restoreRingingCall } from './calls';
import { useActiveCall } from './calls/store';
import { Button } from './components/ui';
import { getRepo } from './db';
import type { Task } from './domain/types';
import { CallScreen } from './screens/CallScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { TaskFormScreen } from './screens/TaskFormScreen';
import { TodayScreen } from './screens/TodayScreen';
import { colors } from './theme';

type Form = { task: Task | null };

export default function App() {
  const [tab, setTab] = useState<'today' | 'history'>('today');
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = useActiveCall();

  useEffect(() => {
    // Creates today's log rows and repairs the alarm chain each time the app is opened.
    const refresh = () =>
      getEngine()
        .then((e) => e.sync())
        .then(restoreRingingCall)
        .then(() => setError(null))
        .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    void refresh();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    return () => sub.remove();
  }, []);

  const edit = (id: number) =>
    getRepo()
      .then((r) => r.getTask(id))
      .then((task) => task && setForm({ task }))
      .catch((e) => setError(String(e)));

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.heading}>{tab === 'today' ? 'Today' : 'History'}</Text>
          <Button title="+ Add" onPress={() => setForm({ task: null })} />
        </View>
        {error && <Text style={styles.error}>Calls are not scheduled: {error}</Text>}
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
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  // Stretched, like tabLabel: Android can measure bold text too narrow and drop the last letter.
  heading: { color: colors.text, fontSize: 28, fontWeight: '800', flex: 1 },
  error: { color: colors.red, paddingHorizontal: 16, paddingBottom: 8 },
  tabs: { flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border },
  tab: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { color: colors.muted, fontWeight: '700', alignSelf: 'stretch', textAlign: 'center' },
});
