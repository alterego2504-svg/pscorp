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
function fmtIso(iso) { if (!iso) return '-'; var p = String(iso).split('-'); return Number(p[2]) + ' ' + BULAN[Number(p[1]) - 1] + ' ' + p[0]; }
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
function stChip(s, label) { return '<span class="' + stClass(s) + '">' + esc(label || s) + '</span>'; }

function toast(msg, type) {
  var t = el('div', { class: 'tst ' + (type || '') }, msg);
  $('#toast').append(t);
  setTimeout(function () { t.remove(); }, type === 'err' ? 4800 : 2600);
}
function modal(opt) {
  var box = el('div', { class: 'modal' + (opt.mini ? ' mini' : '') }, opt.title ? el('h3', null, opt.title) : null);
  if (opt.body) box.append(typeof opt.body === 'string' ? el('div', { html: opt.body }) : opt.body);
  var back = el('div', { class: 'mback' + (opt.mini ? ' center' : ''), onclick: function (e) { if (e.target === back && !opt.sticky) close(); } }, box);
  function close() { back.remove(); if (opt.onClose) opt.onClose(); }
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
      var miss = fields.find(function (f) { return f.required && !String(vals[f.key] || '').trim(); });
      if (miss) return toast(miss.label + ' wajib diisi', 'err');
      done = true; res(vals); c();
    } }] });
  });
}
function busy(btn, on) { if (!btn) return; btn.disabled = on; if (on) { btn.dataset.t = btn.innerHTML; btn.innerHTML = '<span class="spin" style="width:18px;height:18px;border-width:2px"></span>'; } else if (btn.dataset.t) btn.innerHTML = btn.dataset.t; }
function loadingHtml() { return '<div class="loading"><div class="spin"></div></div>'; }
function emptyHtml(icon, text) { return '<div class="empty">' + ic(icon) + '<p>' + esc(text) + '</p></div>'; }

