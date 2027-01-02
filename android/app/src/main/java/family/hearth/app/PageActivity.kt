package family.hearth.app

import android.content.Context
import android.content.Intent
import android.os.Bundle

/** A meeting, a game by link or a shared file: what would be a second tab in a browser. */
class PageActivity : Shell() {
    override fun onCreate(b: Bundle?) { super.onCreate(b); val p = next ?: Page(applicationContext, false).also { it.web.loadUrl(SITE + (intent.getStringExtra("path") ?: "/")) }; next = null; take(p) }
    override fun onNewIntent(i: Intent) { super.onNewIntent(i); val p = next ?: i.getStringExtra("path")?.let { path -> Page(applicationContext, false).also { it.web.loadUrl(SITE + path) } } ?: return; next = null; val old = page; take(p); old?.end() }
    /** A meeting goes on in the background; anything else closes. */
    override fun leave() { if (CallService.who === page && page != null) { shrink(); if (!isInPictureInPictureMode) moveTaskToBack(true) } else finish() }
    override fun again() { finish() }
    override fun onDestroy() { val p = page; super.onDestroy(); if (isFinishing) { p?.end(); if (CallService.who === p) CallService.stop(applicationContext) } else p?.end() }
    companion object { var next: Page? = null; fun open(c: Context, path: String) = c.startActivity(Intent(c, PageActivity::class.java).putExtra("path", path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}
