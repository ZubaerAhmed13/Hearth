package family.hearth.app

import android.Manifest
import android.app.PictureInPictureParams
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Rational
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.graphics.ColorUtils
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.io.File

/** The screen around a page: permissions, picking files, full screen, the small window, and the back gesture. */
abstract class Shell : ComponentActivity() {
    lateinit var root: FrameLayout; var page: Page? = null
    private var after: ((Set<String>) -> Unit)? = null; private val asks = ArrayDeque<Pair<List<String>, (Set<String>) -> Unit>>(); private var pick: ValueCallback<Array<Uri>>? = null; private var shot: Uri? = null
    private var full: View? = null; private var fullCb: WebChromeClient.CustomViewCallback? = null; private var away: View? = null
    private val perms = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { r -> val f = after; after = null; f?.invoke(r.filterValues { it }.keys); nextAsk() }
    private val pictures = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(30)) { give(it) }
    private val picture = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { give(listOfNotNull(it)) }
    private val docs = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { give(it) }
    private val doc = registerForActivityResult(ActivityResultContracts.OpenDocument()) { give(listOfNotNull(it)) }
    private val camera = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r -> give(listOfNotNull(shot.takeIf { r.resultCode == RESULT_OK })) }

    override fun onCreate(b: Bundle?) {
        super.onCreate(b); enableEdgeToEdge(); root = FrameLayout(this); setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, i -> val x = i.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()); if (full == null && !inPip()) v.setPadding(x.left, x.top, x.right, x.bottom) else v.setPadding(0, 0, 0, 0); WindowInsetsCompat.CONSUMED }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) { override fun handleOnBackPressed() {
            val p = page; if (full != null) { p?.web?.webChromeClient?.onHideCustomView(); return }; if (p == null || !p.ready) return leave()
            // The page knows best what "back" means: close a card, a chat, or the app.
            asked = true; p.tell(json("t" to "back")); main.postDelayed({ if (asked) { asked = false; leave() } }, 1500)
        } })
    }
    private var asked = false
    fun backed(done: Boolean) { if (!asked) return; asked = false; if (!done) leave() }
    abstract fun leave(); abstract fun again()
    fun take(p: Page) {
        page?.let { if (it !== p) let(it) }; p.shell?.let { if (it !== this) it.drop() }
        page = p; p.shell = this; p.ctx.baseContext = this; (p.web.parent as? ViewGroup)?.removeView(p.web); root.addView(p.web, 0); look(); p.web.requestFocus()
    }
    private fun let(p: Page) { if (p.shell === this) { p.shell = null; p.ctx.baseContext = applicationContext }; if (p.web.parent === root) root.removeView(p.web) }
    fun drop() { page?.let { let(it) }; page = null }
    /** Colours of the bars, whether the screen stays on, and how it is held: whatever the page asked for. */
    fun look() {
        val p = page ?: return; root.setBackgroundColor(p.bars); val light = ColorUtils.calculateLuminance(p.bars) > 0.45
        WindowCompat.getInsetsController(window, root).apply { isAppearanceLightStatusBars = light; isAppearanceLightNavigationBars = light }
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = false
        if (p.awake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        requestedOrientation = when (p.turn) { "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE; "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT; else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
        if (Build.VERSION.SDK_INT >= 31 && canPip()) setPictureInPictureParams(shape().setAutoEnterEnabled(p.pip != null).build())
    }
    override fun onResume() { super.onResume(); App.front++; page?.let { look(); it.web.onResume() }; if (this is MainActivity) Ring.stop(this) }
    override fun onPause() { super.onPause(); App.front-- } // the page keeps running: a call or a message on its way must not stop
    override fun onDestroy() { give(emptyList()); drop(); super.onDestroy() }

    // ---- permissions, one question at a time
    fun ask(l: List<String>, f: (Set<String>) -> Unit) { asks.addLast(l to f); if (after == null) nextAsk() }
    private fun nextAsk() {
        val (l, f) = asks.removeFirstOrNull() ?: return; val has = l.filter { ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED }
        if (has.size == l.size || (Manifest.permission.ACCESS_COARSE_LOCATION in l && has.isNotEmpty())) { f(has.toSet()); return nextAsk() }
        after = { f(it + has) }; perms.launch(l.toTypedArray())
    }
    // ---- choosing files
    private fun give(l: List<Uri>) { val f = pick; pick = null; f?.onReceiveValue(l.toTypedArray()) }
    fun choose(cb: ValueCallback<Array<Uri>>, p: WebChromeClient.FileChooserParams) {
        give(emptyList()); pick = cb; val kinds = p.acceptTypes.flatMap { it.split(",") }.map { it.trim() }.filter { it.isNotEmpty() }; val many = p.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE; val img = kinds.any { it.startsWith("image/") }; val vid = kinds.any { it.startsWith("video/") }
        runCatching {
            if (p.isCaptureEnabled && img) ask(listOf(Manifest.permission.CAMERA)) { if (it.isEmpty()) give(emptyList()) else runCatching { val f = File(File(cacheDir, "camera").apply { mkdirs(); listFiles()?.filter { x -> System.currentTimeMillis() - x.lastModified() > 864e5 }?.forEach { x -> x.delete() } }, "photo-${System.currentTimeMillis()}.jpg"); shot = FileProvider.getUriForFile(this, "$packageName.files", f); camera.launch(Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, shot).addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)) }.onFailure { give(emptyList()) } }
            else if (kinds.isNotEmpty() && kinds.all { it.startsWith("image/") || it.startsWith("video/") }) { val r = PickVisualMediaRequest(if (img && vid) ActivityResultContracts.PickVisualMedia.ImageAndVideo else if (vid) ActivityResultContracts.PickVisualMedia.VideoOnly else ActivityResultContracts.PickVisualMedia.ImageOnly); if (many) pictures.launch(r) else picture.launch(r) }
            else { val t = kinds.filter { it.contains('/') }.ifEmpty { listOf("*/*") }.toTypedArray(); if (many) docs.launch(t) else doc.launch(t) }
        }.onFailure { give(emptyList()) }
    }
    // ---- a video or a game on the whole screen
    fun fill(v: View, cb: WebChromeClient.CustomViewCallback) { if (full != null) return cb.onCustomViewHidden(); full = v; fullCb = cb; root.addView(v, FrameLayout.LayoutParams(-1, -1)); WindowCompat.getInsetsController(window, root).apply { systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE; hide(WindowInsetsCompat.Type.systemBars()) }; root.requestApplyInsets() }
    fun unfill() { val v = full ?: return; full = null; root.removeView(v); WindowCompat.getInsetsController(window, root).show(WindowInsetsCompat.Type.systemBars()); fullCb?.onCustomViewHidden(); fullCb = null; root.requestApplyInsets(); look() }
    // ---- the small window of a video call
    private fun canPip() = packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
    private fun inPip() = isInPictureInPictureMode
    private fun shape(): PictureInPictureParams.Builder { val o = page?.pip; val w = o?.optInt("w", 9) ?: 9; val h = o?.optInt("h", 16) ?: 16; val q = (w.toDouble() / h.coerceAtLeast(1)).coerceIn(0.45, 2.3); return PictureInPictureParams.Builder().setAspectRatio(Rational((q * 1000).toInt(), 1000)) }
    fun shrink() { if (canPip() && page?.pip != null) runCatching { enterPictureInPictureMode(shape().build()) } }
    override fun onUserLeaveHint() { super.onUserLeaveHint(); if (Build.VERSION.SDK_INT < 31) shrink() }
    override fun onPictureInPictureModeChanged(on: Boolean, c: Configuration) { super.onPictureInPictureModeChanged(on, c); page?.tell(json("t" to "pip", "on" to on)); root.requestApplyInsets() }
    // ---- no internet at the very first start
    fun offline(on: Boolean) {
        if (!on) { away?.let { root.removeView(it) }; away = null; return }; if (away != null) return
        val d = resources.displayMetrics.density; fun p(x: Int) = (x * d).toInt()
        away = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER; setPadding(p(28), 0, p(28), 0); setBackgroundColor(0xFFFFD23F.toInt()); isClickable = true
            addView(TextView(context).apply { text = "No connection"; textSize = 26f; setTextColor(0xFF1D1B33.toInt()); typeface = android.graphics.Typeface.DEFAULT_BOLD; gravity = Gravity.CENTER })
            addView(TextView(context).apply { text = "Check your internet. Hearth opens by itself when it is back."; textSize = 16f; setTextColor(0xFF4A4320.toInt()); gravity = Gravity.CENTER; setPadding(0, p(10), 0, p(22)) })
            addView(Button(context).apply { text = "Try again"; isAllCaps = false; textSize = 16f; setTextColor(Color.WHITE); background = android.graphics.drawable.GradientDrawable().apply { setColor(0xFF1D1B33.toInt()); cornerRadius = 16 * d }; setPadding(p(28), p(12), p(28), p(12)); setOnClickListener { page?.web?.reload() } }, LinearLayout.LayoutParams(-2, -2)) }
        root.addView(away, FrameLayout.LayoutParams(-1, -1)); val t = object : Runnable { override fun run() { if (away == null || isDestroyed) return; if (Net.up(this@Shell)) page?.web?.reload(); main.postDelayed(this, 5000) } }; main.postDelayed(t, 4000)
    }
}