/* ================= Ikon (garis) ================= */
var ICON = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', clipboard: 'M9 4h6v3H9zM7 5H5v16h14V5h-2M9 12h6M9 16h4', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  activity: 'M3 12h4l3-8 4 16 3-8h4', task: 'M4 4h16v16H4zM8 12l3 3 5-6', bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0', cart: 'M3 4h2l2.5 11h10L20 7H6.5M9 20a1 1 0 100-2 1 1 0 000 2zM17 20a1 1 0 100-2 1 1 0 000 2z',
  moon: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z', sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6L4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 100-10 5 5 0 000 10z',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5', heart: 'M12 20s-7-4.5-9-9a5 5 0 019-3 5 5 0 019 3c-2 4.5-9 9-9 9z', filter: 'M4 6h16M7 12h10M10 18h4',
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M5 12l7 7 7-7', upload: 'M12 16V4M6 10l6-6 6 6M4 20h16', download: 'M12 4v12M6 10l6 6 6-6M4 20h16',
  file: 'M6 2h8l4 4v16H6zM14 2v4h4M9 13h6M9 17h6', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0', users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M18 14a6 6 0 014 7',
  truck: 'M2 6h12v10H2zM14 9h4l3 4v3h-7M6 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z', car: 'M5 11l2-5h10l2 5M3 11h18v6H3zM7 20v-3M17 20v-3M7 14h.01M17 14h.01',
  building: 'M4 21V5l8-3v19M12 8h8v13M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2M2 21h20', settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .3-1.5-1.5L17 5l-3-1-1 2h-2L10 4 7 5l.5 2L6 8.5 4 8l-1 3 2 1v1l-2 1 1 3 2-.3L7.5 17 7 19l3 1 1-2h2l1 2 3-1-.5-2 1.5-1.5 2 .3 1-3-2-1z',
  layers: 'M12 2l10 5-10 5L2 7zM2 12l10 5 10-5M2 17l10 5 10-5', plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6L6 18', edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2', pin: 'M12 21s-7-6-7-11a7 7 0 0114 0c0 5-7 11-7 11zM12 12a2 2 0 100-4 2 2 0 000 4z', flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  send: 'M21 3L3 11l7 2 2 7zM10 13l11-10', play: 'M7 4l13 8-13 8z', swap: 'M4 8h14l-4-4M20 16H6l4 4', check: 'M4 12l5 5L20 6', alert: 'M12 3l10 18H2zM12 10v5M12 18h.01', pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  refresh: 'M20 11a8 8 0 10-2 6M20 4v7h-7', logout: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10', calendar: 'M4 6h16v15H4zM4 10h16M8 3v4M16 3v4', box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  store: 'M4 10v10h16V10M3 4h18l-1 6a3 3 0 01-6 0 3 3 0 01-4 0 3 3 0 01-6 0zM10 20v-5h4v5', history: 'M3 12a9 9 0 103-6.7L3 8M3 3v5h5M12 7v5l4 2', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  sheet: 'M4 3h16v18H4zM4 9h16M4 15h16M10 3v18', lock: 'M5 11h14v10H5zM8 11V7a4 4 0 018 0v4M12 15v2', camera: 'M3 8h4l2-3h6l2 3h4v12H3zM12 17a4 4 0 100-8 4 4 0 000 8z', archive: 'M3 4h18v5H3zM5 9v11h14V9M10 13h4', megaphone: 'M3 10v4h3l7 4V6L6 10H3zM16 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12', folder: 'M3 6h6l2 2h10v11H3z', hdd: 'M3 13h18v7H3zM5 13l3-8h8l3 8M7 17h.01M11 17h.01', users: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM22 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8', key: 'M15 7a4 4 0 11-3.5 6L5 19.5V22H2v-3l7.5-7.5A4 4 0 0115 7zM16 8h.01', bolt: 'M13 2L4 14h7l-1 8 9-12h-7z', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  copy: 'M8 8h12v12H8zM4 16V4h12', chat: 'M4 5h16v11H9l-5 4z', route: 'M6 19a2 2 0 100-4 2 2 0 000 4zM18 9a2 2 0 100-4 2 2 0 000 4zM6 15V9a4 4 0 014-4h4M18 9v6a4 4 0 01-4 4h-4'
};
var BIG = {
  certificate: 'M3 5h14v11H3zM6 9h6M6 12h4M17 9a3 3 0 110 6 3 3 0 010-6zM15.5 14.5L15 20l2-1 2 1-.5-5.5', leaf: 'M5 19c0-9 6-14 15-15-1 9-6 15-15 15zM5 19l8-8',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5', helmet: 'M3 17h18M5 17a7 7 0 0114 0M10 10V6h4v4M4 20h16', bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  flame: 'M12 22c4 0 7-3 7-7 0-5-5-7-5-12-3 2-4 5-4 7-1-1-2-2-2-3-2 2-3 5-3 8 0 4 3 7 7 7z', badge: 'M12 2l2.4 2 3-.4.9 3 2.7 1.5-1 2.9 1 2.9-2.7 1.5-.9 3-3-.4L12 22l-2.4-2-3 .4-.9-3L3 15.9l1-2.9-1-2.9L5.7 8.6l.9-3 3 .4zM8.5 12l2.5 2.5 4.5-5',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.5a4 4 0 010 7.5M18 14a6 6 0 014 7', chat: 'M3 5h13v9H8l-5 4zM9 14v2h7l5 4V9h-5', building: 'M4 21V5l8-3v19M12 8h8v13M7 8h2M7 12h2M7 16h2M15 12h2M15 16h2M2 21h20',
  document: 'M6 2h8l4 4v16H6zM14 2v4h4M9 13h6M9 17h6', truck: 'M2 7h12v9H2zM14 10h4l3 3.5V16h-7M6 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  car: 'M5 11l2-5h10l2 5M3 11h18v6H3zM7 20v-3M17 20v-3', briefcase: 'M3 7h18v13H3zM8 7V4h8v3M3 13h18', award: 'M12 14a6 6 0 100-12 6 6 0 000 12zM8.5 13L7 22l5-3 5 3-1.5-9', book: 'M4 4h7a3 3 0 013 3v14a2 2 0 00-2-2H4zM20 4h-6a3 3 0 00-3 3'
};
function ic(name, cls) { return '<svg class="i ' + (cls || '') + '" viewBox="0 0 24 24"><path d="' + (ICON[name] || ICON.file) + '"/></svg>'; }
function bigIc(name) { return '<svg class="big" viewBox="0 0 24 24"><path d="' + (BIG[name] || BIG.document) + '"/></svg>'; }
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
    }
  };
})();

/* ================= Sesi & meta perangkat ================= */
var S = { token: LS.get('token', null), device: LS.get('device', null), platform: Native.kind || 'web', fcm: '' };
if (!S.device) { S.device = (Native.kind || 'web') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); LS.set('device', S.device); }
function meta() { return { device: S.device, platform: S.platform, fcm: S.fcm, ua: navigator.userAgent.slice(0, 180) }; }

