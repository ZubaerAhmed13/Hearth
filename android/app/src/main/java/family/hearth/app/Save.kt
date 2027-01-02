package family.hearth.app

import android.app.DownloadManager
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.URLUtil
import java.io.File
import java.io.OutputStream
import java.util.concurrent.Executors

/** Puts files into the phone's Downloads folder. */
object Save {
    private class Job(val out: OutputStream, val uri: Uri?, val file: File?); private val jobs = HashMap<String, Job>(); private val work = Executors.newSingleThreadExecutor()
    private fun clean(n: String) = n.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1f]"), "_").trim('.', ' ').take(120).ifEmpty { "file" }
    /** A file with an address: Android's own download service gets it, also when Hearth is closed meanwhile. */
    fun link(c: Context, u: String, ua: String?, cd: String?, mime: String?) { val a = Uri.parse(u); if (!own(a)) return
        runCatching { c.getSystemService(DownloadManager::class.java).enqueue(DownloadManager.Request(a).apply { CookieManager.getInstance().getCookie(u)?.let { addRequestHeader("Cookie", it) }; ua?.let { addRequestHeader("User-Agent", it) }; if (!mime.isNullOrBlank()) setMimeType(mime); setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED); val n = clean(URLUtil.guessFileName(u, cd, mime)); setTitle(n); setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, n) }); android.widget.Toast.makeText(c, "Saving to Downloads", android.widget.Toast.LENGTH_SHORT).show() }.onFailure { android.widget.Toast.makeText(c, "The file could not be saved", android.widget.Toast.LENGTH_LONG).show() } }
    /** A file that only exists in the page comes over in pieces. */
    fun begin(c: Context, p: Page, id: String, name: String, mime: String) = work.execute { val ok = runCatching {
        jobs[id] = if (Build.VERSION.SDK_INT >= 29) { val u = c.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply { put(MediaStore.Downloads.DISPLAY_NAME, clean(name)); if (mime.isNotBlank()) put(MediaStore.Downloads.MIME_TYPE, mime.substringBefore(';')); put(MediaStore.Downloads.IS_PENDING, 1) })!!; Job(c.contentResolver.openOutputStream(u)!!, u, null) }
            else { val f = File(c.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), clean(name)); Job(f.outputStream(), null, f) } }.isSuccess; p.tell(json("t" to "part", "id" to id, "ok" to ok)) }
    fun part(p: Page, id: String, d: String) = work.execute { val ok = runCatching { jobs.getValue(id).out.write(Base64.decode(d, Base64.DEFAULT)) }.isSuccess; p.tell(json("t" to "part", "id" to id, "ok" to ok)) }
    fun done(c: Context, p: Page, id: String, good: Boolean) = work.execute { val j = jobs.remove(id); val ok = good && j != null && runCatching { j.out.close(); j.uri?.let { c.contentResolver.update(it, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null) } }.isSuccess; if (!ok && j != null) runCatching { j.out.close(); j.uri?.let { c.contentResolver.delete(it, null, null) }; j.file?.delete() }; p.tell(json("t" to "saved", "id" to id, "ok" to ok)) }
}
