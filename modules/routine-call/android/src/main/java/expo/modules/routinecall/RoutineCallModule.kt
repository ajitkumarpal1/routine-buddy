package expo.modules.routinecall

import android.annotation.SuppressLint
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.database.ContentObserver
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.CalendarContract
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val CALENDAR_CHANGED = "onCalendarChanged"
private const val PICK_ACCOUNT = 7301

class RoutineCallModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val calendar get() = PhoneCalendar(context)

  private var accountRequest: Pair<Long, Promise>? = null

  private val calendarObserver = object : ContentObserver(Handler(Looper.getMainLooper())) {
    override fun onChange(selfChange: Boolean) = sendEvent(CALENDAR_CHANGED)
  }

  private fun openForThisApp(action: String) {
    val intent = Intent(action, Uri.parse("package:${context.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    context.startActivity(intent)
  }

  override fun definition() = ModuleDefinition {
    Name("RoutineCall")

    Events(CALENDAR_CHANGED)

    OnStartObserving(CALENDAR_CHANGED) {
      // Throws if the permission was taken away. Reading the calendar reports that to the user.
      runCatching {
        context.contentResolver
          .registerContentObserver(CalendarContract.CONTENT_URI, true, calendarObserver)
      }
    }

    OnStopObserving(CALENDAR_CHANGED) {
      context.contentResolver.unregisterContentObserver(calendarObserver)
    }

    Function("canUseFullScreenIntent") {
      Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
        context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
    }

    AsyncFunction("openFullScreenIntentSettings") {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        openForThisApp(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT)
      }
    }

    AsyncFunction("requestIgnoreBatteryOptimizations") {
      // Restricted on Google Play, but this app is an alarm clock at heart.
      @SuppressLint("BatteryLife")
      val action = Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS
      openForThisApp(action)
    }

    AsyncFunction("finishCallActivity") {
      (appContext.currentActivity as? CallActivity)?.finishAndRemoveTask()
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getCalendars") { calendar.list() }

    AsyncFunction("getOccurrences") { calendarId: String, from: Double, to: Double ->
      calendar.occurrences(calendarId.toLong(), from.toLong(), to.toLong())
    }

    AsyncFunction("addEvent") { calendarId: String, event: NewEvent ->
      calendar.add(calendarId.toLong(), event)
    }

    AsyncFunction("requestAccountAccess") { calendarId: String, promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      accountRequest?.second?.resolve(false)
      accountRequest = calendarId.toLong() to promise
      activity.startActivityForResult(calendar.accountPicker(calendarId.toLong()), PICK_ACCOUNT)
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, result ->
      if (result.requestCode == PICK_ACCOUNT) {
        accountRequest?.let { (id, promise) -> promise.resolve(calendar.canSync(id)) }
        accountRequest = null
      }
    }

    AsyncFunction("refreshCalendar") Coroutine { calendarId: String ->
      calendar.refresh(calendarId.toLong())
    }
  }
}
