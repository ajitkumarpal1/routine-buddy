package expo.modules.routinecall

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

/** Opened by the call notification's full-screen intent. Renders the "call" JS component. */
class CallActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    // React Native restores its own state; restored fragments would crash.
    super.onCreate(null)
  }

  override fun getMainComponentName(): String = "call"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)
}
