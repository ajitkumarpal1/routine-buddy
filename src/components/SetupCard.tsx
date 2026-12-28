import notifee, { AndroidNotificationSetting, AuthorizationStatus } from '@notifee/react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, StyleSheet, Text, View } from 'react-native';
import RoutineCall from '../../modules/routine-call';
import { getRepo } from '../db';
import { colors } from '../theme';
import { Button } from './ui';

type Item = { key: string; title: string; why: string; fix: () => Promise<unknown> };

// These close apps in the background by their own rules, which no Android permission covers and no
// app can read. So the user is asked to check once.
const STRICT_BRANDS = ['oppo', 'realme', 'oneplus', 'vivo', 'iqoo', 'xiaomi', 'redmi', 'poco'];
const BACKGROUND_CHECKED = 'background_checked';

const isStrictBrand = () =>
  Platform.OS === 'android' && STRICT_BRANDS.includes(Platform.constants.Brand.toLowerCase());

/** Resolves once the user answers. */
const askBackground = () =>
  new Promise<void>((resolve, reject) => {
    const confirm = async () => (await getRepo()).setSetting(BACKGROUND_CHECKED, '1');
    Alert.alert(
      'Let calls ring while the app is closed',
      'Open settings, then Battery usage (or Battery). Turn on "Allow background activity", and ' +
        '"Allow auto launch" if it is there. Then come back, tap Allow again and press "It is on".',
      [
        { text: 'It is on', onPress: () => confirm().then(resolve, reject) },
        { text: 'Open settings', onPress: () => Linking.openSettings().then(resolve, reject) },
      ],
      { cancelable: true, onDismiss: resolve },
    );
  });

async function missingPermissions(): Promise<Item[]> {
  const settings = await notifee.getNotificationSettings();
  const items: Item[] = [];
  if (settings.authorizationStatus !== AuthorizationStatus.AUTHORIZED) {
    items.push({
      key: 'notifications',
      title: 'Notifications',
      why: 'Without this no call can appear.',
      fix: async () => {
        const res = await notifee.requestPermission();
        // Android stops asking after two refusals; only the settings page helps then.
        if (res.authorizationStatus !== AuthorizationStatus.AUTHORIZED) {
          await notifee.openNotificationSettings();
        }
      },
    });
  }
  if (settings.android.alarm !== AndroidNotificationSetting.ENABLED) {
    items.push({
      key: 'alarm',
      title: 'Alarms & reminders',
      why: 'Needed to ring at the exact time.',
      fix: () => notifee.openAlarmPermissionSettings(),
    });
  }
  if (!RoutineCall.canUseFullScreenIntent()) {
    items.push({
      key: 'fullscreen',
      title: 'Full-screen calls',
      why: 'Shows the call over the lock screen.',
      fix: () => RoutineCall.openFullScreenIntentSettings(),
    });
  }
  if (await notifee.isBatteryOptimizationEnabled()) {
    items.push({
      key: 'battery',
      title: 'No battery limits',
      why: 'Stops Android from delaying or killing calls.',
      fix: () => RoutineCall.requestIgnoreBatteryOptimizations(),
    });
  }
  if (isStrictBrand() && !(await (await getRepo()).getSetting(BACKGROUND_CHECKED))) {
    items.push({
      key: 'background',
      title: 'Background activity',
      why: 'This phone closes apps by itself, and then calls do not ring.',
      fix: askBackground,
    });
  }
  return items;
}

/** Lists permissions that calls still need. Renders nothing once all are granted. */
export function SetupCard() {
  const [items, setItems] = useState<Item[]>([]);
  const refresh = useCallback(() => {
    missingPermissions()
      .then(setItems)
      .catch((e) => console.error('Permission check failed', e));
  }, []);

  useEffect(() => {
    // The one permission with an in-app dialog; the others open a settings page on tap.
    notifee
      .requestPermission()
      .catch((e) => console.error('Permission request failed', e))
      .then(refresh);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  if (!items.length) return null;
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Allow these so calls can ring</Text>
      {items.map((item) => (
        <View key={item.key} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.why}>{item.why}</Text>
          </View>
          <Button
            title="Allow"
            color={colors.amber}
            onPress={() => {
              item
                .fix()
                .catch((e) => console.error('Could not open setting', e))
                .then(refresh);
            }}
          />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderColor: colors.amber,
    borderRadius: 14,
    padding: 14,
    gap: 12,
    marginBottom: 14,
  },
  heading: { color: colors.amber, fontWeight: '700', fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: colors.text, fontWeight: '600' },
  why: { color: colors.muted, fontSize: 13 },
});
