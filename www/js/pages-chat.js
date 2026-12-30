/* PSCorp — update-48: Diskusi per pengajuan/pesanan, dan Bagikan ke PSCorp (APK). */
'use strict';

/* ================= Diskusi ================= */
var ChatCache = {};          // 'req:id' → { msgs, docs, people, closed, at }
var ChatOpen = null;         // buka tab Diskusi setelah detail tergambar (dari notifikasi)
var ChatLive = null;         // panel Diskusi yang sedang tampil (untuk penyegaran)
var ChatDraft = {};          // draf per diskusi: tetap ada walau detail digambar ulang
var CH_AVC = ['#9b2c2c', '#1d4e89', '#16794a', '#6b3fa0', '#9a5b00', '#2c6e7f'];
function chAv(name) {
  var n = String(name || '?'), h = 0; for (var i = 0; i < n.length; i++) h = (h + n.charCodeAt(i)) % 997;
  var ini = n.split(/\s+/).filter(String).map(function (x) { return x[0]; }).slice(0, 2).join('').toUpperCase();
  return el('span', { class: 'ch-av', style: 'background:' + CH_AVC[h % CH_AVC.length] }, ini || '?');
}
function chRole(code) { var r = (typeof ROLES !== 'undefined' ? ROLES : []).find(function (x) { return x[0] === code; }); return r ? r[1] : (code || ''); }
function chSeen(key, n) { var m = LS.get('chatSeen', {}); if (n == null) return Number(m[key] || 0); m[key] = n; LS.set('chatSeen', m); }
function chTime(ms) { var d = new Date(Number(ms)); return (d.getHours() < 10 ? '0' : '') + d.getHours() + '.' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes(); }
function chDay(ms) {
  var d = new Date(Number(ms)), t = new Date(), y = new Date(Date.now() - 864e5);
  var same = function (a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); };
  return same(d, t) ? 'Hari ini' : same(d, y) ? 'Kemarin' : fmtDate(ms);
}
function chText(m, people) {
  var h = esc(m.text || '').replace(/\n/g, '<br>');
  var names = (m.mentions || []).map(function (id) { var p = (people || []).find(function (x) { return x.id === id; }); return p ? p.name : (id === (DB.me || {}).id ? DB.me.name : ''); }).filter(String);
  names.sort(function (a, b) { return b.length - a.length; }).forEach(function (n) {
    var en = esc('@' + n), sh = esc('@' + n.split(' ')[0]);
    h = h.split(en).join('<b class="ch-at">' + en + '</b>');
    if (h.indexOf('<b class="ch-at">' + sh) < 0) h = h.split(sh).join('<b class="ch-at">' + sh + '</b>');
  });
  return h.replace(/(^|[\s>])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" class="ch-link" data-ext="1">$2</a>');
}

/** Panel Diskusi. o: { kind, refId, n }. Mengembalikan { el, load, badge(n) }. */
function chatPane(o, onBadge) {
  var key = o.kind + ':' + o.refId, me = (DB.me || {}).id;
  var list = el('div', { class: 'ch-list', role: 'log', 'aria-live': 'polite' });
  var atts = el('div', { class: 'ch-atts' });
  var ta = el('textarea', { class: 'ch-in', rows: 1, placeholder: 'Tulis pesan', maxlength: 2000, 'aria-label': 'Pesan chat' });
  var men = el('div', { class: 'ch-men', hidden: true, role: 'listbox' });
  var draft = ChatDraft[key] || (ChatDraft[key] = { text: '', pend: [], mentioned: {}, focus: false });
  var pend = draft.pend, mentioned = draft.mentioned, loaded = false, loading = false, state = ChatCache[key] || null;
  ta.value = draft.text;
  var sendBtn = el('button', { class: 'ch-send', type: 'button', 'aria-label': 'Kirim', html: ic('send') });
  var attBtn = el('button', { class: 'ch-attb', type: 'button', 'aria-label': 'Lampirkan berkas', html: ic('clip') });
  var comp = el('div', { class: 'ch-comp' }, attBtn, ta, sendBtn);
  var closedNote = el('div', { class: 'ch-closed', hidden: true }, 'Chat ditutup karena pengajuan/pesanan tidak aktif.');
  var card = el('section', { class: 'dt-card ch-card' }, list, atts, men, closedNote, comp);

  function people() { return (state && state.people) || []; }
  function docOf(id) { return ((state && state.docs) || []).find(function (d) { return d.id === id; }); }
  function draw() {
    list.innerHTML = '';
    var msgs = (state && state.msgs) || [];
    if (!loaded && !state) { list.append(el('div', { class: 'ch-empty' }, loading ? 'Memuat chat…' : '')); return; }
    if (!msgs.length) list.append(el('div', { class: 'ch-empty' }, 'Belum ada chat.'));
    var lastDay = '';
    msgs.forEach(function (m) {
      var day = chDay(m.createdAt);
      if (day !== lastDay) { list.append(el('div', { class: 'ch-day' }, day)); lastDay = day; }
      var mine = m.userId === me;
      var files = (m.docIds || []).map(function (id) {
        var d = docOf(id) || (m._files || []).find(function (f) { return f.id === id; });
        if (!d) return null;
        var fb = el('button', { class: 'ch-file', type: 'button', onclick: function (e) { if (d.fileId || d.mime) downloadDoc(d, e.currentTarget); } }, icEl('file', 'sm'), el('span', null, d.name), d.size ? el('small', null, fmtSize(d.size)) : null);
        var wa = !m.pending && d.id && !/^lu/.test(d.id) ? Wa.btn(d, 'ch-wa') : null;
        return wa ? el('div', { class: 'ch-frow' }, fb, wa) : fb;
      }).filter(Boolean);
      var bub = el('div', { class: 'ch-bub' + (m.deleted ? ' del' : ''), html: m.deleted ? '<i>Pesan dihapus</i>' : chText(m, people()) });
      if (mine && !m.deleted && !m.pending) bub.addEventListener('click', function (e) {
        if (e.target.closest('a')) return;
        confirmDlg('Hapus pesan ini?', 'Hapus').then(function (yes) {
          if (!yes) return;
          m.deleted = true; m.text = ''; m.docIds = []; draw();
          API.call('chat.del', { id: m.id }).catch(function (er) { toast(er.message, 'err'); refresh(); });
        });
      });
      list.append(el('div', { class: 'ch-msg' + (mine ? ' me' : '') + (m.pending ? ' pend' : '') + (m.failed ? ' fail' : '') }, chAv(m.userName),
        el('div', { class: 'ch-body' },
          el('div', { class: 'ch-meta' }, el('b', null, mine ? 'Anda' : m.userName), ' · ' + chRole(m.userRole) + ' · ' + (m.pending ? (m.failed ? 'gagal terkirim' : 'mengirim…') : chTime(m.createdAt))),
          m.text || m.deleted ? bub : null, files.length ? el('div', { class: 'ch-files' }, files) : null)));
    });
    list.querySelectorAll('a[data-ext]').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); if (typeof GEO !== 'undefined' && GEO.open) GEO.open(a.href); else window.open(a.href, '_blank'); }); });
    var closed = !!(state && state.closed);
    closedNote.hidden = !closed; comp.hidden = closed;
    setTimeout(function () { list.scrollTop = list.scrollHeight; }, 0);
  }
  function badge() {
    var n = state ? state.msgs.length : o.n, seen = chSeen(key), u = Math.max(0, n - seen);
    if (onBadge) onBadge(u);
  }
  function refresh() {
    if (loading) return Promise.resolve();
    loading = true; if (!state) draw();
    return API.call('chat.list', { kind: o.kind, refId: o.refId }).then(function (d) {
      var local = state ? state.msgs.filter(function (m) { return m.pending; }) : [];
      state = ChatCache[key] = { msgs: d.msgs.concat(local.filter(function (m) { return !d.msgs.some(function (x) { return x.id === m.id; }); })), docs: d.docs || [], people: d.people || [], closed: d.closed, at: Date.now() };
      loaded = true; loading = false;
      if (pane.visible()) chSeen(key, state.msgs.length);
      draw(); badge();
    }).catch(function (e) {
      loading = false;
      if (!state) { list.innerHTML = ''; list.append(el('div', { class: 'ch-empty' }, e.network ? 'Chat butuh koneksi internet.' : e.message)); }
    });
  }
  /* ---------- lampiran ---------- */
  function drawAtts() {
    atts.innerHTML = '';
    pend.forEach(function (a) {
      atts.append(el('div', { class: 'ch-chip' }, icEl(a.mime && /^image/.test(a.mime) ? 'image' : 'file', 'sm'), el('span', null, a.name), el('small', null, fmtSize(a.size)),
        el('button', { type: 'button', 'aria-label': 'Hapus lampiran', html: ic('x', 'sm'), onclick: function () { pend = draft.pend = pend.filter(function (x) { return x !== a; }); if (a.id && Outbox.isLocal(a.id)) Outbox.cancel(a.id); drawAtts(); } })));
    });
    atts.hidden = !pend.length;
  }
  function addFiles(l) {
    if (state && state.closed) return;
    l.forEach(function (f) {
      if (f.size > 25 * 1048576) return toast(f.name + ': lampiran chat maksimal 25 MB', 'err');
      if (pend.length >= 10) return toast('Maksimal 10 lampiran per pesan', 'err');
      var a = { name: f.name, size: f.size, mime: f.mime, id: null };
      pend.push(a); drawAtts();
      Outbox.upload(f, { type: 'chat', kind: o.kind, refId: o.refId }, 'Lampiran chat ' + f.name).then(function (id) { a.id = id; }).catch(function (e) { toast(f.name + ': ' + e.message, 'err'); pend = draft.pend = pend.filter(function (x) { return x !== a; }); drawAtts(); });
    });
    ta.focus();
  }
  attBtn.onclick = function () { pickFiles(true).then(addFiles).catch(function (e) { toast(e.message, 'err'); }); };
  dropZone(card, addFiles, { label: 'Lepas untuk melampirkan ke chat', focus: true });
  /* ---------- sebut (@) ---------- */
  var menQ = null, menSel = 0, menList = [];
  function caretToken() { var v = ta.value.slice(0, ta.selectionStart || 0), m = v.match(/(^|\s)@([^\s@]{0,30})$/); return m ? { q: m[2], at: v.length - m[2].length - 1 } : null; }
  function drawMen() {
    var t = caretToken();
    if (!t) { men.hidden = true; menQ = null; return; }
    var q = t.q.toLowerCase();
    var ws = function (p) { return p.name.toLowerCase().split(/\s+/).some(function (w) { return w.indexOf(q) === 0; }); };
    menList = people().filter(function (p) { return !q || ws(p); }).concat(people().filter(function (p) { return q && !ws(p) && p.name.toLowerCase().indexOf(q) >= 0; })).slice(0, 6);
    if (!menList.length) { men.hidden = true; return; }
    menQ = t; menSel = Math.min(menSel, menList.length - 1);
    men.innerHTML = '';
    men.append(el('div', { class: 'ch-menh' }, 'Sebut di chat ini'));
    menList.forEach(function (p, i) {
      men.append(el('button', { type: 'button', class: 'ch-mi' + (i === menSel ? ' on' : ''), role: 'option', onmousedown: function (e) { e.preventDefault(); pickMen(p); } },
        chAv(p.name), el('div', null, el('b', null, p.name), el('small', null, p.roleLabel + (p.unit ? ' · ' + p.unit : '')))));
    });
    men.hidden = false;
  }
  function pickMen(p) {
    var t = menQ || caretToken(); if (!t) return;
    var v = ta.value, end = ta.selectionStart || v.length, ins = '@' + p.name + ' ';
    ta.value = v.slice(0, t.at) + ins + v.slice(end);
    var pos = t.at + ins.length; ta.setSelectionRange(pos, pos);
    mentioned[p.id] = p.name; draft.text = ta.value; men.hidden = true; menQ = null; grow(); ta.focus();
  }
  function grow() { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; }
  ta.addEventListener('input', function () { draft.text = ta.value; grow(); drawMen(); });
  ta.addEventListener('focus', function () { draft.focus = true; });
  ta.addEventListener('keydown', function (e) {
    if (!men.hidden && menList.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); menSel = (menSel + 1) % menList.length; drawMen(); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); menSel = (menSel - 1 + menList.length) % menList.length; drawMen(); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMen(menList[menSel]); return; }
      if (e.key === 'Escape') { men.hidden = true; return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && (e.ctrlKey || e.metaKey || window.matchMedia('(min-width:900px)').matches)) { e.preventDefault(); send(); }
  });
  ta.addEventListener('blur', function () { setTimeout(function () { men.hidden = true; if (ta.isConnected && document.activeElement !== ta) draft.focus = false; }, 150); });
  /* ---------- kirim ---------- */
  function send() {
    var text = ta.value.trim();
    var files = pend.filter(function (a) { return a.id; });
    if (pend.some(function (a) { return !a.id; })) return toast('Tunggu lampiran selesai disiapkan', 'err');
    if (!text && !files.length) return;
    var ids = Object.keys(mentioned).filter(function (id) { return text.indexOf('@' + mentioned[id]) >= 0; });
    var id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var m = { id: id, userId: me, userName: (DB.me || {}).name, userRole: (DB.me || {}).role, text: text, mentions: ids, docIds: files.map(function (a) { return a.id; }),
      _files: files.map(function (a) { return { id: a.id, name: a.name, size: a.size }; }), createdAt: Date.now(), pending: true };
    if (!state) state = ChatCache[key] = { msgs: [], docs: [], people: [], closed: false, at: 0 };
    state.msgs.push(m);
    ta.value = ''; grow(); pend = draft.pend = []; mentioned = draft.mentioned = {}; draft.text = ''; drawAtts(); draw();
    Outbox.push('chat.send', { kind: o.kind, refId: o.refId, id: id, text: text, mentions: ids, docIds: m.docIds }, 'Pesan chat').then(function (res) {
      var i = state.msgs.indexOf(m); if (i >= 0) state.msgs[i] = res;
      chSeen(key, state.msgs.length);
      refreshDocs(res); draw();
    }).catch(function (e) { m.failed = true; draw(); toast(e.message, 'err'); });
  }
  function refreshDocs(res) { if (res && (res.docIds || []).length) refresh(); }
  sendBtn.onclick = send;
  var pane = {
    el: card, key: key, kind: o.kind, refId: o.refId,
    visible: function () { return card.isConnected && card.offsetParent !== null && (function () { var r = card.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth; })(); },
    load: function () {
      ChatLive = pane;
      if (state) { draw(); chSeen(key, state.msgs.length); badge(); }
      if (!state || Date.now() - state.at > 8000) return refresh();
      return Promise.resolve();
    },
    refresh: refresh
  };
  drawAtts(); draw(); badge();
  if (draft.text) setTimeout(grow, 0);
  if (draft.focus) setTimeout(function () { if (pane.visible()) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }, 60);
  return pane;
}
// notifikasi masuk / aplikasi kembali dibuka: segarkan diskusi yang sedang tampil
Bus.on('native', function (m) { if ((m.event === 'push' || m.event === 'resume') && ChatLive && ChatLive.visible()) ChatLive.refresh(); });
document.addEventListener('visibilitychange', function () { if (!document.hidden && ChatLive && ChatLive.visible()) ChatLive.refresh(); });

