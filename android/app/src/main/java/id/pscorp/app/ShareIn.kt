package id.pscorp.app

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * update-48
 *  - Bagikan ke PSCorp: berkas dari aplikasi lain (WhatsApp, Galeri, File) disalin ke penyimpanan aplikasi
 *    lalu diambil web lewat perintah "share.take".
 *  - Kompres foto: perkecil gambar sebelum diunggah (perintah "compressImage").
 */
object ShareIn {
    private const val KEEP_MS = 7L * 24 * 3600 * 1000

    private fun dir(ctx: Context, name: String) = File(ctx.filesDir, name).apply { mkdirs() }
    private fun pendingFile(ctx: Context) = File(dir(ctx, "share"), "pending.json")

    private fun cleanup(d: File, keep: Set<String> = emptySet()) {
        val old = System.currentTimeMillis() - KEEP_MS
        d.listFiles()?.forEach { f -> if (f.name != "pending.json" && f.lastModified() < old && f.absolutePath !in keep) f.delete() }
    }

    @Suppress("DEPRECATION")
    private fun uris(intent: Intent): List<Uri> {
        val out = mutableListOf<Uri>()
        when (intent.action) {
            Intent.ACTION_SEND -> {
                val u: Uri? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
                if (u != null) out.add(u)
            }
            Intent.ACTION_SEND_MULTIPLE -> {
                val l: ArrayList<Uri>? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
                if (l != null) out.addAll(l)
            }
        }
        if (out.isEmpty()) intent.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { out.add(it) } }
        return out.take(10)
    }

    /** Salin berkas yang dibagikan. Mengembalikan jumlah berkas yang tersimpan (0 bila bukan intent bagikan). */
    fun capture(ctx: Context, intent: Intent?): Int {
        if (intent == null || (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE)) return 0
        val d = dir(ctx, "share")
        val pending = read(ctx)
        var n = 0
        for ((i, u) in uris(intent).withIndex()) {
            try {
                var name = "berkas"; var size = 0L
                ctx.contentResolver.query(u, null, null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); val si = c.getColumnIndex(OpenableColumns.SIZE)
                        if (ni >= 0) name = c.getString(ni) ?: name
                        if (si >= 0) size = c.getLong(si)
                    }
                }
                val safe = name.replace(Regex("[\\\\/:*?\"<>|]"), "_").take(120)
                val out = File(d, System.currentTimeMillis().toString(36) + "_" + i + "_" + safe)
                ctx.contentResolver.openInputStream(u)!!.use { input -> out.outputStream().use { input.copyTo(it, 1 shl 16) } }
                if (out.length() <= 0) { out.delete(); continue }
                val mime = ctx.contentResolver.getType(u) ?: guessMime(safe)
                pending.put(JSONObject().put("ref", "file://" + out.absolutePath).put("name", safe).put("size", out.length()).put("mime", mime))
                n++
            } catch (e: Exception) { /* lewati berkas yang tidak bisa dibaca */ }
        }
        pendingFile(ctx).writeText(pending.toString())
        val keep = mutableSetOf<String>()
        for (i in 0 until pending.length()) keep.add(pending.getJSONObject(i).optString("ref").removePrefix("file://"))
        cleanup(d, keep)
        return n
    }

    private fun read(ctx: Context): JSONArray = try { JSONArray(pendingFile(ctx).readText()) } catch (e: Exception) { JSONArray() }

    /** Ambil daftar berkas yang menunggu, lalu kosongkan antrean (berkasnya tetap ada sampai diunggah/kedaluwarsa). */
    fun take(ctx: Context): JSONArray { val a = read(ctx); pendingFile(ctx).delete(); return a }

    private fun guessMime(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "pdf" -> "application/pdf"; "jpg", "jpeg" -> "image/jpeg"; "png" -> "image/png"; "webp" -> "image/webp"; "heic" -> "image/heic"
        "doc" -> "application/msword"; "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        "xls" -> "application/vnd.ms-excel"; "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        else -> "application/octet-stream"
    }

    /** Perkecil foto: sisi terpanjang ≤ max px, JPEG kualitas q, latar putih untuk gambar transparan, rotasi EXIF diterapkan. */
    fun compress(ctx: Context, ref: String, max: Int, q: Int): JSONObject {
        val b = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        NativeQueue.open(ctx, ref).use { BitmapFactory.decodeStream(it, null, b) }
        if (b.outWidth <= 0 || b.outHeight <= 0) throw Exception("Bukan gambar")
        var sample = 1
        while (maxOf(b.outWidth, b.outHeight) / (sample * 2) >= max) sample *= 2
        val src = NativeQueue.open(ctx, ref).use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: throw Exception("Gambar tidak bisa dibaca")
        val orient = try { NativeQueue.open(ctx, ref).use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) } } catch (e: Exception) { ExifInterface.ORIENTATION_NORMAL }
        val rot = when (orient) { ExifInterface.ORIENTATION_ROTATE_90 -> 90f; ExifInterface.ORIENTATION_ROTATE_180 -> 180f; ExifInterface.ORIENTATION_ROTATE_270 -> 270f; else -> 0f }
        val k = minOf(1f, max.toFloat() / maxOf(src.width, src.height))
        val w = Math.round(src.width * k); val h = Math.round(src.height * k)
        val outW = if (rot == 90f || rot == 270f) h else w
        val outH = if (rot == 90f || rot == 270f) w else h
        val dst = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        val cv = Canvas(dst); cv.drawColor(Color.WHITE)
        val m = Matrix(); m.postScale(k, k); m.postRotate(rot);
        when (rot) { 90f -> m.postTranslate(outW.toFloat(), 0f); 180f -> m.postTranslate(outW.toFloat(), outH.toFloat()); 270f -> m.postTranslate(0f, outH.toFloat()) }
        cv.drawBitmap(src, m, Paint(Paint.FILTER_BITMAP_FLAG))
        src.recycle()
        val d = dir(ctx, "cmp"); cleanup(d)
        val f = File(d, System.currentTimeMillis().toString(36) + "_" + (Math.random() * 1e6).toInt() + ".jpg")
        f.outputStream().use { dst.compress(Bitmap.CompressFormat.JPEG, q.coerceIn(40, 95), it) }
        dst.recycle()
        return JSONObject().put("ref", "file://" + f.absolutePath).put("size", f.length()).put("mime", "image/jpeg")
    }
}
