import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { PhoneCalendar } from '../../modules/routine-call';
import {
  connect,
  disconnect,
  getConnection,
  listCalendars,
  moveRoutineToCalendar,
  removeLocalRoutine,
  requestCalendarAccess,
} from '../calendar';
import { useQuery } from '../components/hooks';
import { Button } from '../components/ui';
import { colors } from '../theme';

export function CalendarScreen({ onClose }: { onClose: () => void }) {
  const connection = useQuery(getConnection, '');
  const local = useQuery((r) => r.listLocalTasks(), '');
  const [calendars, setCalendars] = useState<PhoneCalendar[]>();
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  const load = useCallback(async () => {
    const allowed = await requestCalendarAccess();
    setDenied(!allowed);
    if (allowed) setCalendars(await listCalendars());
  }, []);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert('Calendar problem', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => void run(load), [run, load]);

  const canWrite = calendars?.find((c) => c.id === connection?.id)?.canWrite;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Google Calendar</Text>

      {denied && (
        <View style={styles.card}>
          <Text style={styles.text}>Allow calendar access so that events can become calls.</Text>
          <Button title="Allow" disabled={busy} onPress={() => run(load)} />
          <Button title="Open app settings" outline onPress={() => run(() => Linking.openSettings())} />
        </View>
      )}

      {connection ? (
        <>
          <View style={styles.card}>
            <Text style={styles.title}>{connection.name}</Text>
            <Text style={styles.text}>
              Every event with a time becomes a call. All-day events are ignored.
            </Text>
            <Button
              title="Disconnect"
              outline
              color={colors.red}
              disabled={busy}
              onPress={() => run(disconnect)}
            />
          </View>
          {!!local?.length && (
            <View style={styles.card}>
              <Text style={styles.title}>Tasks only in this app</Text>
              <Text style={styles.text}>
                {local.map((t) => t.title).join(', ')}.
              </Text>
              <Text style={styles.text}>
                If they are already in the calendar, remove them here or they will call you twice.
                If not, move them there so that Claude can edit them. Past history stays.
              </Text>
              <Button
                title="Remove from this app"
                disabled={busy}
                onPress={() =>
                  Alert.alert(
                    'Remove from this app?',
                    'Only the events in the calendar will call you from now on.',
                    [
                      { text: 'Cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => run(removeLocalRoutine) },
                    ],
                  )
                }
              />
              {canWrite && (
                <Button
                  title="Move to calendar"
                  outline
                  disabled={busy}
                  onPress={() => run(moveRoutineToCalendar)}
                />
              )}
            </View>
          )}
          <View style={styles.card}>
            <Text style={styles.title}>Changing it with Claude or by hand</Text>
            <Text style={styles.text}>
              Edit events in the calendar “{connection.name}”, then press Sync on the Today screen.
            </Text>
            <Text style={styles.text}>
              • The event's reminder is how early the call comes. Without one it is 5 minutes.
            </Text>
            <Text style={styles.text}>
              • A line “Say: ...” in the description is what the call says. It may hold {'{task}'}{' '}
              and {'{minutes_left}'}.
            </Text>
          </View>
        </>
      ) : (
        calendars && (
          <>
            <Text style={styles.text}>
              Pick the calendar that should call you. A separate one is best, for example “Routine”,
              or every meeting will ring. If you just made it on calendar.google.com, first turn it
              on in the Google Calendar app on this phone.
            </Text>
            {calendars.map((c) => (
              <View key={c.id} style={[styles.card, styles.row]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{c.name}</Text>
                  <Text style={styles.text}>{c.account}</Text>
                </View>
                <Button title="Use" disabled={busy} onPress={() => run(() => connect(c))} />
              </View>
            ))}
            {!calendars.length && (
              <Text style={styles.text}>
                No calendars on this phone yet. Open the Google Calendar app once and sign in.
              </Text>
            )}
            <Button title="Refresh list" outline disabled={busy} onPress={() => run(load)} />
          </>
        )
      )}
      <Button title="Close" outline onPress={onClose} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '700' },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  text: { color: colors.muted, lineHeight: 20 },
});
