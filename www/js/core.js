/* PSCorp core — helper, ikon, penyimpanan, jembatan native, API, sinkron, antrean, router. */
'use strict';
var CFG = window.PS_CONFIG || {};

/* ================= Helper ================= */
function $(s, r) { return (r || document).querySelector(s); }
function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function el(tag, attrs) {
  var n = document.createElement(tag), kids = Array.prototype.slice.call(arguments, 2), k, v;
  attrs = attrs || {};
  for (k in attrs) {
    v = attrs[k];
    if (v == null || v === false || k === 'value') continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), v);
    else if (k === 'checked') n.checked = !!v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  (function add(list) {
    list.forEach(function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) return add(c);
      n.append(c.nodeType ? c : document.createTextNode(String(c)));
    });
  })(kids);
  if (attrs.value != null) n.value = attrs.value;
  return n;
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function rid(p) { return (p || 'f_') + Math.random().toString(36).slice(2, 7); }
function slug(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40); }
var BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
function pad(n) { return (n < 10 ? '0' : '') + n; }
function fmtDate(ms, withTime) {
  if (!ms) return '-';
  var d = new Date(Number(ms));
  return d.getDate() + ' ' + BULAN[d.getMonth()] + ' ' + d.getFullYear() + (withTime ? ' · ' + pad(d.getHours()) + '.' + pad(d.getMinutes()) + ' WIB' : '');
}
function fmtIso(iso) { if (!iso) return '-'; if (typeof iso === 'number' || /^\d{9,}$/.test(String(iso))) iso = isoDate(new Date(Number(iso))); var p = String(iso).split('-'); if (p.length < 3 || isNaN(Number(p[1]))) return String(iso); return Number(p[2]) + ' ' + BULAN[Number(p[1]) - 1] + ' ' + p[0]; }
function isoDate(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function ago(ms) {
  var s = (Date.now() - Number(ms)) / 1000;
  if (s < 60) return 'baru saja'; if (s < 3600) return Math.floor(s / 60) + ' mnt lalu';
  if (s < 86400) return Math.floor(s / 3600) + ' jam lalu'; return fmtDate(ms);
}
function fmtSize(b) { if (!Number(arguments[0])) return '0 KB'; b = Number(b) || 0; return b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
function greeting() { var h = new Date().getHours(); return h < 11 ? 'Selamat pagi,' : h < 15 ? 'Selamat siang,' : h < 18 ? 'Selamat sore,' : 'Selamat malam,'; }
function initials(n) { return String(n || '?').split(/\s+/).map(function (x) { return x.charAt(0); }).join('').slice(0, 2).toUpperCase(); }
function stClass(s) { return 'st st-' + String(s || '').replace(/\s+/g, ''); }
/** Tab bergaris (pola sama dengan Tracking): tabs = [[kunci, label, jumlah?]]. */
function tabBarHtml(tabs, cur) {
  return '<div class="tabbar"><div class="tk-tabs" role="tablist">' + tabs.map(function (t) {
    return '<button type="button" role="tab" data-tab="' + esc(t[0]) + '" aria-selected="' + (t[0] === cur) + '">' + esc(t[1]) + (t[2] ? ' <span class="dt-n">' + t[2] + '</span>' : '') + '</button>';
  }).join('') + '</div></div>';
}
/** Geser kiri/kanan untuk pindah tab di halaman yang isinya dirender ulang per tab (Organisasi, Pengaturan, Arsip, Sumber Daya, Builder). */
var TabSwipeDir = 0;
function tabSwipe(root, keys, cur, go) {
  if (root._tsw) root._tsw();
  if (TabSwipeDir) {
    var cls = TabSwipeDir > 0 ? 'tsw-r' : 'tsw-l'; TabSwipeDir = 0;
    root.classList.remove('tsw-r', 'tsw-l'); void root.offsetWidth; root.classList.add(cls);
    setTimeout(function () { root.classList.remove(cls); }, 320);
  }
  // update-92: geserannya ditangani TabDrag untuk seluruh layar, bukan hanya di atas isi halaman
  root._tsk = { step: function (k) { var i = keys.indexOf(cur) + k; if (i < 0 || i >= keys.length) return; TabSwipeDir = k; go(keys[i]); } };
  root._tsw = function () { root._tsk = null; };
}
/**
 * update-92: pindah tab dengan geseran dari mana saja di layar: kepala halaman, kotak status, isi, sampai ruang kosong di bawah daftar.
 * Aturan: yang disentuh itu yang bergeser. Grafik, tabel lebar, dan deretan yang bisa digeser ke samping bergerak sendiri dan tidak memindah tab.
 */
var TabDrag = (function () {
  var x0 = 0, y0 = 0, t0 = 0, run = null;
  var wideX = function (n) { if (n.scrollWidth <= n.clientWidth + 4) return false; var o = getComputedStyle(n).overflowX; return o === 'auto' || o === 'scroll'; };
  var target = function (e) {
    var n = e.target; if (!n || !n.closest || e.touches.length !== 1) return null;
    if (n === document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)) return null;
    if (n.closest('#bottomnav,#toast,.mback,.pk-back,.rc-panel,.share-bar,.remote-bar,.lock-screen,.loc,input[type=range],canvas,[data-noswipe]')) return null;
    var v = Router.cur && Router.cur.el; if (!v || v.hidden || document.querySelector('.mback,.pk-back')) return null;
    var box = Array.prototype.find.call(v.querySelectorAll('.hp,.dt-pages'), function (b) { return b._pg && b.offsetWidth && b._pg.swipe(); }) || null;
    for (var p = n; p && p !== document.body; p = p.parentElement) { if (p === box) break; if (wideX(p)) return null; }
    if (box) return box.contains(n) ? { inside: box, at: box.scrollLeft, step: box._pg.step } : { step: box._pg.step };
    return v._tsk ? { step: v._tsk.step } : null;
  };
  document.addEventListener('touchstart', function (e) { run = target(e); if (run) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); } }, { passive: true });
  document.addEventListener('touchcancel', function () { run = null; }, { passive: true });
  document.addEventListener('touchend', function (e) {
    var r = run; run = null; if (!r) return;
    var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5 || Date.now() - t0 > 900) return;
    if (r.inside && Math.abs(r.inside.scrollLeft - r.at) > 2) return;   // halaman sudah ikut jari
    r.step(dx < 0 ? 1 : -1);
  }, { passive: true });
  return {};
})();
function stChip(s, label) { return '<span class="' + stClass(s) + '">' + esc(label || s) + '</span>'; }

