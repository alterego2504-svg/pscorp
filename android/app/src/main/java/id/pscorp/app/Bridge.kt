package id.pscorp.app

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Jembatan JS ↔ native. JS: PSAndroid.postMessage(JSON {id, cmd, args}); balasan: window.__psNative({id, ok, result|error|progress}).
 * Unggah besar dikirim LANGSUNG ke sesi resumable Google Drive (tidak lewat GAS).
 */
class Bridge(private val act: MainActivity) {
    private val pool = Executors.newFixedThreadPool(3)
    private var pickId: Int = 0

    @JavascriptInterface
    fun postMessage(json: String) {
        val m = try { JSONObject(json) } catch (e: Exception) { return }
        val id = m.optInt("id")
        val args = m.optJSONObject("args") ?: JSONObject()
        when (m.optString("cmd")) {
            "info" -> reply(id, JSONObject().put("platform", "android").put("version", BuildConfig.VERSION_NAME)
                .put("fcm", Prefs.fcm(act) ?: "").put("deviceId", Prefs.deviceId(act)).put("ui", Ota.currentVersion(act)))
            "token.get" -> reply(id, JSONObject().put("token", Prefs.token(act) ?: JSONObject.NULL))
            "token.set" -> { Prefs.setToken(act, args.optString("token")); reply(id, true) }
            "token.clear" -> { Prefs.setToken(act, null); reply(id, true) }
            "pickFiles" -> act.runOnUiThread {
                pickId = id
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                    .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, args.optBoolean("multiple"))
                try { act.pickDocs.launch(i) } catch (e: Exception) { fail(id, e.message ?: "Tidak bisa membuka pemilih file") }
            }
            "upload" -> pool.execute { upload(id, args) }
            "saveFile" -> pool.execute { saveFile(id, args) }
            "openExternal" -> act.runOnUiThread { runCatching { act.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(args.optString("url")))) }; reply(id, true) }
            else -> fail(id, "Perintah tidak dikenal")
        }
    }

    fun onPicked(code: Int, data: Intent?) {
        val out = JSONArray()
        if (code == Activity.RESULT_OK && data != null) {
            val uris = mutableListOf<Uri>()
            data.clipData?.let { c -> for (i in 0 until c.itemCount) uris.add(c.getItemAt(i).uri) } ?: data.data?.let { uris.add(it) }
            for (u in uris) {
                var name = "dokumen"; var size = 0L
                act.contentResolver.query(u, null, null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); val si = c.getColumnIndex(OpenableColumns.SIZE)
                        if (ni >= 0) name = c.getString(ni) ?: name
                        if (si >= 0) size = c.getLong(si)
                    }
                }
                out.put(JSONObject().put("ref", u.toString()).put("name", name).put("size", size).put("mime", act.contentResolver.getType(u) ?: "application/octet-stream"))
            }
        }
        reply(pickId, out)
    }

    private fun upload(id: Int, a: JSONObject) {
        try {
            val uri = Uri.parse(a.getString("ref"))
            val session = a.getString("session")
            val total = a.getLong("size")
            val chunk = a.optInt("chunk", 4 * 1024 * 1024)
            val mime = a.optString("mime", "application/octet-stream")
            act.contentResolver.openInputStream(uri)!!.use { input ->
                var offset = 0L
                val buf = ByteArray(chunk)
                while (offset < total) {
                    var n = 0
                    while (n < chunk) { val r = input.read(buf, n, chunk - n); if (r < 0) break; n += r }
                    if (n == 0) break
                    val end = offset + n - 1
                    var attempt = 0
                    while (true) {
                        val c = URL(session).openConnection() as HttpURLConnection
                        try {
                            c.requestMethod = "PUT"; c.doOutput = true; c.connectTimeout = 30000; c.readTimeout = 120000
                            c.setRequestProperty("Content-Type", mime)
                            c.setRequestProperty("Content-Range", "bytes $offset-$end/$total")
                            c.setFixedLengthStreamingMode(n)
                            c.outputStream.use { it.write(buf, 0, n) }
                            val code = c.responseCode
                            if (code == 200 || code == 201) {
                                val body = c.inputStream.bufferedReader().readText()
                                progress(id, 1.0)
                                reply(id, JSONObject().put("fileId", JSONObject(body).getString("id")))
                                return
                            }
                            if (code == 308) break
                            throw Exception("HTTP $code")
                        } catch (e: Exception) {
                            if (++attempt >= 4) throw e
                            Thread.sleep(1500L * attempt)
                        } finally { c.disconnect() }
                    }
                    offset = end + 1
                    progress(id, offset.toDouble() / total)
                }
            }
            fail(id, "Unggah tidak selesai")
        } catch (e: Exception) { fail(id, "Unggah gagal: " + (e.message ?: e.javaClass.simpleName)) }
    }

    private fun saveFile(id: Int, a: JSONObject) {
        try {
            val name = a.optString("name", "dokumen").replace(Regex("[\\\\/:*?\"<>|]"), "_")
            val mime = a.optString("mime", "application/octet-stream")
            val parts = a.getJSONArray("parts")
            val write: (java.io.OutputStream) -> Unit = { os -> for (i in 0 until parts.length()) os.write(Base64.decode(parts.getString(i), Base64.DEFAULT)) }
            val uri: Uri
            if (Build.VERSION.SDK_INT >= 29) {
                val v = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name); put(MediaStore.Downloads.MIME_TYPE, mime)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/PSCorp")
                }
                uri = act.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)!!
                act.contentResolver.openOutputStream(uri)!!.use(write)
            } else {
                val dir = File(act.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "PSCorp").apply { mkdirs() }
                val f = File(dir, name)
                FileOutputStream(f).use(write)
                uri = androidx.core.content.FileProvider.getUriForFile(act, act.packageName + ".files", f)
            }
            act.runOnUiThread {
                runCatching { act.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)) }
            }
            reply(id, "Download/PSCorp/$name")
        } catch (e: Exception) { fail(id, "Gagal menyimpan: " + e.message) }
    }

    /* ---------- kirim ke JS ---------- */
    private fun js(payload: String) = act.runOnUiThread { act.web.evaluateJavascript("window.__psNative&&window.__psNative($payload)", null) }
    fun reply(id: Int, result: Any) = js(JSONObject().put("id", id).put("ok", true).put("result", result).toString())
    fun fail(id: Int, msg: String) = js(JSONObject().put("id", id).put("ok", false).put("error", msg).toString())
    private fun progress(id: Int, p: Double) = js(JSONObject().put("id", id).put("progress", p).toString())
    fun emit(event: String, extra: String) = js("{\"event\":\"$event\"" + (if (extra.isNotEmpty()) ",$extra" else "") + "}")
}
