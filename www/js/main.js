/* PSCorp — navigasi per peran, rute, boot. */
'use strict';
var NAVS = {
  // 4 menu pertama = menu utama (HP & laptop); sisanya masuk "Lainnya".
  marketing: [['home', 'Beranda', 'home'], ['track', 'Tracking', 'clipboard'], ['dash', 'Dashboard', 'grid'], ['mon', 'Monitoring', 'activity'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']],
  admin_uu: [['home', 'Beranda', 'home'], ['track', 'Tracking', 'clipboard'], ['dash', 'Dashboard', 'grid'], ['mon', 'Monitoring', 'activity'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan', 'wallet'], ['scan', 'Pindai QR', 'qr']],
  dir_uu: [['dash', 'Dashboard', 'grid'], ['track', 'Tracking', 'clipboard'], ['mon', 'Monitoring', 'activity'], ['home', 'Beranda', 'home'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan', 'wallet'], ['scan', 'Pindai QR', 'qr']],
  dir_uk: [['track', 'Tracking', 'clipboard'], ['dash', 'Dashboard', 'grid'], ['mon', 'Monitoring', 'activity'], ['info', 'Informasi', 'megaphone'], ['tasks', 'MyTask', 'task'], ['layanan', 'Layanan', 'store'], ['dk', 'Dokumen Keluar', 'send'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan', 'wallet'], ['scan', 'Pindai QR', 'qr']],
  admin_us: [['ops', 'Operasional', 'truck'], ['res', 'Sumber Daya', 'users'], ['dash', 'Dashboard', 'grid'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan', 'wallet'], ['scan', 'Pindai QR', 'qr']],
  team_us: [['today', 'Tugas Saya', 'list'], ['hist', 'Riwayat', 'history'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']],
  superadmin: [['dash', 'Dashboard', 'grid'], ['track', 'Tracking', 'clipboard'], ['org', 'Organisasi', 'building'], ['info', 'Informasi', 'megaphone'], ['tasks', 'MyTask', 'task'], ['builder', 'Layanan', 'store'], ['archive', 'Arsip', 'archive'], ['settings', 'Pengaturan', 'settings'], ['inv', 'Inventaris', 'box'], ['scan', 'Pindai QR', 'qr']]
};
var NAV_MAIN = 4;
NAVS.admin_uk = NAVS.dir_uk;
NAVS.marketing_uk = NAVS.marketing;   // Marketing Unit Kerja: sama seperti Marketing (mengajukan layanan Unit Kerja lain)

var PageLayanan = { keep: true, render: function (v) { return PageHome.render(v, ['support']); } };
var ALL = null;
var R = {
  req: ['marketing', 'admin_uu', 'marketing_uk'], uu: ['marketing', 'admin_uu', 'dir_uu', 'marketing_uk'], track: ['marketing', 'admin_uu', 'dir_uu', 'dir_uk', 'admin_uk', 'superadmin', 'marketing_uk'],
  uk: ['dir_uk', 'admin_uk'], us: ['admin_us', 'superadmin'], team: ['team_us'], builder: ['superadmin', 'dir_uk'], sup: ['superadmin']
};
function guard(page, roles) { page.roles = roles; return page; }
Router.add(/^login$/, PageLogin);
Router.add(/^home$/, guard(PageHome, R.uu));
Router.add(/^layanan$/, guard(PageLayanan, R.uk));
Router.add(/^svc\/([^/]+)(?:\/(edit|cycle|dk)\/([^/]+))?$/, PageService);
Router.add(/^cart$/, guard(PageCart, R.req));
Router.add(/^checkout$/, guard(PageCheckout, R.req));
Router.add(/^track(?:\/(support))?$/, guard(PageTrack, R.track));
Router.add(/^req\/(.+)$/, PageRequest);
Router.add(/^so\/(.+)$/, PageOrder);
Router.add(/^chat\/(req|so)\/(.+)$/, PageChatGo);
Router.add(/^share$/, PageShare);
Router.add(/^trip\/(.+)$/, guard(PageTrip, ['admin_us', 'team_us', 'superadmin']));
Router.add(/^mon$/, guard(PageMonitoring, R.track));
Router.add(/^cyc\/(.+)$/, guard(PageCycle, R.track));
Router.add(/^dash$/, guard(PageDash, R.track.concat(['admin_us'])));
Router.add(/^tasks$/, PageTasks);
Router.add(/^info$/, PageInfo);
Router.add(/^leave$/, PageLeave);
Router.add(/^inv$/, PageInv);
Router.add(/^asset\/(.+)$/, PageAsset);
Router.add(/^scan$/, PageScan);
Router.add(/^info\/new(?:\/(.+))?$/, PageInfoNew);
Router.add(/^holidays$/, PageHolidays);
Router.add(/^events$/, PageEvents);
Router.add(/^events\/new$/, PageEventForm);
Router.add(/^events\/edit\/(.+)$/, PageEventForm);
Router.add(/^event\/(.+)$/, PageEvent);
Router.add(/^hadir\/(.+)$/, PageHadir);
Router.add(/^notif$/, PageNotif);
Router.add(/^account$/, PageAccount);
Router.add(/^boni$/, PageBoni);
Router.add(/^dk$/, guard(PageDK, R.uk));
Router.add(/^keu$/, guard(PageKeu, ['admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'admin_us']));
Router.add(/^ops$/, guard(PageOps, R.us));
Router.add(/^res$/, guard(PageResources, R.us));
Router.add(/^today$/, guard(PageToday, R.team));
Router.add(/^hist$/, guard(PageTeamHistory, R.team));
Router.add(/^builder$/, guard(PageBuilderList, R.builder));
Router.add(/^builder\/(.+)$/, guard(PageBuilder, R.builder));
Router.add(/^org$/, guard(PageOrg, R.sup));
Router.add(/^settings$/, guard(PageSettings, R.sup));
Router.add(/^archive$/, guard(PageArchive, R.sup));

/** Tema latar header Beranda (HP): dipilih otomatis menurut tanggal; tema Unit Usaha mengalahkan tema seluruh perusahaan. */
var Theme = {
  today: function () { var d = new Date(Date.now() + 7 * 3600e3); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); },
  active: function () {
    var u = DB.me; if (!u) return null;
    var c = comp(u.companyId), sc = ['all']; if (c) { sc.push(c.id); if (c.parentId) sc.push(c.parentId); }
    var t = Theme.today();
    var l = (DB.themes || []).filter(function (x) { return x.image && x.start <= t && x.end >= t && sc.indexOf(x.scope || 'all') >= 0; });
    l.sort(function (a, b) { return ((b.scope !== 'all') - (a.scope !== 'all')) || (b.start - a.start); });
    return l[0] || null;
  },
  apply: function () {
    var bar = $('#topbar'); if (!bar) return;
    var th = Theme.active();
    bar.classList.toggle('themed', !!th);
    bar.classList.toggle('tdark', !!th && th.text === 'dark');
    if (th) bar.style.setProperty('--thimg', 'url("' + th.image + '")'); else bar.style.removeProperty('--thimg');
    // APK v2.1+: gambar tema menyambung sampai ke belakang jam/baterai saat header bertema tampil (HP)
    var onHdr = th && !document.body.classList.contains('nohdr') && innerWidth < 980;
    if (onHdr) Theme.strip(th); else Theme.plain();
  },
  _last: '', _inset: 0, _old: false,
  /** Kirim tampilan area jam/baterai ke APK; APK v2.0 ke bawah tidak mengenal perintah ini. */
  bar: function (key, args) {
    if (Native.kind !== 'android' || Theme._old) return Promise.resolve(0);
    if (key === Theme._last && Theme._inset) return Promise.resolve(Theme._inset);
    Theme._last = key;
    return Native.call('ui.statusbar', args).then(function (r) { return (Theme._inset = Number(r && r.inset) || 0); })
      .catch(function () { Theme._old = true; return 0; });
  },
  plain: function () { Theme.bar('plain', { color: '#ffffff', darkIcons: true }); },
  /** Bagian atas gambar (setinggi area jam) digambar di sini lalu dikirim ke APK; header memakai sambungannya. */
  strip: function (th) {
    var bar = $('#topbar'), dark = th.text === 'dark', base = th.id + '|' + th.updatedAt + '|' + th.text;
    if (Native.kind !== 'android' || Theme._old) return;
    var draw = function (inset) {
      if (!inset) return;
      var im = new Image();
      im.onload = function () {
        if (Theme.active() !== th && (Theme.active() || {}).id !== th.id) return;
        if (document.body.classList.contains('nohdr')) return;   // sudah pindah halaman
        var w = bar.offsetWidth, h = bar.offsetHeight + inset;
        if (!w || h <= inset) return;
        var k = Math.max(w / im.width, h / im.height), iw = im.width * k, ih = im.height * k, x = (w - iw) / 2, y = (h - ih) / 2;
        bar.style.setProperty('--thsize', iw + 'px ' + ih + 'px');
        bar.style.setProperty('--thpos', x + 'px ' + (y - inset) + 'px');
        var r = Math.min(3, window.devicePixelRatio || 1), cv = document.createElement('canvas');
        cv.width = Math.round(w * r); cv.height = Math.round(inset * r);
        var g = cv.getContext('2d'); g.scale(cv.width / w, cv.height / inset);
        g.drawImage(im, x, y, iw, ih);
        // lapisan yang sama dengan .topbar.themed di app.css
        var c = dark ? '255,255,255' : '0,0,0', a = dark ? [0.72, 0.5] : [0.58, 0.36], lg = g.createLinearGradient(0, 0, w, 0);
        lg.addColorStop(0, 'rgba(' + c + ',' + a[0] + ')'); lg.addColorStop(0.65, 'rgba(' + c + ',' + a[1] + ')'); lg.addColorStop(1, 'rgba(' + c + ',' + a[1] + ')');
        g.fillStyle = lg; g.fillRect(0, 0, w, inset);
        Theme.bar(base + '|' + w + 'x' + h, { color: dark ? '#ffffff' : '#5a2421', darkIcons: dark, image: cv.toDataURL('image/jpeg', 0.92) });
      };
      im.src = th.image;
    };
    if (Theme._inset) draw(Theme._inset);
    else Theme.bar(base, { color: '#ffffff', darkIcons: true }).then(draw);
  }
};
window.addEventListener('resize', function () { clearTimeout(Theme._rz); Theme._rz = setTimeout(function () { if (DB.me) Theme.apply(); }, 200); });
setInterval(function () { if (window.Theme && DB.me) Theme.apply(); }, 30 * 60e3);   // pergantian hari

var App = {
  home: function () { if (!S.token) return 'login'; var n = NAVS[role()]; return n ? n[0][0] : 'account'; },
  nav: function (path) {
    document.body.classList.toggle('boni-on', path === 'boni');   // Boni tampil layar penuh
    var u = DB.me;
    if (!u) return;
    var top = path.split('/')[0], items = NAVS[u.role] || [];
    var alias = { svc: 'home', cart: 'home', checkout: 'home', req: 'track', cyc: 'mon', so: u.role === 'admin_us' ? 'ops' : u.role === 'team_us' ? 'today' : 'track', trip: u.role === 'team_us' ? 'today' : 'ops' };
    var cur = alias[top] || top;
    if (top === 'svc' && (u.role === 'admin_uk' || u.role === 'dir_uk')) cur = 'layanan';
    if (top === 'svc' && /\/dk\//.test(path)) cur = 'dk';
    var link = function (n) {
      return '<a href="#/' + n[0] + '" class="' + (cur === n[0] ? 'on' : '') + '" title="' + esc(n[1]) + '" aria-label="' + esc(n[1]) + '">' + icNav(n[2]) + '<span class="nl">' + esc(n[1]) + '</span>' + (n[0] === 'tasks' ? '<span class="badge navy" data-badge="tasks" hidden></span>' : '') + '</a>';
    };
    // HP & laptop: maksimal 5 tombol → 4 menu utama + "Lainnya"
    var main = items.length > 5 ? items.slice(0, NAV_MAIN) : items, rest = items.length > 5 ? items.slice(NAV_MAIN) : [];
    var restOn = rest.some(function (n) { return n[0] === cur; });
    var moreHtml = rest.length ? '<a href="#" data-more="1" class="' + (restOn ? 'on' : '') + '" title="Lainnya" aria-label="Lainnya" aria-haspopup="true">' + icNav('more') + '<span class="nl">Lainnya</span>' +
      (rest.some(function (n) { return n[0] === 'tasks'; }) ? '<span class="badge navy" data-badge="tasks" hidden></span>' : '') + '</a>' : '';
    // HP: lonceng, keranjang & akun juga ada di "Lainnya" (header hanya tampil di Beranda)
    var extras = [['notif', 'Notifikasi', 'bell', 'unread']];
    if (REQUESTERS.indexOf(u.role) >= 0) extras.push(['cart', 'Keranjang', 'cart', 'cart']);
    extras.push(['account', 'Akun', 'user']);
    var mainB = items.length > NAV_MAIN ? items.slice(0, NAV_MAIN) : items, restB = extras.concat(items.slice(mainB.length));
    var restBOn = restB.some(function (n) { return n[0] === top; }) || rest.some(function (n) { return n[0] === cur; });
    $('#topnav').innerHTML = main.map(link).join('') + moreHtml;
    $('#bottomnav').innerHTML = mainB.map(link).join('') + '<a href="#" data-more="b" id="navMore" class="' + (restBOn ? 'on' : '') + '" title="Lainnya" aria-label="Lainnya" aria-haspopup="true">' + icNav('more') + '<span class="nl">Lainnya</span>' +
      (restB.some(function (n) { return n[0] === 'tasks'; }) ? '<span class="badge navy" data-badge="tasks" hidden></span>' : '') + '<span class="nav-dot" data-dot="unread" hidden></span></a>';
    $$('[data-more]').forEach(function (m) { m.onclick = function (e) { e.preventDefault(); App.moreSheet(m.dataset.more === 'b' ? restB : rest, cur, m); }; });
    App.header(path, items);
    $('#topbar').hidden = false; $('#bottomnav').hidden = false;
    $('#greet').textContent = greeting();
    $('#uname').textContent = u.name;
    $('#urole').innerHTML = '<b style="font-size:14px">' + esc(u.roleLabel) + '</b><small>' + esc(u.companyName || DB.cfg.appName || 'PSCorp') + '</small>';
    $('#btnAvatar').innerHTML = avatarHtml(u.name, DB.photo);
    Remote.banner();
    $('#appLogo').innerHTML = '<img src="' + esc(DB.cfg.appLogo || 'img/logo.png') + '" alt="PSCorp">';
    var uc = comp(u.companyId), ul = $('#unitLogo');   // logo Unit Usaha di header akun pengaju
    if (ul) { var showUl = !!(uc && uc.type === 'usaha' && uc.logo); ul.hidden = !showUl; ul.innerHTML = showUl ? '<img src="' + esc(uc.logo) + '" alt="' + esc(uc.name) + '" title="' + esc(uc.name) + '">' : ''; }
    $('#btnCart').hidden = REQUESTERS.indexOf(u.role) < 0;
    App.badges();
  },
  /** HP: header hanya di Beranda katalog (atau halaman pertama bila peran tanpa Beranda); halaman lain tanpa header. */
  header: function (path, items) {
    var top = String(path || '').split('/')[0];
    var hasHome = (items || []).some(function (n) { return n[0] === 'home'; });
    var show = top === 'home' || (!hasHome && top === App.home());
    document.body.classList.toggle('nohdr', !show);
    Theme.apply();
  },
  /** Lembar "Lainnya" (HP): daftar menu sisa, muncul dari bawah. */
  moreSheet: function (rest, cur, anchor) {
    var close = function () { back.classList.remove('in'); setTimeout(function () { back.remove(); }, 200); };
    var back = el('div', { class: 'mback msheet-back', onclick: function (e) { if (e.target === back) close(); } });
    var sh = el('div', { class: 'msheet', role: 'dialog', 'aria-label': 'Menu lainnya' }, el('div', { class: 'sh-grab' }), el('div', { class: 'sh-t' }, 'Menu lainnya'));
    var g = el('div', { class: 'sh-grid' });
    rest.forEach(function (n) {
      g.append(el('a', { href: '#/' + n[0], class: 'sh-it' + (cur === n[0] ? ' on' : ''), html: '<span class="sh-ic">' + icNav(n[2]) + (n[0] === 'tasks' ? '<span class="badge navy" data-badge="tasks" hidden></span>' : n[3] ? '<span class="badge" data-badge="' + n[3] + '" hidden></span>' : '') + '</span><span>' + esc(n[1]) + '</span>', onclick: close }));
    });
    sh.append(g); back.append(sh); $('#modalRoot').append(back);
    // laptop: panel kecil tepat di bawah ikon Lainnya
    if (window.innerWidth >= 980 && anchor) {
      var r = anchor.getBoundingClientRect();
      back.classList.add('pop');
      sh.style.top = (r.bottom + 10) + 'px';
      sh.style.right = Math.max(12, window.innerWidth - r.right - 8) + 'px';
    }
    var onEsc = function (e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); } };
    document.addEventListener('keydown', onEsc);
    App.badges();
    requestAnimationFrame(function () { back.classList.add('in'); });
    back._close = close;
  },
  badges: function () {
    var set = function (sel, n) { $$(sel).forEach(function (b) { b.hidden = !n; b.textContent = n > 99 ? '99+' : n; }); };
    $('#btnBell').innerHTML = ic('bell') + '<span class="badge" id="bb" hidden></span>';
    $('#btnCart').innerHTML = ic('cart') + '<span class="badge navy" id="cb" hidden></span>';
    set('#bb', DB.unread || 0); set('#cb', Cart.count()); set('[data-badge="tasks"]', (DB.tasks || []).length);
    set('[data-badge="unread"]', DB.unread || 0); set('[data-badge="cart"]', Cart.count());
    $$('[data-dot="unread"]').forEach(function (d) { d.hidden = !DB.unread; });
  },
  loggedIn: function (r) {
    S.token = r.token; LS.set('token', r.token);
    if (Native.available) Native.call('token.set', { token: r.token }).catch(function () {});
    Outbox.adopt(r.user.id);
    DB = emptyDb(); DB.uid = r.user.id; DB.me = r.user; LS.set('db', DB);
    Router.reset();
    $('#views').innerHTML = '';
    Bumper.start(); document.body.classList.remove('auth');
    return Sync.run(true).then(function () {
      Router.go(App.pending || App.home()); App.pending = null;
      return Bumper.done().then(function () { toast('Selamat datang, ' + r.user.name, 'ok'); });
    }, function (e) { App.logoutLocal(false); Bumper.done(); throw e; });
  },
  /** Ganti sesi aktif (login biasa / remote workspace / kembali) di balik bumper. */
  switchTo: function (token, user, opt) {
    opt = opt || {};
    S.token = token; LS.set('token', token);
    Outbox.adopt(user.id);
    DB = opt.db || emptyDb(); DB.uid = user.id; DB.me = user; LS.set('db', DB);
    Router.reset();
    $('#views').innerHTML = '';
    Bumper.start(); document.body.classList.remove('auth');
    return Sync.run(!opt.db).then(function () {
      Router.go(opt.path || App.home());
      return Bumper.done().then(function () { if (opt.msg) toast(opt.msg, 'ok'); });
    }, function (e) { Bumper.done(); throw e; });
  },
  logout: function () {
    API.call('auth.logout').catch(function () {}).then(function () { App.logoutLocal(false); });
  },
  logoutLocal: function (expired) {
    Theme.plain();
    if (!S.token) return;
    S.token = null; LS.del('token'); LS.del('home'); LS.del('db_home'); Lock.hide(); LS.del('db');
    // sesi kedaluwarsa: antrean disimpan & dilanjutkan bila pengguna yang sama login lagi
    if (!expired) { Outbox.q = []; Outbox.map = {}; Outbox.failed = []; Outbox.save(); IDB.clear('files').catch(function () {}); }
    Object.keys(localStorage).forEach(function (k) { if (/^ps_(det|so)_/.test(k)) localStorage.removeItem(k); });
    if (Native.available) Native.call('token.clear').catch(function () {});
    var cfg = DB.cfg; DB = emptyDb(); DB.cfg = cfg;
    Router.reset(); $('#topbar').hidden = true; $('#bottomnav').hidden = true;
    Router.go('login');
    if (expired) toast('Sesi berakhir. Silakan login kembali.', 'err');
  }
};

/* ---------- interaksi header ---------- */
/* ---------- Remote workspace ---------- */
var Remote = {
  active: function () { return !!LS.get('home', null); },
  start: function (t) {
    if (Outbox.pending()) return toast('Masih ada ' + Outbox.pending() + ' perintah offline yang belum terkirim. Tunggu sampai tersinkron.', 'err');
    return API.call('remote.start', { userId: t.id }).then(function (r) {
      LS.set('home', { token: S.token, name: DB.me.name, path: 'account' });
      LS.set('db_home', DB);
      return App.switchTo(r.token, r.user, { msg: 'Anda sekarang di ruang kerja ' + r.user.name });
    });
  },
  stop: function () {
    if (Outbox.pending()) return confirmDlg('Masih ada ' + Outbox.pending() + ' perintah atas nama ' + DB.me.name + ' yang belum terkirim. Keluar sekarang akan membatalkannya.', 'Keluar & batalkan')
      .then(function (ok) { if (ok) { Outbox.q = []; Outbox.save(); return Remote.stop(); } });
    var tok = S.token;
    return API.post({ action: 'remote.stop', token: tok, payload: {}, meta: meta() }).catch(function () {}).then(function () { return Remote.back('Kembali ke akun Anda'); });
  },
  back: function (msg) {
    var h = LS.get('home', null); if (!h) return Promise.resolve();
    var db = LS.get('db_home', null);
    LS.del('home'); LS.del('db_home');
    return App.switchTo(h.token, (db && db.me) || { id: '', name: h.name }, { db: db, path: h.path, msg: msg }).catch(function (e) { toast(e.message, 'err'); });
  },
  banner: function () {
    var r = DB.me && DB.me.remote, b = $('#remoteBar');
    document.body.classList.toggle('remote', !!r);
    if (!r) { if (b) b.remove(); return; }
    if (!b) { b = el('div', { id: 'remoteBar', class: 'remote-bar' }); document.body.append(b); }
    b.innerHTML = '';
    b.append(el('span', { html: ic('eye', 'sm') }), el('span', { class: 'rt' }, 'Ruang kerja ', el('b', null, DB.me.name), ' · dibuka oleh ' + r.actorName),
      el('button', { type: 'button', class: 'btn sm', onclick: function (e) { busy(e.currentTarget, true); Remote.stop(); } }, 'Keluar remote'));
  }
};

/* ---------- Layar terkunci (akun sedang di-remote) ---------- */
var Lock = {
  t: null,
  show: function (e) {
    var w = $('#lockScreen');
    if (!w) {
      w = el('div', { id: 'lockScreen', class: 'lock-screen' });
      document.body.append(w);
      Lock.t = setInterval(function () { Sync.run().catch(function () {}); }, 30000);
    }
    var until = e.data && e.data.until ? new Date(e.data.until) : null;
    w.innerHTML = '';
    w.append(el('div', { class: 'lock-card' },
      el('div', { class: 'lock-ic', html: ic('lock') }),
      el('h3', null, 'Akun sedang dipakai sementara'),
      el('p', null, e.message),
      until ? el('p', { class: 'sm muted' }, 'Terbuka otomatis paling lambat ' + fmtDate(until.getTime(), true) + ' bila tidak ada aktivitas.') : null,
      el('button', { class: 'btn primary', type: 'button', onclick: function (ev) { var b = ev.currentTarget; busy(b, true); Sync.run().catch(function () {}).finally(function () { busy(b, false); }); } }, 'Coba lagi')));
  },
  hide: function () { var w = $('#lockScreen'); if (w) w.remove(); if (Lock.t) { clearInterval(Lock.t); Lock.t = null; } }
};

/* ---------- kunci zoom (cubit, Ctrl+roda, Ctrl +/-) ---------- */
document.addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
document.addEventListener('keydown', function (e) { if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', '_'].indexOf(e.key) >= 0) e.preventDefault(); });
['gesturestart', 'gesturechange'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); }, { passive: false }); });
document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

/** Mode gelap (diatur dari halaman Akun). */
App.setDark = function (dark) {
  document.documentElement.classList.toggle('dark', !!dark);
  try { localStorage.setItem('ps_theme', dark ? 'dark' : 'light'); } catch (e) { /* */ }
  App.badges();
};
$('#btnBell').onclick = function () { Router.go('notif'); };
$('#btnCart').onclick = function () { Router.go('cart'); };
$('#btnAvatar').onclick = function () { Router.go('account'); };

/* ---------- boot ---------- */
/* ---------- Pembaruan tampilan tanpa keluar aplikasi ----------
 * APK/EXE: aplikasi native mengunduh tampilan baru di belakang layar lalu mengirim event "uiUpdate".
 * Web (PWA): cek version.json tiap 30 menit. Tampilan sedang dipakai → tawarkan "Muat ulang" agar isian tidak hilang;
 * tidak terlihat → muat ulang langsung. Data tidak ikut (data selalu dari server lewat sinkron). */
var UiUpdate = {
  base: 0, bar: null,
  reload: function () {
    // APK/EXE memuat ulang ke alamat yang sama → WebView bisa mengabaikannya; setelah native mengganti folder tampilan, paksa muat ulang dari sini
    if (Native.available) Native.call('reloadUi').then(function () { setTimeout(function () { location.reload(); }, 1500); }, function () { location.reload(); });
    else location.reload();
  },
  offer: function () {
    if (document.visibilityState === 'hidden') return UiUpdate.reload();
    if (UiUpdate.bar && UiUpdate.bar.isConnected) return;
    UiUpdate.bar = el('div', { class: 'upd-bar', role: 'status' },
      icEl('refresh', 'sm'), el('span', null, 'Tampilan baru tersedia'),
      el('button', { type: 'button', class: 'btn primary sm', onclick: UiUpdate.reload }, 'Muat ulang'),
      el('button', { type: 'button', class: 'upd-x', title: 'Nanti', 'aria-label': 'Nanti', onclick: function () { UiUpdate.bar.remove(); UiUpdate.later = Date.now(); } }, icEl('x', 'sm')));
    document.body.append(UiUpdate.bar);
  },
  ver: function () {
    return fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && Number(j.version) || 0; }).catch(function () { return 0; });
  },
  watchWeb: function () {
    if (Native.available || location.protocol !== 'https:') return;
    UiUpdate.ver().then(function (v) { UiUpdate.base = v; });
    var check = function () {
      if (!UiUpdate.base || !navigator.onLine) return;
      if (UiUpdate.later && Date.now() - UiUpdate.later < 30 * 60e3) return;
      UiUpdate.ver().then(function (v) { if (v > UiUpdate.base) UiUpdate.offer(); });
    };
    setInterval(check, 30 * 60e3);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
  }
};

(function boot() {
  var startPath = Router.path();
  var go = function () {
    if (S.token && DB.me) {
      // login tersimpan: tampilkan data cache di balik bumper, lalu bumper hilang
      if (!startPath || startPath === 'login') Router.go(App.home()); else Router.render();
      Bumper.done();
      Sync.run(!DB.since).catch(function (e) { if (!e.network) console.warn(e); });
      Outbox.pullNative().then(function () { Outbox.flush(true); });
    } else if (S.token) {
      // token ada tapi cache kosong (mis. dipulihkan dari penyimpanan native): bumper tetap tampil sampai data siap
      Sync.run(true).then(function () { if (!startPath || startPath === 'login') Router.go(App.home()); else Router.render(); Bumper.done(); })
        .catch(function (e) { Bumper.done(); if (S.token) { toast(e.message, 'err'); Router.go('account'); } });
    } else {
      if (startPath && startPath !== 'login') App.pending = startPath;
      API.call('app.config').then(function (c) {
        DB.cfg = c; saveDb();
        var im = document.querySelector('#lf .logo img'); if (im) im.src = c.appLogo || 'img/logo.png';
      }).catch(function () {});
      Router.go('login');
      Bumper.done();
    }
  };
  var tasks = [];
  if (Native.available) {
    tasks.push(Native.call('info').then(function (i) { if (i) { LS.set('nativeCaps', i.caps || []); setTimeout(function () { if (window.BoniNotify) BoniNotify.sync(); }, 3000); } if (i && i.fcm) S.fcm = i.fcm; if (i && i.deviceId) { S.device = i.deviceId; LS.set('device', i.deviceId); } }).catch(function () {}));
    if (!S.token) tasks.push(Native.call('token.get').then(function (t) { if (t && t.token) { S.token = t.token; LS.set('token', t.token); } }).catch(function () {}));
  }
  Promise.all(tasks).then(go);
  setInterval(Sync.check, Math.max(20, Number(DB.cfg.pollSeconds) || 60) * 1000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { Sync.check(); Outbox.flush(); } });
  Bus.on('native', function (m) {
    if (m.event === 'push' || m.event === 'resume') Sync.run().catch(function () {});
    if (m.event === 'go' && m.link) Router.go(m.link);
    if (m.event === 'fcm' && m.token) { S.fcm = m.token; Sync.run().catch(function () {}); }
    if (m.event === 'uiUpdate') UiUpdate.offer();
  });
  UiUpdate.watchWeb();
  if (!Native.available && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
})();