function toast(msg, type) {
  Bug.text(msg);
  var t = el('div', { class: 'tst ' + (type || '') }, msg);
  $('#toast').append(t);
  setTimeout(function () { t.remove(); }, type === 'err' ? 4800 : 2600);
  return t;
}
function modal(opt) {
  var box = el('div', { class: 'modal' + (opt.mini ? ' mini' : '') + (opt.sheet ? ' sheet-up' : '') }, opt.title ? el('h3', null, opt.title) : null);
  if (opt.body) box.append(typeof opt.body === 'string' ? el('div', { html: opt.body }) : opt.body);
  var back = el('div', { class: 'mback' + (opt.mini ? ' center' : ''), onclick: function (e) { if (e.target === back && !opt.sticky) close(); } }, box);
  function close() {
    if (back._gone) return; back._gone = true;
    // update-66: lembar Filter/Periode di HP turun kembali ke bawah (tanpa gerak bila "kurangi animasi")
    var anim = opt.sheet && window.matchMedia && matchMedia('(max-width:759px)').matches && !matchMedia('(prefers-reduced-motion:reduce)').matches;
    if (anim) { back.classList.add('out'); setTimeout(function () { back.remove(); }, 180); } else back.remove();
    if (opt.onClose) opt.onClose();
  }
  if (opt.actions) box.append(el('div', { class: 'mact' }, opt.actions.map(function (a) {
    return el('button', { class: 'btn ' + (a.cls || ''), type: 'button', onclick: function (ev) { a.onClick ? a.onClick(close, ev) : close(); } }, a.label);
  })));
  $('#modalRoot').append(back);
  return close;
}
/** Dialog konfirmasi bergaya aplikasi (pengganti confirm() bawaan browser). */
function confirmDlg(msg, ok, o) {
  o = o || {};
  var danger = o.danger != null ? o.danger : /tolak|batal|hapus|keluar|tinggalkan|nonaktif|reset|cabut/i.test(ok || '');
  return new Promise(function (res) {
    var done = false;
    modal({ mini: true, title: o.title || 'Konfirmasi', body: el('p', { class: 'cmsg' }, msg), onClose: function () { if (!done) res(false); },
      actions: [{ label: o.cancel || 'Batal' }, { label: ok || 'Ya, lanjutkan', cls: danger ? 'danger' : 'primary', onClick: function (c) { done = true; res(true); c(); } }] });
    var b = $('#modalRoot .mback:last-child .mact .btn:last-child'); if (b) setTimeout(function () { b.focus(); }, 30);
  });
}
/** Dialog isian singkat (mis. alasan). fields: [{key,label,type,required,value,options}] */
function formDlg(title, fields, okLabel) {
  return new Promise(function (res) {
    var vals = {}, done = false;
    var body = el('div', null, fields.map(function (f) {
      if (f.type === 'note') return el('div', { class: 'note warn', style: 'margin-bottom:12px;padding:10px 12px' }, f.text);
      vals[f.key] = f.value || '';
      var inp;
      if (f.type === 'select') inp = el('select', { onchange: function (e) { vals[f.key] = e.target.value; } }, f.options.map(function (o) { return el('option', { value: o[0], selected: o[0] === f.value }, o[1]); }));
      else if (f.type === 'textarea') inp = el('textarea', { placeholder: f.placeholder || '', oninput: function (e) { vals[f.key] = e.target.value; } });
      else if (f.type === 'checkbox') { vals[f.key] = !!f.value; return el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: !!f.value, onchange: function (e) { vals[f.key] = e.target.checked; } }), el('span', null, f.label)); }
      else inp = el('input', { type: f.type || 'text', value: f.value || '', placeholder: f.placeholder || '', oninput: function (e) { vals[f.key] = e.target.value; } });
      if (f.type === 'select' && f.options[0] && !f.value) vals[f.key] = f.options[0][0];
      return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, f.label, f.required ? el('span', { class: 'req' }, ' *') : null), f.help ? el('div', { class: 'help' }, f.help) : null, inp);
    }));
    modal({ title: title, body: body, onClose: function () { if (!done) res(null); }, actions: [{ label: 'Batal' }, { label: okLabel || 'Simpan', cls: 'primary', onClick: function (c) {
      var miss = fields.find(function (f) { return f.key && f.required && !String(vals[f.key] || '').trim(); });
      if (miss) return toast(miss.label + ' wajib diisi', 'err');
      done = true; res(vals); c();
    } }] });
  });
}
function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.t = btn.innerHTML; btn.innerHTML = '<span class="spin" style="width:18px;height:18px;border-width:2px"></span>'; } else if (btn.dataset.t) btn.innerHTML = btn.dataset.t; }
function loadingHtml() { return '<div class="loading"><div class="spin"></div></div>'; }
var EmSeen = {};
/** Keadaan kosong. o (opsional): { sub, tone: 'ok', btn: { label, href } | { label, id } }. update-66: ikon dalam lingkaran + judul. */
function emptyHtml(icon, text, o) {
  if (icon === 'alert') Bug.text(text);
  o = o || {};
  var b = o.btn ? (o.btn.href ? '<a class="btn primary em-btn" href="' + esc(o.btn.href) + '">' + esc(o.btn.label) + '</a>' : '<button class="btn primary em-btn" type="button" id="' + esc(o.btn.id) + '">' + esc(o.btn.label) + '</button>') : '';
  // animasi muncul hanya sekali per halaman dibuka (bukan tiap gambar ulang, ketikan pencarian, atau sinkron)
  var k = ((Router.cur && Router.cur.key) || '') + '|' + text, still = EmSeen[k] || /cocok/i.test(text); EmSeen[k] = 1;
  return '<div class="empty' + (still ? ' still' : '') + '"><span class="em-ic' + (o.tone ? ' ' + o.tone : '') + '">' + ic(icon) + '</span><p class="em-t">' + esc(text) + '</p>' + (o.sub ? '<p class="em-s">' + esc(o.sub) + '</p>' : '') + b + '</div>';
}

