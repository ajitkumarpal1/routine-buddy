import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { getEngine } from '../calls';
import { useNow, useQuery } from '../components/hooks';
import { SetupCard } from '../components/SetupCard';
import { Button } from '../components/ui';
import { runsOn } from '../domain/schedule';
import { addDays, dateKey, formatMinutes, formatTime, minutesUntil, startAt } from '../domain/time';
import type { LogStatus, LogWithTask } from '../domain/types';
import { colors, statusColor } from '../theme';

const setStatus = (log: LogWithTask, status: LogStatus) =>
  getEngine()
    .then((e) => e.setStatus(log.task_id, log.date, status))
    .catch((e) => console.error('Could not update task', e));

export function TodayScreen({ onEdit }: { onEdit: (taskId: number) => void }) {
  const now = useNow();
  const today = dateKey(new Date(now));
  const logs = useQuery((r) => r.listDay(today), today);
  const tasks = useQuery((r) => r.listTasks(), '');
  const [openId, setOpenId] = useState<number | null>(null);

  const isOpen = (l: LogWithTask) => l.status !== 'done' && l.status !== 'skipped';
  const tomorrow = addDays(today, 1);
  const nextToday = logs?.find((l) => isOpen(l) && startAt(today, l.start_time) > now);
  const next = nextToday ?? tasks?.find((t) => runsOn(t, tomorrow));
  const nextStart = next && startAt(nextToday ? today : tomorrow, next.start_time);
  const done = logs?.filter((l) => l.status === 'done').length ?? 0;

  return (
    <FlatList
      data={logs}
      keyExtractor={(l) => String(l.id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <>
          <SetupCard />
          <View style={styles.next}>
            {next && nextStart ? (
              <>
                <Text style={styles.nextLabel}>NEXT{nextToday ? '' : ' (TOMORROW)'}</Text>
                <Text style={styles.nextTitle}>{next.title}</Text>
                <Text style={styles.nextTime}>
                  {formatMinutes(minutesUntil(nextStart, now))} left · {formatTime(next.start_time)}
                </Text>
              </>
            ) : (
              <Text style={styles.nextTitle}>
                {logs && tasks ? 'Nothing coming up' : 'Loading…'}
              </Text>
            )}
            {!!logs?.length && (
              <Text style={styles.progress}>
                {done} of {logs.length} done today
              </Text>
            )}
          </View>
        </>
      }
      ListEmptyComponent={
        logs ? <Text style={styles.empty}>No tasks today. Press Sync to use your Google Calendar, or + Add.</Text> : null
      }
      renderItem={({ item }) => (
        <TaskRow
          log={item}
          expanded={openId === item.id}
          onToggle={() => setOpenId(openId === item.id ? null : item.id)}
          onEdit={() => onEdit(item.task_id)}
        />
      )}
    />
  );
}

function TaskRow(props: {
  log: LogWithTask;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const { log } = props;
  const done = log.status === 'done';
  const [note, setNote] = useState(log.note ?? '');
  const saveNote = () => {
    if (note.trim() === (log.note ?? '')) return;
    getEngine()
      .then((e) => e.setNote(log.task_id, log.date, note))
      .catch((e) => console.error('Could not save note', e));
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={log.title}
          accessibilityState={{ checked: done }}
          hitSlop={10}
          onPress={() => setStatus(log, done ? 'pending' : 'done')}
          style={[styles.check, done && styles.checked]}
        >
          {done && <Text style={styles.tick}>✓</Text>}
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={props.onToggle}>
          <Text style={[styles.title, !['pending', 'snoozed'].includes(log.status) && styles.dim]}>
            {log.priority === 1 ? '! ' : ''}
            {log.title}
          </Text>
          <Text style={styles.meta}>
            {formatTime(log.start_time)} · {formatMinutes(log.duration_min)}
          </Text>
        </Pressable>
        {log.status !== 'pending' && (
          <Text style={{ color: statusColor[log.status], fontWeight: '600' }}>{log.status}</Text>
        )}
      </View>
      {props.expanded && (
        <View style={styles.details}>
          <TextInput
            value={note}
            onChangeText={setNote}
            onEndEditing={saveNote}
            placeholder="Note"
            placeholderTextColor={colors.muted}
            style={styles.input}
          />
          <View style={styles.actions}>
            <Button
              title={log.status === 'skipped' ? 'Undo skip' : 'Skip today'}
              outline
              style={{ flex: 1 }}
              onPress={() => setStatus(log, log.status === 'skipped' ? 'pending' : 'skipped')}
            />
            <Button title={log.calendar_key ? 'Open in calendar' : 'Edit task'} outline style={{ flex: 1 }} onPress={props.onEdit} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, paddingBottom: 96 },
  next: { backgroundColor: colors.card, borderRadius: 16, padding: 18, marginBottom: 14 },
  nextLabel: { color: colors.muted, fontWeight: '700', fontSize: 12, letterSpacing: 1 },
  nextTitle: { color: colors.text, fontSize: 24, fontWeight: '700', marginTop: 4 },
  nextTime: { color: colors.accent, fontSize: 17, fontWeight: '600', marginTop: 4 },
  progress: { color: colors.muted, marginTop: 10 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 24 },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  check: {
    width: 28,
    height: 28,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checked: { backgroundColor: colors.green, borderColor: colors.green },
  tick: { color: colors.bg, fontWeight: '900', fontSize: 16 },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  dim: { color: colors.muted },
  meta: { color: colors.muted, marginTop: 2 },
  details: { marginTop: 14, gap: 10 },
  input: {
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  actions: { flexDirection: 'row', gap: 10 },
});
