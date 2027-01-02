package family.hearth.app

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Rings like a phone call, also when Hearth is closed and the screen is off. */
object Ring {
    class Who(val chat: String, val name: String, val text: String)
    var now: Who? = null; var screen: RingActivity? = null; private var tone: MediaPlayer? = null; private var wake: PowerManager.WakeLock? = null; private val over: Runnable = Runnable { stop(App.it) }
    fun start(c: Context, chat: String, name: String, text: String) = main.post {
        now = Who(chat, name, text); wake = wake ?: c.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hearth:ring").apply { setReferenceCounted(false) }; wake?.acquire(50_000)
        runCatching { App.notes(c).notify(ID, note(c)) }; sound(c); main.removeCallbacks(over); main.postDelayed(over, 42_000)
        // The service only keeps Android from stopping us meanwhile. Where it may not start, it still rings.
        runCatching { ContextCompat.startForegroundService(c, Intent(c, RingService::class.java)) }
        // The page opens in the background already. It tells when the other side gives up, and answering is quick.
        Page.main(c).tell(json("t" to "wake"))
    }
    fun stop(c: Context, chat: String? = null) { main.post { val r = now ?: return@post; if (chat != null && r.chat != chat) return@post; now = null; main.removeCallbacks(over); hush(); c.stopService(Intent(c, RingService::class.java)); App.notes(c).cancel(ID); screen?.finishAndRemoveTask(); main.postDelayed({ if (now == null) wake?.runCatching { if (isHeld) release() } }, 6000) } }
    fun refuse(c: Context) { val r = now ?: return; Page.main(c).tell(json("t" to "decline", "chat" to r.chat)); stop(c) }
    fun answer(c: Context): Intent = Intent(c, MainActivity::class.java).setAction(MainActivity.ANSWER).putExtra("chat", now?.chat).putExtra("own", own).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    /** The volume keys silence it without declining. */
    fun hush() { tone?.runCatching { stop(); release() }; tone = null; buzzer().cancel() }

    @Suppress("DEPRECATION") private fun buzzer() = App.it.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
    fun note(c: Context): Notification {
        val r = now ?: Who("", "Hearth", ""); val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val yes = PendingIntent.getActivity(c, 1, answer(c), flags); val no = PendingIntent.getBroadcast(c, 2, Intent(c, Refuse::class.java), flags); val show = PendingIntent.getActivity(c, 3, Intent(c, RingActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION), flags)
        return NotificationCompat.Builder(c, App.RINGING).setSmallIcon(R.drawable.note).setContentTitle(r.name).setContentText(r.text).setOngoing(true).setCategory(NotificationCompat.CATEGORY_CALL).setPriority(NotificationCompat.PRIORITY_MAX).setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(Person.Builder().setName(r.name).setImportant(true).build(), no, yes).setIsVideo(r.text.contains("video"))).setContentIntent(show).setFullScreenIntent(show, true).setColor(0xFFFFD23F.toInt()).build()
    }
    private fun sound(c: Context) {
        val a = c.getSystemService(AudioManager::class.java)
        if (a.ringerMode == AudioManager.RINGER_MODE_NORMAL && tone == null) tone = runCatching { MediaPlayer().apply { setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()); setDataSource(c, RingtoneManager.getActualDefaultRingtoneUri(c, RingtoneManager.TYPE_RINGTONE) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)); isLooping = true; prepare(); start() } }.getOrNull()
        if (a.ringerMode != AudioManager.RINGER_MODE_SILENT) { val e = VibrationEffect.createWaveform(longArrayOf(0, 700, 500, 700, 1400), 0); if (Build.VERSION.SDK_INT >= 33) buzzer().vibrate(e, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_RINGTONE)) else @Suppress("DEPRECATION") buzzer().vibrate(e, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build()) }
    }
    const val ID = 2
    /** Only we know this, so no other app can answer a call. */
    val own: String = java.util.UUID.randomUUID().toString()
}
class RingService : Service() {
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, f: Int, id: Int): Int { runCatching { ServiceCompat.startForeground(this, Ring.ID, Ring.note(this), if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL else 0) }; if (Ring.now == null) { ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE); stopSelf() }; return START_NOT_STICKY }
}
class Refuse : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { Ring.refuse(c.applicationContext) } }