/* ================= Ikon (garis) ================= */
function ic(name, cls) { return '<svg class="i ' + (cls || '') + '" viewBox="0 0 256 256" aria-hidden="true"><path d="' + (ICON[name] || ICON.file) + '"/></svg>'; }
/** Ikon menu: garis saat tidak aktif, terisi (fill) saat aktif. */
function icNav(name) { return ic(name, 'r') + '<svg class="i f" viewBox="0 0 256 256" aria-hidden="true"><path d="' + (ICON_FILL[name] || ICON[name] || ICON.file) + '"/></svg>'; }
function bigIc(name) { return '<svg class="big" viewBox="0 0 256 256" aria-hidden="true"><path d="' + (BIG[name] || BIG.document) + '"/></svg>'; }
function icEl(name, cls) { return el('span', { html: ic(name, cls), style: 'display:contents' }); }

/* ================= Penyimpanan permanen ================= */
var LS = {
  get: function (k, d) { try { var v = localStorage.getItem('ps_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem('ps_' + k, JSON.stringify(v)); } catch (e) { console.warn('storage penuh', e); } },
  del: function (k) { try { localStorage.removeItem('ps_' + k); } catch (e) { /* abaikan */ } }
};

/* ================= Event bus ================= */
var Bus = { h: {}, on: function (n, f) { (this.h[n] = this.h[n] || []).push(f); }, off: function (n, f) { this.h[n] = (this.h[n] || []).filter(function (x) { return x !== f; }); }, emit: function (n, d) { (this.h[n] || []).forEach(function (f) { try { f(d); } catch (e) { console.error(e); } }); } };

/* ================= Jembatan native (Android / Windows) ================= */
var Native = (function () {
  var pending = {}, seq = 0, kind = window.PSAndroid ? 'android' : (window.chrome && window.chrome.webview ? 'windows' : null);
  function send(m) { var s = JSON.stringify(m); if (kind === 'android') window.PSAndroid.postMessage(s); else if (kind === 'windows') window.chrome.webview.postMessage(s); }
  window.__psNative = function (m) {
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { return; } }
    if (m.event) return Bus.emit('native', m);
    var p = pending[m.id]; if (!p) return;
    if (m.progress != null) { if (p.onProgress) p.onProgress(m.progress); return; }
    delete pending[m.id];
    if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error || 'Perintah native gagal'));
  };
  if (kind === 'windows') window.chrome.webview.addEventListener('message', function (e) { window.__psNative(e.data); });
  return {
    kind: kind, available: !!kind,
    call: function (cmd, args, onProgress) {
      if (!kind) return Promise.reject(new Error('Fitur native tidak tersedia di browser'));
      return new Promise(function (resolve, reject) { var id = ++seq; pending[id] = { resolve: resolve, reject: reject, onProgress: onProgress }; send({ id: id, cmd: cmd, args: args || {} }); });
    },
    // update-48 (EXE): kirim File dari drag & drop agar aplikasi Windows mendapat path aslinya
    callWith: kind === 'windows' && window.chrome.webview.postMessageWithAdditionalObjects ? function (cmd, args, objs) {
      return new Promise(function (resolve, reject) {
        var id = ++seq; pending[id] = { resolve: resolve, reject: reject };
        try { window.chrome.webview.postMessageWithAdditionalObjects(JSON.stringify({ id: id, cmd: cmd, args: args || {} }), objs); }
        catch (e) { delete pending[id]; reject(e); }
      });
    } : null
  };
})();

