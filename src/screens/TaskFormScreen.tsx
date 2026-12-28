import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { useEffect, useState } from 'react';
import { Alert, BackHandler, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getEngine } from '../calls';
import { Button, Chip } from '../components/ui';
import { dateKey, formatTime, startAt, toTime } from '../domain/time';
import type { Priority, Task } from '../domain/types';
import { colors } from '../theme';

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PRIORITIES: [Priority, string][] = [
  [1, 'High'],
  [2, 'Normal'],
  [3, 'Low'],
];

const wholeNumber = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s) : null);

export function TaskFormScreen({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const [title, setTitle] = useState(task?.title ?? '');
  const [time, setTime] = useState(task?.start_time ?? '09:00');
  const [duration, setDuration] = useState(String(task?.duration_min ?? 30));
  const [remind, setRemind] = useState(String(task?.remind_before_min ?? 5));
  const [days, setDays] = useState(task?.days ?? '0123456');
  const [priority, setPriority] = useState<Priority>(task?.priority ?? 2);
  const [message, setMessage] = useState(task?.call_message ?? '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  const pickTime = () =>
    DateTimePickerAndroid.open({
      mode: 'time',
      value: new Date(startAt(dateKey(new Date()), time)),
      onChange: (event, date) => {
        if (event.type === 'set' && date) setTime(toTime(date));
      },
    });

  const toggleDay = (d: string) =>
    setDays(days.includes(d) ? days.replace(d, '') : [...days, d].sort().join(''));

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (e) {
      setBusy(false);
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  };

  const save = () => {
    const duration_min = wholeNumber(duration);
    const remind_before_min = wholeNumber(remind);
    if (!title.trim()) return Alert.alert('Give the task a title');
    if (!duration_min) return Alert.alert('Duration must be at least 1 minute');
    if (remind_before_min === null || remind_before_min >= 24 * 60) {
      return Alert.alert('Call before must be between 0 and 1439 minutes');
    }
    if (!days) return Alert.alert('Pick at least one day');
    void run(async () => {
      const engine = await getEngine();
      await engine.saveTask(task?.id ?? null, {
        title: title.trim(),
        start_time: time,
        duration_min,
        days,
        remind_before_min,
        priority,
        call_message: message.trim() || null,
      });
    });
  };

  const remove = (id: number) =>
    Alert.alert('Delete this task?', 'Its history is deleted too.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void run(async () => (await getEngine()).deleteTask(id)),
      },
    ]);

  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Text style={styles.heading}>{task ? 'Edit task' : 'New task'}</Text>

      <Text style={styles.label}>Title</Text>
      <TextInput value={title} onChangeText={setTitle} style={styles.input} autoFocus={!task} />

      <Text style={styles.label}>Starts at</Text>
      <Button title={formatTime(time)} outline onPress={pickTime} />

      <View style={styles.columns}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Duration (min)</Text>
          <TextInput
            value={duration}
            onChangeText={setDuration}
            keyboardType="number-pad"
            style={styles.input}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>Call before (min)</Text>
          <TextInput
            value={remind}
            onChangeText={setRemind}
            keyboardType="number-pad"
            style={styles.input}
          />
        </View>
      </View>

      <Text style={styles.label}>Days</Text>
      <View style={styles.chips}>
        {DAY_NAMES.map((name, i) => (
          <Chip
            key={name}
            title={name}
            selected={days.includes(String(i))}
            onPress={() => toggleDay(String(i))}
          />
        ))}
      </View>

      <Text style={styles.label}>Priority</Text>
      <View style={styles.chips}>
        {PRIORITIES.map(([value, name]) => (
          <Chip
            key={value}
            title={name}
            selected={priority === value}
            onPress={() => setPriority(value)}
          />
        ))}
      </View>

      <Text style={styles.label}>What the call says (optional)</Text>
      <TextInput
        value={message}
        onChangeText={setMessage}
        placeholder="{task}. {minutes_left} minutes left."
        placeholderTextColor={colors.muted}
        multiline
        style={styles.input}
      />

      <View style={styles.columns}>
        <Button title="Cancel" outline style={{ flex: 1 }} disabled={busy} onPress={onClose} />
        <Button title="Save" style={{ flex: 1 }} disabled={busy} onPress={save} />
      </View>
      {task && (
        <Button
          title="Delete task"
          outline
          color={colors.red}
          disabled={busy}
          onPress={() => remove(task.id)}
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  form: { padding: 16, gap: 10 },
  heading: { color: colors.text, fontSize: 24, fontWeight: '700' },
  label: { color: colors.muted, marginTop: 8, marginBottom: 2 },
  input: {
    color: colors.text,
    backgroundColor: colors.card,
    borderRadius: 10,
    paddingHorizontal: 14,
    minHeight: 48,
    fontSize: 16,
  },
  columns: { flexDirection: 'row', gap: 12, marginTop: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
