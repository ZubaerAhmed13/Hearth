package family.hearth.app

import android.app.Activity
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.KeyEvent
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/** Who is calling, over the lock screen: one button to take it, one to refuse. */
class RingActivity : Activity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b); val r = Ring.now ?: return finishAndRemoveTask(); Ring.screen = this
        if (Build.VERSION.SDK_INT < 27) @Suppress("DEPRECATION") window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); val d = resources.displayMetrics.density; fun p(x: Int) = (x * d).toInt()
        fun text(t: String, s: Float, c: Int, bold: Boolean = false) = TextView(this).apply { text = t; textSize = s; setTextColor(c); gravity = Gravity.CENTER; if (bold) typeface = android.graphics.Typeface.DEFAULT_BOLD }
        fun round(c: Int) = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(c) }
        val tint = intArrayOf(0xFFFFC4B8.toInt(), 0xFFBCDCFF.toInt(), 0xFFC3E9B8.toInt(), 0xFFFFC7E2.toInt(), 0xFFA9E8DC.toInt(), 0xFFD6CCFF.toInt(), 0xFFFFCF9C.toInt())[Math.floorMod(r.name.hashCode(), 7)]
        fun button(icon: Int, label: String, c: Int, turn: Float, go: () -> Unit) = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
            addView(android.widget.ImageButton(context).apply { setImageResource(icon); contentDescription = label; rotation = turn; scaleType = android.widget.ImageView.ScaleType.CENTER; background = RippleDrawable(ColorStateList.valueOf(0x40FFFFFF), round(c), null); setOnClickListener { go() } }, LinearLayout.LayoutParams(p(76), p(76)))
            addView(text(label, 15f, 0xFFE9E7F5.toInt()).apply { setPadding(0, p(10), 0, 0) }) }
        val top = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL
            addView(text(String(Character.toChars(r.name.trim().ifEmpty { "?" }.codePointAt(0))).uppercase(), 56f, 0xFF1D1B33.toInt(), true).apply { background = round(tint) }, LinearLayout.LayoutParams(p(136), p(136)))
            addView(text(r.name, 32f, Color.WHITE, true).apply { setPadding(p(24), p(24), p(24), 0); maxLines = 2 }); addView(text(r.text, 18f, 0xFFB9B7CC.toInt()).apply { setPadding(0, p(6), 0, 0) }) }
        val low = LinearLayout(this).apply { weightSum = 2f
            addView(button(R.drawable.phone, "Decline", 0xFFD6275F.toInt(), 135f) { Ring.refuse(applicationContext) }, LinearLayout.LayoutParams(0, -2, 1f))
            addView(button(R.drawable.phone, "Answer", 0xFF2F9E6E.toInt(), 0f) { take() }, LinearLayout.LayoutParams(0, -2, 1f)) }
        // The window itself carries the colour, so that it also lies behind the bars of the phone.
        window.setBackgroundDrawable(GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(0xFF2A2547.toInt(), 0xFF13111F.toInt())))
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply { isAppearanceLightStatusBars = false; isAppearanceLightNavigationBars = false }
        setContentView(FrameLayout(this).apply {
            addView(top, FrameLayout.LayoutParams(-1, -2, Gravity.TOP).apply { topMargin = (resources.displayMetrics.heightPixels * .16).toInt() }); addView(low, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM).apply { bottomMargin = p(72) }) })
    }
    private fun take() { if (Ring.now == null) return finishAndRemoveTask(); startActivity(Ring.answer(this)); finish() }
    override fun onKeyDown(k: Int, e: KeyEvent?): Boolean { if (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP) { Ring.hush(); return true }; return super.onKeyDown(k, e) }
    override fun onDestroy() { if (Ring.screen === this) Ring.screen = null; super.onDestroy() }
}