/* ================= API ke GAS ================= */
var API = {
  post: function (body) {
    if (!CFG.API_URL || CFG.API_URL.indexOf('__') === 0) return Promise.reject(Object.assign(new Error('URL API belum diatur (config.js)'), { network: true }));
    return fetch(CFG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .catch(function (e) { var x = new Error('Tidak ada koneksi ke server'); x.network = true; x.cause = e; throw x; });
  },
  call: function (action, payload) {
    return API.post({ action: action, token: S.token, payload: payload || {}, meta: meta() }).then(function (r) {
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
    staff: [], vehicles: [], requests: {}, orders: {}, cycles: [], notifs: [], unread: 0, tasks: [], rev: 0 };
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
function saveDb() { clearTimeout(saveT); saveT = setTimeout(function () { LS.set('db', DB); }, 150); }
function changed(what) { DB.rev++; saveDb(); Bus.emit('data', what || 'all'); }

function comp(id) { return DB.companies.find(function (c) { return c.id === id; }) || null; }
function svcById(id) { return DB.services.find(function (s) { return s.id === id; }) || null; }
function catName(id) { var c = DB.categories.find(function (x) { return x.id === id; }); return c ? c.name : ''; }
function reqList() { return Object.keys(DB.requests).map(function (k) { return DB.requests[k]; }).sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }); }
function orderList() { return Object.keys(DB.orders).map(function (k) { return DB.orders[k]; }).sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }); }

var Sync = {
  running: null,
  setDot: function (st) { var d = $('#syncDot'); if (d) d.className = 'sync ' + (st || ''); },
  run: function (full) {
    if (!S.token) return Promise.resolve();
    if (Sync.running) return Sync.running;
    Sync.setDot('busy');
    Sync.running = API.call('sync', { since: full ? 0 : DB.since }).then(function (d) {
      Sync.merge(d); Sync.setDot(''); $('#offline').hidden = true; Lock.hide();
    }).catch(function (e) {
      Sync.setDot(e.network ? 'err' : '');
      if (e.network) $('#offline').hidden = false;
      throw e;
    }).finally(function () { Sync.running = null; });
    return Sync.running;
  },
  merge: function (d) {
    if (d.photo !== undefined) DB.photo = d.photo;
    ['me', 'cfg', 'companies', 'categories', 'services', 'favorites', 'clients', 'staff', 'vehicles', 'cycles', 'tasks', 'cartDocs', 'infos'].forEach(function (k) { if (d[k] !== undefined) DB[k] = d[k]; });
    if (d.cart !== undefined && !Cart.dirty) DB.cart = d.cart;
    if (d.full) {
      Object.keys(DB.requests).forEach(function (k) { if (!DB.requests[k].pending) delete DB.requests[k]; });
      Object.keys(DB.orders).forEach(function (k) { if (!DB.orders[k].pending) delete DB.orders[k]; });
    }
    (d.requests || []).forEach(function (r) { DB.requests[r.id] = r; });
    (d.orders || []).forEach(function (o) { DB.orders[o.id] = o; });
    if (d.notifs) {
      var m = {};
      DB.notifs.concat(d.notifs).forEach(function (n) { m[n.id] = Object.assign(m[n.id] || {}, n); });
      DB.notifs = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.createdAt - a.createdAt; }).slice(0, 100);
    }
    if (d.unread !== undefined) DB.unread = d.unread;
    DB.since = Number(d.now) - 3000; DB.v = Number(d.v) || DB.v;
    changed('sync');
  },
  check: function () {
    if (!S.token || document.visibilityState !== 'visible') return;
    API.version().then(function (v) { $('#offline').hidden = true; if (v > DB.v) Sync.run(); }).catch(function () { $('#offline').hidden = false; });
  }
};

/* ================= Antrean perintah (optimistic UI + coba ulang) ================= */
/* Outbox (antrean offline) ada di offline.js */
window.addEventListener('online', function () { $('#offline').hidden = true; Outbox.flush(); Sync.check(); });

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
      v = { key: key, page: pg, params: hit.params, el: el('section', { class: 'view' }), rev: -1 };
      $('#views').append(v.el);
      Router.views[key] = v;
    }
    v.el.hidden = false;
    Router.cur = v;
    App.nav(path);
    if (v.rev !== DB.rev || !pg.keep) Router.paint(v); else if (pg.onShow) pg.onShow(v.el, v.params);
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
