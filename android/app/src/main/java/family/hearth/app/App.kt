package family.hearth.app

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context

/** Keeps track of whether Hearth is on the screen, and names the kinds of notifications. */
class App : Application() {
    override fun onCreate() {
        super.onCreate(); it = this; val n = getSystemService(NotificationManager::class.java)
        fun kind(id: String, name: String, how: Int, quiet: Boolean = false) = n.createNotificationChannel(NotificationChannel(id, name, how).apply { if (quiet) { setSound(null, null); enableVibration(false) }; setShowBadge(how >= NotificationManager.IMPORTANCE_DEFAULT) })
        kind(MESSAGES, "Messages", NotificationManager.IMPORTANCE_HIGH); kind(MISSED, "Missed calls", NotificationManager.IMPORTANCE_DEFAULT); kind(MEETINGS, "Meetings", NotificationManager.IMPORTANCE_HIGH)
        kind(GAMES, "Games", NotificationManager.IMPORTANCE_HIGH); kind(FILES, "Files from guests", NotificationManager.IMPORTANCE_DEFAULT); kind(ACCOUNT, "Your account", NotificationManager.IMPORTANCE_HIGH)
        // The ringing service makes the sound itself, so that it can stop at once.
        kind(RINGING, "Incoming calls", NotificationManager.IMPORTANCE_HIGH, true); kind(ONGOING, "Call in progress", NotificationManager.IMPORTANCE_LOW, true)
    }
    companion object {
        lateinit var it: App; var front = 0
        const val MESSAGES = "messages"; const val MISSED = "missed"; const val MEETINGS = "meetings"; const val GAMES = "games"; const val FILES = "files"; const val ACCOUNT = "account"; const val RINGING = "ringing"; const val ONGOING = "ongoing"
        fun notes(c: Context): NotificationManager = c.getSystemService(NotificationManager::class.java)
    }
}
