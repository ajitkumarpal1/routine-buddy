import { SectionList, StyleSheet, Text, View } from 'react-native';
import { useNow, useQuery } from '../components/hooks';
import { addDays, dateKey, formatTime, parseDateKey } from '../domain/time';
import type { LogWithTask } from '../domain/types';
import { colors, statusColor } from '../theme';

const DAYS_SHOWN = 60;

function groupByDate(logs: LogWithTask[]) {
  const sections: { date: string; data: LogWithTask[] }[] = [];
  for (const log of logs) {
    const last = sections[sections.length - 1];
    if (last?.date === log.date) last.data.push(log);
    else sections.push({ date: log.date, data: [log] });
  }
  return sections;
}

export function HistoryScreen() {
  const today = dateKey(new Date(useNow(60_000)));
  const logs = useQuery((r) => r.listHistory(addDays(today, -DAYS_SHOWN), today), today);

  return (
    <SectionList
      sections={groupByDate(logs ?? [])}
      keyExtractor={(l) => String(l.id)}
      contentContainerStyle={styles.list}
      stickySectionHeadersEnabled={false}
      ListEmptyComponent={
        logs ? <Text style={styles.empty}>Past days will show up here.</Text> : null
      }
      renderSectionHeader={({ section }) => (
        <View style={styles.header}>
          <Text style={styles.date}>{parseDateKey(section.date).toDateString()}</Text>
          <Text style={styles.count}>
            {section.data.filter((l) => l.status === 'done').length}/{section.data.length} done
          </Text>
        </View>
      )}
      renderItem={({ item }) => (
        <View style={styles.row}>
          <Text style={styles.time}>{formatTime(item.start_time)}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{item.title}</Text>
            {!!item.note && <Text style={styles.note}>{item.note}</Text>}
          </View>
          <Text style={{ color: statusColor[item.status], fontWeight: '600' }}>{item.status}</Text>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { padding: 16 },
  empty: { color: colors.muted, textAlign: 'center', marginTop: 40 },
  header: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16, marginBottom: 6 },
  date: { color: colors.text, fontWeight: '700', fontSize: 16 },
  count: { color: colors.accent, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  time: { color: colors.muted, width: 76 },
  title: { color: colors.text },
  note: { color: colors.muted, fontSize: 13, marginTop: 2 },
});