/* APK v2.2+: halaman digambar sampai ke belakang jam/baterai; --sat = tinggi area itu. APK lama & browser: --sat 0. */
var Edge = {
  on: !!(window.PSAndroid && window.PSAndroid.edge),
  bottom: !!(window.PSAndroid && window.PSAndroid.edgeBottom),   // APK v2.4+: sampai ke belakang tombol navigasi HP
  setBottom: function (v) { document.documentElement.style.setProperty('--sab', (Number(v) || 0) + 'px'); },
  /** Jalankan setelah tampilan baru benar-benar tergambar, supaya ikon bawaan HP berganti bersamaan dengan halaman. */
  painted: function (fn) { requestAnimationFrame(function () { requestAnimationFrame(fn); }); },
  set: function (v) { document.documentElement.style.setProperty('--sat', (Number(v) || 0) + 'px'); }
};
if (Edge.on) { document.documentElement.classList.add('edge'); Edge.set(window.PSAndroid.edge()); Bus.on('native', function (m) { if (m.event === 'inset') { Edge.set(m.top); if (Edge.bottom && m.bottom != null) Edge.setBottom(m.bottom); } }); }
if (Edge.bottom) { document.documentElement.classList.add('edgeb'); Edge.setBottom(window.PSAndroid.edgeBottom()); }

/* ================= Sesi & meta perangkat ================= */
var S = { token: LS.get('token', null), device: LS.get('device', null), platform: Native.kind || 'web', fcm: '' };
if (!S.device) { S.device = (Native.kind || 'web') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); LS.set('device', S.device); }
function meta() { return { device: S.device, platform: S.platform, fcm: S.fcm, ua: navigator.userAgent.slice(0, 180) }; }

/* ================= Server contoh (update-91) =================
 * Username berawalan "demo." (akun pemeriksa Google Play) memakai server contoh yang terpisah penuh dari data PSCorp.
 * Berpindah server mengosongkan salinan data di perangkat, supaya data kedua server tidak pernah bercampur. */
var DEMO_URL = 'https://script.google.com/macros/s/AKfycbwq4pp8n2YTMiWSTULo-RqhOYQH2ecscTuY_4c4ikgyh3h49Lwqzu9z1K_mcz-HG0jY/exec';
var Demo = {
  real: CFG.API_URL,
  on: false,
  pick: function (username) {
    var want = !!DEMO_URL && /^demo\./i.test(String(username || '').trim());
    if (want === Demo.on) return Promise.resolve();
    Object.keys(localStorage).forEach(function (k) { if (/^ps_/.test(k) && k !== 'ps_device') localStorage.removeItem(k); });
    Outbox.q = []; Outbox.map = {}; Outbox.failed = []; Outbox.save();
    DB = emptyDb();
    if (want) LS.set('demo', 1);
    Demo.on = want; CFG.API_URL = want ? DEMO_URL : Demo.real;
    return Promise.all([IDB.clear('files'), IDB.clear('docs')].map(function (p) { return p.catch(function () {}); }));
  }
};
if (DEMO_URL && LS.get('demo', null)) { Demo.on = true; CFG.API_URL = DEMO_URL; }

