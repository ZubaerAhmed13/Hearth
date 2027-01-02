package family.hearth.app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities

object Net { fun up(c: Context): Boolean { val m = c.getSystemService(ConnectivityManager::class.java); return m.getNetworkCapabilities(m.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true } }
