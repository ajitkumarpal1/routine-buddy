import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import RoutineCall from '../modules/routine-call';
import { restoreRingingCall } from './calls';
import { useActiveCall } from './calls/store';
import { CallScreen } from './screens/CallScreen';
import { colors } from './theme';

/** Root of CallActivity, the screen that opens over the lock screen. */
export default function CallRoot() {
  const call = useActiveCall();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    (async () => {
      // The activity can open a moment before the notification is listed as displayed.
      for (let i = 0; i < 5 && live; i++) {
        if (await restoreRingingCall()) break;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    })()
      .catch((e) => console.error('Could not restore call', e))
      .then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (ready && !call) RoutineCall.finishCallActivity().catch(console.error);
  }, [ready, call]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      {call && <CallScreen call={call} />}
    </View>
  );
}
