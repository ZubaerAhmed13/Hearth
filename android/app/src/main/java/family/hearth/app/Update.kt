package family.hearth.app

import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Gets the newest version from Hearth's own address and hands it to Android, which checks that it is from the same maker. */
object Update {
    @Volatile private var busy = false
    fun go(p: Page) { val s = p.shell ?: return; val c = p.ctx.applicationContext
        if (!c.packageManager.canRequestPackageInstalls()) { p.tell(json("t" to "update", "say" to "allow")); runCatching { s.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${c.packageName}"))) }; return }
        if (busy) return; busy = true
        thread { val say = runCatching {
            val f = File(File(c.cacheDir, "update").apply { deleteRecursively(); mkdirs() }, "hearth.apk"); val k = URL("$SITE/app/hearth.apk").openConnection() as HttpURLConnection; k.instanceFollowRedirects = false; k.connectTimeout = 15000; k.readTimeout = 30000
            if (k.responseCode != 200) error("status"); val all = k.contentLengthLong; var got = 0L; var told = 0
            k.inputStream.use { i -> f.outputStream().use { o -> val b = ByteArray(65536); while (true) { val n = i.read(b); if (n < 0) break; o.write(b, 0, n); got += n; val q = if (all > 0) (got * 100 / all).toInt() else 0; if (q >= told + 5) { told = q; p.tell(json("t" to "update", "p" to q)) } } } }
            @Suppress("DEPRECATION") val i = c.packageManager.getPackageArchiveInfo(f.path, 0) ?: error("broken"); if (i.packageName != c.packageName) error("other"); if (androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(i) <= BuildConfig.VERSION_CODE) return@runCatching "newest"
            val u = FileProvider.getUriForFile(c, "${c.packageName}.files", f); main.post { runCatching { (p.shell ?: s).startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) } }; "ready"
        }.getOrDefault("failed"); busy = false; p.tell(json("t" to "update", "say" to say)) }
    }
}
