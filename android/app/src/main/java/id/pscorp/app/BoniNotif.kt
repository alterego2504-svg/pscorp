package id.pscorp.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * update-54: notifikasi lokal Boni (makan, minum, rokok).
 * Dijadwalkan di HP saja (tanpa server/FCM, tidak masuk lonceng), maksimal 1 kali per hari per jenis,
 * tidak berbunyi pukul 21.00–07.00 (digeser ke 07.00).
 */
object BoniNotif {
    const val CHANNEL = "boni"
    private val KINDS = listOf("makan", "minum", "rokok")
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("boni_notif", Context.MODE_PRIVATE)

    private fun pending(ctx: Context, idx: Int, kind: String): PendingIntent =
        PendingIntent.getBroadcast(ctx, 7300 + idx, Intent(ctx, BoniAlarm::class.java).putExtra("kind", kind),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    /** items: [{kind, at (ms), title, body}] — jenis yang tidak disebut dibatalkan. */
    fun schedule(ctx: Context, items: JSONArray) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val given = HashMap<String, JSONObject>()
        for (i in 0 until items.length()) {
            val o = items.optJSONObject(i) ?: continue
            given[o.optString("kind")] = o
        }
        val ed = prefs(ctx).edit()
        KINDS.forEachIndexed { idx, kind ->
            val pi = pending(ctx, idx, kind)
            am.cancel(pi)
            val o = given[kind] ?: return@forEachIndexed
            val at0 = o.optLong("at", 0L)
            if (at0 <= 0L) return@forEachIndexed
            val at = shiftQuiet(maxOf(at0, System.currentTimeMillis() + 60_000L))
            ed.putString("t_$kind", o.optString("title", "Boni")).putString("b_$kind", o.optString("body", ""))
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)   // tidak perlu izin alarm tepat waktu
        }
        ed.apply()
    }

    private fun shiftQuiet(at: Long): Long {
        val c = Calendar.getInstance().apply { timeInMillis = at }
        val h = c.get(Calendar.HOUR_OF_DAY)
        if (h in 7..20) return at
        if (h >= 21) c.add(Calendar.DAY_OF_YEAR, 1)
        c.set(Calendar.HOUR_OF_DAY, 7); c.set(Calendar.MINUTE, 0); c.set(Calendar.SECOND, 0); c.set(Calendar.MILLISECOND, 0)
        return c.timeInMillis
    }

    private fun today(): Int {
        val c = Calendar.getInstance()
        return c.get(Calendar.YEAR) * 10000 + (c.get(Calendar.MONTH) + 1) * 100 + c.get(Calendar.DAY_OF_MONTH)
    }

    @SuppressLint("MissingPermission")
    fun fire(ctx: Context, kind: String) {
        val p = prefs(ctx)
        val day = today()
        if (p.getInt("d_$kind", 0) == day) return   // sudah 1 kali hari ini
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        p.edit().putInt("d_$kind", day).apply()
        if (Build.VERSION.SDK_INT >= 26) {
            val ch = NotificationChannel(CHANNEL, "Boni", NotificationManager.IMPORTANCE_DEFAULT)
            ctx.getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
        val idx = KINDS.indexOf(kind).coerceAtLeast(0)
        val open = Intent(ctx, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
            putExtra("go", "boni")
        }
        val pi = PendingIntent.getActivity(ctx, 7400 + idx, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val body = p.getString("b_$kind", "") ?: ""
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_notif)
            .setColor(ContextCompat.getColor(ctx, R.color.brand))
            .setContentTitle(p.getString("t_$kind", "Boni") ?: "Boni")
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true).setContentIntent(pi).build()
        NotificationManagerCompat.from(ctx).notify(7300 + idx, n)
    }
}

class BoniAlarm : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        val kind = intent.getStringExtra("kind") ?: return
        BoniNotif.fire(ctx, kind)
    }
}
