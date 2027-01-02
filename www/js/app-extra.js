/* PSCorp — tombol kembali (APK), pemberitahuan versi baru APK/EXE, dan tarik-untuk-menyegarkan. */
'use strict';
/* Garis gulir tipis hanya tampil saat elemen .sbar sedang digulir */
document.addEventListener('scroll', function (e) {
  var t = e.target;
  if (!t || !t.classList || !(t.classList.contains('sbar') || t.classList.contains('chips'))) return;
  t.classList.add('scrolling');
  clearTimeout(t._sbt); t._sbt = setTimeout(function () { t.classList.remove('scrolling'); }, 900);
}, true);
/* Tinggi layar awal (--vh0): tidak ikut mengecil saat keyboard HP muncul,
   sehingga halaman login tidak bergeser/tertimpa. Diperbarui hanya saat lebar berubah (putar layar). */
(function () {
  var w = 0, h = 0;
  function set() { if (window.innerWidth === w && window.innerHeight <= h) return; w = window.innerWidth; h = window.innerHeight; document.documentElement.style.setProperty('--vh0', (window.innerHeight / 100) + 'px'); }
  set(); window.addEventListener('resize', set);

  /* Keyboard HP: kotak yang sedang diisi selalu dinaikkan ke atas keyboard (dan ke atas menu bawah). Di halaman masuk, tombol Masuk ikut terlihat bila muat. */
  var SKIP = /^(checkbox|radio|button|submit|file|range|color|hidden)$/;
  function reveal() {
    var a = document.activeElement, vv = window.visualViewport, H = vv ? vv.offsetTop + vv.height : innerHeight;
    if (!a || !(a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !SKIP.test(a.type)))) return;
    if (H > h - 120) return;                                                   // keyboard tidak tampil
    var css = getComputedStyle(document.documentElement), nav = document.getElementById('bottomnav');
    var top = (parseFloat(css.getPropertyValue('--sat')) || 0) + 10, lim = H - (Edge.bottom ? parseFloat(css.getPropertyValue('--sab')) || 0 : 0);   // APK v2.4+: strip bawah ada di balik keyboard
    if (nav && nav.offsetHeight && !a.closest('.mback,.msheet-back,.pk-back,.pk-box')) lim = Math.min(lim, nav.getBoundingClientRect().top);
    var r = a.getBoundingClientRect(), lb = a.closest('#lf') && document.getElementById('lb'), over = r.bottom + 12 - lim;
    if (lb) over = Math.max(over, lb.getBoundingClientRect().bottom + 12 - lim);
    over = Math.min(over, r.top - top - (lb ? 24 : 0));                        // kotaknya sendiri tidak sampai tergulir ke atas layar
    if (over <= 1) return;
    for (var p = a.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) { p.scrollTop += over; return; }
    }
    window.scrollBy(0, over);
  }
  var t1, t2;
  function later() { clearTimeout(t1); clearTimeout(t2); t1 = setTimeout(reveal, 60); t2 = setTimeout(reveal, 350); }
  document.addEventListener('focusin', later);
  (window.visualViewport || window).addEventListener('resize', later);
})();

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
    // update-90: dipasang dari Google Play → pembaruan hanya lewat Play Store, tidak pernah menawarkan APK
    if (Native.kind === 'android') return Updater.info().then(function (i) {
      if (!i || i.store !== 'play') return Updater.checkRelease(manual);
      if (manual) Native.call('openExternal', { url: 'https://play.google.com/store/apps/details?id=id.pscorp.app' }).catch(function () { toast('Buka Google Play untuk memperbarui PSCorp'); });
    });
    return Updater.checkRelease(manual);
  },
  checkRelease: function (manual) {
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
        notes ? el('div', { class: 'note mt', style: 'white-space:pre-line;max-height:180px;overflow:auto;font-size:var(--t-sub)' }, notes) : null,
        el('p', { class: 'xs muted mt' }, a.name + ' · ' + fmtSize(a.size))),
        actions: [{ label: 'Nanti', onClick: function (c) { LS.set('upd_skip', tag); c(); } },
          { label: 'Unduh sekarang', cls: 'primary', onClick: function (c) { c(); Native.call('openExternal', { url: a.browser_download_url }); toast(Native.kind === 'android' ? 'Unduhan dimulai. Setelah selesai, ketuk file untuk memasang.' : 'Unduhan dimulai. Jalankan file setup setelah selesai.', 'ok'); } }] });
    }).catch(function (e) { if (manual) toast(e.message || 'Gagal memeriksa pembaruan', 'err'); });
  }
};

