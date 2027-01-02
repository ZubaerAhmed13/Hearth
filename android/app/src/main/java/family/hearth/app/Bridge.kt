package family.hearth.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import org.unifiedpush.android.connector.UnifiedPush

/** What the page asks the phone to do. Only Hearth's own address is listened to. */
object Bridge {
    fun hear(p: Page, m: JSONObject) { val c = p.ctx.applicationContext; if (BuildConfig.DEBUG) android.util.Log.d("Hearth", "from page " + m.toString().take(160)); runCatching { when (m.optString("t")) {
        "hello" -> { p.listens(); p.tell(json("t" to "hello", "v" to BuildConfig.VERSION_CODE, "name" to BuildConfig.VERSION_NAME, "notes" to notes(c), "full" to full(c), "play" to UnifiedPush.getDistributors(c).isNotEmpty())); p.shell?.offline(false) }
        "back" -> p.shell?.backed(m.optBoolean("done"))
        "look" -> { p.bars = runCatching { Color.parseColor(m.getString("bg")) }.getOrDefault(p.bars); p.web.setBackgroundColor(p.bars); p.shell?.look() }
        "turn" -> { p.turn = m.optString("to"); p.shell?.look() }
        "awake" -> { p.awake = m.optBoolean("on"); p.shell?.look() }
        "pip" -> { p.pip = m.takeIf { it.optBoolean("on") }; p.shell?.look(); if (m.optBoolean("now")) p.shell?.shrink() }
        "push" -> if (m.optBoolean("on")) push(p, m.getString("vapid"), m.optBoolean("ask")) else { UnifiedPush.unregister(c); App.notes(c).cancelAll() }
        "hush" -> Notes.hush(c, m.optString("chat"))
        "ring" -> if (!m.optBoolean("on")) Ring.stop(c)
        "call" -> if (m.optBoolean("on")) CallService.start(p, m.optString("name"), m.optBoolean("video")) else if (CallService.who === p) CallService.stop(c)
        "audio" -> Sound.tell(p)
        "route" -> { Sound.use(m.optInt("id")); Sound.tell(p) }
        "share" -> p.shell?.let { s -> s.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, listOf(m.optString("text"), m.optString("url")).filter { it.isNotBlank() }.joinToString("\n")), null)) }
        "save" -> Save.begin(c, p, m.getString("id"), m.getString("name"), m.optString("mime"))
        "part" -> Save.part(p, m.getString("id"), m.getString("d"))
        "saved" -> Save.done(c, p, m.getString("id"), m.optBoolean("ok", true))
        "update" -> Update.go(p)
        "settings" -> p.shell?.let { s -> val u = Uri.parse("package:${c.packageName}"); s.startActivity(if (m.optString("what") == "full" && Build.VERSION.SDK_INT >= 34) Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, u) else if (m.optString("what") == "notes") Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, c.packageName) else Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, u)) }
    } }.onFailure { if (BuildConfig.DEBUG) android.util.Log.w("Hearth", it) } }
    fun notes(c: Context) = NotificationManagerCompat.from(c).areNotificationsEnabled()
    fun full(c: Context) = Build.VERSION.SDK_INT < 34 || App.notes(c).canUseFullScreenIntent()

    /** Asks Google's service on the phone for an address that only Hearth's own key can send to. */
    private fun push(p: Page, vapid: String, ask: Boolean) {
        val c = p.ctx.applicationContext
        val go = { ok: Boolean -> if (!ok) p.tell(json("t" to "push", "no" to "blocked")) else UnifiedPush.tryUseCurrentOrDefaultDistributor(p.shell ?: c) { found -> if (found) UnifiedPush.register(c, vapid = vapid) else p.tell(json("t" to "push", "no" to "missing")) } }
        if (notes(c)) go(true) else if (ask && Build.VERSION.SDK_INT >= 33 && p.shell != null) p.shell!!.ask(listOf(Manifest.permission.POST_NOTIFICATIONS)) { go(it.isNotEmpty()) } else go(false)
    }
}
