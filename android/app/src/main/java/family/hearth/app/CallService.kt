package family.hearth.app

import android.Manifest
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Keeps a call alive while other apps are open, with a notification to come back or hang up. */
class CallService : Service() {
    private var near: PowerManager.WakeLock? = null
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, f: Int, id: Int): Int {
        if (i?.action == HANG) { who?.tell(json("t" to "hang")); return START_NOT_STICKY }
        val n = now ?: run { stopSelf(); return START_NOT_STICKY }; here = this
        val has = { p: String -> ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED }; var type = 0
        if (Build.VERSION.SDK_INT >= 29) type = ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
        if (Build.VERSION.SDK_INT >= 30) { if (has(Manifest.permission.RECORD_AUDIO)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE; if (n.video && has(Manifest.permission.CAMERA)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA }
        val page = who; val back = if (page?.chief == false) Intent(this, PageActivity::class.java) else Intent(this, MainActivity::class.java)
        val open = PendingIntent.getActivity(this, 5, back.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE); val end = PendingIntent.getService(this, 6, Intent(this, CallService::class.java).setAction(HANG), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val note = NotificationCompat.Builder(this, App.ONGOING).setSmallIcon(R.drawable.note).setContentTitle(n.name).setContentText(if (n.video) "Video call" else "Call").setContentIntent(open).setOngoing(true).setUsesChronometer(true).setWhen(n.since).setCategory(NotificationCompat.CATEGORY_CALL).setColor(0xFFFFD23F.toInt())
            .setStyle(NotificationCompat.CallStyle.forOngoingCall(Person.Builder().setName(n.name.ifBlank { "Call" }).build(), end)).build()
        runCatching { ServiceCompat.startForeground(this, 3, note, type) }.onFailure { runCatching { ServiceCompat.startForeground(this, 3, note, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL else 0) } }
        ear(!n.video); return START_NOT_STICKY
    }
    /** With the phone at the ear the screen goes dark, so that the cheek presses nothing. */
    fun ear(on: Boolean) {
        val p = getSystemService(PowerManager::class.java); val want = on && Sound.atEar(this)
        if (want && near == null && p.isWakeLockLevelSupported(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK)) near = p.newWakeLock(PowerManager.PROXIMITY_SCREEN_OFF_WAKE_LOCK, "hearth:ear").apply { setReferenceCounted(false); acquire(4 * 3600_000L) }
        else if (!want) { near?.runCatching { if (isHeld) release() }; near = null }
    }
    override fun onDestroy() { near?.runCatching { if (isHeld) release() }; near = null; if (here === this) here = null; super.onDestroy() }

    data class Call(val name: String, val video: Boolean, val since: Long)
    companion object {
        const val HANG = "family.hearth.HANG"; var now: Call? = null; var who: Page? = null; var here: CallService? = null
        fun start(p: Page, name: String, video: Boolean) { val c = p.ctx.applicationContext; val fresh = now == null || who !== p; now = Call(name, video, if (fresh) System.currentTimeMillis() else now!!.since); who = p; if (fresh) Sound.begin(c, p, video); runCatching { ContextCompat.startForegroundService(c, Intent(c, CallService::class.java)) } }
        fun stop(c: Context) { if (now == null) return; now = null; who = null; Sound.end(); c.stopService(Intent(c, CallService::class.java)) }
    }
}
