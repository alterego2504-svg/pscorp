package id.pscorp.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.GeolocationPermissions
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.app.Activity
import androidx.core.view.WindowCompat
import androidx.appcompat.app.AlertDialog
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.webkit.WebViewAssetLoader
import com.google.firebase.messaging.FirebaseMessaging
import java.lang.ref.WeakReference

/**
 * PSCorp Android: UI (HTML/CSS/JS) dimuat LOKAL dari APK atau dari salinan OTA terbaru,
 * lewat https://appassets.androidplatform.net agar fetch ke GAS berjalan normal.
 * GAS hanya dipanggil sebagai API JSON oleh UI.
 */
class MainActivity : AppCompatActivity() {

    lateinit var web: WebView
    lateinit var bridge: Bridge
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private lateinit var loader: WebViewAssetLoader
    @Volatile private var insetTop = 0      // tinggi area jam/baterai (px layar)
    @Volatile private var insetBottom = 0   // tinggi area tombol navigasi HP (px layar)
    private var insetIme = 0                // tinggi keyboard, termasuk area tombol navigasi
    private var insetLeft = 0
    private var insetRight = 0
    @Volatile private var edgeBottom = false   // web menggambar sampai ke belakang tombol navigasi HP
    @Volatile private var edge = false      // web menggambar sampai ke belakang jam/baterai
    private var statusDark = true
    private var navColor = Color.WHITE      // latar tombol navigasi HP (gelap di mode gelap)
    private lateinit var rootView: FrameLayout
    @Volatile private var webShown = false
    /* pembaruan tampilan tanpa keluar aplikasi */
    @Volatile private var uiPending = false
    private var resumed = false
    private var lastOta = 0L
    private val otaHandler = android.os.Handler(android.os.Looper.getMainLooper())
    private val otaTick = object : Runnable { override fun run() { checkOta(); otaHandler.postDelayed(this, OTA_EVERY) } }

