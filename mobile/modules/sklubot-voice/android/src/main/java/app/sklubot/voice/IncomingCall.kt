package app.sklubot.voice

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build

/**
 * A bot rings its owner (server voice/appcall.ts → a data-only push → src/notify/push.ts showIncomingCall). This posts the
 * incoming-call notification: category CALL, the ringtone, « Répondre » (opens sklubot://call/<botId>, which starts the
 * in-app call) and « Refuser », and it stops ringing after 45 seconds.
 *
 * Full screen over the lock screen only when Android allows it: the app must declare USE_FULL_SCREEN_INTENT (only the
 * « complet » build, or a store build made with SKLUBOT_FULL_SCREEN_CALLS=1 after the Play Console declaration — see
 * plugins/withIncomingCalls.js) and, on Android 14+, NotificationManager.canUseFullScreenIntent() must say yes (Google
 * grants it by default only to calling and alarm apps:
 * https://developer.android.com/about/versions/14/behavior-changes-14#fgs-fsi). Otherwise it is a heads-up notification
 * on the high-importance « calls » channel, which is what Play allows every app.
 * https://developer.android.com/develop/ui/views/notifications/time-sensitive
 */
object IncomingCall {
    const val CHANNEL = "incoming_calls"
    private const val ACTION_DECLINE = "app.sklubot.voice.DECLINE_CALL"
    private fun id(botId: String) = 7000 + (botId.hashCode() and 0x3ff)

    fun canFullScreen(c: Context): Boolean {
        if (Build.VERSION.SDK_INT >= 29 && c.checkSelfPermission(Manifest.permission.USE_FULL_SCREEN_INTENT) != PackageManager.PERMISSION_GRANTED) return false
        if (Build.VERSION.SDK_INT >= 34) return c.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
        return true
    }

    fun show(c: Context, botId: String, title: String, body: String, url: String, answer: String, decline: String, channelName: String) {
        val nm = c.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(CHANNEL, channelName, NotificationManager.IMPORTANCE_HIGH)
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
            ch.enableVibration(true)
            ch.vibrationPattern = longArrayOf(0, 600, 400, 600, 400, 600)
            ch.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            nm.createNotificationChannel(ch)
        }
        val open = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(c.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val n = id(botId)
        val answerPi = PendingIntent.getActivity(c, n, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val declinePi = PendingIntent.getBroadcast(c, n + 1, Intent(c, IncomingCallReceiver::class.java).setAction(ACTION_DECLINE).putExtra("botId", botId), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        @Suppress("DEPRECATION")
        val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(c, CHANNEL) else Notification.Builder(c).setPriority(Notification.PRIORITY_MAX)
        b.setSmallIcon(android.R.drawable.stat_sys_phone_call)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOngoing(true)
            .setContentIntent(answerPi)
            .addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, decline, declinePi).build())
            .addAction(Notification.Action.Builder(null as android.graphics.drawable.Icon?, answer, answerPi).build())
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(45_000)
        if (canFullScreen(c)) b.setFullScreenIntent(answerPi, true)
        nm.notify(n, b.build())
    }

    fun cancel(c: Context, botId: String) { c.getSystemService(NotificationManager::class.java).cancel(id(botId)) }

    internal fun declined(c: Context, intent: Intent) { if (intent.action == ACTION_DECLINE) intent.getStringExtra("botId")?.let { cancel(c, it) } }
}

/** « Refuser » on the incoming call: the notification goes, nothing else happens (the bot sees no answer). */
class IncomingCallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = IncomingCall.declined(context, intent)
}
