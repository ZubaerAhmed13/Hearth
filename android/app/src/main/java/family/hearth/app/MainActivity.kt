package family.hearth.app

import android.app.KeyguardManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.net.Uri

/** The app's main screen. */
class MainActivity : Shell() {
    override fun onCreate(b: Bundle?) { super.onCreate(b); val path = if (b == null) start(intent) else null; take(Page.main(this, path ?: "/")); if (b == null) handle(intent, path != null) }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); setIntent(i); if (page == null) take(Page.main(this)); handle(i, false) }
    override fun leave() { moveTaskToBack(true) }
    override fun again() { if (!isDestroyed) { page = null; take(Page.main(this)) } }
    override fun onPause() { super.onPause(); if (Build.VERSION.SDK_INT >= 27 && CallService.now == null) { setShowWhenLocked(false); setTurnScreenOn(false) } }

    /** An invitation or a sign-in link decides which page comes first. */
    private fun start(i: Intent): String? = i.data?.takeIf { i.action == Intent.ACTION_VIEW && own(it) && it.path?.substringBefore('/', "")?.isEmpty() == true && Regex("^/(join|link|reset)\\b").containsMatchIn(it.path ?: "") && Page.chief == null }?.let { rest(it) }
    private fun rest(u: Uri) = (u.encodedPath ?: "/") + (u.encodedQuery?.let { "?$it" } ?: "") + (u.encodedFragment?.let { "#$it" } ?: "")
    private fun handle(i: Intent, done: Boolean) {
        val p = page ?: return
        when (i.action) {
            ANSWER -> if (i.getStringExtra("own") == Ring.own) { Ring.stop(this); lock(); p.tell(json("t" to "answer", "chat" to i.getStringExtra("chat"))) }
            OPEN -> if (i.getStringExtra("what") == "meet") PageActivity.open(this, "/m/" + i.getStringExtra("id")) else p.tell(json("t" to "open", "what" to i.getStringExtra("what"), "id" to i.getStringExtra("id")))
            Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> Share.take(this, i)?.let { p.tell(it) }
            Intent.ACTION_VIEW -> { val u = i.data; if (done || !own(u)) return; val path = rest(u!!); if (Regex("^/(m|g|play|s|send)\\b").containsMatchIn(path)) PageActivity.open(this, path) else p.web.loadUrl(SITE + path) }
        }
        i.action = Intent.ACTION_MAIN
    }
    /** An answered call may show over the lock screen, nothing else does. */
    private fun lock() { if (Build.VERSION.SDK_INT >= 27 && getSystemService(KeyguardManager::class.java).isKeyguardLocked) { setShowWhenLocked(true); setTurnScreenOn(true) } }
    companion object { const val ANSWER = "family.hearth.ANSWER"; const val OPEN = "family.hearth.OPEN" }
}
