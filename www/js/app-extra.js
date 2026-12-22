/* PSCorp — tombol kembali (APK), pemberitahuan versi baru APK/EXE, dan tarik-untuk-menyegarkan. */
'use strict';

/* ================= Tombol kembali bawaan HP (dipanggil dari native Android) =================
 * Urutan: tutup dropdown → tutup dialog → mundur halaman → di halaman awal tampilkan konfirmasi keluar.
 * Mengembalikan 'handled' (sudah ditangani di aplikasi) atau 'none' (biarkan native yang menangani). */
var Back = {
  exitOpen: false,
  handle: function () {
    try {
      var pk = $('.pk-back');
      if (pk) { Pick.close(); return 'handled'; }
      var mb = $$('#modalRoot .mback');
      if (mb.length) {
        var top = mb[mb.length - 1];
        top.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        if (document.body.contains(top)) top.remove();
        return 'handled';
      }
      var path = Router.path() || '';
      var home = App.home();
      if (!path || path === home || path === 'login' || $('#lockScreen')) { Back.askExit(); return 'handled'; }
      var before = location.hash;
      history.back();
      setTimeout(function () { if (location.hash === before) Router.go(home); }, 300);
      return 'handled';
    } catch (e) { return 'none'; }
  },
  askExit: function () {
    if (Back.exitOpen) return;
    Back.exitOpen = true;
    var n = Outbox.pending();
    confirmDlg(n ? 'Masih ada ' + n + ' perintah/unggahan di antrean. Tenang, semuanya tetap dikirim otomatis saat ada sinyal walaupun aplikasi ditutup.' : 'Anda yakin ingin keluar dari aplikasi?', 'Keluar', { title: 'Keluar dari PSCorp?', danger: false })
      .then(function (ok) {
        Back.exitOpen = false;
        if (!ok) return;
        if (Native.available) Native.call('exit').catch(function () {});
      });
  }
};
window.__psBack = function () { return Back.handle(); };

/* ================= Pemberitahuan versi baru (APK / EXE) =================
 * Mengecek rilis terbaru di GitHub Releases (repo publik) maksimal 2x sehari. */
var Updater = {
  native: null,
  parse: function (v) { return String(v || '').replace(/^v/i, '').split(/[+\-\s]/)[0].split('.').map(function (x) { return parseInt(x, 10) || 0; }); },
  newer: function (a, b) {   // a lebih baru dari b?
    var x = Updater.parse(a), y = Updater.parse(b);
    for (var i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  },
  info: function () {
    if (!Native.available) return Promise.resolve(null);
    if (Updater.native) return Promise.resolve(Updater.native);
    return Native.call('info').then(function (i) { Updater.native = i; return i; }).catch(function () { return null; });
  },
  latest: function () {
    if (!CFG.REPO) return Promise.reject(new Error('Repo rilis belum diatur'));
    return fetch('https://api.github.com/repos/' + CFG.REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error('Belum ada rilis'); return r.json(); });
  },
  asset: function (rel) {
    var list = (rel.assets || []);
    if (Native.kind === 'android') return list.find(function (a) { return /\.apk$/i.test(a.name); });
    return list.find(function (a) { return /setup.*\.exe$/i.test(a.name); }) || list.find(function (a) { return /\.exe$/i.test(a.name); });
  },
  /** manual: dari halaman Akun (selalu memberi jawaban). */
  check: function (manual) {
    if (!Native.available) { if (manual) toast('Pembaruan otomatis hanya untuk aplikasi Android / Windows. Versi web selalu yang terbaru.'); return Promise.resolve(); }
    var last = Number(LS.get('upd_at', 0));
    if (!manual && Date.now() - last < 12 * 3600 * 1000) return Promise.resolve();
    LS.set('upd_at', Date.now());
    return Promise.all([Updater.info(), Updater.latest()]).then(function (r) {
      var cur = r[0] && r[0].version, rel = r[1], tag = String(rel.tag_name || '').replace(/^v/i, ''), a = Updater.asset(rel);
      if (!cur || !a || !Updater.newer(tag, cur)) { if (manual) toast('Aplikasi sudah versi terbaru (' + (cur || '-') + ')', 'ok'); return; }
      if (!manual && LS.get('upd_skip', '') === tag) return;
      var notes = String(rel.body || '').replace(/\r/g, '').trim().slice(0, 600);
      modal({ mini: true, title: 'Versi baru tersedia', body: el('div', null,
        el('p', { class: 'cmsg' }, 'PSCorp versi ' + tag + ' sudah tersedia (versi Anda ' + cur + '). Unduh lalu pasang untuk mendapatkan fitur & perbaikan terbaru. Data dan login Anda tetap aman.'),
        notes ? el('div', { class: 'note mt', style: 'white-space:pre-line;max-height:180px;overflow:auto;font-size:13px' }, notes) : null,
        el('p', { class: 'xs muted mt' }, a.name + ' · ' + fmtSize(a.size))),
        actions: [{ label: 'Nanti', onClick: function (c) { LS.set('upd_skip', tag); c(); } },
          { label: 'Unduh sekarang', cls: 'primary', onClick: function (c) { c(); Native.call('openExternal', { url: a.browser_download_url }); toast(Native.kind === 'android' ? 'Unduhan dimulai. Setelah selesai, ketuk file untuk memasang.' : 'Unduhan dimulai. Jalankan file setup setelah selesai.', 'ok'); } }] });
    }).catch(function (e) { if (manual) toast(e.message || 'Gagal memeriksa pembaruan', 'err'); });
  }
};

