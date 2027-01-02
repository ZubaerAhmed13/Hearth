package family.hearth.app

import android.content.Context
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import org.json.JSONArray

/** Where the sound of a call comes out: the ear, the speaker, Bluetooth or a headset. */
object Sound {
    /** Switching takes the phone a moment, so it happens next to the screen and not in its way. */
    private val side by lazy { Handler(HandlerThread("sound").apply { start() }.looper) }
    private var a: AudioManager? = null; private var page: Page? = null; private var video = false; private var chosen = 0
    private val watch = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(l: Array<out AudioDeviceInfo>) { if (l.any { kind(it) in setOf("blue", "wired") && it.isSink }) chosen = 0; main.postDelayed({ apply(); page?.let { tell(it) } }, 400) }
        override fun onAudioDevicesRemoved(l: Array<out AudioDeviceInfo>) { main.postDelayed({ if (list().none { it.id == chosen }) chosen = 0; apply(); page?.let { tell(it) } }, 400) }
    }
    private fun kind(d: AudioDeviceInfo) = when (d.type) { AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "ear"; AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "speaker"; AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID -> "blue"; AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_USB_HEADSET -> "wired"; else -> "" }
    private fun list(): List<AudioDeviceInfo> = (if (Build.VERSION.SDK_INT >= 31) a?.availableCommunicationDevices.orEmpty() else a?.getDevices(AudioManager.GET_DEVICES_OUTPUTS)?.toList().orEmpty()).filter { kind(it).isNotEmpty() }.distinctBy { kind(it) + if (kind(it) == "blue") it.productName else "" }
    private fun best(): AudioDeviceInfo? { val l = list(); return l.firstOrNull { it.id == chosen } ?: l.firstOrNull { kind(it) == "wired" } ?: l.firstOrNull { kind(it) == "blue" } ?: l.firstOrNull { kind(it) == if (video) "speaker" else "ear" } ?: l.firstOrNull() }
    fun begin(c: Context, p: Page, v: Boolean) { val m = c.getSystemService(AudioManager::class.java); a = m; page = p; video = v; chosen = 0; m.registerAudioDeviceCallback(watch, main); for (t in longArrayOf(0, 800, 2500)) main.postDelayed({ if (a === m) { apply(); tell(p) } }, t) }
    fun end() { val m = a ?: return; a = null; page = null; side.post { if (a != null) return@post; end(m) } }
    private fun end(m: AudioManager) { m.unregisterAudioDeviceCallback(watch); if (Build.VERSION.SDK_INT >= 31) m.clearCommunicationDevice() else @Suppress("DEPRECATION") { m.stopBluetoothSco(); m.isBluetoothScoOn = false; m.isSpeakerphoneOn = false }; m.mode = AudioManager.MODE_NORMAL }
    fun use(id: Int) { chosen = id; apply(); CallService.here?.ear(CallService.now?.video == false) }
    private fun apply() = side.post { val m = a ?: return@post; val d = best() ?: return@post; m.mode = AudioManager.MODE_IN_COMMUNICATION
        if (Build.VERSION.SDK_INT >= 31) m.setCommunicationDevice(d) else @Suppress("DEPRECATION") when (kind(d)) { "blue" -> { m.isSpeakerphoneOn = false; m.startBluetoothSco(); m.isBluetoothScoOn = true }; "speaker" -> { m.stopBluetoothSco(); m.isBluetoothScoOn = false; m.isSpeakerphoneOn = true }; else -> { m.stopBluetoothSco(); m.isBluetoothScoOn = false; m.isSpeakerphoneOn = false } } }
    fun atEar(c: Context) = best()?.let { kind(it) == "ear" } ?: false
    fun tell(p: Page) { side.post { val now = best()?.id; p.tell(json("t" to "audio", "now" to now, "list" to JSONArray().apply { list().forEach { put(json("id" to it.id, "kind" to kind(it), "name" to if (kind(it) == "blue") it.productName.toString() else "")) } })) } }
}