/** chat/req/<id> atau chat/so/<id> (dari notifikasi): buka detail lalu tab Diskusi. */
var PageChatGo = { render: function (v, p) {
  ChatOpen = p[0] + ':' + p[1];
  location.replace('#/' + (p[0] === 'so' ? 'so/' : 'req/') + p[1]);
} };

/* ================= Bagikan ke PSCorp (APK) ================= */
var Share = {
  list: function () { return LS.get('share_pending', []); },
  set: function (l) { LS.set('share_pending', l || []); if (!(l || []).length) LS.set('share_mode', ''); Share.bar(); },
  forNew: function () { return Share.list().length > 0 && LS.get('share_mode', '') === 'new'; },
  /** Berkas untuk pengajuan baru dipakai oleh kartu Dokumen persyaratan saat checkout. */
  consume: function (fn) { var l = Share.list(); Share.set([]); if (l.length) setTimeout(function () { fn(l); toast(l.length + ' berkas dari aplikasi lain ditambahkan ke Dokumen persyaratan', 'ok'); }, 0); },
  take: function () {
    if (Native.kind !== 'android' || !S.token) return;
    Native.call('share.take').then(function (l) {
      if (!l || !l.length) return;
      return prepUpload(l).then(function (p) {
        Share.set(Share.list().concat(p)); LS.set('share_mode', '');
        Router.go('share');
      });
    }).catch(function () { /* APK lama */ });
  },
  bar: function () {
    var b = document.getElementById('shareBar');
    var show = Share.forNew() && !/^#\/(share|cart|checkout)/.test(location.hash);
    if (!show) { if (b) b.remove(); clearTimeout(Share._t); return; }
    var fresh = !b;
    if (!b) {
      b = el('div', { id: 'shareBar', class: 'share-bar', role: 'status' });
      document.body.append(b);
      Share.drag(b);
    }
    var n = Share.list().length;
    b.innerHTML = '';
    b.append(icEl('clip', 'sm'), el('b', { class: 'sb-n' }, String(n)), el('span', null, n + ' berkas menunggu dilampirkan ke pengajuan baru'),
      el('button', { type: 'button', onclick: function (e) { e.stopPropagation(); confirmDlg('Batalkan lampiran dari aplikasi lain?', 'Batalkan lampiran').then(function (yes) { if (yes) Share.set([]); }); } }, 'Batalkan'),
      el('button', { type: 'button', class: 'sb-min', 'aria-label': 'Kecilkan', html: ic('down', 'sm'), onclick: function (e) { e.stopPropagation(); Share.mini(true); } }));
    Share.place(b);
    // bilah lengkap tampil sebentar, lalu menyusut menjadi bulatan mengambang
    if (fresh && !Share._mini) { clearTimeout(Share._t); Share._t = setTimeout(function () { Share.mini(true); }, 3500); }
  },
  /** Bulatan mengambang: true = kecil, false = bilah lengkap. */
  mini: function (on) {
    Share._mini = on; clearTimeout(Share._t);
    var b = document.getElementById('shareBar'); if (!b) return;
    Share.place(b);
    b.classList.remove('anim'); void b.offsetWidth; b.classList.add('anim');
    if (!on) Share._t = setTimeout(function () { Share.mini(true); }, 5000);
  },
  place: function (b) {
    var pos = LS.get('share_bubble') || {};
    b.classList.toggle('mini', !!Share._mini);
    b.classList.toggle('l', pos.side === 'l');
    b.style.top = Share._mini ? Share.clampY(pos.y == null ? innerHeight * 0.55 : pos.y) + 'px' : '';
  },
  clampY: function (y) {
    var cs = getComputedStyle(document.documentElement);
    var top = (parseFloat(cs.getPropertyValue('--sat')) || 0) + 72, bot = (parseFloat(cs.getPropertyValue('--navc')) || 56) + (parseFloat(cs.getPropertyValue('--sab')) || 0) + 70;
    return Math.max(top, Math.min(innerHeight - bot, y));
  },
  drag: function (b) {
    var st = null;
    b.addEventListener('pointerdown', function (e) {
      if (!Share._mini) return;
      st = { x: e.clientX, y: e.clientY, top: b.getBoundingClientRect().top, moved: false };
      b.setPointerCapture(e.pointerId);
    });
    b.addEventListener('pointermove', function (e) {
      if (!st) return;
      var dx = e.clientX - st.x, dy = e.clientY - st.y;
      if (!st.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      st.moved = true; b.classList.add('drag');
      b.style.top = Share.clampY(st.top + dy) + 'px';
      b.style.left = Math.max(4, Math.min(innerWidth - 56, e.clientX - 26)) + 'px'; b.style.right = 'auto';
    });
    var end = function (e) {
      if (!st) return;
      var moved = st.moved; st = null; b.classList.remove('drag');
      if (!moved) { Share.mini(false); return; }
      // lepas: menempel ke tepi terdekat (kiri/kanan)
      var r = b.getBoundingClientRect();
      LS.set('share_bubble', { side: (r.left + r.width / 2) < innerWidth / 2 ? 'l' : 'r', y: r.top });
      b.style.left = ''; b.style.right = '';
      Share.place(b);
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
  }
};
Bus.on('native', function (m) { if (m.event === 'share') Share.take(); if (m.event === 'resume') Share.take(); });
window.addEventListener('hashchange', function () { Share.bar(); });
setTimeout(function () { Share.take(); Share.bar(); }, 1500);

function shReqSide(r) {
  var u = DB.me || {};
  return ((u.role === 'marketing' || u.role === 'marketing_uk') && r.createdBy === u.id) || (u.role === 'admin_uu' && r.companyId === u.companyId) ||
    ((u.role === 'admin_uk' || u.role === 'dir_uk') && r.companyId === u.companyId && r.ownerId !== u.companyId);
}
var PageShare = {
  render: function (v) {
    var files = Share.list(), st = { mode: 'old', q: '', pick: '', as: 'susulan' };
    var canNew = R.req.indexOf(role()) >= 0;
    var closed = ['Ditolak', 'Dibatalkan', 'Tidak Aktif'];
    function draw() {
      files = Share.list();
      v.innerHTML = '';
      var head = el('div', { class: 'sh-head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Tutup', html: ic('x'), onclick: function () { history.length > 1 ? history.back() : Router.go(App.home()); } }),
        el('b', null, 'Lampirkan berkas'));
      v.append(head);
      if (!files.length) { v.append(el('div', { html: emptyHtml('clip', 'Tidak ada berkas yang menunggu.') })); return; }
      var fl = el('section', { class: 'dt-card sh-files' });
      files.forEach(function (f) {
        fl.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic(/^image/.test(f.mime || '') ? 'image' : 'file', 'sm') }),
          el('div', { class: 'grow' }, el('b', null, f.name), el('small', null, (f.origSize ? fmtSize(f.origSize) + ' → ' : '') + fmtSize(f.size))),
          el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus ' + f.name, html: ic('x', 'sm'), onclick: function () { Share.set(Share.list().filter(function (x) { return x !== f && x.ref !== f.ref; })); draw(); } })));
      });
      v.append(fl);
      if (canNew) v.append(el('div', { class: 'seg sh-seg', role: 'tablist' },
        ['old', 'new'].map(function (k) { return el('button', { type: 'button', role: 'tab', 'aria-selected': String(st.mode === k), class: st.mode === k ? 'on' : '', onclick: function () { st.mode = k; draw(); } }, k === 'old' ? 'Pengajuan yang ada' : 'Pengajuan baru'); })));
      if (st.mode === 'new' && canNew) {
        v.append(el('section', { class: 'dt-card sh-new' }, el('p', null, 'Pilih layanan dan isi formulirnya. Berkas otomatis masuk ke Dokumen persyaratan saat checkout.'),
          el('button', { class: 'btn primary block', type: 'button', html: ic('right', 'sm') + ' Pilih layanan', onclick: function () { LS.set('share_mode', 'new'); Router.go('home'); } })));
        return;
      }
      var qi = el('input', { type: 'search', placeholder: 'Cari klien atau kode', value: st.q, oninput: function (e) { st.q = e.target.value; drawList(); } });
      var lst = el('section', { class: 'dt-card sh-list' });
      v.append(el('div', { class: 'fld' }, qi), lst);
      var asBox = el('section', { class: 'dt-card sh-as' });
      var go = el('button', { class: 'btn primary block', type: 'button', disabled: !st.pick }, 'Lampirkan ' + files.length + ' berkas');
      v.append(asBox, go);
      function drawList() {
        var q = st.q.trim().toLowerCase();
        var rows = Object.keys(DB.requests || {}).map(function (k) { return DB.requests[k]; })
          .filter(function (r) { return r && !r.pending && closed.indexOf(r.status) < 0 && (!q || ((r.code || '') + ' ' + (r.clientName || '') + ' ' + (r.serviceName || '')).toLowerCase().indexOf(q) >= 0); })
          .sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); }).slice(0, 30);
        lst.innerHTML = '';
        if (!rows.length) lst.append(el('p', { class: 'muted', style: 'margin:0;padding:6px 2px' }, 'Tidak ada pengajuan aktif.'));
        rows.forEach(function (r) {
          lst.append(el('label', { class: 'sh-row' + (st.pick === r.id ? ' on' : '') }, el('input', { type: 'radio', name: 'shpick', checked: st.pick === r.id, onchange: function () { st.pick = r.id; st.as = shReqSide(r) ? 'susulan' : 'chat'; drawList(); drawAs(); go.disabled = false; } }),
            el('div', { class: 'grow' }, el('b', null, (r.clientName || '-') + ' · ' + (r.serviceName || '')), el('small', null, (r.code || '') + ' · ' + r.status))));
        });
      }
      function drawAs() {
        asBox.innerHTML = '';
        var r = st.pick && DB.requests[st.pick]; if (!r) { asBox.hidden = true; return; }
        asBox.hidden = false;
        var opts = (shReqSide(r) ? [['susulan', 'Dokumen susulan']] : []).concat([['chat', 'Lampiran chat']]);
        asBox.append(el('div', { class: 'lbl' }, 'Masuk sebagai'), el('div', { class: 'chips' }, opts.map(function (x) {
          return el('button', { type: 'button', class: 'chip' + (st.as === x[0] ? ' on' : ''), onclick: function () { st.as = x[0]; drawAs(); } }, x[1]);
        })));
      }
      go.onclick = function () {
        var r = DB.requests[st.pick]; if (!r) return;
        var list = Share.list();
        if (st.as === 'susulan') {
          uploadSusulanFiles(r, '', list);
          Share.set([]); Router.go('req/' + r.id);
          return;
        }
        busy(go, true);
        var ids = [], chain = Promise.resolve();
        list.forEach(function (f) { chain = chain.then(function () { return Outbox.upload(f, { type: 'chat', kind: 'req', refId: r.id }, 'Lampiran chat ' + f.name).then(function (id) { ids.push(id); }); }); });
        chain.then(function () {
          var id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
          Outbox.push('chat.send', { kind: 'req', refId: r.id, id: id, text: '', mentions: [], docIds: ids }, 'Lampiran chat').catch(function (e) { toast(e.message, 'err'); });
          delete ChatCache['req:' + r.id];
          Share.set([]); toast(ids.length + ' berkas dikirim ke chat', 'ok');
          Router.go('chat/req/' + r.id);
        }).catch(function (e) { busy(go, false); toast(e.message, 'err'); });
      };
      drawList(); drawAs();
    }
    draw();
  }
};
