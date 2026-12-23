import { requireNativeModule } from 'expo';

type RoutineCallModule = {
  /** Android 14+ can withhold full-screen intents; always true before that. */
  canUseFullScreenIntent(): boolean;
  openFullScreenIntentSettings(): Promise<void>;
  /** Shows the system's "ignore battery optimizations" dialog. */
  requestIgnoreBatteryOptimizations(): Promise<void>;
  /** Closes CallActivity if it is on top; does nothing over the normal app. */
  finishCallActivity(): Promise<void>;
};

export const CALL_ACTIVITY = 'expo.modules.routinecall.CallActivity';

export default requireNativeModule<RoutineCallModule>('RoutineCall');