    val pickDocs = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res -> bridge.onPicked(res.resultCode, res.data) }
    private val pickForInput = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res.resultCode, res.data))
        fileCallback = null
    }
    /** update-84: isian foto dengan capture → langsung kamera (bukan galeri). Tidak butuh izin CAMERA karena memakai aplikasi kamera HP. */
    private var cameraFile: java.io.File? = null
    private val takePhoto = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val f = cameraFile
        val ok = res.resultCode == Activity.RESULT_OK && f != null && f.length() > 0
        fileCallback?.onReceiveValue(if (ok) arrayOf(androidx.core.content.FileProvider.getUriForFile(this, "$packageName.files", f!!)) else null)
        fileCallback = null
        cameraFile = null
    }
    private fun openCamera(): Boolean {
        return try {
            val dir = java.io.File(cacheDir, "camera").apply { mkdirs() }
            dir.listFiles()?.forEach { if (System.currentTimeMillis() - it.lastModified() > 3600_000L) it.delete() }
            val f = java.io.File(dir, "foto_" + System.currentTimeMillis() + ".jpg")
            val uri = androidx.core.content.FileProvider.getUriForFile(this, "$packageName.files", f)
            val i = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE).putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
            i.clipData = android.content.ClipData.newRawUri("", uri)
            i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            cameraFile = f
            takePhoto.launch(i)
            true
        } catch (e: Exception) {
            cameraFile = null
            android.widget.Toast.makeText(this, "Aplikasi kamera tidak ditemukan di HP ini", android.widget.Toast.LENGTH_LONG).show()
            false
        }
    }
    private val askNotif = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }
    /** Izin lokasi untuk isian "Pakai lokasi saya" (diminta hanya saat tombol itu ditekan). */
    private var geoPending: Pair<String, GeolocationPermissions.Callback>? = null
    private val askGeo = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        val ok = res.values.any { it }
        geoPending?.let { (origin, cb) -> cb.invoke(origin, ok, false) }
        geoPending = null
    }
    private val legacyLock = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { res -> lock.onLegacyResult(res.resultCode == Activity.RESULT_OK) }
    lateinit var lock: AppLock

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        // Splash native (putih + logo) ditahan sampai halaman web tergambar pertama kali,
        // lalu bumper web melanjutkan dari bingkai yang sama → tanpa kedip putih.
        val splash = installSplashScreen()
        super.onCreate(savedInstanceState)
        splash.setKeepOnScreenCondition { !webShown }
        android.os.Handler(mainLooper).postDelayed({ webShown = true }, 4000)
        instance = WeakReference(this)
        Push.createChannel(this)
        web = WebView(this)
        web.setBackgroundColor(Color.WHITE)
        web.overScrollMode = View.OVER_SCROLL_NEVER   // tarik-untuk-menyegarkan ditangani UI
        web.isVerticalScrollBarEnabled = false; web.isHorizontalScrollBarEnabled = false   // tanpa garis penunjuk gulir (rencana v2.1)
        val root = FrameLayout(this)
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        setContentView(root)
        // Android 15+ (target API 35/36) selalu edge-to-edge: konten diberi jarak sebesar status bar,
        // bar navigasi, poni kamera, dan keyboard supaya tampilan tetap seperti sebelumnya.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root.setBackgroundColor(Color.WHITE)
        rootView = root
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            insetLeft = bars.left; insetRight = bars.right; insetIme = ime.bottom
            val changed = insetTop != bars.top || insetBottom != bars.bottom
            insetTop = bars.top; insetBottom = bars.bottom
            placeRoot()
            if (changed && ::bridge.isInitialized) bridge.emit("inset", "\"top\":" + insetTopDp() + ",\"bottom\":" + insetBottomDp())
            placeWeb()
            WindowInsetsCompat.CONSUMED
        }
        lock = AppLock(this, root, legacyLock)
        navBarStyle()

        loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler("/ota/", WebViewAssetLoader.InternalStoragePathHandler(this, Ota.root(this)))
            .build()

        with(web.settings) {
            // kunci zoom (cubit/tombol) & ukuran teks tetap seperti rancangan
            setSupportZoom(false); builtInZoomControls = false; displayZoomControls = false; textZoom = 100
            javaScriptEnabled = true
            setGeolocationEnabled(true)
            domStorageEnabled = true
            databaseEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            userAgentString = "$userAgentString PSCorpAndroid/${BuildConfig.VERSION_NAME}"
        }
        bridge = Bridge(this)
        web.addJavascriptInterface(bridge, "PSAndroid")

        web.webViewClient = object : WebViewClient() {
            override fun onPageCommitVisible(view: WebView, url: String) { webShown = true }
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? = loader.shouldInterceptRequest(req.url)
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                if (req.url.host == "appassets.androidplatform.net") return false
                runCatching { startActivity(Intent(Intent.ACTION_VIEW, req.url)) }
                return true
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
                val fine = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                val coarse = ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                if (fine || coarse) { callback.invoke(origin, true, false); return }
                geoPending = origin to callback
                // Penjelasan sebelum izin lokasi (wajib menurut kebijakan Google Play)
                val deny = { geoPending?.let { (o, cb) -> cb.invoke(o, false, false) }; geoPending = null }
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Izin lokasi")
                    .setMessage("PSCorp memakai lokasi HP hanya saat Anda menekan \"Pakai lokasi saya\", untuk mengisi alamat dan menghitung estimasi jarak. Lokasi tidak dilacak di latar belakang dan tidak dibagikan ke pihak lain.")
                    .setPositiveButton("Lanjut") { _, _ -> askGeo.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }
                    .setNegativeButton("Tidak sekarang") { _, _ -> deny() }
                    .setOnCancelListener { deny() }
                    .show()
            }
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = cb
                if (params.isCaptureEnabled && params.acceptTypes.any { it.startsWith("image") }) {
                    if (!openCamera()) { fileCallback?.onReceiveValue(null); fileCallback = null }
                    return true
                }
                return try { pickForInput.launch(params.createIntent()); true } catch (e: Exception) { fileCallback = null; false }
            }
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (lock.showing()) { moveTaskToBack(true); return }
                // tutup dialog/dropdown → mundur halaman → konfirmasi keluar di halaman awal (ditangani UI)
                web.evaluateJavascript("(window.__psBack&&window.__psBack())||'none'") { r ->
                    if (r == null || r.contains("none")) { if (web.canGoBack()) web.goBack() else finish() }
                }
            }
        })

        FirebaseMessaging.getInstance().token.addOnCompleteListener { t ->
            if (t.isSuccessful && !t.result.isNullOrBlank()) { Prefs.setFcm(this, t.result); bridge.emit("fcm", "\"token\":" + org.json.JSONObject.quote(t.result)) }
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            askNotif.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (savedInstanceState == null) shareIn(intent)
        val go = intent?.getStringExtra("go")
        web.loadUrl(Ota.entryUrl(this) + (if (!go.isNullOrBlank()) "#/$go" else ""))
        checkOta()
    }

    /** Cek tampilan baru di belakang layar. Sedang dipakai → web menawarkan "Muat ulang"; di latar belakang → dimuat ulang saat dibuka lagi. */
    private fun checkOta() {
        lastOta = System.currentTimeMillis()
        Ota.checkInBackground(this) {
            runOnUiThread {
                uiPending = !(resumed && ::bridge.isInitialized)
                if (!uiPending) bridge.emit("uiUpdate", "")
            }
        }
    }

    /** Muat ulang tampilan dari versi terpasang terbaru, tetap di halaman yang sama. Data tidak terhapus. */
    fun reloadUi() {
        uiPending = false
        val frag = web.url?.substringAfter('#', "").orEmpty()
        web.clearCache(true)
        web.loadUrl(Ota.entryUrl(this) + (if (frag.isNotEmpty()) "#$frag" else ""))
    }

    /** update-48: salin berkas yang dibagikan di latar belakang, lalu beri tahu web. */
    private fun shareIn(i: Intent?) {
        if (i == null || (i.action != Intent.ACTION_SEND && i.action != Intent.ACTION_SEND_MULTIPLE)) return
        Thread { if (ShareIn.capture(this, i) > 0) runOnUiThread { if (::bridge.isInitialized) bridge.emit("share", "") } }.start()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE) { shareIn(intent); return }
        val go = intent.getStringExtra("go")
        if (!go.isNullOrBlank()) bridge.emit("go", "\"link\":" + org.json.JSONObject.quote(go))
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        if (uiPending && ::web.isInitialized) reloadUi()
        else if (System.currentTimeMillis() - lastOta > OTA_EVERY) checkOta()
        otaHandler.removeCallbacks(otaTick); otaHandler.postDelayed(otaTick, OTA_EVERY)
        if (::bridge.isInitialized) bridge.emit("resume", "")
        if (::lock.isInitialized) lock.check()
        navBarStyle()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus) navBarStyle() }

    /** Tombol navigasi bawaan HP tetap tampil (seperti Shopee/Tokopedia); menu aplikasi berada di atasnya.
     *  Latar bar dibuat putih dengan tombol gelap agar menyatu dengan menu bawah aplikasi. */
    @Suppress("DEPRECATION")
    fun navBarStyle() {
        val c = WindowCompat.getInsetsController(window, window.decorView)
        c.show(WindowInsetsCompat.Type.navigationBars())
        // edgeBottom: latar tombol navigasi digambar halaman web, jadi bilah bawaan HP dibuat bening. Android 7 tidak punya tombol gelap, jadi diberi bayangan tipis.
        if (Build.VERSION.SDK_INT < 35) window.navigationBarColor = if (!edgeBottom) navColor else if (Build.VERSION.SDK_INT < 26) 0x66000000 else Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) window.isNavigationBarContrastEnforced = !edgeBottom
        if (::rootView.isInitialized) rootView.setBackgroundColor(navColor)
        val locked = ::lock.isInitialized && lock.showing()   // layar kunci berlatar putih
        c.isAppearanceLightNavigationBars = (edgeBottom && locked) || androidx.core.graphics.ColorUtils.calculateLuminance(navColor) > 0.5
        c.isAppearanceLightStatusBars = statusDark || locked
    }

    /** Warna ikon jam/baterai mengikuti isi di belakangnya: true = gelap (latar terang), false = terang (latar gelap). */
    fun setStatusIcons(dark: Boolean) { statusDark = dark; navBarStyle() }

    /** Latar tombol navigasi HP mengikuti warna menu bawah (mode terang/gelap). */
    fun setNavColor(color: Int) { navColor = color; navBarStyle() }

    /** Dipanggil web saat dimuat: halaman digambar sampai ke belakang jam/baterai dan mengatur jaraknya sendiri. */
    fun useEdge() { edge = true; runOnUiThread { placeWeb() } }
    fun insetTopDp(): Double = insetTop / resources.displayMetrics.density.toDouble()
    /** Sama untuk tombol navigasi HP (APK v2.4+). */
    fun useEdgeBottom() { edgeBottom = true; runOnUiThread { placeRoot(); navBarStyle() } }
    fun insetBottomDp(): Double = insetBottom / resources.displayMetrics.density.toDouble()
    /** edgeBottom: area tombol navigasi ikut digambar web. Saat keyboard tampil, area itu tersembunyi di balik keyboard sehingga isi halaman tetap tepat di atasnya. */
    private fun placeRoot() {
        val bottom = if (edgeBottom) maxOf(0, insetIme - insetBottom) else maxOf(insetBottom, insetIme)
        rootView.setPadding(insetLeft, 0, insetRight, bottom)
    }
    private fun placeWeb() {
        val lp = web.layoutParams as FrameLayout.LayoutParams
        val m = if (edge) 0 else insetTop
        if (lp.topMargin != m) { lp.topMargin = m; web.requestLayout() }
    }

    /** Aplikasi terlihat: hentikan pengirim latar belakang, JS mengambil hasilnya lalu melanjutkan sendiri. */
    override fun onStart() {
        super.onStart()
        OutboxWorker.cancel(this)
        if (::bridge.isInitialized) bridge.emit("fg", "")
    }

    /** Aplikasi ke latar belakang: antrean yang tersisa dikirim oleh WorkManager begitu ada sinyal. */
    override fun onStop() {
        super.onStop()
        if (::bridge.isInitialized) bridge.emit("bg", "")
        if (::lock.isInitialized) lock.onStop()
        OutboxWorker.schedule(this)
    }

    override fun onPause() { super.onPause(); resumed = false; otaHandler.removeCallbacks(otaTick) }

    override fun onDestroy() { super.onDestroy(); instance = null }

    companion object {
        /** Interval cek tampilan baru saat aplikasi dipakai (30 menit). */
        const val OTA_EVERY = 30 * 60 * 1000L
        var instance: WeakReference<MainActivity>? = null
        fun current(): MainActivity? = instance?.get()
    }
}