/* ================= Pencatat galat otomatis (update-95) ================= */
/* Hanya kerusakan teknis: pesan, letaknya di kode, nama halaman, perangkat, versi. Isi formulir & chat tidak pernah ikut. */
var Bug = {
  seen: {}, t: null,
  skip: /ResizeObserver loop|^Script error|AbortError|aborted|NotAllowedError|play\(\)|Failed to fetch|Load failed|NetworkError|Loading chunk|The operation was/i,
  add: function (e, page) {
    try {
      if (!e || e.network || e.code) return;   // tanpa sinyal & pesan biasa dari server bukan kerusakan
      var m = (e.name && e.name !== 'Error' ? e.name + ': ' : '') + String(e.message || e);
      if (!m || Bug.skip.test(m)) return;
      var s = String(e.stack || '').split('\n').filter(function (l) { return /:\d+/.test(l) && l.indexOf(String(e.message)) < 0; }).slice(0, 4).map(function (l) { return l.trim().replace(/https?:\/\/[^/]+\//g, '').replace(/\?[^:)]*/g, ''); }).join('\n');
      var k = m + '|' + s.split('\n')[0], q = LS.get('errs', []), now = Date.now(), old = q.find(function (x) { return x.m + '|' + x.s.split('\n')[0] === k; });
      if (old) { old.n++; old.t = now; }
      else if (Bug.seen[k] && now - Bug.seen[k].t < 300000) { Bug.seen[k].n++; return; }   // baru saja dikirim: dihitung, dikirim nanti
      else if (q.length < 20) q.push({ m: m.slice(0, 300), s: s.slice(0, 600), p: page || String(location.hash).replace(/^#\/?/, '').split('/')[0] || 'beranda', v: String(CFG.UI_VERSION || ''), d: deviceLabel(), t: now, n: 1 + ((Bug.seen[k] || {}).n || 0) });
      Bug.seen[k] = { t: now, n: 0 };
      LS.set('errs', q); Bug.later();
    } catch (x) { /* pencatat tidak boleh menimbulkan galat baru */ }
  },
  /** Galat teknis yang sempat ditampilkan halaman sebagai pesan. */
  text: function (t) { if (/is not (defined|a function|iterable|an object)|Cannot (read|set) propert|undefined is not|null is not|Unexpected token|Maximum call stack|Invalid (Date|time value|array length)|Assignment to constant/i.test(String(t))) Bug.add({ message: String(t) }); },
  later: function () { clearTimeout(Bug.t); Bug.t = setTimeout(Bug.flush, 4000); },
  flush: function () {
    var q = LS.get('errs', []); if (!q.length || !S.token || Demo.on) return;
    var part = q.slice(0, 10);
    API.call('err.report', { list: part }).then(function () { LS.set('errs', LS.get('errs', []).slice(part.length)); if (q.length > 10) Bug.later(); })
      .catch(function (e) { if (!e.network && e.code !== 'BUSY') LS.set('errs', []); });   // tanpa sinyal: disimpan, dikirim saat tersambung
  }
};
window.addEventListener('error', function (ev) { if (ev.error) Bug.add(ev.error); });
window.addEventListener('unhandledrejection', function (ev) { if (ev.reason) Bug.add(ev.reason); });

/* ================= API ke GAS ================= */
var API = {
  /** ms: batas menunggu. Tanpa batas, jawaban yang hilang di jalan membuat tombol berputar terus (update-87). */
  post: function (body, ms) {
    if (!CFG.API_URL || CFG.API_URL.indexOf('__') === 0) return Promise.reject(Object.assign(new Error('URL API belum diatur (config.js)'), { network: true }));
    var ac = window.AbortController ? new AbortController() : null, tm = ac && setTimeout(function () { ac.abort(); }, ms || 180000);
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow', signal: ac ? ac.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) { clearTimeout(tm); return j; })
      .catch(function (e) { clearTimeout(tm); if (e instanceof SyntaxError || /^HTTP 5/.test(e.message)) Bug.add({ message: 'Server membalas halaman galat, bukan data' + (/^HTTP/.test(e.message) ? ' (' + e.message + ')' : '') }, 'aksi ' + String((body && body.action) || '')); var x = new Error('Tidak ada koneksi ke server'); x.network = true; x.cause = e; throw x; });
  },
  call: function (action, payload, ms) {
    return API.post({ action: action, token: S.token, payload: payload || {}, meta: meta() }, ms).then(function (r) {
      if (r && r.ok) return r.data;
      var e = new Error((r && r.error) || 'Terjadi kesalahan'); e.code = r && r.code; e.data = r && r.data;
      if (e.code === 'REMOTE_LOCK') Lock.show(e);
      else if ((e.code === 'REMOTE_END' || e.code === 'AUTH') && LS.get('home', null) && action !== 'auth.login') Remote.back('Remote workspace sudah berakhir');
      else if (e.code === 'AUTH' && action !== 'auth.login') App.logoutLocal(true);
      throw e;
    });
  },
  version: function () {
    return fetch(CFG.API_URL + '?api=v').then(function (r) { return r.json(); }).then(function (j) { return Number(j.v) || 0; });
  }
};

/* ================= Data lokal (persistent cache) & sinkron delta ================= */
function emptyDb() {
  return { uid: null, since: 0, v: 0, me: null, cfg: {}, companies: [], categories: [], services: [], favorites: [], cart: null, cartDocs: [], clients: [],
    staff: [], vehicles: [], trips: [], requests: {}, orders: {}, cycles: [], notifs: [], unread: 0, tasks: [], keu: null, rev: 0 };
}
var DB = LS.get('db', null) || emptyDb();
var APP_VERSION = '1.0.0';

/** Isi avatar: foto profil bila ada, selain itu inisial. */
function avatarHtml(name, photo) {
  return photo ? '<img src="' + esc(photo) + '" alt="" class="av-img">' : esc(initials(name));
}

/** Nama perangkat yang mudah dibaca. */
function deviceLabel() {
  var ua = navigator.userAgent || '';
  var os = /Android\s([\d.]+)/.test(ua) ? 'Android ' + RegExp.$1.split('.')[0] : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows NT/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  if (S.platform === 'android') {
    var model = (ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/) || [])[1];
    return 'Aplikasi PSCorp · ' + os + (model && model !== 'K' ? ' · ' + model.trim() : '');
  }
  if (S.platform === 'windows') return 'Aplikasi PSCorp · Windows';
  var br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  var pwa = window.matchMedia && window.matchMedia('(display-mode: standalone)').matches;
  return br + (os ? ' di ' + os : '') + (pwa ? ' (terpasang sebagai aplikasi)' : '');
}
var saveT = null;
/* ---------- Hari libur & hari kerja (sama dengan Holiday.gs di server) ---------- */
var HOL = {
  /** Peta yyyymmdd → nama libur yang berlaku untuk unit (kosong = semua unit). */
  map: function (unitId) {
    var m = {};
    (DB.holidays || []).forEach(function (h) { if (h.type !== 'internal' || !h.unitIds.length || !unitId || h.unitIds.indexOf(unitId) >= 0) m[h.day] = h.name; });
    return m;
  },
  /** Lama dalam hari kerja (Senin–Jumat, tanpa hari libur), zona WIB. */
  workDays: function (from, to, unitId) {
    from = Number(from); to = Number(to);
    if (!from || !to || to <= from) return 0;
    var hol = HOL.map(unitId), TZ = 7 * 3600e3, ms = 0;
    for (var s = Math.floor((from + TZ) / 864e5) * 864e5 - TZ, n = 0; s < to && n < 4000; n++, s += 864e5) {
      var d = new Date(s + TZ + 12 * 3600e3), day = d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(), w = d.getUTCDay();
      if (w === 0 || w === 6 || hol[day]) continue;
      ms += Math.max(0, Math.min(to, s + 864e5) - Math.max(from, s));
    }
    return ms / 864e5;
  }
};
function saveDb() { clearTimeout(saveT); saveT = setTimeout(function () { LS.set('db', DB); }, 150); }
function changed(what) { DB.rev++; saveDb(); Bus.emit('data', what || 'all'); }

function comp(id) { return DB.companies.find(function (c) { return c.id === id; }) || null; }
function svcById(id) { return DB.services.find(function (s) { return s.id === id; }) || null; }
function catName(id) { var c = DB.categories.find(function (x) { return x.id === id; }); return c ? c.name : ''; }
function reqList() { return Object.keys(DB.requests).map(function (k) { return DB.requests[k]; }).sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }); }
/** Rute pesanan support: "Kantor Alfa → Kota Bogor - 3 titik" (label area dibuat otomatis oleh server). */
function soRoute(o) { var n = (o.stops || []).length; return (o.fromArea || '') + (o.toArea ? ' → ' + o.toArea : '') + (n > 2 ? ' - ' + n + ' titik' : ''); }
/** Tipe layanan Unit Support (diatur di Builder; bila belum, ditebak dari nama layanan). */
function soType(s) { var t = s && s.jenisDefault; if (t === 'driver' || t === 'messenger' || t === 'kreatif') return t; return /driver|sopir|supir|antar jemput/i.test((s && s.name) || '') ? 'driver' : 'messenger'; }
function orderList() { return Object.keys(DB.orders).map(function (k) { return DB.orders[k]; }).sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }); }

var Sync = {
  running: null,
  setDot: function (st) { var d = $('#syncDot'); if (d) d.className = 'sync ' + (st || ''); },
  run: function (full) {
    if (!S.token) return Promise.resolve();
    if (Sync.running) return Sync.running;
    // data tema belum pernah diterima (HP sempat sinkron memakai tampilan lama): ambil lengkap sekali
    if (!full && DB.since && DB.themes === undefined && !Sync.healed) full = Sync.healed = true;
    Sync.setDot('busy');
    // tiap 30 menit (dan sekali saat aplikasi dibuka) cocokkan daftar ID dengan server
    var ids = !full && Date.now() - (Sync.idsAt || 0) > 30 * 60000;
    Sync.running = API.call('sync', { since: full ? 0 : DB.since, ids: ids ? 1 : 0 }, 120000).then(function (d) {
      if (ids) Sync.idsAt = Date.now();
      Sync.merge(d); if (LS.get('errs', []).length) Bug.later(); Sync.setDot(''); $('#offline').hidden = true; Lock.hide();
    }).catch(function (e) {
      Sync.setDot(e.network ? 'err' : '');
      if (e.network) $('#offline').hidden = false;
      throw e;
    }).finally(function () { Sync.running = null; });
    return Sync.running;
  },
  merge: function (d) {
    if (d.rst && LS.get('rst', 0) !== d.rst) {   // update-94: server sudah direset → simpanan & antrean lama di perangkat ini dibuang
      var seen = !!DB.since; LS.set('rst', d.rst);
      if (seen) { DB.requests = {}; DB.orders = {}; DB.notifs = []; DB.cart = null; Cart.dirty = false; Outbox.q = []; Outbox.map = {}; Outbox.failed = []; Outbox.save(); IDB.clear('files').catch(function () {}); if (window.App && App.wipe) App.wipe('', true); if (DB.me) LS.set('owner', DB.me.id); }
    }
    if (d.photo !== undefined) DB.photo = d.photo;
    ['me', 'cfg', 'companies', 'categories', 'services', 'favorites', 'clients', 'staff', 'vehicles', 'trips', 'cycles', 'tasks', 'cartDocs', 'infos', 'holidays', 'themes', 'keu', 'dana', 'danaKinds'].forEach(function (k) { if (d[k] !== undefined) DB[k] = d[k]; });
    if ((d.themes !== undefined || d.cfg !== undefined) && window.Theme) setTimeout(Theme.apply, 0);
    if (d.cart !== undefined && !Cart.dirty) DB.cart = d.cart;
    if (d.full) {
      Object.keys(DB.requests).forEach(function (k) { if (!DB.requests[k].pending) delete DB.requests[k]; });
      Object.keys(DB.orders).forEach(function (k) { if (!DB.orders[k].pending) delete DB.orders[k]; });
    }
    if (d.reqIds) Sync.prune(DB.requests, d.reqIds, 'det_');
    if (d.orderIds) Sync.prune(DB.orders, d.orderIds, 'ord_');
    (d.requests || []).forEach(function (r) { DB.requests[r.id] = r; });
    (d.orders || []).forEach(function (o) { DB.orders[o.id] = o; });
    if (d.notifs) {
      var m = {};
      DB.notifs.concat(d.notifs).forEach(function (n) { m[n.id] = Object.assign(m[n.id] || {}, n); });
      DB.notifs = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.createdAt - a.createdAt; }).slice(0, 50);   // sama dengan batas server
    }
    if (d.unread !== undefined) DB.unread = d.unread;
    DB.since = Number(d.now) - 3000; DB.v = Number(d.v) || DB.v;
    changed('sync');
  },
  /** Buang data tersimpan yang sudah tidak ada di server (kecuali yang masih menunggu terkirim). */
  prune: function (map, ids, cacheKey) {
    var keep = {}; ids.forEach(function (id) { keep[id] = 1; });
    Object.keys(map).forEach(function (k) {
      if (keep[k] || map[k].pending || /^(tmp|lu)/.test(k)) return;
      delete map[k]; LS.del(cacheKey + k);
    });
  },
  check: function () {
    if (!S.token || document.visibilityState !== 'visible') return;
    API.version().then(function (v) { $('#offline').hidden = true; if (v > DB.v) Sync.run(); }).catch(function () { $('#offline').hidden = false; });
  }
};

