# PSCorp — E-commerce Layanan Internal (Rp 0)

Unit Usaha "berbelanja" layanan milik Unit Kerja atas nama klien eksternal, lalu memantau prosesnya. Unit Support menangani antar dokumen serta driver dan kendaraan. Semuanya dikelola Superadmin. Spesifikasi lengkapnya ada di dokumen **Blueprint PSCorp**.

| Bagian | Teknologi | Biaya |
|---|---|---|
| UI | HTML/CSS/JS lokal di APK & EXE + PWA di GitHub Pages (juga sumber pembaruan OTA) | Gratis |
| Backend | Google Apps Script sebagai API JSON + Google Sheets + Google Drive | Gratis |
| Data per unit | Spreadsheet & folder Drive milik tiap Unit Kerja / Unit Support (ID diisi Superadmin) | Gratis |
| Android | WebView + jembatan native, push Firebase Cloud Messaging | Gratis (Spark) |
| Windows | WebView2 (.NET 8) + tray + notifikasi Windows | Gratis |
| Build | GitHub Actions → APK, EXE portable, Setup.exe, GitHub Pages | Gratis (repo publik) |

## Struktur repo
```
gas/        backend Apps Script (API JSON)   → salin ke project Apps Script
www/        UI (satu kode untuk APK, EXE, dan PWA)
android/    proyek Android (Kotlin)
windows/    proyek Windows (C# WebView2) + installer.iss
tools/      build-www.sh (paket UI), sync-logic.sh
.github/workflows/  pages.yml · android.yml · windows.yml · gas-deploy.yml (opsional)
```

## Kenapa terasa cepat & hemat kuota GAS
- **UI lokal:** halaman tidak diunduh dari GAS, jadi terbuka instan.
- **Persistent cache + sinkron delta:** data terakhir tersimpan di perangkat. Satu panggilan `sync` hanya mengambil yang berubah.
- **Cek perubahan ringan** (`?api=v`): dijawab dari cache GAS tanpa membuka Spreadsheet, kira-kira 0,2 detik.
- **Optimistic UI + antrean offline:** checkout, ubah status, dan tugas langsung tampil di layar, lalu dikirim di belakang layar dengan coba ulang otomatis. Setiap perintah idempoten, jadi aman bila terkirim dua kali.
- **Unggahan di APK/EXE langsung ke Google Drive** per potongan 4 MB, sehingga file tidak melewati GAS. Di browser, unggahan lewat GAS.
- **Login permanen:** sesi diperpanjang selama aplikasi dipakai. Token disimpan terenkripsi (Android Keystore / Windows DPAPI). Superadmin tetap bisa mencabutnya.

---

## 1. Backend GAS
1. <https://script.google.com> → **New project**. Buat file sesuai isi `gas/` (tipe *Script* untuk `.gs`).
2. **Project Settings** → centang *Show appsscript.json* → timpa isinya dengan `gas/appsscript.json`.
3. Pilih fungsi `setup` → **Run** → izinkan. Password awal **superadmin** muncul di *Execution log*. Setup hanya membuat database pusat, folder sementara keranjang, dan akun superadmin, tanpa data contoh.
4. Jalankan `installTriggers` sekali. Pemicu harian ini mengubah siklus yang lewat jatuh tempo menjadi **Tidak Aktif** dan membersihkan sesi lama.
5. **Deploy → New deployment → Web app**: *Execute as: Me*, *Who has access: Anyone*. Salin URL `/exec`.
   Saat kode berubah: **Manage deployments → Edit → New version**, supaya URL tetap sama.

## 2. Menyiapkan unit (oleh Superadmin di aplikasi)
Untuk **setiap Unit Kerja dan Unit Support**:
1. Buat sebuah **Spreadsheet kosong** dan sebuah **folder Google Drive** khusus unit itu.
2. Bagikan keduanya sebagai **Editor** ke akun Google pemilik skrip (akun yang menjalankan `setup`).
3. Di aplikasi, buka **Organisasi → Perusahaan & unit → + Perusahaan**, lalu tempel URL/ID Spreadsheet dan folder. Aplikasi mengecek akses lalu membuat tab yang dibutuhkan secara otomatis.

Setelah itu tambahkan akun, kategori (**Pengaturan → Kategori**), dan layanan (**Layanan → + Layanan baru**). Direktur Unit Kerja bisa mengelola layanan unitnya sendiri.

## 3. Firebase (push Android)
1. <https://console.firebase.google.com> → project baru (Spark) → **Add app → Android**, package `id.pscorp.app` → unduh `google-services.json`.
2. **Project settings → Service accounts → Generate new private key**.
3. Di Apps Script, buka **Project Settings → Script Properties** → `FCM_SERVICE_ACCOUNT` = seluruh isi JSON tadi.

## 4. GitHub (build APK, EXE, PWA)
1. Buat repo **publik** (menit Actions & Pages gratis), lalu push folder ini.
2. **Settings → Pages → Source: GitHub Actions**.
3. **Settings → Secrets and variables → Actions**:

| Nama | Jenis | Isi |
|---|---|---|
| `GAS_URL` | Secret | URL `/exec` (wajib) |
| `GOOGLE_SERVICES_JSON` | Secret | isi `google-services.json` (wajib untuk APK) |
| `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` | Secret | keystore rilis (disarankan; update APK wajib keystore yang sama) |
| `PAGES_URL` | Variable | opsional; bawaan `https://<user>.github.io/<repo>/` |
| `CLASPRC_JSON`, `SCRIPT_ID`, `DEPLOYMENT_ID` | Secret | opsional, untuk deploy GAS otomatis |

   Membuat keystore: `keytool -genkeypair -v -keystore release.jks -alias pscorp -keyalg RSA -keysize 2048 -validity 10000`, lalu `base64 -w0 release.jks`.
4. **Actions → Run workflow**: *Terbitkan UI*, *Build APK Android*, *Build EXE Windows*. Untuk rilis resmi, buat tag `git tag v1.0.0 && git push --tags`; file APK, EXE, dan Setup.exe akan muncul di **Releases**.

**Pembaruan UI tanpa rilis ulang:** ubah `www/` lalu push. Workflow Pages menerbitkan versi baru, dan APK/EXE mengunduhnya di belakang layar untuk dipakai pada pembukaan berikutnya. Rilis APK/EXE baru hanya perlu untuk perubahan native.

## Catatan
- **EXE** butuh WebView2 Runtime (sudah ada di Windows 10/11). Menutup jendela tidak menghentikan aplikasi; ia tetap berjalan di tray.
- **Kapasitas:** cocok untuk sekitar 60 pengguna dengan kira-kira 25 aktif bersamaan. Batas GAS adalah sekitar 30 eksekusi bersamaan.
- **Lupa password superadmin:** jalankan `resetSuperadminPassword` di editor Apps Script.
- **Surat Formulir Checklist:** formatnya masih bawaan dan akan disesuaikan setelah contoh template dikirim.
- **Uji lokal UI:** isi `www/js/config.js` dengan URL `/exec`, lalu buka `www/` dengan server statis (mis. `npx serve www`).