/* ================= Tarik ke bawah untuk menyegarkan (layar sentuh) =================
 * Halaman ikut turun seperti karet (makin jauh makin berat), tiga titik maroon muncul di celah atas;
 * getar halus saat tarikan cukup; setelah dilepas titik melompat bergantian sampai data selesai, lalu memantul kembali. */
var PTR = (function () {
  var MAX = 130, READY = 72, HOLD = 58;
  var startY = 0, startX = 0, pull = 0, active = false, busyP = false, buzzed = false;
  var box = el('div', { class: 'ptr2', 'aria-hidden': 'true' }, el('i'), el('i'), el('i'));
  document.body.append(box);
  var view = function () { return $('#views'); };
  var blocked = function (t) { return !S.token || document.body.classList.contains('auth') || $('#modalRoot .mback') || $('.pk-back') || $('#lockScreen') || (t && t.closest && t.closest('.ubanners,.scroll-x,.pk-list,textarea,.chips,.tbl')); };
  var haptic = function () {
    if (Native.kind === 'android') Native.call('haptic').catch(function () {});
    else if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* */ } }
  };
  function paint(y, anim) {
    var v = view(); if (!v) return;
    var tr = anim ? 'transform .45s cubic-bezier(.2,1.35,.4,1)' : 'none';
    v.style.transition = tr; v.style.transform = y ? 'translateY(' + y + 'px)' : '';
    box.style.transition = anim ? 'height .45s cubic-bezier(.2,1.35,.4,1), opacity .3s' : 'none';
    box.style.height = y + 'px';
    box.style.opacity = y ? Math.min(1, y / 40) : 0;
    var prog = Math.min(1, y / READY);
    box.querySelectorAll('i').forEach(function (d, k) {
      var s = busyP ? 1 : Math.max(0, Math.min(1, (prog - k * 0.22) / 0.34));
      d.style.transform = 'scale(' + (0.2 + 0.8 * s) + ')';
      d.style.opacity = busyP ? 1 : 0.25 + 0.75 * s;
    });
    box.classList.toggle('ready', y >= READY && !busyP);
  }
  document.addEventListener('touchstart', function (e) {
    if (busyP || e.touches.length !== 1 || window.scrollY > 0 || blocked(e.target)) { active = false; return; }
    startY = e.touches[0].clientY; startX = e.touches[0].clientX; pull = 0; active = true; buzzed = false;
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!active) return;
    var dy = e.touches[0].clientY - startY, dx = Math.abs(e.touches[0].clientX - startX);
    if (dy <= 0 || dx > dy || window.scrollY > 0) { if (pull) { pull = 0; paint(0, false); } return; }
    e.preventDefault();
    pull = MAX * (1 - Math.exp(-dy / (MAX * 1.7)));          // tahanan karet
    if (pull >= READY && !buzzed) { buzzed = true; haptic(); }
    if (pull < READY) buzzed = false;
    paint(pull, false);
  }, { passive: false });
  document.addEventListener('touchend', function () {
    if (!active) return;
    active = false;
    if (pull < READY) { pull = 0; return paint(0, true); }
    refresh();
  });
  /** Segarkan data halaman aktif (dipakai tarik-refresh, F5/Ctrl+R, dan klik logo di Beranda). */
  function refresh() {
    if (busyP || blocked()) return;
    busyP = true; box.classList.add('loading');
    if (!window.scrollY) paint(HOLD, true); else window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(function () { if (busyP) paint(HOLD, true); }, window.scrollY ? 350 : 0);
    var t0 = Date.now();
    UiUpdate.again();   // update-100
    Sync.run().catch(function () {}).then(function () {
      Outbox.flush(true);
      if (Router.cur) Router.paint(Router.cur);
    }).finally(function () {
      setTimeout(function () { busyP = false; box.classList.remove('loading'); pull = 0; paint(0, true); }, Math.max(0, 700 - (Date.now() - t0)));
    });
  }
  document.addEventListener('touchcancel', function () { if (active) { active = false; pull = 0; paint(0, true); } });
  // Laptop/PC: F5 atau Ctrl+R = segarkan data (bukan memuat ulang aplikasi)
  document.addEventListener('keydown', function (e) {
    if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R'))) { e.preventDefault(); refresh(); }
  });
  // Klik logo header: di halaman lain → ke Beranda; sudah di Beranda → segarkan
  var brand = $('#brand');
  if (brand) brand.addEventListener('click', function (e) {
    var cur = location.hash.replace(/^#\/?/, '');
    if (!cur || cur === App.home()) { e.preventDefault(); refresh(); }
  });
  return { paint: paint, refresh: refresh };
})();

/* cek pembaruan beberapa detik setelah aplikasi siap */
setTimeout(function () { if (S.token) Updater.check(false); }, 8000);

