package expo.modules.routinecall

import android.accounts.Account
import android.accounts.AccountManager
import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
import android.database.Cursor
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.delay
import java.util.TimeZone

class NewEvent : Record {
  @Field val title: String = ""
  @Field val description: String = ""
  @Field val begin: Double = 0.0
  @Field val durationMin: Int = 0
  @Field val rrule: String = ""
  @Field val reminderMin: Int = 0
}

/** The phone's copy of the user's calendars, which the Google Calendar app keeps in sync. */
class PhoneCalendar(private val context: Context) {
  private val resolver = context.contentResolver

  private fun <T> Cursor?.rows(read: (Cursor) -> T): List<T> {
    val cursor = this ?: throw CodedException("The phone has no calendar storage")
    return cursor.use { generateSequence { if (it.moveToNext()) read(it) else null }.toList() }
  }

  fun list(): List<Map<String, Any?>> = resolver.query(
    Calendars.CONTENT_URI,
    arrayOf(Calendars._ID, Calendars.CALENDAR_DISPLAY_NAME, Calendars.ACCOUNT_NAME, Calendars.CALENDAR_ACCESS_LEVEL),
    null, null, Calendars.ACCOUNT_NAME
  ).rows {
    mapOf(
      "id" to it.getLong(0).toString(),
      "name" to it.getString(1).orEmpty(),
      "account" to it.getString(2).orEmpty(),
      "canWrite" to (it.getInt(3) >= Calendars.CAL_ACCESS_CONTRIBUTOR)
    )
  }

  private fun accountOf(calendarId: Long): Account = resolver.query(
    ContentUris.withAppendedId(Calendars.CONTENT_URI, calendarId),
    arrayOf(Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE), null, null, null
  ).rows { Account(it.getString(0), it.getString(1)) }.firstOrNull()
    ?: throw CodedException("The connected calendar is no longer on this phone")

  fun occurrences(calendarId: Long, from: Long, to: Long): List<Map<String, Any?>> {
    accountOf(calendarId)
    val uri = Instances.CONTENT_URI.buildUpon()
      .let { ContentUris.appendId(it, from) }
      .let { ContentUris.appendId(it, to) }
      .build()
    val reminders = HashMap<Long, Int?>()
    return resolver.query(
      uri,
      arrayOf(Instances.EVENT_ID, Instances.TITLE, Instances.DESCRIPTION, Instances.BEGIN, Instances.END),
      // STATUS is null for events without one, and null <> x is not true in SQL.
      "${Instances.CALENDAR_ID} = ? AND ${Instances.ALL_DAY} = 0" +
        " AND IFNULL(${Instances.STATUS}, 0) <> ${Events.STATUS_CANCELED}" +
        " AND IFNULL(${Instances.SELF_ATTENDEE_STATUS}, 0) <> ${CalendarContract.Attendees.ATTENDEE_STATUS_DECLINED}",
      arrayOf(calendarId.toString()),
      Instances.BEGIN
    ).rows {
      val eventId = it.getLong(0)
      mapOf(
        "eventId" to eventId.toString(),
        "title" to it.getString(1).orEmpty(),
        "description" to it.getString(2).orEmpty(),
        "begin" to it.getLong(3).toDouble(),
        "end" to it.getLong(4).toDouble(),
        "reminderMin" to reminders.getOrPut(eventId) { shortestReminder(eventId) }
      )
    }
  }

  private fun shortestReminder(eventId: Long): Int? = resolver.query(
    Reminders.CONTENT_URI,
    arrayOf(Reminders.MINUTES),
    "${Reminders.EVENT_ID} = ? AND ${Reminders.MINUTES} >= 0" +
      " AND ${Reminders.METHOD} IN (${Reminders.METHOD_DEFAULT}, ${Reminders.METHOD_ALERT})",
    arrayOf(eventId.toString()), null
  ).rows { it.getInt(0) }.minOrNull()

  fun add(calendarId: Long, event: NewEvent) {
    val values = ContentValues().apply {
      put(Events.CALENDAR_ID, calendarId)
      put(Events.TITLE, event.title)
      put(Events.DESCRIPTION, event.description)
      put(Events.DTSTART, event.begin.toLong())
      put(Events.DURATION, "P${event.durationMin * 60}S")
      put(Events.RRULE, event.rrule)
      put(Events.EVENT_TIMEZONE, TimeZone.getDefault().id)
    }
    val uri = resolver.insert(Events.CONTENT_URI, values)
      ?: throw CodedException("The calendar did not accept \"${event.title}\"")
    resolver.insert(Reminders.CONTENT_URI, ContentValues().apply {
      put(Reminders.EVENT_ID, ContentUris.parseId(uri))
      put(Reminders.MINUTES, event.reminderMin)
      put(Reminders.METHOD, Reminders.METHOD_ALERT)
    })
  }

  /**
   * Asks Google for changes now. Returns "done", "slow" if it is still running after 20 seconds, or
   * why it most likely never started: "no-access", "offline", "battery-saver", "sync-off" or
   * "not-started".
   */
  suspend fun refresh(calendarId: Long): String {
    val account = accountOf(calendarId)
    if (account.type == CalendarContract.ACCOUNT_TYPE_LOCAL) return "done"
    // Android would ignore the request without an error, and report sync as turned off.
    if (!canUse(account)) return "no-access"
    val active = { ContentResolver.isSyncActive(account, CalendarContract.AUTHORITY) }
    val pending = { ContentResolver.isSyncPending(account, CalendarContract.AUTHORITY) }
    ContentResolver.requestSync(account, CalendarContract.AUTHORITY, Bundle().apply {
      putBoolean(ContentResolver.SYNC_EXTRAS_MANUAL, true)
      putBoolean(ContentResolver.SYNC_EXTRAS_EXPEDITED, true)
    })
    var queued = false
    var ran = false
    val end = SystemClock.elapsedRealtime() + 20_000
    val giveUp = SystemClock.elapsedRealtime() + 5_000
    // Checked often, because a sync that finds nothing new can be over in well under a second.
    while (SystemClock.elapsedRealtime() < end) {
      delay(50)
      if (active()) ran = true
      // Not waiting for "pending" here: it can stay set after the sync, or be about a later one.
      else if (ran) return "done"
      else if (pending()) queued = true
      else if (queued) return "done"
      else if (SystemClock.elapsedRealtime() > giveUp) break
    }
    return if (ran) "slow" else whyNot(account)
  }

  private fun canUse(account: Account) =
    account in AccountManager.get(context).getAccountsByType(account.type)

  fun canSync(calendarId: Long): Boolean = canUse(accountOf(calendarId))

  /** Opens Android's account picker. Picking the calendar's account lets this app sync it. */
  fun accountPicker(calendarId: Long): Intent {
    val account = accountOf(calendarId)
    return AccountManager.newChooseAccountIntent(
      account, listOf(account), arrayOf(account.type),
      "Pick ${account.name} so that Sync can fetch your calendar", null, null, null
    )
  }

  private fun whyNot(account: Account): String {
    val network = context.getSystemService(ConnectivityManager::class.java)
    val power = context.getSystemService(PowerManager::class.java)
    return when {
      network.activeNetwork == null -> "offline"
      power.isPowerSaveMode -> "battery-saver"
      !ContentResolver.getMasterSyncAutomatically() ||
        !ContentResolver.getSyncAutomatically(account, CalendarContract.AUTHORITY) -> "sync-off"
      else -> "not-started"
    }
  }
}