/* ================= Tarik ke bawah untuk menyegarkan (layar sentuh) ================= */
(function () {
  var startY = 0, startX = 0, pull = 0, active = false, busyP = false;
  var ind = el('div', { class: 'ptr', 'aria-hidden': 'true', html: ic('refresh') });
  document.body.append(ind);
  var blocked = function (t) { return !S.token || document.body.classList.contains('auth') || $('#modalRoot .mback') || $('.pk-back') || $('#lockScreen') || (t && t.closest && t.closest('.ubanners,.scroll-x,.pk-list,textarea,.chips')); };
  document.addEventListener('touchstart', function (e) {
    if (busyP || e.touches.length !== 1 || window.scrollY > 0 || blocked(e.target)) { active = false; return; }
    startY = e.touches[0].clientY; startX = e.touches[0].clientX; pull = 0; active = true;
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!active) return;
    var dy = e.touches[0].clientY - startY, dx = Math.abs(e.touches[0].clientX - startX);
    if (dy <= 0 || dx > dy || window.scrollY > 0) { if (pull) reset(); active = dy > 0 && dx <= dy && window.scrollY <= 0; return; }
    e.preventDefault();
    pull = Math.min(110, dy * 0.5);
    ind.style.transform = 'translate(-50%,' + pull + 'px) rotate(' + (pull * 3) + 'deg)';
    ind.style.opacity = Math.min(1, pull / 60);
    ind.classList.toggle('ready', pull >= 64);
  }, { passive: false });
  document.addEventListener('touchend', function () {
    if (!active) return;
    active = false;
    if (pull < 64) return reset();
    busyP = true; ind.classList.add('spin');
    ind.style.transform = 'translate(-50%,64px)';
    Sync.run().catch(function () {}).then(function () {
      Outbox.flush(true);
      if (Router.cur) Router.paint(Router.cur);
    }).finally(function () { setTimeout(function () { busyP = false; ind.classList.remove('spin'); reset(); }, 300); });
  });
  function reset() { pull = 0; ind.style.transform = 'translate(-50%,0)'; ind.style.opacity = 0; ind.classList.remove('ready'); }
})();

/* cek pembaruan beberapa detik setelah aplikasi siap */
setTimeout(function () { if (S.token) Updater.check(false); }, 8000);