/* ================= update-66: Pencarian terakhir =================
 * Saat kotak cari halaman (Tracking, Monitoring, Beranda, dan lainnya) diketuk dalam keadaan kosong,
 * tampil 5 pencarian terakhir. Disimpan di perangkat per akun dan per halaman; tanpa server.
 * Ketuk untuk mencari lagi, × untuk menghapus satu, "Hapus semua" untuk mengosongkan. */
var Recent = (function () {
  var MAX = 5, SEL = '.tk-search input[type=search], .search input[type=search]';
  var panel = null, cur = null, idle = 0;
  function scope() { return String((Router.cur && Router.cur.key) || '').split('/')[0] || 'home'; }
  function key() { return 'recent_' + ((DB.me && DB.me.id) || ''); }
  function all() { return LS.get(key(), {}) || {}; }
  function list(sc) { return (all()[sc || (cur && cur._rcSc) || scope()] || []).slice(0, MAX); }
  function put(sc, arr) { var a = all(); if (arr.length) a[sc] = arr.slice(0, MAX); else delete a[sc]; LS.set(key(), a); }
  function save(term, sc) {
    term = String(term || '').replace(/\s+/g, ' ').trim(); if (term.length < 2) return;
    sc = sc || scope(); var low = term.toLowerCase();
    var arr = list(sc).filter(function (x) { var l = x.toLowerCase(); return l !== low && !(low.indexOf(l) === 0 || l.indexOf(low) === 0); });
    arr.unshift(term); put(sc, arr);
  }
  /** Halaman pemilik kotak cari, dicatat saat kotak itu mulai dipakai (bukan halaman saat kotak kehilangan fokus). */
  function scOf(t) { return t._rcSc || (t._rcSc = scope()); }
  function hide() { if (panel) { panel.remove(); panel = null; } }
  function show(inp) {
    hide(); var items = list(scOf(inp)); if (!items.length || inp.value) return;
    var box = inp.closest('.tk-search, .search') || inp, r = box.getBoundingClientRect();
    panel = el('div', { class: 'rc-panel', role: 'listbox', 'aria-label': 'Pencarian terakhir' },
      el('div', { class: 'rc-h' }, el('span', null, 'Pencarian terakhir'), el('button', { type: 'button', class: 'rc-clear', 'data-all': '1' }, 'Hapus semua')),
      items.map(function (t, i) {
        return el('div', { class: 'rc-it', role: 'option' },
          el('button', { type: 'button', class: 'rc-go', 'data-i': String(i), html: ic('history', 'sm') + '<span>' + esc(t) + '</span>' }),
          el('button', { type: 'button', class: 'rc-x', 'data-x': String(i), 'aria-label': 'Hapus ' + t, html: ic('x', 'sm') }));
      }));
    panel.style.left = Math.round(r.left) + 'px'; panel.style.top = Math.round(r.bottom + 6) + 'px'; panel.style.width = Math.round(r.width) + 'px';
    // ketukan di panel tidak membuat kotak cari kehilangan fokus
    panel.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    panel.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b || !cur) return;
      var sc = scOf(cur), arr = list(sc);
      if (b.dataset.all) { put(sc, []); hide(); return; }
      if (b.dataset.x != null) { arr.splice(Number(b.dataset.x), 1); put(sc, arr); show(cur); return; }
      var t = arr[Number(b.dataset.i)]; if (t == null) return;
      var inp = cur; hide(); save(t, sc);
      inp.value = t; inp.dispatchEvent(new Event('input', { bubbles: true }));
    });
    document.body.append(panel);
  }
  document.addEventListener('focusin', function (e) { var t = e.target; if (!t.matches || !t.matches(SEL)) return; scOf(t); cur = t; show(t); });
  document.addEventListener('input', function (e) {
    var t = e.target; if (!t.matches || !t.matches(SEL)) return;
    cur = t; if (t.value) hide(); else show(t);
    var sc = scOf(t); clearTimeout(idle); idle = setTimeout(function () { save(t.value, sc); }, 2000);
  });
  document.addEventListener('keydown', function (e) {
    var t = e.target; if (!t.matches || !t.matches(SEL)) return;
    if (e.key === 'Enter') save(t.value, scOf(t)); else if (e.key === 'Escape') hide();
  });
  document.addEventListener('focusout', function (e) {
    var t = e.target; if (!t.matches || !t.matches(SEL)) return;
    save(t.value, scOf(t)); setTimeout(function () { if (document.activeElement !== cur) hide(); }, 120);
  });
  window.addEventListener('scroll', hide, { passive: true });
  window.addEventListener('resize', hide);
  window.addEventListener('hashchange', hide);
  return { list: list, save: save, hide: hide };
})();
