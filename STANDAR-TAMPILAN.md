# Standar Tampilan PSCorp

Berlaku untuk semua halaman, modul, menu, dan peran, termasuk yang ditambahkan nanti.
Nilainya ditentukan di satu tempat: bagian atas `www/css/app.css`. Halaman tidak boleh menulis ukuran sendiri.
`tools/cek-standar.py` memeriksa setiap unggahan. Bila ada yang di luar standar, workflow menjadi merah dan versi itu tidak sampai ke pengguna.

## Huruf: Plus Jakarta Sans

| Dipakai untuk | HP | Laptop | Tebal | Variabel |
|---|---|---|---|---|
| Angka utama Dashboard | 22,4 | 28 | 800 | `--t-big` |
| Judul halaman, judul detail | 17,6 | 22 | 800 | `--t-title` |
| Judul dialog, angka di kotak status | 13,6 | 17 | 700–800 | `--t-num` |
| Tab, judul bagian, judul kartu | 11,2 | 14 | 800 | `--t-head` |
| Nama di baris daftar | 11,2 | 14 | 700 | `--t-head` |
| Teks biasa, isian | 10,4 | 13 | 400 | `--t-text` |
| Tombol | 10,4 | 13 | 700 | `--t-text` |
| Label isian, tombol kecil | 9,6 | 12 | 700 | `--t-sub` |
| Keterangan di bawah nama | 9,6 | 12 | 400 | `--t-sub` |
| Waktu dan info tambahan | 8,8 | 11 | 400 | `--t-small` |
| Label status, teks kotak status | 8,4 | 10,5 | 700 | `--t-tag` |
| Kode unit, isi sel kalender | 7,2 | 9 | 700–800 | `--t-mini` |

Satuan px. Ukuran HP = laptop × 0,8 (`--fs`).
Pengecualian: judul di atas gambar kartu layanan dan slogan halaman masuk (mengikuti lebar layar), angka di dalam grafik, serta game Boni.

## Jarak

| Bagian | HP | Laptop | Variabel |
|---|---|---|---|
| Tepi layar ke kartu | 8 | 26 | – |
| Antar kartu | 6 | 8 | `--gap` |
| Isi kartu ke tepi kartu | 14 | 14 | `--pad` |
| Judul bagian ke daftar | 12 | 12 | – |
| Kartu terakhir ke tombol utama | 12 | 12 | – |

**Pengecualian yang disengaja: katalog di Beranda dan menu Layanan.** Di HP, kontainernya hampir menyentuh tepi layar (2 px di kiri dan kanan) supaya gambar layanan tampil besar dan kartunya sejajar dengan kontainer lain (8 px). Jangan disamakan dengan kartu biasa.

## Bentuk

| Bagian | Tinggi | Sudut |
|---|---|---|
| Kartu | – | 18 |
| Kepala halaman, dialog | – | 22 |
| Tombol, isian, pilihan, kolom cari | 44 | 14 |
| Tombol kecil, isian kecil di dalam kartu | 36 | 12 |
| Tombol ikon | 40 (36 bila sebaris dengan tombol kecil) | 12 |
| Label status, chip | – | bulat penuh |

## Komponen yang dipakai ulang

| Kebutuhan | Kelas / fungsi |
|---|---|
| Tab yang bisa digeser | `tk-tabs` + `HPager` |
| Kotak status yang menyaring | `tk-tiles` / `tk-tile` |
| Kotak angka laporan | `kf-tiles` / `kf-tile` |
| Judul bagian | `tk-sec` |
| Daftar kartu | `tk-list` > `tk-card` (`tk-t`, `tk-s`, `tk-meta`) |
| Kepala dan isi detail | `dtFrame`, `dtCard`, `dtKv` |
| Label status | `stChip` |
| Dialog dan formulir | `modal`, `formDlg`, `confirmDlg` |
| Pilihan periode | `dashPeriodSheet` |
| Keadaan kosong | `emptyHtml` |

## Aturan isi

1. Teks panduan seminimal mungkin, dan halaman HP tidak memakai judul modul.
2. Tiap kelompok informasi berada di kartu terpisah.
3. Warna hanya dari variabel, supaya mode gelap dan tema ikut menyesuaikan.
4. Warna status tetap: kuning menunggu, biru berjalan, hijau selesai, merah gagal atau terlambat, abu-abu tidak aktif.
5. Animasi 0,2–0,3 detik, hanya setelah ditekan pengguna.

## Menambah modul baru

1. Susun halaman dari komponen di atas.
2. Bila perlu kelas baru, pakai variabel standar, bukan angka.
3. Jalankan `python3 tools/cek-standar.py`.
4. Bandingkan dengan Tracking dan Detail pengajuan di HP, laptop, dan mode gelap.

Mengubah standar: ubah nilainya di `app.css`, `tools/cek-standar.py`, dan dokumen ini sekaligus. Semua halaman langsung ikut.