/* ================= Antrean perintah (optimistic UI + coba ulang) ================= */
/* Outbox (antrean offline) ada di offline.js */
window.addEventListener('online', function () { $('#offline').hidden = true; Bug.later(); Outbox.flush(); Sync.check(); });

/* ================= Keranjang (lokal dulu, disimpan ke server diam-diam) ================= */
var Cart = {
  dirty: false, t: null,
  get: function () { if (!DB.cart) DB.cart = { client: { name: '', address: '' }, items: [], docs: [] }; DB.cart.docs = DB.cart.docs || []; return DB.cart; },
  save: function () {
    Cart.dirty = true; changed('cart');
    clearTimeout(Cart.t);
    Cart.t = setTimeout(function () {
      API.call('cart.save', { cart: Cart.get() }).then(function () { Cart.dirty = false; }).catch(function () { setTimeout(Cart.save, 8000); });
    }, 700);
  },
  count: function () { return DB.cart && DB.cart.items ? DB.cart.items.length : 0; }
};

/* ================= Router dengan keep-alive ================= */
var Router = {
  routes: [], views: {}, cur: null, guard: null,
  add: function (re, page) { Router.routes.push([re, page]); },
  path: function () { return (location.hash || '').replace(/^#\/?/, '') || ''; },
  go: function (p) { if (Router.path() === p) Router.render(); else location.hash = '#/' + p; },
  render: function () {
    EmSeen = {};   // update-66: keadaan kosong beranimasi lagi setiap halaman dibuka
    var path = Router.path();
    if (!path) return Router.go(App.home());
    var hit = null;
    for (var i = 0; i < Router.routes.length; i++) { var m = path.match(Router.routes[i][0]); if (m) { hit = { page: Router.routes[i][1], params: m.slice(1).map(function (x) { return x == null ? '' : decodeURIComponent(x); }) }; break; } }
    if (!hit) return Router.go(App.home());
    var pg = hit.page;
    if (!pg.pub && !S.token) return Router.go('login');
    if (pg.pub && S.token) return Router.go(App.home());
    if (pg.roles && pg.roles.indexOf(DB.me && DB.me.role) < 0) { toast('Menu ini tidak tersedia untuk peran Anda', 'err'); return Router.go(App.home()); }
    document.body.classList.toggle('auth', !!pg.pub);
    if (Router.cur && Router.cur.el) { Router.cur.el.hidden = true; if (!Router.cur.page.keep) { Router.cur.el.remove(); delete Router.views[Router.cur.key]; } }
    var key = path;
    var v = Router.views[key];
    if (!v) {
      v = { key: key, page: pg, params: hit.params, el: el('section', { class: 'view', 'data-route': key }), rev: -1 };
      $('#views').append(v.el);
      Router.views[key] = v;
    }
    v.el.hidden = false;
    Router.cur = v;
    App.nav(path);
    if (v.rev !== DB.rev || !pg.keep) Router.paint(v); else if (pg.onShow) pg.onShow(v.el, v.params);
    Bus.emit('show', v);   // update-51: mis. animasi Dashboard diputar ulang tiap halaman dibuka
    if (!pg.keep) window.scrollTo(0, 0);
  },
  paint: function (v) {
    v.rev = DB.rev;
    try { var r = v.page.render(v.el, v.params, v); if (r && r.catch) r.catch(function (e) { v.el.innerHTML = emptyHtml('alert', e.message); }); }
    catch (e) { console.error(e); v.el.innerHTML = emptyHtml('alert', e.message); }
  },
  /** Data berubah → halaman yang tampil digambar ulang; halaman tersembunyi digambar saat dibuka lagi. */
  refresh: function () { var v = Router.cur; if (v && v.page.live !== false && v.rev !== DB.rev && !v.page.pub) Router.paint(v); },
  reset: function () { Object.keys(Router.views).forEach(function (k) { Router.views[k].el.remove(); }); Router.views = {}; Router.cur = null; }
};
Bus.on('data', function () { App.badges(); Router.refresh(); });
window.addEventListener('hashchange', function (e) {
  if (Router.guard && Router.guard()) {
    // kembalikan alamat tanpa memicu navigasi, lalu tanya dengan dialog aplikasi
    var target = location.hash, from = (e.oldURL || '').indexOf('#') >= 0 ? e.oldURL.slice(e.oldURL.indexOf('#')) : '#/';
    history.replaceState(null, '', from);
    confirmDlg('Perubahan belum disimpan. Tinggalkan halaman ini?', 'Tinggalkan', { title: 'Perubahan belum disimpan' }).then(function (yes) {
      if (yes) { Router.guard = null; location.hash = target; }
    });
    return;
  }
  Router.guard = null;
  Router.render();
});

/* ---------- Baris chip (filter/tab) bisa digeser: chip terpilih selalu terlihat ----------
 * Halaman menggambar ulang barisnya setelah chip ditekan, sehingga geseran kembali ke awal dan chip
 * terpilih yang ada di ujung kanan "hilang". Setelah setiap gambar ulang / klik, baris digeser ke chip aktif. */
var ChipKeep = (function () {
  var last = {};   // posisi geser terakhir per halaman+urutan baris
  function key(row) {
    var view = row.closest('.view'), rows = view ? Array.prototype.slice.call(view.querySelectorAll('.chips')) : [];
    return (view ? view.id || view.dataset.route || '' : '') + ':' + rows.indexOf(row);
  }
  function reveal(row, smooth) {
    if (!row || row.scrollWidth <= row.clientWidth + 2) return;
    var on = row.querySelector('.chip.on'), k = key(row);
    if (last[k] !== undefined && !smooth) row.scrollLeft = last[k];      // pulihkan posisi sebelumnya dulu
    if (on) {
      var l = on.offsetLeft - row.offsetLeft, r = l + on.offsetWidth, pad = 16;
      var target = l - pad < row.scrollLeft ? l - pad : r + pad > row.scrollLeft + row.clientWidth ? r + pad - row.clientWidth : null;
      if (target !== null) { if (smooth && row.scrollTo) row.scrollTo({ left: Math.max(0, target), behavior: 'smooth' }); else row.scrollLeft = Math.max(0, target); }
    }
    last[k] = row.scrollLeft;
  }
  function scan(root) { Array.prototype.forEach.call((root || document).querySelectorAll('.chips'), function (r) { if (!r._ck) { r._ck = 1; r.addEventListener('scroll', function () { last[key(r)] = r.scrollLeft; }, { passive: true }); reveal(r); } }); }
  var pending = false;
  function later() { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; scan(); }); }
  document.addEventListener('DOMContentLoaded', function () {
    var views = document.getElementById('views') || document.body;
    new MutationObserver(later).observe(views, { childList: true, subtree: true });
    later();
  });
  // halaman yang hanya mengganti kelas "on" tanpa menggambar ulang
  document.addEventListener('click', function (e) {
    var c = e.target.closest && e.target.closest('.chips .chip'); if (!c) return;
    setTimeout(function () { var row = c.isConnected ? c.parentNode : null; if (row) reveal(row, true); }, 0);
  }, true);
  return { reveal: reveal, scan: scan };
})();
