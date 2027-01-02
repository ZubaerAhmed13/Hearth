package family.hearth.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONObject

/** Only in test builds: acts as if a notification had arrived. */
class TestPush : BroadcastReceiver() { override fun onReceive(c: Context, i: Intent) { Notes.came(c.applicationContext, JSONObject(String(android.util.Base64.decode(i.getStringExtra("m"), 0)))) } }
