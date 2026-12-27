import { useEffect } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { closeCall, getEngine, RING_TIMEOUT } from '../calls';
import type { ActiveCall } from '../calls/store';
import { useNow } from '../components/hooks';
import { Button } from '../components/ui';
import { MAX_RERINGS } from '../calls/engine';
import { formatTime, minutesUntil, startAt } from '../domain/time';
import { colors } from '../theme';

const report = (e: unknown) => console.error('Call action failed', e);

export function CallScreen({ call }: { call: ActiveCall }) {
  const { ring, task, phase } = call;
  const left = minutesUntil(startAt(ring.date, task.start_time), useNow(1000));

  // The notification stops ringing by itself after RING_TIMEOUT; close the screen
  // just after it, so that closeCall() no longer finds it displayed.
  useEffect(() => {
    if (phase !== 'ringing') return;
    const timer = setTimeout(() => closeCall().catch(report), RING_TIMEOUT + 2000);
    return () => clearTimeout(timer);
  }, [ring, phase]);

  // Back must not hide a call; it has to be answered.
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => back.remove();
  }, []);

  const finishWith = (status: 'done' | 'skipped') =>
    getEngine()
      .then((e) => e.setStatus(ring.taskId, ring.date, status))
      .then(closeCall)
      .catch(report);

  const answerWith = (action: 'onIt' | 'callAgain') =>
    getEngine()
      .then((e) => e[action](ring))
      .then(closeCall)
      .catch(report);

  return (
    <View style={styles.screen}>
      <View style={styles.info}>
        <Text style={styles.label}>
          {phase === 'accepted'
            ? 'On call'
            : `Routine call${ring.attempt ? ` · try ${ring.attempt + 1} of ${MAX_RERINGS + 1}` : ''}`}
        </Text>
        <Text style={styles.title}>{task.title}</Text>
        <Text style={styles.time}>{formatTime(task.start_time)}</Text>
        <Text style={styles.left}>
          {left > 0 ? `${left} min left` : left >= -1 ? 'Time to start' : `${-left} min late`}
        </Text>
      </View>

      {phase === 'ringing' ? (
        <View style={styles.actions}>
          <Button
            title="Decline"
            color={colors.red}
            style={styles.big}
            onPress={() => getEngine().then((e) => e.decline(ring)).catch(report)}
          />
          <Button
            title="Accept"
            color={colors.green}
            style={styles.big}
            onPress={() => getEngine().then((e) => e.accept(ring)).catch(report)}
          />
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <Button
            title="I'm on it"
            color={colors.green}
            style={styles.tall}
            onPress={() => answerWith('onIt')}
          />
          <Button
            title={left >= 2 ? `Call me again at ${formatTime(task.start_time)}` : 'Call again in 5 min'}
            outline
            style={styles.tall}
            onPress={() => answerWith('callAgain')}
          />
          <View style={styles.actions}>
            <Button title="Skip today" outline style={styles.big} onPress={() => finishWith('skipped')} />
            <Button title="Already done" outline style={styles.big} onPress={() => finishWith('done')} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 24,
    paddingTop: 96,
    paddingBottom: 72,
    justifyContent: 'space-between',
  },
  info: { alignItems: 'center', gap: 8 },
  label: { color: colors.muted, fontSize: 16 },
  title: { color: colors.text, fontSize: 40, fontWeight: '800', textAlign: 'center' },
  time: { color: colors.muted, fontSize: 20 },
  left: { color: colors.accent, fontSize: 24, fontWeight: '700', marginTop: 12 },
  actions: { flexDirection: 'row', gap: 16 },
  big: { flex: 1, minHeight: 64 },
  tall: { minHeight: 64 },
});
