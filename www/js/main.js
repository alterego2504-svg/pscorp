/* PSCorp — navigasi per peran, rute, boot. */
'use strict';
var NAVS = {
  // 4 menu pertama = menu utama (HP & laptop); sisanya masuk "Lainnya".
  marketing: [['home', 'Beranda', 'home'], ['track', 'Tracking', 'clipboard'], ['dash', 'Dashboard', 'grid'], ['mon', 'Monitoring', 'activity'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']],
  admin_uu: [['home', 'Beranda', 'home'], ['track', 'Tracking', 'clipboard'], ['dash', 'Dashboard', 'grid'], ['mon', 'Monitoring', 'activity'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan Internal', 'sheet'], ['scan', 'Pindai QR', 'qr']],
  dir_uu: [['dash', 'Dashboard', 'grid'], ['track', 'Tracking', 'clipboard'], ['mon', 'Monitoring', 'activity'], ['home', 'Beranda', 'home'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan Internal', 'sheet'], ['scan', 'Pindai QR', 'qr']],
  dir_uk: [['track', 'Tracking', 'clipboard'], ['dash', 'Dashboard', 'grid'], ['mon', 'Monitoring', 'activity'], ['info', 'Informasi', 'megaphone'], ['tasks', 'MyTask', 'task'], ['layanan', 'Layanan', 'store'], ['dk', 'Dokumen Keluar', 'send'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan Internal', 'sheet'], ['scan', 'Pindai QR', 'qr']],
  admin_us: [['ops', 'Operasional', 'truck'], ['res', 'Sumber Daya', 'users'], ['dash', 'Dashboard', 'grid'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['keu', 'Keuangan Internal', 'sheet'], ['scan', 'Pindai QR', 'qr']],
  team_us: [['today', 'Tugas Saya', 'list'], ['hist', 'Riwayat', 'history'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']],
  superadmin: [['dash', 'Dashboard', 'grid'], ['track', 'Tracking', 'clipboard'], ['org', 'Organisasi', 'building'], ['info', 'Informasi', 'megaphone'], ['tasks', 'MyTask', 'task'], ['builder', 'Layanan', 'store'], ['archive', 'Arsip', 'archive'], ['wipe', 'Bersihkan Data', 'trash'], ['settings', 'Pengaturan', 'settings'], ['inv', 'Inventaris', 'box'], ['scan', 'Pindai QR', 'qr']]
};
NAVS.fin_uk = [['keu', 'Keuangan Internal', 'sheet'], ['track', 'Tracking', 'clipboard'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']];
NAVS.dir_pst = NAVS.fin_pst = [['info', 'Informasi', 'megaphone'], ['tasks', 'MyTask', 'task'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['scan', 'Pindai QR', 'qr']];
NAVS.kreatif_us = NAVS.team_us;   // Tim Kreatif (update-86): menu sama dengan Tim Support
NAVS.ga_uk = NAVS.ga_uu = [['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']];
var NAV_MAIN = 4;
/** Menu peran ini; modul Keuangan ikut tampil setelah diatur Superadmin di Unit Pusat (update-82). */
function navOf(r) { var n = NAVS[r]; if (n && window.Bill) n = Bill.nav(r, n); return n && window.Dana ? Dana.nav(r, n) : n; }
NAVS.admin_uk = NAVS.dir_uk;
NAVS.marketing_uk = NAVS.marketing;   // Marketing Unit Kerja: sama seperti Marketing (mengajukan layanan Unit Kerja lain)
['admin_uk', 'dir_uk', 'admin_uu', 'dir_uu'].forEach(function (r) {   // update-84: Kebersihan (GA) setelah Inventaris
  var n = NAVS[r], i = n.findIndex(function (x) { return x[0] === 'inv'; });
  if (!n.some(function (x) { return x[0] === 'clean'; })) n.splice(i + 1, 0, ['clean', 'Kebersihan', 'broom']);
});

var PageLayanan = { keep: true, render: function (v) { return PageHome.render(v, ['support']); } };
var ALL = null;
var R = {
  req: ['marketing', 'admin_uu', 'marketing_uk'], uu: ['marketing', 'admin_uu', 'dir_uu', 'marketing_uk'], track: ['marketing', 'admin_uu', 'dir_uu', 'dir_uk', 'admin_uk', 'fin_uk', 'superadmin', 'marketing_uk'],
  uk: ['dir_uk', 'admin_uk'], us: ['admin_us', 'superadmin'], team: ['team_us', 'kreatif_us'], builder: ['superadmin', 'dir_uk'], sup: ['superadmin']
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
Router.add(/^tasks$/, { keep: true, render: function (v) { return isGA() ? Clean.ga.render(v) : PageTasks.render(v); }, onShow: function (v) { if (isGA()) Clean.ga.render(v); } });
Router.add(/^clean$/, Object.assign(guard(Clean.main, ['admin_uk', 'dir_uk', 'admin_uu', 'dir_uu']), { keep: true, onShow: function (v) { Clean.main.render(v); } }));
Router.add(/^clean\/(.+)$/, guard(Clean.one, ['ga_uk', 'ga_uu', 'admin_uk', 'dir_uk', 'admin_uu', 'dir_uu']));
Router.add(/^damage\/(.+)$/, guard(Clean.damage, ['ga_uk', 'ga_uu', 'admin_uk', 'dir_uk', 'admin_uu', 'dir_uu']));
Router.add(/^cleanarea\/(.+)$/, guard(Clean.area, ['admin_uk', 'admin_uu']));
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
Router.add(/^keu$/, guard(PageKeu, ['admin_uu', 'dir_uu', 'fin_uk', 'admin_uk', 'dir_uk', 'admin_us']));
(function (P) {
  var ALLF = ['admin_uu', 'dir_uu', 'fin_uk', 'admin_uk', 'dir_uk', 'dir_pst', 'fin_pst'], AUK = ['fin_uk', 'admin_uk'], PST = ['dir_pst', 'fin_pst'];
  Router.add(/^ready$/, guard(P.ready, AUK));
  Router.add(/^open$/, guard(P.open, ['dir_uk']));
  Router.add(/^billnew\/(.+)$/, guard(P.make, AUK));
  Router.add(/^billrev\/(.+)$/, guard(P.revise, AUK));
  Router.add(/^bills$/, guard(P.bills, ALLF));
  Router.add(/^bill\/(.+)$/, guard(P.bill, ALLF));
  Router.add(/^finrep$/, guard(P.report, ALLF));
  Router.add(/^accounts$/, guard(P.accounts, PST));
  Router.add(/^finset$/, guard(P.set, PST));
})(Bill.pages);
(function (P) {   // update-98: Pengajuan Keuangan
  Router.add(/^dana$/, guard(P.list, Dana.roles));
  Router.add(/^dana\/new$/, guard(P.make, ['admin_uu', 'fin_uk', 'admin_us']));
  Router.add(/^dana\/jenis$/, guard(P.kinds, ['fin_pst']));
  Router.add(/^dana\/rev\/(.+)$/, guard(P.revise, ['admin_uu', 'fin_uk', 'admin_us', 'dir_uu', 'dir_uk']));
  Router.add(/^dana\/(.+)$/, guard(P.one, Dana.roles));
})(Dana.pages);
Router.add(/^ops$/, guard(PageOps, R.us));
Router.add(/^res$/, guard(PageResources, R.us));
Router.add(/^today$/, guard(PageToday, R.team));
Router.add(/^hist$/, guard(PageTeamHistory, R.team));
Router.add(/^builder$/, guard(PageBuilderList, R.builder));
Router.add(/^builder\/(.+)$/, guard(PageBuilder, R.builder));
Router.add(/^org$/, guard(PageOrg, R.sup));
Router.add(/^settings$/, guard(PageSettings, R.sup));
Router.add(/^archive$/, guard(PageArchive, R.sup));
Router.add(/^wipe$/, guard(PageWipe, R.sup));
Router.add(/^reset$/, guard(PageReset, R.sup));
Router.add(/^pindah\/(.+)$/, guard(PageMove, R.sup));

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
    Pal.apply();
    Theme.icons();
  },
  _icons: null, _nav: '#ffffff',
  /** Warna di belakang tombol navigasi HP (menu bawah; null = putih, layar pembuka/masuk). APK v2.3: mewarnai latarnya; v2.4+: hanya menentukan tombol gelap/terang, latarnya digambar halaman. */
  nav: function (dark) {
    var c = '#ffffff';
    if (dark !== null) { var m = getComputedStyle(Edge.bottom && (document.body.classList.contains('auth') || innerWidth >= 980) ? document.body : $('#bottomnav')).backgroundColor.match(/\d+/g) || [32, 45, 66]; c = '#' + m.slice(0, 3).map(function (x) { return ('0' + Number(x).toString(16)).slice(-2); }).join(''); }
    if (c === Theme._nav) return; Theme._nav = c;
    var go = function () { Native.call('ui.navbar', { color: c }).catch(function () { /* APK lama */ }); };
    if (Edge.bottom) Edge.painted(go); else go();
  },
  /** APK v2.2+: ikon jam/baterai terang atau gelap mengikuti isi yang sedang tampil di belakangnya. */
  icons: function () {
    if (!Edge.on) return;
    var B = $('#bumper'), bar = $('#topbar'), light;
    Theme.nav((B && !/\b(out|gone)\b/.test(B.className)) || (!Edge.bottom && document.body.classList.contains('auth')) ? null : true);
    if (B && !/\b(out|gone)\b/.test(B.className)) light = false;                 // layar pembuka putih
    else if (document.body.classList.contains('auth')) light = !!$('.lgp');       // halaman masuk: latar hitam
    else if (!bar.hidden && !document.body.classList.contains('nohdr') && bar.classList.contains('themed') && innerWidth < 980) light = !bar.classList.contains('tdark');
    else light = document.documentElement.classList.contains('dark');
    if (light === Theme._icons) return;
    Theme._icons = light;
    Edge.painted(function () { Native.call('ui.statusbar', { darkIcons: !light }).catch(function () {}); });
  }
};
if (Edge.on && window.MutationObserver) (function () {
  var o = new MutationObserver(function () { Theme.icons(); });
  [document.documentElement, document.body, $('#bumper'), $('#topbar')].forEach(function (n) { if (n) o.observe(n, { attributes: true, attributeFilter: ['class', 'hidden', 'data-pal'] }); });
  Theme.icons();
})();
setInterval(function () { if (window.Theme && DB.me) Theme.apply(); }, 30 * 60e3);   // pergantian hari

/** Paket warna aplikasi (nilainya di app.css, html[data-pal]). Tema seluruh perusahaan yang sedang berlaku boleh membawa warnanya sendiri. */
var Pal = {
  // kunci, nama, latar, menu/tab aktif, tombol utama
  list: [['biru', 'Biru PSCorp', '#eef3f8', '#1d4e89', '#1d4e89'], ['krem-marun', 'Krem Marun', '#f6f0e8', '#934541', '#934541'], ['krem-biru', 'Krem Marun Biru', '#f6f0e8', '#934541', '#1d4e89'],
    ['tahun-baru', 'Tahun Baru', '#f9f0d8', '#c08a1e', '#85590a'], ['natal', 'Natal', '#fbeceb', '#a3182a', '#a3182a'], ['ramadan', 'Ramadan & Idul Fitri', '#ffffff', '#0b6b57', '#0b6b57'],
    ['idul-adha', 'Idul Adha', '#f1f3e2', '#55611f', '#55611f'], ['imlek', 'Imlek', '#fbf1d9', '#e0a92e', '#b3161b'], ['hut-ri', 'HUT RI', '#ffffff', '#c8141c', '#c8141c']],
  name: function (k) { var x = Pal.list.find(function (p) { return p[0] === k; }); return x ? x[1] : ''; },
  base: function () { return (DB.cfg && DB.cfg.appColor) || 'biru'; },
  /** Warna yang berlaku sekarang: dari tema seluruh perusahaan bila ada, selain itu warna aplikasi. */
  now: function () {
    var t = Theme.today();
    var l = DB.me ? (DB.themes || []).filter(function (x) { return x.color && (x.scope || 'all') === 'all' && x.start <= t && x.end >= t; }) : [];
    l.sort(function (a, b) { return b.start - a.start; });
    return l[0] ? l[0].color : Pal.base();
  },
  set: function (k) { var h = document.documentElement; if (!k || k === 'biru') h.removeAttribute('data-pal'); else if (h.getAttribute('data-pal') !== k) h.setAttribute('data-pal', k); },
  apply: function () {
    var k = Pal.now(); Pal.set(k);
    try { localStorage.setItem('ps_pal', k === 'biru' ? '' : k); } catch (e) { /* */ }
  }
};
Bus.on('show', function () { Pal.apply(); });

var App = {
  home: function () { if (!S.token) return 'login'; var n = navOf(role()); return n ? n[0][0] : 'account'; },
  nav: function (path) {
    document.body.classList.toggle('boni-on', path === 'boni');   // Boni tampil layar penuh
    var u = DB.me;
    if (!u) return;
    var top = path.split('/')[0], items = navOf(u.role) || [];
    var alias = { svc: 'home', cart: 'home', checkout: 'home', req: 'track', cyc: 'mon', so: u.role === 'admin_us' ? 'ops' : u.role === 'team_us' || u.role === 'kreatif_us' ? 'today' : 'track', trip: u.role === 'team_us' ? 'today' : 'ops', damage: 'clean', cleanarea: 'clean', reset: 'wipe', pindah: 'org' };
    if (isGA()) alias.clean = alias.damage = 'tasks';
    var cur = Bill.alias(top) || alias[top] || top;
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
      '<span class="nav-dot" data-dot="more" data-tasks="' + (restB.some(function (n) { return n[0] === 'tasks'; }) ? 1 : 0) + '" hidden></span></a>';   // cukup titik; angkanya ada di dalam menu
    $$('[data-more]').forEach(function (m) { m.onclick = function (e) { e.preventDefault(); App.moreSheet(m.dataset.more === 'b' ? restB : rest, cur, m); }; });
    App.header(path, items);
    $('#topbar').hidden = false; $('#bottomnav').hidden = false;
    $('#greet').textContent = greeting();
    $('#uname').textContent = u.name;
    $('#urole').innerHTML = '<b style="font-size:var(--t-head)">' + esc(u.roleLabel) + '</b><small>' + esc(u.companyName || DB.cfg.appName || 'PSCorp') + '</small>';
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
    $$('[data-dot="more"]').forEach(function (d) { d.hidden = !(DB.unread || (d.dataset.tasks === '1' && (DB.tasks || []).length)); });
  },
  loggedIn: function (r) {
    App.wipe(r.user.id, true);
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
    App.wipe(user.id, false);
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
  /**
   * update-92: salinan data di perangkat hanya milik akun yang sedang masuk. Saat akun berganti (logout, login akun lain, remote)
   * semuanya dihapus; yang tinggal hanya setelan perangkat. docs = salinan dokumen ikut dihapus.
   */
  wipe: function (uid, docs) {
    if (uid && LS.get('owner', '') === uid) return;
    var keep = /^ps_(device|nativeCaps|demo|theme|pal|upd_at|upd_skip|share_mode|share_bubble|token|home|db|db_home|outbox|rst)$/;
    Object.keys(localStorage).forEach(function (k) { if (/^ps_/.test(k) && !keep.test(k)) localStorage.removeItem(k); });
    if (uid) LS.set('owner', uid);
    if (docs) { IDB.clear('docs').catch(function () {}); if (window.DocCache) DocCache.has = {}; }
  },
  logout: function () {
    API.call('auth.logout').catch(function () {}).then(function () { App.logoutLocal(false); });
  },
  logoutLocal: function (expired) {
    if (!S.token) return;
    S.token = null; LS.del('token'); LS.del('home'); LS.del('db_home'); Lock.hide(); LS.del('db');
    // sesi kedaluwarsa: antrean disimpan & dilanjutkan bila pengguna yang sama login lagi
    if (!expired) { Outbox.q = []; Outbox.map = {}; Outbox.failed = []; Outbox.save(); IDB.clear('files').catch(function () {}); }
    if (!expired) App.wipe('', true);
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
 * tidak terlihat → muat ulang langsung. Tawaran yang ditutup muncul lagi saat sinkron/segarkan, kembali ke aplikasi, atau 10 menit kemudian (update-100). Data tidak ikut (data selalu dari server lewat sinkron). */
var UiUpdate = {
  base: 0, bar: null, pending: false,
  reload: function () {
    // APK/EXE memuat ulang ke alamat yang sama → WebView bisa mengabaikannya; setelah native mengganti folder tampilan, paksa muat ulang dari sini
    if (Native.available) Native.call('reloadUi').then(function () { setTimeout(function () { location.reload(); }, 1500); }, function () { location.reload(); });
    else location.reload();
  },
  offer: function () {
    if (document.visibilityState === 'hidden') { if (!UiUpdate.pending) UiUpdate.reload(); return; }   // sudah ditutup pengguna → mungkin sedang mengisi formulir, jangan dimuat ulang
    UiUpdate.show();
  },
  show: function () {
    UiUpdate.pending = true;
    clearTimeout(UiUpdate.t);
    if (UiUpdate.bar && UiUpdate.bar.isConnected) return;
    UiUpdate.bar = el('div', { class: 'upd-bar', role: 'status' },
      icEl('refresh', 'sm'), el('span', null, 'Versi baru tersedia'),
      el('button', { type: 'button', class: 'btn primary sm', onclick: UiUpdate.reload }, 'Muat ulang'),
      el('button', { type: 'button', class: 'upd-x', title: 'Nanti', 'aria-label': 'Nanti', onclick: function () { UiUpdate.bar.remove(); UiUpdate.t = setTimeout(UiUpdate.again, 10 * 60e3); } }, icEl('x', 'sm')));
    document.body.append(UiUpdate.bar);
  },
  /** Pengguna menyinkron, menyegarkan, atau kembali ke aplikasi: tawarkan lagi yang tadi ditutup. Tidak pernah memuat ulang sendiri, isian tetap aman. */
  again: function () {
    if (document.visibilityState === 'hidden') return;   // muncul saat aplikasi dibuka lagi
    if (UiUpdate.pending) UiUpdate.show(); else if (UiUpdate.check) UiUpdate.check();
  },
  ver: function () {
    return fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { return j && Number(j.version) || 0; }).catch(function () { return 0; });
  },
  watchWeb: function () {
    if (Native.available || location.protocol !== 'https:') return;
    UiUpdate.ver().then(function (v) { UiUpdate.base = v; });
    var check = UiUpdate.check = function () {
      if (!UiUpdate.base || !navigator.onLine) return;
      UiUpdate.ver().then(function (v) { if (v > UiUpdate.base) UiUpdate.offer(); });
    };
    setInterval(check, 30 * 60e3);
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
        DB.cfg = c; saveDb(); Pal.apply();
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
    if (m.event === 'resume') UiUpdate.again();
    if (m.event === 'go' && m.link) Router.go(m.link);
    if (m.event === 'fcm' && m.token) { S.fcm = m.token; Sync.run().catch(function () {}); }
    if (m.event === 'uiUpdate') UiUpdate.offer();
  });
  UiUpdate.watchWeb();
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') UiUpdate.again(); });
  if (!Native.available && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
})();

