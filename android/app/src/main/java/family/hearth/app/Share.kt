package family.hearth.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Photos, files and text from other apps. The page reads them once, under an address that only exists inside this app. */
object Share {
    private val held = ConcurrentHashMap<String, Pair<Uri, String>>(); private const val AT = "/__app/"
    fun take(c: Context, i: Intent): JSONObject? {
        @Suppress("DEPRECATION") val l = (if (i.action == Intent.ACTION_SEND_MULTIPLE) (if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableArrayListExtra(Intent.EXTRA_STREAM)).orEmpty() else listOfNotNull(if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)))
        // Only what another app hands over. An address into Hearth's own storage would be a trick.
        val files = JSONArray(); held.clear(); l.filter { it.scheme == "content" && it.authority?.startsWith(c.packageName) != true }.take(30).forEach { u ->
            var name = "file"; var size = -1L; runCatching { c.contentResolver.query(u, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { if (it.moveToFirst()) { name = it.getString(0) ?: name; if (!it.isNull(1)) size = it.getLong(1) } } }
            val mime = c.contentResolver.getType(u) ?: i.type ?: "application/octet-stream"; val id = UUID.randomUUID().toString(); held[id] = u to mime; files.put(json("id" to id, "name" to name, "size" to size, "mime" to mime)) }
        val text = listOf(i.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString().orEmpty(), i.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()).filter { it.isNotBlank() }.distinct().let { if (it.size == 2 && it[1].contains(it[0])) it.drop(1) else it }.joinToString("\n")
        return if (files.length() == 0 && text.isBlank()) null else json("t" to "share", "text" to text.take(8000), "files" to files)
    }
    fun serve(u: Uri): WebResourceResponse? {
        if (!own(u) || u.path?.startsWith(AT) != true) return null; val x = held[u.path!!.removePrefix(AT)]; val s = x?.let { runCatching { App.it.contentResolver.openInputStream(it.first) }.getOrNull() }
        return if (s == null) WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), "".byteInputStream()) else WebResourceResponse(x.second, null, 200, "OK", mapOf("Cache-Control" to "no-store"), s)
    }
}
