package family.hearth.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import org.json.JSONObject
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/** Messages that come while Hearth is closed. They are encrypted on the way and opened here on the phone. */
class Push : PushService() {
    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) { val k = endpoint.pubKeySet ?: return; val o = json("t" to "push", "url" to endpoint.url, "p256dh" to k.pubKey, "auth" to k.auth); getSharedPreferences("push", 0).edit().putString("at", o.toString()).apply(); Page.main(this).tell(o) }
    override fun onRegistrationFailed(reason: FailedReason, instance: String) { Page.chief?.tell(json("t" to "push", "no" to reason.name)) }
    override fun onUnregistered(instance: String) { getSharedPreferences("push", 0).edit().clear().apply() }
    override fun onMessage(message: PushMessage, instance: String) {
        if (message.decrypted) runCatching { JSONObject(String(message.content)) }.getOrNull()?.let { Notes.came(this, it) }
    }
}

object Notes {
    fun came(c: Context, m: JSONObject) {
        val chat = m.optString("chat"); val call = m.optString("call")
        if (call == "ringing") { if (App.front == 0 && CallService.now == null) Ring.start(c, chat, m.optString("title"), m.optString("body")) else if (App.front == 0) show(c, m); return }
        if (call == "missed") Ring.stop(c, chat)
        if (App.front == 0) show(c, m) // otherwise the page itself shows what is new
    }
    private val link = Regex("\\nhttps?://[^\\s/]+/g/\\S*$")
    fun open(c: Context, what: String, id: String, code: Int): PendingIntent = PendingIntent.getActivity(c, code, Intent(c, MainActivity::class.java).setAction(MainActivity.OPEN).putExtra("what", what).putExtra("id", id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    fun show(c: Context, m: JSONObject) {
        val chat = m.optString("chat"); val title = m.optString("title").ifBlank { "Hearth" }; val body = m.optString("body").replace(link, "").ifBlank { "New message" }; val call = m.optString("call")
        val (kind, what, id) = when { call.isNotEmpty() -> Triple(App.MISSED, "chat", chat); m.has("meet") -> Triple(App.MEETINGS, if (m.optInt("off") == 1) "meetings" else "meet", m.optString("meet")); m.has("game") -> Triple(App.GAMES, "game", m.optString("game")); m.has("files") -> Triple(App.FILES, "files", ""); m.has("alert") -> Triple(App.ACCOUNT, "you", ""); else -> Triple(App.MESSAGES, "chat", chat) }
        val tag = if (call.isNotEmpty()) "call-$chat" else if (what == "chat") "chat-$chat" else "$what-$id"; val n = App.notes(c)
        val b = NotificationCompat.Builder(c, kind).setSmallIcon(R.drawable.note).setColor(0xFFFFD23F.toInt()).setContentTitle(title).setContentText(body).setAutoCancel(true).setContentIntent(open(c, what, id, tag.hashCode())).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        if (kind == App.MESSAGES && chat.isNotEmpty()) {
            // Several messages of one chat stay together, like in any messenger.
            val old = n.activeNotifications.firstOrNull { it.tag == tag }?.notification?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) }
            val parts = body.split(": ", limit = 2); val group = parts.size == 2 && m.optString("body").startsWith(parts[0] + ": ") && parts[0].length < 48 && old?.isGroupConversation != false && !parts[0].contains('\n') && parts[0] !in setOf("Photo", "Video", "File", "Voice message", "Location", "Contact", "Poll", "Event")
            val who = Person.Builder().setName(if (group) parts[0] else title).build(); val s = old ?: NotificationCompat.MessagingStyle(Person.Builder().setName("You").build()).also { if (group) { it.conversationTitle = title; it.isGroupConversation = true } }
            s.addMessage(if (group) parts[1] else body, System.currentTimeMillis(), who); b.setStyle(s).setCategory(NotificationCompat.CATEGORY_MESSAGE).setGroup("messages")
        } else b.setStyle(NotificationCompat.BigTextStyle().bigText(body))
        runCatching { n.notify(tag, 1, b.build()) }
    }
    /** The chat was opened, so its notifications go. */
    fun hush(c: Context, chat: String) { val n = App.notes(c); n.cancel("chat-$chat", 1); n.cancel("call-$chat", 1) }
}
