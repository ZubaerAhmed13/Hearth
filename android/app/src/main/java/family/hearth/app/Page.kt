package family.hearth.app

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.MutableContextWrapper
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.view.View
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ServiceWorkerClient
import android.webkit.ServiceWorkerController
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

val SITE: String = BuildConfig.SITE
val main = Handler(Looper.getMainLooper())
fun own(u: Uri?): Boolean = u != null && "${u.scheme}://${u.authority}" == SITE
fun json(vararg p: Pair<String, Any?>) = JSONObject().apply { p.forEach { (k, v) -> put(k, v ?: JSONObject.NULL) } }

/** Hearth itself, in a window of its own that lives on when the screen around it goes away. */
@SuppressLint("SetJavaScriptEnabled")
class Page(app: Context, val chief: Boolean) {
    val ctx = MutableContextWrapper(app); val web = WebView(ctx); var shell: Shell? = null; var dead = false
    private var line: JavaScriptReplyProxy? = null; private val waiting = ArrayList<String>()
    /** What the page last said about itself. */
    var bars = 0xFFFFD23F.toInt(); var pip: JSONObject? = null; var turn = ""; var awake = false; var ready = false

    init {
        web.layoutParams = ViewGroup.LayoutParams(-1, -1); web.setBackgroundColor(bars); web.overScrollMode = View.OVER_SCROLL_NEVER; web.isVerticalScrollBarEnabled = false; web.isHorizontalScrollBarEnabled = false
        web.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true; mediaPlaybackRequiresUserGesture = false; allowFileAccess = false; allowContentAccess = false; setSupportZoom(false); setSupportMultipleWindows(true); mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            textZoom = textZoom.coerceIn(85, 130); userAgentString = "$userAgentString HearthApp/${BuildConfig.VERSION_CODE}"
        }
        // Only pages of our own address can talk to the app. Other addresses never open in here at all.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) WebViewCompat.addWebMessageListener(web, "hearthApp", setOf(SITE)) { _, m, from, top, back ->
            if (top && own(from)) { line = back; m.data?.let { runCatching { JSONObject(it) }.getOrNull() }?.let { Bridge.hear(this, it) } }
        }
        web.webViewClient = Client(); web.webChromeClient = Chrome(); web.setDownloadListener { u, ua, cd, mime, _ -> Save.link(ctx.applicationContext, u, ua, cd, mime) }
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)
    }
    /** Says something to the page, now or as soon as it listens. */
    fun tell(o: JSONObject) { if (BuildConfig.DEBUG) android.util.Log.d("Hearth", "to page ready=$ready $o"); main.post { val l = line; if (l != null && ready) l.postMessage(o.toString()) else waiting.add(o.toString()) } }
    fun listens() { ready = true; val l = line ?: return; waiting.forEach { l.postMessage(it) }; waiting.clear() }
    fun end() { dead = true; (web.parent as? ViewGroup)?.removeView(web); web.destroy(); if (chief && Page.chief === this) Page.chief = null }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
            if (own(r.url)) return false
            outside(ctx.baseContext, r.url); if (!chief && v.url.let { it == null || it == "about:blank" }) shell?.finish(); return true
        }
        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? = if (chief) Share.serve(r.url) else null
        override fun onPageStarted(v: WebView, u: String?, i: Bitmap?) { ready = false; line = null }
        override fun onReceivedError(v: WebView, r: WebResourceRequest, e: android.webkit.WebResourceError) { if (r.isForMainFrame) shell?.offline(true) }
        override fun onPageFinished(v: WebView, u: String?) { if (v.progress == 100 && own(u?.let(Uri::parse))) main.postDelayed({ if (line != null) shell?.offline(false) }, 300) }
        /** When Android takes the memory away, start again instead of closing the app. */
        override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { val s = shell; end(); CallService.stop(ctx.applicationContext); val t = System.currentTimeMillis(); falls.removeAll { t - it > 60_000 }; falls.add(t); if (falls.size < 4) s?.again() else s?.finish(); return true }
    }
    private inner class Chrome : WebChromeClient() {
        override fun onPermissionRequest(r: PermissionRequest) {
            val s = shell; if (!own(r.origin) || s == null) return r.deny()
            val want = r.resources.mapNotNull { when (it) { PermissionRequest.RESOURCE_AUDIO_CAPTURE -> android.Manifest.permission.RECORD_AUDIO to it; PermissionRequest.RESOURCE_VIDEO_CAPTURE -> android.Manifest.permission.CAMERA to it; else -> null } }
            s.ask(want.map { it.first }) { ok -> val yes = want.filter { it.first in ok }.map { it.second }; if (yes.isEmpty()) r.deny() else r.grant(yes.toTypedArray()) }
        }
        override fun onGeolocationPermissionsShowPrompt(origin: String, cb: GeolocationPermissions.Callback) { val s = shell; if (!own(Uri.parse(origin.trimEnd('/'))) || s == null) return cb.invoke(origin, false, false); s.ask(listOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION)) { cb.invoke(origin, it.isNotEmpty(), false) } }
        override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean { val s = shell ?: return false; s.choose(cb, p); return true }
        override fun onShowCustomView(v: View, cb: CustomViewCallback) { shell?.fill(v, cb) ?: cb.onCustomViewHidden() }
        override fun onHideCustomView() { shell?.unfill() }
        /** A meeting or a game link gets a window of its own, like a new tab. */
        override fun onCreateWindow(v: WebView, dialog: Boolean, gesture: Boolean, m: Message): Boolean {
            if (BuildConfig.DEBUG) android.util.Log.d("Hearth", "window gesture=$gesture"); if (!gesture) return false
            val p = Page(ctx.applicationContext, false); PageActivity.next = p; (m.obj as WebView.WebViewTransport).webView = p.web; m.sendToTarget()
            ctx.baseContext.startActivity(Intent(ctx.baseContext, PageActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return true
        }
        override fun onCloseWindow(w: WebView) { if (!chief) shell?.finish() }
    }
    companion object {
        var chief: Page? = null; private val falls = ArrayList<Long>()
        /** The main window. It can also be made while the screen is off, so that answering a call is quick. */
        fun main(c: Context, path: String = "/"): Page = chief ?: Page(c.applicationContext, true).also { p ->
            chief = p
            ServiceWorkerController.getInstance().setServiceWorkerClient(object : ServiceWorkerClient() { override fun shouldInterceptRequest(r: WebResourceRequest): WebResourceResponse? = Share.serve(r.url) })
            p.web.loadUrl(SITE + path)
        }
        fun outside(c: Context, u: Uri) { if (u.scheme !in setOf("https", "http", "tel", "mailto", "geo", "sms")) return; runCatching { c.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }
    }
}
