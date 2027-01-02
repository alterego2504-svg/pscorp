/* PSCorp — Tracking (pengajuan & pesanan support), detail, Dashboard, MyTask, Notifikasi, Akun, Login. */
'use strict';
var REQ_STATUSES = ['Pemberkasan', 'Proses', 'Hold', 'Kembali Proses', 'Selesai', 'Tidak Aktif', 'Dibatalkan'];
var SO_STATUSES = ['Menunggu', 'Diterima', 'Terjadwal', 'Berjalan', 'Selesai', 'Gagal', 'Dibatalkan'];

function canSeeSupportTab() { return ['marketing', 'admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'superadmin', 'marketing_uk'].indexOf(role()) >= 0; }
/** Penanda ringan dalam HARI KERJA: pemeriksaan / Persetujuan Direktur melewati batas (Pengaturan → slaDays). */
function slaLate(r) {
  if (!r || r.pending) return null;
  var lim = Number(DB.cfg && DB.cfg.slaDays) || 3, now = Date.now(), w;
  if (r.status === 'Pemberkasan' && !r.checkDone && (w = HOL.workDays(r.createdAt, now, r.ownerId)) > lim) return { kind: 'check', days: Math.floor(w), label: 'Belum diperiksa' };
  if (r.needsApproval && (w = HOL.workDays(r.lengkapAt || r.updatedAt || r.createdAt, now, r.approverId)) > lim) return { kind: 'approve', days: Math.floor(w), label: 'Menunggu persetujuan' };
  return null;
}
function reqBadge(r) {
  var extra = '';
  var late = slaLate(r);
  if (late) extra += ' <span class="st sla" title="' + late.label + ' lebih dari ' + (Number(DB.cfg && DB.cfg.slaDays) || 3) + ' hari kerja">' + ic('clock', 'sm') + ' ' + late.days + ' hari kerja</span>';
  if (r.needsApproval) extra = ' <span class="st st-Menunggu">' + (r.emergency ? 'Darurat · menunggu persetujuan' : 'Menunggu Persetujuan Direktur') + '</span>';
  else if (r.emergency && !r.dirApproved) extra = ' <span class="st st-Menunggu">Menunggu Persetujuan Direktur</span>';
  return stChip(r.status) + extra;
}

/* ================= Tracking (update-41: kotak status, geser Layanan ↔ Unit Support, filter khusus) ================= */
var REQ_TILES = [['Pemberkasan', ['Pemberkasan'], 'warn'], ['Proses', ['Proses', 'Kembali Proses'], 'info'], ['Hold', ['Hold'], 'gray'], ['Selesai', ['Selesai'], 'ok']];
var SO_TILES = [['Menunggu', ['Menunggu', 'Diterima'], 'warn'], ['Terjadwal', ['Terjadwal'], 'info'], ['Berjalan', ['Berjalan'], 'info'], ['Selesai', ['Selesai'], 'ok']];
var TK_SPECIAL = { req: ['Dibatalkan', 'Tidak Aktif'], so: ['Gagal', 'Dibatalkan'] };
/** Aksi dari kartu: disimpan dulu, lalu dijalankan otomatis oleh halaman detail setelah data terbaru tiba. */
var PendingDo = null;
/** Dari Dashboard: status + periode + unit yang dibawa ke Tracking (sekali pakai). */
var TrackPreset = null;

/** Bar tahap 4 ruas: [label, keadaan] — keadaan: done | cur | hold | todo | off */
function reqSteps(r) {
  var L = ['Diajukan', 'Pemberkasan', 'Proses', 'Selesai'], s = r.status;
  var k = s === 'Pemberkasan' ? ['done', 'curw', 'todo', 'todo'] : (s === 'Proses' || s === 'Kembali Proses') ? ['done', 'done', 'cur', 'todo'] :
    s === 'Hold' ? ['done', 'done', 'hold', 'todo'] : s === 'Selesai' ? ['ok', 'ok', 'ok', 'ok'] : ['off', 'off', 'off', 'off'];
  return L.map(function (l, i) { return [l, k[i]]; });
}
function soSteps(o) {
  if (isKr(o)) return krSteps(o);   // update-86
  var L = ['Menunggu', 'Terjadwal', 'Berjalan', 'Selesai'], i = L.indexOf(o.status === 'Diterima' ? 'Menunggu' : o.status);
  var cur = o.status === 'Menunggu' || o.status === 'Diterima' ? 'curw' : o.status === 'Berjalan' ? 'curg' : 'cur';
  return L.map(function (l, j) { return [l, o.status === 'Dibatalkan' || o.status === 'Gagal' ? 'off' : o.status === 'Selesai' ? 'ok' : j < i ? 'done' : j === i ? cur : 'todo']; });
}
function stepsHtml(steps, labels) {
  return '<div class="tk-steps' + (labels ? ' lbl' : '') + '" aria-label="Tahap">' + steps.map(function (s) {
    return '<div class="tk-step ' + s[1] + '"><i></i>' + (labels ? '<span>' + esc(s[0]) + '</span>' : '') + '</div>';
  }).join('') + '</div>';
}
/** Tombol aksi di kartu: hanya bila peran ini masih punya langkah; hilang begitu langkahnya selesai. */
function reqCardAct(r) {
  var me = DB.me || {}, ro = me.role;
  if (r.pending) return null;
  var uk = (ro === 'admin_uk' || ro === 'dir_uk') && r.ownerId === me.companyId;
  if ((ro === 'dir_uu' || (ro === 'dir_uk' && r.companyId === me.companyId)) && r.approverId === me.companyId && r.needsApproval)
    return { key: 'approve', label: 'Setujui', why: 'Menunggu Persetujuan Direktur', urgent: true };
  if (uk && r.status === 'Pemberkasan' && !r.checkDone) return { key: 'check', label: 'Periksa', why: 'Pemberkasan · menunggu pemeriksaan berkas', urgent: true };
  if (uk && (r.status === 'Proses' || r.status === 'Kembali Proses') && r.dirApproved) return { key: 'finish', label: 'Selesaikan' };
  if (uk && r.status === 'Hold') return { key: 'resume', label: 'Lanjutkan' };
  if (uk && r.status === 'Selesai' && (r.docOut === 'diminta' || r.docOut === 'sebagian')) return { key: 'dkShip', label: 'Kirim dokumen', why: 'Diminta kirim dokumen' };   // update-59
  if (uk && r.status === 'Selesai' && !r.cycleState) return { key: 'recordCycle', label: 'Catat siklus' };
  var side = ((ro === 'marketing' || ro === 'marketing_uk') && r.createdBy === me.id) || (ro === 'admin_uu' && r.companyId === me.companyId) ||
    ((ro === 'admin_uk' || ro === 'dir_uk') && r.companyId === me.companyId && r.ownerId !== me.companyId);
  if (side && r.status === 'Selesai' && r.docPhys === 'ada' && !r.docOut) return { key: 'dkAsk', label: 'Minta kirim', why: 'Dokumen fisik siap dikirim' };
  if (side && r.status === 'Pemberkasan' && r.checkDone && r.checkResult && r.checkResult !== 'lengkap')
    return { key: 'upload', label: 'Lengkapi', why: 'Berkas perlu dilengkapi', urgent: true };
  return null;
}
/** Logo unit pengaju di kartu, bila bukan unit akun sendiri. */
function tkMark(cid) { return cid && DB.me && cid !== DB.me.companyId ? unitMark(comp(cid), 'tk-um') : ''; }
function reqCardHtml(r, a) {
  var c = comp(r.ownerId) || {};
  return '<div class="tk-card' + (a && a.urgent ? ' urgent' : '') + (r.pending ? ' pending' : '') + '" data-go="req/' + esc(r.id) + '">' +
    '<div class="tk-top">' + tkMark(r.companyId) + '<div class="grow"><div class="tk-t">' + esc(r.clientName) + '</div><div class="tk-s">' + esc(r.serviceName) + (c.code ? ' · ' + esc(c.code) : '') + '</div></div>' +
    '<div class="tk-bd">' + reqBadge(r) + '</div></div>' + stepsHtml(reqSteps(r)) +
    (a && a.urgent ? '<div class="tk-row"><span class="tk-why">' + esc(a.why) + '</span><button class="btn primary sm" type="button" data-do="' + a.key + '">' + esc(a.label) + '</button></div>' : '') +
    '<div class="tk-row"><span class="tk-meta">' + esc(r.code) + ' · ' + esc(r.createdByName || '') + ' · ' + fmtDate(r.updatedAt || r.createdAt) + '</span>' +
    (a && !a.urgent ? '<button class="btn sm tk-out" type="button" data-do="' + a.key + '">' + esc(a.label) + '</button>' : '') + '</div></div>';
}
function soCardHtml(o) {
  if (isKr(o)) return '<div class="tk-card' + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '"><div class="tk-top">' + tkMark(o.requesterCompanyId) + '<div class="grow"><div class="tk-t">' + esc(o.serviceName) + '</div><div class="tk-s">' + esc(krSub(o)) + '</div></div><div class="tk-bd">' + soChip(o) + '</div></div>' +
    stepsHtml(krSteps(o)) + '<div class="tk-row"><span class="tk-meta">' + esc(o.code) + ' · ' + esc(o.assigneeName || 'Menunggu diambil') + '</span>' + (o.stage === 'Ditinjau' && o.requesterId === (DB.me || {}).id ? '<button class="btn sm tk-out" type="button" data-do="open">Tinjau</button>' : '') + '</div></div>';
  var stops = o.stops || [], done = stops.filter(function (x) { return x.doneAt; }).length;
  var sub = esc(soRoute(o)) + (o.est && o.est.km ? ' · ±' + Math.round(o.est.km) + ' km' : '');
  return '<div class="tk-card' + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '">' +
    '<div class="tk-top">' + tkMark(o.requesterCompanyId) + '<div class="grow"><div class="tk-t">' + esc(o.serviceName + (o.clientName ? ' · ' + o.clientName : '')) + '</div><div class="tk-s">' + sub + '</div></div>' +
    '<div class="tk-bd">' + stChip(o.status, soLabel(o)) + '</div></div>' +
    (stops.length && o.status === 'Berjalan' ? '<div class="tk-dots">' + stops.map(function (x) { return '<i class="' + (x.doneAt ? 'on' : '') + '"></i>'; }).join('<b></b>') + '<span>' + done + '/' + stops.length + ' titik</span></div>' : stepsHtml(soSteps(o))) +
    '<div class="tk-row"><span class="tk-meta">' + esc(o.code) + ' · ' + esc(o.assigneeName || 'Belum ditugaskan') + (o.schedDate ? ' · ' + fmtIso(o.schedDate) + ' ' + esc(o.schedTime || '') : '') + '</span></div></div>';
}
function tkGroup(ms) {
  var d = (Date.now() - Number(ms || 0)) / 864e5;
  return d < 7 ? 'Minggu ini' : d < 31 ? 'Bulan ini' : 'Lebih lama';
}
var PageTrack = {
  keep: true,
  onShow: function (v) { if (TrackPreset) PageTrack.render(v, []); },
  render: function (v, params) {
    var st = v._st = v._st || { tab: params[0] === 'support' ? 'so' : 'req', sort: 'new', p: { req: { tile: '', special: '', q: '', limit: 20 }, so: { tile: '', special: '', q: '', limit: 20 } } };
    if (params[0] === 'support' && !v._painted) st.tab = 'so';
    v._painted = true;
    var canSo = canSeeSupportTab();
    if (!canSo) st.tab = 'req';
    if (TrackPreset) {
      var tp = TrackPreset; TrackPreset = null;
      st.tab = 'req'; st.p.req = { tile: tp.tile || '', special: tp.special || '', q: '', limit: 20 };
      st.per = { from: tp.from, to: tp.to, unit: tp.unit, basis: tp.basis, label: tp.label, unitName: tp.unitName, all: tp.all };
    }
    var tabs = canSo ? ['req', 'so'] : ['req'];
    var keepY = window.scrollY;
    v.innerHTML = '';
    var head = el('div', { class: 'tk-head' + (canSo ? ' has-tabs' : '') });
    var sortBtn = '<span class="tk-tools' + (canSo ? '' : ' solo') + '"><button class="iconbtn" type="button" data-sort aria-label="Urutkan: ' + (st.sort === 'old' ? 'terlama dulu' : 'terbaru dulu') + '" title="' + (st.sort === 'old' ? 'Terlama dulu' : 'Terbaru dulu') + '">' + ic(st.sort === 'old' ? 'up' : 'down') + '</button></span>';
    head.innerHTML = canSo ? '<div class="tk-tabs" role="tablist" aria-label="Halaman tracking"><button type="button" role="tab" data-t="req" aria-selected="' + (st.tab === 'req') + '">Layanan</button><button type="button" role="tab" data-t="so" aria-selected="' + (st.tab === 'so') + '">Unit Support</button>' + sortBtn + '</div>' : sortBtn;
    var pager = el('div', { class: 'hp tk-pager' });
    var ctx = {};
    tabs.forEach(function (t) { var r = tkPane(t, st); ctx[t] = r; pager.append(r.el); });
    v.append(head, pager);
    var pg = HPager(pager, function (i) {
      var t = tabs[i]; if (t === st.tab) return;
      st.tab = t;
      Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.t === t)); });
    });
    pg.go(tabs.indexOf(st.tab), false);
    window.scrollTo(0, keepY);
    Array.prototype.forEach.call(v.querySelectorAll('.tk-q'), function (qi) {
      qi.oninput = function () {
        var ps = st.p[qi.dataset.tab]; ps.q = qi.value; ps.limit = 20; clearTimeout(st.t);
        st.t = setTimeout(function () { PageTrack.render(v, []); var x = v.querySelector('.tk-q[data-tab="' + qi.dataset.tab + '"]'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 250);
      };
    });
    v.onclick = function (e) {
      var t = e.target.closest('[data-do],[data-t],[data-tile],[data-go],[data-filter],[data-clear],[data-sort],[data-more],[data-unper]'); if (!t) return;
      var pane = t.closest('[data-pane]'), ps = pane ? st.p[pane.dataset.pane] : null;
      if (t.dataset.do) {
        var cardEl = t.closest('[data-go]'); e.stopPropagation();
        PendingDo = { id: cardEl.dataset.go.split('/')[1], act: t.dataset.do };
        Router.go(cardEl.dataset.go);
      } else if (t.dataset.t) { st.tab = t.dataset.t; pg.go(tabs.indexOf(t.dataset.t), true); Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.t === st.tab)); }); }
      else if (t.dataset.tile) { ps.tile = ps.tile === t.dataset.tile && !ps.special ? '' : t.dataset.tile; ps.special = ''; ps.limit = 20; PageTrack.render(v, []); }
      else if (t.hasAttribute('data-filter')) { var tab = pane.dataset.pane; tkFilterSheet(ps, tab, ctx[tab].all, function () { ps.limit = 20; PageTrack.render(v, []); }); }
      else if (t.hasAttribute('data-clear')) { ps.special = ''; PageTrack.render(v, []); }
      else if (t.hasAttribute('data-unper')) { st.per = null; st.p.req.limit = 20; PageTrack.render(v, []); }
      else if (t.hasAttribute('data-sort')) { st.sort = st.sort === 'old' ? 'new' : 'old'; PageTrack.render(v, []); }
      else if (t.hasAttribute('data-more')) { ps.limit += 20; PageTrack.render(v, []); }
      else if (t.dataset.go.indexOf('tmp_') < 0) Router.go(t.dataset.go);
    };
  }
};
/** Satu halaman Tracking (Layanan / Unit Support): bilah cari + filter, kotak status, daftar. */
function tkPane(tab, st) {
  var ps = st.p[tab], isSo = tab === 'so', tiles = isSo ? SO_TILES : REQ_TILES, special = TK_SPECIAL[tab];
  var all = isSo ? orderList() : reqList();
  var per = !isSo && st.per;
  if (per) {
    var pf = new Date(per.from + 'T00:00:00').getTime(), pt = new Date(per.to + 'T23:59:59').getTime();
    all = all.filter(function (x) {
      if (per.unit && [x.ownerId, x.companyId].indexOf(per.unit) < 0) return false;
      if (per.all) return true;
      var t = per.basis === 'finished' ? Number(x.finishedAt) || 0 : Number(x.createdAt) || 0;
      return t > 0 && t >= pf && t <= pt;
    });
  }
  var q = ps.q.toLowerCase();
  var match = function (x) { return !q || [x.code, x.clientName, x.serviceName, x.createdByName, x.requesterName, x.fromArea, x.toArea, x.assigneeName].join(' ').toLowerCase().indexOf(q) >= 0; };
  var base = all.filter(function (x) { return special.indexOf(x.status) < 0; });
  var tile = tiles.find(function (t) { return t[0] === ps.tile; });
  var list = (ps.special ? all.filter(function (x) { return x.status === ps.special; }) : tile ? base.filter(function (x) { return tile[1].indexOf(x.status) >= 0; }) : base).filter(match);
  var tm = function (x) { return Number(x.updatedAt || x.createdAt) || 0; };
  list.sort(function (a, b) { return st.sort === 'old' ? tm(a) - tm(b) : tm(b) - tm(a); });
  var html = '<div class="tk-panel"><div class="tk-bar"><label class="tk-search">' + ic('search') + '<input class="tk-q" data-tab="' + tab + '" type="search" aria-label="Cari" placeholder="' + (isSo ? 'Cari kode, klien, tujuan' : 'Cari klien, kode, layanan') + '" value="' + esc(ps.q) + '"></label>' +
    (ps.special ? '<button class="btn tk-filter on" type="button" data-clear aria-label="Hapus filter ' + esc(ps.special) + '">' + esc(ps.special) + ' ' + ic('x', 'sm') + '</button>' :
      '<button class="btn tk-filter" type="button" data-filter>' + ic('filter', 'sm') + ' Filter</button>') + '</div>' +
    (per ? '<div class="tk-chips"><button type="button" class="tk-chip" data-unper aria-label="Hapus batas periode">' + ic('calendar', 'sm') + esc((per.basis === 'finished' ? 'Selesai ' : '') + per.label + (per.unitName ? ' · ' + per.unitName : '')) + ' ' + ic('x', 'sm') + '</button></div>' : '') +
    '<div class="tk-tiles" role="tablist" aria-label="Status">' + tiles.map(function (t) {
      var n = base.filter(function (x) { return t[1].indexOf(x.status) >= 0; }).length, on = ps.tile === t[0] && !ps.special;
      return '<button type="button" role="tab" class="tk-tile ' + t[2] + (on ? ' on' : '') + '" data-tile="' + t[0] + '" aria-selected="' + on + '"><b>' + n + '</b><span>' + t[0] + '</span></button>';
    }).join('') + '</div></div>';
  var card = function (x) { return isSo ? soCardHtml(x) : reqCardHtml(x, reqCardAct(x)); };
  var urgent = [], rest = list;
  if (!isSo && !ps.special) { urgent = list.filter(function (x) { var a = reqCardAct(x); return a && a.urgent; }); rest = list.filter(function (x) { return urgent.indexOf(x) < 0; }); }
  var b = '';
  if (urgent.length) b += '<div class="tk-urg"><div class="tk-sec"><h2>Perlu tindakan Anda</h2><span>' + urgent.length + '</span></div><div class="tk-stack">' + urgent.map(card).join('') + '</div></div>';
  b += '<div class="tk-rest">';
  if (ps.special) b += '<div class="tk-sec"><h2>' + esc(ps.special) + '</h2><span>' + list.length + '</span></div>';
  var shown = rest.slice(0, ps.limit), lastG = '', grp = '';
  shown.forEach(function (x) {
    var g = ps.special ? '' : tkGroup(tm(x));
    if (g !== lastG) { if (grp) b += grp + '</div>'; grp = ''; b += '<div class="tk-sec"><h2>' + g + '</h2></div>'; lastG = g; }
    if (!grp) grp = '<div class="tk-list">';
    grp += card(x);
  });
  if (grp) b += grp + '</div>';
  if (rest.length > shown.length) b += '<button class="btn tk-more" type="button" data-more>Tampilkan ' + Math.min(20, rest.length - shown.length) + ' berikutnya</button>';
  if (!list.length) b += emptyHtml(isSo ? 'truck' : 'clipboard', q ? 'Tidak ada yang cocok' : 'Belum ada data');
  b += '</div>';
  var pane = el('div', { class: 'hp-pane', 'data-pane': tab, role: 'tabpanel', 'aria-label': isSo ? 'Unit Support' : 'Layanan' });
  pane.innerHTML = html + '<div class="tk-body' + (urgent.length ? ' two' : '') + '">' + b + '</div>';
  return { el: pane, all: all };
}
/**
 * update-89: jaring pengaman geseran. Bila sentuhan diputus HP di tengah geseran (mis. tangkapan layar dengan usapan telapak),
 * halaman bisa berhenti di antara dua tab → sesudah jari lepas dan diam, rapatkan ke halaman terdekat.
 */
function snapGuard(box) {
  var down = false, t = null;
  var check = function () {
    clearTimeout(t);
    t = setTimeout(function () {
      var w = box.clientWidth; if (down || !w || !box.isConnected || box.scrollWidth <= w + 1) return;
      var at = box.scrollLeft, x0 = box.children[0] ? box.children[0].offsetLeft : 0, to = at, near = Infinity;
      Array.prototype.forEach.call(box.children, function (c) { if (!c.offsetWidth) return; var x = Math.min(c.offsetLeft - x0, box.scrollWidth - w); if (Math.abs(x - at) < near) { near = Math.abs(x - at); to = x; } });
      if (Math.abs(box.scrollLeft - to) > 2) box.scrollTo({ left: to, behavior: 'smooth' });
    }, 260);
  };
  box.addEventListener('touchstart', function () { down = true; }, { passive: true });
  ['touchend', 'touchcancel'].forEach(function (e) { box.addEventListener(e, function (ev) { down = !!(ev.touches && ev.touches.length); check(); }, { passive: true }); });
  box.addEventListener('scroll', check, { passive: true });
  document.addEventListener('visibilitychange', function f() { if (!box.isConnected) return document.removeEventListener('visibilitychange', f); down = false; check(); });
}
/** Halaman berjejer yang bisa digeser (scroll) DAN dipilih lewat tombol. onChange(i) saat halaman aktif berganti. */
function HPager(box, onChange) {
  var panes = function () { return Array.prototype.slice.call(box.children); };
  var cur = 0;
  var leftOf = function (p) { return Math.min(p.offsetLeft - box.children[0].offsetLeft, Math.max(0, box.scrollWidth - box.clientWidth)); };
  var wide = function () { return getComputedStyle(box).overflowX === 'visible' || getComputedStyle(box).display === 'grid'; };
  var fit = function () {
    if (wide()) { box.style.height = ''; return; }
    var p = panes()[cur]; if (!p) return;
    if (Math.abs(box.scrollLeft - leftOf(p)) > 2) return grow();   // masih bergeser: jangan memotong halaman sebelahnya
    var cs = getComputedStyle(box), extra = cs.boxSizing === 'border-box' ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    box.style.height = (p.offsetHeight + extra) + 'px';
  };
  /** update-89: selama digeser, tinggi = halaman tertinggi dari yang sedang terlihat, supaya tidak ada yang terpotong. */
  var grow = function () {
    if (wide()) return;
    var at = box.scrollLeft, w = box.clientWidth, cs = getComputedStyle(box), extra = cs.boxSizing === 'border-box' ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0, h = 0;
    panes().forEach(function (p, i) { var x = leftOf(p); if (i === cur || (x < at + w - 1 && x + p.offsetWidth > at + 1)) h = Math.max(h, p.offsetHeight + extra); });
    if (h > (parseFloat(box.style.height) || 0)) box.style.height = h + 'px';
  };
  var go = function (i, smooth) {
    cur = Math.max(0, Math.min(panes().length - 1, i));
    var p = panes()[cur]; if (!p) return;
    box.scrollTo({ left: p.offsetLeft - box.offsetLeft - (panes()[0].offsetLeft - box.offsetLeft), behavior: smooth ? 'smooth' : 'auto' });
    fit();
  };
  box.addEventListener('scroll', function () {
    grow();
    clearTimeout(box._hp);
    box._hp = setTimeout(function () {
      if (!box.isConnected) return;   // update-84: halaman sudah digambar ulang selama digeser; jangan mengubah tab yang baru
      var w = box.clientWidth || 1, i = Math.round(box.scrollLeft / w);
      if (i !== cur) { cur = i; onChange(i); }
      fit();
    }, 80);
  }, { passive: true });
  snapGuard(box);
  if (window.ResizeObserver) { var ro = new ResizeObserver(function () { fit(); }); panes().forEach(function (p) { ro.observe(p); }); }
  box._pg = { swipe: function () { return !wide() && panes().length > 1; }, step: function (k) { var i = cur + k; if (i >= 0 && i < panes().length) { go(i, true); onChange(i); } } };   // update-92
  return { go: go, fit: fit, cur: function () { return cur; } };
}
/** Deteksi geser horizontal (sentuh). cb(-1) = geser ke kiri, cb(1) = ke kanan. */
function swipeX(node, cb) {
  var x0 = 0, y0 = 0, on = false;
  node.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1 || e.target.closest('input,textarea,select,.chips,.tk-noswipe')) { on = false; return; }
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; on = true;
  }, { passive: true });
  node.addEventListener('touchend', function (e) {
    if (!on) return; on = false;
    var t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) cb(dx < 0 ? -1 : 1);
  }, { passive: true });
}
/** Filter: satu pilihan tampilan khusus (Dibatalkan / Tidak Aktif), tidak dicampur status lain. */
function tkFilterSheet(st, tab, all, done) {
  var pick = st.special || TK_SPECIAL[tab][0];
  var body = el('div', { class: 'tk-radio', role: 'radiogroup', 'aria-label': 'Tampilkan' }, TK_SPECIAL[tab].map(function (s) {
    var n = all.filter(function (x) { return x.status === s; }).length;
    return el('label', null, el('input', { type: 'radio', name: 'tkf', checked: s === pick, onchange: function () { pick = s; } }), el('b', null, s), el('span', null, String(n)));
  }));
  modal({ sheet: true, title: 'Filter', body: body, actions: [
    { label: 'Reset', onClick: function (c) { st.special = ''; c(); done(); } },
    { label: 'Tampilkan', cls: 'primary', onClick: function (c) { st.special = pick; st.tile = ''; c(); done(); } }] });
}

var DtTab = null;   // tab detail terakhir (dipulihkan saat detail digambar ulang dengan data terbaru)
/* ---------- Kerangka detail (update-41): kepala + Detail | Tindakan (HP: digeser; laptop: berdampingan) ---------- */
function dtFrame(v, o) {
  // o: { back, code, badges, title, sub, steps, actions:[{icon,label,fn,key,disabled,title}], menu:[{label,fn,danger}|Element], note }
  v.innerHTML = '';
  var acts = (o.actions || []).filter(Boolean), menu = (o.menu || []).filter(Boolean);
  var chat = o.chat && typeof chatPane === 'function' ? o.chat : null, fkey = chat ? chat.kind + ':' + chat.refId : '';
  var order = ['info'].concat(chat ? ['chat'] : [], acts.length ? ['act'] : []);
  var pages = el('div', { class: 'dt-pages' + (acts.length ? '' : ' noact') + (chat ? ' haschat' : ''), 'data-p': 'info' });
  var tabs = null;
  var pager = null, cp = null, chatN = null;
  var mark = function (p) {
    pages.dataset.p = p; if (tabs) Array.prototype.forEach.call(tabs.children, function (b) { b.setAttribute('aria-selected', String(b.dataset.p === p)); });
    if (fkey) DtTab = { key: fkey, p: p, at: Date.now() };
    if (p === 'chat' && cp) cp.load();
  };
  var show = function (p, instant) { mark(p); if (pager) pager.go(Math.max(0, order.indexOf(p)), !instant); };
  if (order.length > 1) {
    tabs = el('div', { class: 'dt-tabs', role: 'tablist', 'aria-label': 'Halaman detail' },
      el('button', { type: 'button', role: 'tab', 'data-p': 'info', 'aria-selected': 'true', onclick: function () { show('info'); } }, 'Detail'));
    if (chat) { chatN = el('span', { class: 'dt-n dt-nc', hidden: true }); tabs.append(el('button', { type: 'button', role: 'tab', 'data-p': 'chat', 'aria-selected': 'false', onclick: function () { show('chat'); } }, 'Chat ', chatN)); }
    if (acts.length) tabs.append(el('button', { type: 'button', role: 'tab', 'data-p': 'act', 'aria-selected': 'false', onclick: function () { show('act'); } }, 'Tindakan ', el('span', { class: 'dt-n' }, String(acts.length))));
  }
  var menuBtn = menu.length ? el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Lainnya', html: ic('more'), onclick: function () {
    var close = modal({ title: 'Lainnya', body: el('div', { class: 'dt-menu' }, menu.map(function (m) {
      if (m instanceof Element) { m.addEventListener('click', function () { setTimeout(close, 0); }); return m; }
      return el('button', { class: 'btn' + (m.danger ? ' danger' : ''), type: 'button', onclick: function (ev) { close(); m.fn(ev); } }, m.icon ? icEl(m.icon, 'sm') : null, ' ' + m.label);
    })), actions: [{ label: 'Tutup' }] });
  } }) : el('span', { style: 'width:40px' });
  var hero = el('div', { class: 'dt-hero' },
    el('div', { class: 'dt-nav' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left'), onclick: function () { if (history.length > 1) history.back(); else Router.go(o.back); } }),
      el('span', { class: 'dt-code' }, o.code || ''), menuBtn),
    el('div', { class: 'dt-main' },
      el('div', { class: 'dt-id' }, el('div', { class: 'dt-badges', html: o.badges || '' }), el('h1', null, o.title || ''), el('div', { class: 'dt-sub' }, o.sub || '')),
      el('div', { class: 'dt-prog' }, el('div', { class: 'dt-code2' }, o.code || ''), el('div', { html: stepsHtml(o.steps || [], true) }))),
    o.note || null, tabs);
  var col = el('div', { class: 'dt-col' }), prog = el('div', { class: 'dt-progres' }), actPane = el('div', { class: 'dt-act' });
  if (acts.length) {
    var box = el('section', { class: 'dt-card' }, el('div', { class: 'dt-h' }, el('h2', null, 'Tindakan'), el('span', null, String(acts.length))));
    var lst = el('div', { class: 'dt-acts' });
    acts.forEach(function (a, i) {
      lst.append(el('button', { class: 'dt-actbtn' + (i === 0 ? ' primary' : ''), type: 'button', disabled: !!a.disabled, title: a.title || '', onclick: function (ev) { a.fn(ev.currentTarget); } },
        icEl(a.icon || 'check'), el('span', null, a.label), icEl('right', 'sm')));
    });
    box.append(lst); actPane.append(box);
    if (o.actNote) actPane.append(o.actNote);
  }
  pages.append(el('div', { class: 'dt-info' }, col, prog));
  if (chat) {
    cp = chatPane(chat, function (u) { chatN.hidden = !u; chatN.textContent = String(u); });
    pages.append(el('div', { class: 'dt-chat' }, cp.el));
  }
  pages.append(actPane);
  v.append(hero, pages);
  if (order.length > 1) pager = HPager(pages, function (i) { mark(order[i] || 'info'); });
  if (chat) {
    var want = ChatOpen === fkey ? 'chat' : (DtTab && DtTab.key === fkey && Date.now() - DtTab.at < 60000 ? DtTab.p : '');
    if (ChatOpen === fkey) ChatOpen = null;
    if (want && order.indexOf(want) > 0) requestAnimationFrame(function () { show(want, true); });
    else if (window.matchMedia('(min-width:900px)').matches && chat.ready) cp.load();
  }
  return { col: col, prog: prog, act: actPane, show: show, acts: acts, chat: cp };
}
function dtCard(title, right) {
  return el('section', { class: 'dt-card' }, el('div', { class: 'dt-h' }, el('h2', null, title), right != null ? el('span', null, right) : null));
}
/** Nilai "Unit pengaju/pemesan" di detail: logo + nama. */
function kvUnit(cid, name) {
  var c = comp(cid); name = name || (c || {}).name || '';
  return c && name ? el('span', { class: 'kv-unit', html: unitMark(c) + '<span>' + esc(name) + '</span>' }) : name;
}
function dtKv(pairs) {
  return el('div', { class: 'dt-kv' }, pairs.filter(Boolean).map(function (p) {
    return el('div', { class: p[2] ? 'wide' : '' }, el('small', null, p[0]), el('b', null, p[1] == null || p[1] === '' ? '-' : p[1]));
  }));
}
function dtTimeline(items, empty) {
  var c = dtCard('Progres pekerjaan'), tl = el('div', { class: 'dt-tl' });
  items.forEach(function (h, i) {
    tl.append(el('div', { class: 'dt-ev' + (i === 0 ? ' last' : '') + (h.tone ? ' ' + h.tone : '') }, el('i'),
      el('div', { class: 'grow' }, el('b', null, h.t), el('small', null, h.s), h.note ? el('div', { class: 'dt-evn' }, h.note) : null), h.extra || null));
  });
  if (!items.length) tl.append(el('p', { class: 'muted', style: 'margin:0' }, empty));
  c.append(tl);
  return c;
}
/** Jalankan aksi yang ditekan dari kartu Tracking (sekali), setelah data detail terbaru (bukan cache) tergambar. */
function dtRunPending(d, frame) {
  if (!PendingDo || PendingDo.id !== d.id || d.loading || d._cached) return;
  var key = PendingDo.act; PendingDo = null;
  var a = frame.acts.find(function (x) { return x.key === key; });
  if (a && !a.disabled) setTimeout(function () { a.fn(null); }, 60);
  else frame.show('act');
}

/* ================= Hapus permanen (Superadmin) ================= */
function purgeDialog(d, btn) {
  busy(btn, true);
  API.call('req.purge', { id: d.id, dry: true }).then(function (x) {
    busy(btn, false);
    var code = el('input', { placeholder: 'Ketik kode pengajuan di sini', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false });
    var why = el('input', { placeholder: 'mis. Data uji coba', maxlength: 300 });
    var body = el('div', null,
      el('div', { class: 'note dz-note' }, icEl('alert', 'sm'), ' Tindakan ini ', el('b', null, 'tidak bisa dibatalkan'), ' dari aplikasi.'),
      el('div', { class: 'list mt' }, el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'grow' },
        el('div', { class: 't' }, x.code + ' · ' + (x.clientName || '-')),
        el('div', { class: 's' }, x.serviceName + ' · ' + x.status + ' · dibuat ' + (x.createdByName || '-') + ', ' + fmtDate(x.createdAt))))),
      el('div', { class: 'b mt', style: 'font-size:var(--t-sub)' }, 'Yang ikut terhapus:'),
      el('ul', { class: 'sm', style: 'margin:4px 0 0;padding-left:18px;line-height:1.7' },
        el('li', null, 'Riwayat aktivitas: ' + x.history + ' catatan'),
        el('li', null, 'Dokumen: ' + x.documents + ' file → dipindah ke Sampah Google Drive (bisa dipulihkan 30 hari)'),
        el('li', null, 'Checklist & surat formulir: ' + x.checklist),
        el('li', null, 'Permintaan dokumen: ' + x.docRequests),
        el('li', null, 'Siklus Monitoring: ' + x.cycles),
        el('li', null, 'Informasi terkait: ' + x.infos),
        el('li', null, 'Notifikasi terkait: ' + x.notifications)),
      el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, 'Alasan (wajib)'), why),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Ketik ', el('b', null, x.code), ' untuk konfirmasi'), code));
    var close = modal({ title: 'Hapus permanen pengajuan?', body: body, actions: [{ label: 'Batal' }, { label: 'Hapus permanen', cls: 'btn-dz', onClick: function (c, ev) {
      var b = ev.currentTarget; busy(b, true);
      API.call('req.purge', { id: d.id, code: code.value.trim(), reason: why.value.trim() }).then(function () {
        c(); delete DB.requests[d.id]; LS.del('det_' + d.id); changed('requests');
        toast('Pengajuan ' + x.code + ' dihapus permanen', 'ok');
        Router.go('track'); Sync.run().catch(function () {});
      }).catch(function (e) { busy(b, false); check(); toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
    } }] });
    var ok = $$('#modalRoot .mback:last-child .mact .btn').pop();
    function check() { ok.disabled = !(code.value.trim() === x.code && why.value.trim()); }
    code.oninput = check; why.oninput = check; check();
  }).catch(function (e) { busy(btn, false); toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
}

/* ================= Koreksi Superadmin ================= */
var FIX_EDITABLE = ['Pemberkasan', 'Proses', 'Hold', 'Kembali Proses'];
function fixButtons(d) {
  var out = [], b = function (icon, label, fn) { return el('button', { class: 'btn sm', type: 'button', onclick: function (ev) { fn(d, ev.currentTarget); } }, icEl(icon, 'sm'), ' ' + label); };
  if (FIX_EDITABLE.indexOf(d.status) >= 0) out.push(b('edit', 'Ubah isian layanan…', fixAnswersDlg));
  if (d.status === 'Dibatalkan') out.push(b('history', 'Pulihkan dari Dibatalkan…', fixStatusDlg));
  if (d.status === 'Selesai') out.push(b('history', 'Batalkan status Selesai…', fixStatusDlg));
  return out;
}
function fixDone(d, res, msg) {
  if (res) { DB.requests[d.id] = Object.assign(DB.requests[d.id] || {}, res); changed('requests'); }
  LS.del('det_' + d.id);
  toast(msg, 'ok');
  if (Router.cur) Router.paint(Router.cur);
  Sync.run().catch(function () {});
}
function fixErr(btn, e) { busy(btn, false); toast(e.network ? 'Butuh sinyal untuk koreksi' : e.message, 'err'); }
function fixAnswersDlg(d, btn) {
  var s = svcById(d.serviceId);
  if (!s) return toast('Layanan pengajuan ini tidak ditemukan', 'err');
  var init = {};
  (d.answers || []).forEach(function (a) { if (a.type !== 'section') init[a.id] = a.value; });
  // isian file tidak dikoreksi di sini (tetap file lama)
  var fields = (s.fields || []).map(function (f) { return f.type === 'file' ? { id: f.id, type: 'info', label: f.label } : f; });
  var wrap = el('div', { class: 'fix-form' }), form = renderForm(fields, wrap, { initial: init, uid: 'fx' + d.id });
  modal({ title: 'Ubah isian layanan', sticky: true, body: el('div', null,
    el('div', { class: 'note warn', style: 'margin-bottom:12px;padding:10px 12px' }, d.code + ' · ' + d.serviceName + '. Hanya untuk membetulkan salah pilih/isi; layanan tidak bisa diganti.'), wrap),
    actions: [{ label: 'Batal' }, { label: 'Simpan koreksi', cls: 'primary', onClick: function (close, ev) {
      var v = form.validate(); if (!v.ok) return toast('Periksa isian yang ditandai', 'err');
      var b = ev.currentTarget; busy(b, true);
      API.call('req.fix', { id: d.id, act: 'answers', answers: form.values() }).then(function (res) { close(); fixDone(d, res, 'Isian dikoreksi'); })
        .catch(function (e) { if (e.data && e.data.errors) form.showErrors(e.data.errors); fixErr(b, e); });
    } }] });
}
function fixStatusDlg(d, btn) {
  busy(btn, true);
  API.call('req.fix', { id: d.id, act: 'info' }).then(function (x) {
    busy(btn, false);
    var restore = d.status === 'Dibatalkan';
    if (!restore && !x.can.unfinish) return toast('Tidak bisa dikoreksi: ' + (x.unfinishWhy || ''), 'err');
    var to = restore ? x.restoreTo : x.unfinishTo;
    var msg = restore ? 'Pengajuan ' + d.code + ' kembali ke status "' + to + '", seolah tidak pernah dibatalkan. Catatan pembatalan dihapus dari riwayat.'
      : 'Pengajuan ' + d.code + ' kembali ke status "' + to + '". Catatan "Selesai" dan siklus berikutnya yang tercatat ikut dihapus.';
    confirmDlg(msg, restore ? 'Pulihkan' : 'Batalkan Selesai', { title: restore ? 'Pulihkan dari Dibatalkan' : 'Batalkan status Selesai', danger: false }).then(function (ok) {
      if (!ok) return;
      busy(btn, true);
      API.call('req.fix', { id: d.id, act: restore ? 'restore' : 'unfinish' }).then(function (res) {
        if (!restore && DB.cycles) { DB.cycles = DB.cycles.filter(function (y) { return y.requestId !== d.id; }); changed('cycles'); }
        fixDone(d, res, 'Status dikoreksi: ' + to);
      }).catch(function (e) { fixErr(btn, e); });
    });
  }).catch(function (e) { fixErr(btn, e); });
}

/* ================= update-56: Koreksi & Hapus permanen pesanan Unit Support (Superadmin) ================= */
function soFixDone(d, res, msg) {
  if (res) { DB.orders[d.id] = Object.assign(DB.orders[d.id] || {}, res); changed('orders'); }
  LS.del('so_' + d.id); toast(msg, 'ok');
  if (Router.cur) Router.paint(Router.cur);
  Sync.run().catch(function () {});
}
function soFixButtons(d) {
  var out = [], b = function (icon, label, fn) { return el('button', { class: 'btn', type: 'button', onclick: function (ev) { fn(d, ev.currentTarget); } }, icEl(icon, 'sm'), ' ' + label); };
  if (['Menunggu', 'Diterima', 'Terjadwal', 'Berjalan'].indexOf(d.status) >= 0) out.push(b('edit', 'Ubah rincian pesanan…', soFixEditDlg));
  if (d.status === 'Dibatalkan' || d.status === 'Gagal') out.push(b('history', 'Pulihkan dari ' + soLabel(d) + '…', soFixStatusDlg));
  if (d.status === 'Selesai') out.push(b('history', 'Batalkan status Selesai…', soFixStatusDlg));
  return out;
}
function soFixEditDlg(d) {
  var s = svcById(d.serviceId), f = { clientName: d.clientName || '', item: d.item || '', needDate: d.needDate || '', needTime: d.needTime || '' };
  var init = {}; (d.answers || []).forEach(function (a) { if (a.type !== 'section') init[a.id] = a.value; });
  var fields = s ? (s.fields || []).map(function (x) { return x.type === 'file' ? { id: x.id, type: 'info', label: x.label } : x; }) : [];
  var wrap = el('div', { class: 'fix-form' }), form = fields.length ? renderForm(fields, wrap, { initial: init, uid: 'sfx' + d.id }) : null;
  var inp = function (k, type, ph) { return el('input', { type: type || 'text', value: f[k], placeholder: ph || '', oninput: function (e) { f[k] = e.target.value; } }); };
  modal({ title: 'Ubah rincian pesanan', sticky: true, body: el('div', null,
    el('div', { class: 'note warn', style: 'margin-bottom:12px;padding:10px 12px' }, d.code + ' · ' + d.serviceName + '. Untuk membetulkan salah isi; layanan dan alamat/titik tidak diubah di sini.'),
    isKr(d) ? null : el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama klien'), inp('clientName')),
    isKr(d) ? null : el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Barang / keterangan'), inp('item')),
    el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tanggal dibutuhkan'), inp('needDate', 'date')),
      isKr(d) ? null : el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jam'), inp('needTime', 'time'))),
    wrap),
    actions: [{ label: 'Batal' }, { label: 'Simpan koreksi', cls: 'primary', onClick: function (close, ev) {
      if (form) { var v = form.validate(); if (!v.ok) return toast('Periksa isian yang ditandai', 'err'); }
      var b = ev.currentTarget; busy(b, true);
      API.call('so.fix', Object.assign({ id: d.id, act: 'edit', opId: 'sfx' + Date.now().toString(36) }, f, form ? { answers: form.values() } : {}))
        .then(function (res) { close(); soFixDone(d, res, 'Rincian pesanan dikoreksi'); })
        .catch(function (e) { if (form && e.data && e.data.errors) form.showErrors(e.data.errors); fixErr(b, e); });
    } }] });
}
function soFixStatusDlg(d, btn) {
  busy(btn, true);
  API.call('so.fix', { id: d.id, act: 'info' }).then(function (x) {
    busy(btn, false);
    var restore = d.status === 'Dibatalkan';
    if (!restore && !x.can.unfinish) return toast('Tidak bisa dikoreksi: ' + (x.unfinishWhy || ''), 'err');
    var to = restore ? x.restoreTo : x.unfinishTo;
    var msg = restore ? 'Pesanan ' + d.code + ' kembali ke status "' + to + '", seolah tidak pernah dibatalkan. Catatan pembatalan dihapus dari progres.'
      : 'Pesanan ' + d.code + ' kembali ke status "' + to + '". Catatan selesai terakhir dihapus dari progres' + ((d.stops || []).length ? ' dan titik terakhir dibuka kembali.' : '.');
    confirmDlg(msg, restore ? 'Pulihkan' : 'Batalkan Selesai', { title: restore ? 'Pulihkan dari Dibatalkan' : 'Batalkan status Selesai', danger: false }).then(function (ok) {
      if (!ok) return;
      busy(btn, true);
      API.call('so.fix', { id: d.id, act: restore ? 'restore' : 'unfinish', opId: 'sfx' + Date.now().toString(36) }).then(function (res) { soFixDone(d, res, 'Status dikoreksi: ' + to); })
        .catch(function (e) { fixErr(btn, e); });
    });
  }).catch(function (e) { fixErr(btn, e); });
}
function soPurgeDialog(d, btn) {
  busy(btn, true);
  API.call('so.purge', { id: d.id, dry: true }).then(function (x) {
    busy(btn, false);
    var code = el('input', { placeholder: 'Ketik kode pesanan di sini', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false });
    var why = el('input', { placeholder: 'mis. Data uji coba', maxlength: 300 });
    var body = el('div', null,
      el('div', { class: 'note dz-note' }, icEl('alert', 'sm'), ' Tindakan ini ', el('b', null, 'tidak bisa dibatalkan'), ' dari aplikasi.'),
      el('div', { class: 'list mt' }, el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'grow' },
        el('div', { class: 't' }, x.code + ' · ' + x.serviceName + (x.clientName ? ' · ' + x.clientName : '')),
        el('div', { class: 's' }, x.status + ' · dipesan ' + (x.requesterName || '-') + ', ' + fmtDate(x.createdAt))))),
      el('div', { class: 'b mt', style: 'font-size:var(--t-sub)' }, 'Yang ikut terhapus:'),
      el('ul', { class: 'sm', style: 'margin:4px 0 0;padding-left:18px;line-height:1.7' },
        el('li', null, 'Catatan progres: ' + x.logs),
        el('li', null, 'Foto bukti & lampiran: ' + x.documents + ' file → dipindah ke Sampah Google Drive (bisa dipulihkan 30 hari)'),
        el('li', null, 'Pesan chat: ' + x.chats),
        el('li', null, 'Catatan keuangan: ' + x.finance),
        el('li', null, 'Notifikasi terkait: ' + x.notifications),
        x.trip ? el('li', null, 'Dikeluarkan dari perjalanan bersama') : null),
      el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, 'Alasan (wajib)'), why),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Ketik ', el('b', null, x.code), ' untuk konfirmasi'), code));
    modal({ title: 'Hapus permanen pesanan?', body: body, actions: [{ label: 'Batal' }, { label: 'Hapus permanen', cls: 'btn-dz', onClick: function (c, ev) {
      var b = ev.currentTarget; busy(b, true);
      API.call('so.purge', { id: d.id, code: code.value.trim(), reason: why.value.trim() }).then(function () {
        c(); delete DB.orders[d.id]; LS.del('so_' + d.id); changed('orders');
        toast('Pesanan ' + x.code + ' dihapus permanen', 'ok');
        Router.go('track/support'); Sync.run().catch(function () {});
      }).catch(function (e) { busy(b, false); check(); toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
    } }] });
    var ok = $$('#modalRoot .mback:last-child .mact .btn').pop();
    function check() { ok.disabled = !(code.value.trim() === x.code && why.value.trim()); }
    code.oninput = check; why.oninput = check; check();
  }).catch(function (e) { busy(btn, false); toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
}

/* ================= Detail pengajuan ================= */
var PageRequest = {
  render: function (v, params) {
    var id = params[0], cached = LS.get('det_' + id, null), row = DB.requests[id];
    if (cached) PageRequest.paint(v, Object.assign({ _cached: true }, cached)); else if (row) PageRequest.paint(v, Object.assign({ loading: true }, row)); else v.innerHTML = loadingHtml();
    return API.call('req.get', { id: id }).then(function (d) {
      LS.set('det_' + id, d);
      DB.requests[id] = Object.assign(DB.requests[id] || {}, d, { answers: undefined, history: undefined, documents: undefined, checklist: undefined, infos: undefined });
      if (Router.cur && Router.cur.el === v) PageRequest.paint(v, d);
    }).catch(function (e) {
      // sudah dihapus di server: buang juga dari perangkat
      if (!e.network && /tidak ditemukan/i.test(e.message || '') && !(row && row.pending)) {
        delete DB.requests[id]; LS.del('det_' + id); changed('requests');
        v.innerHTML = emptyHtml('alert', 'Pengajuan ini sudah dihapus.');
        return;
      }
      if (!cached && !row) v.innerHTML = emptyHtml('alert', e.message); else toast(e.network ? 'Offline — menampilkan data tersimpan' : e.message, e.network ? '' : 'err');
    });
  },
  paint: function (v, d) {
    var c = comp(d.ownerId) || {}, can = d.can || {};
    var reload = function () { Router.paint(Router.cur); };
    var act = function (act, payload, predict, okMsg) {
      var r = DB.requests[d.id];
      if (r && predict) { Object.assign(r, predict, { pending: true }); changed('requests'); }
      var detail = LS.get('det_' + d.id, null);
      if (detail && predict) { Object.assign(detail, predict, { can: {} }); LS.set('det_' + d.id, detail); PageRequest.paint(v, detail); }
      toast(okMsg || 'Tersimpan', 'ok');
      return Outbox.push('req.act', Object.assign({ id: d.id, act: act }, payload), okMsg || act).then(function (res) {
        DB.requests[d.id] = Object.assign(DB.requests[d.id] || {}, res, { pending: false }); changed('requests');
        if (Router.cur && Router.cur.el === v) reload();
      }).catch(function (e) { toast(e.message, 'err'); if (Router.cur && Router.cur.el === v) reload(); });
    };
    // checklist: centang = diterima → Lengkap / Perlu Perbaikan / Belum Lengkap (+ alasan wajib selain Lengkap)
    var CK_ST = [['lengkap', 'Lengkap'], ['perbaikan', 'Perlu Perbaikan'], ['belum', 'Belum Lengkap']];
    var ckNorm = function (st) { return st === 'kurang' || st === 'na' ? 'belum' : st; };   // data lama
    var needNote = function (it) { return it.received && (it.status === 'perbaikan' || it.status === 'belum'); };
    var CK_RES = { lengkap: 'Lengkap', perbaikan: 'Perlu Perbaikan', belum: 'Belum Lengkap', layak: 'Lengkap', kurang: 'Perlu Perbaikan' };
    var items = clone(d.checklist || []).map(function (i) { if (i.received === undefined) i.received = !!i.status; i.status = ckNorm(i.status); return i; });
    var reqSide = role() !== 'superadmin' && d.ownerId !== (DB.me && DB.me.companyId);   // sisi pengaju (termasuk Unit Kerja pengaju)
    var canInfo = INFO_POSTERS.indexOf(role()) >= 0 && (role() === 'superadmin' || d.ownerId === DB.me.companyId);

    /* ----- Tindakan (urutan = prioritas; yang pertama jadi tombol utama) ----- */
    var A = [];
    if (can.check) A.push({ key: 'check', icon: 'task', label: 'Periksa checklist', fn: function () { checkEditor(); } });
    if (can.approve) A.push({ key: 'approve', icon: 'check', label: 'Beri Persetujuan Direktur', fn: function () {
      confirmDlg('Beri Persetujuan Direktur untuk memproses ' + d.serviceName + ' · ' + d.clientName + '?', 'Setujui').then(function (ok) {
        if (ok) act('approve', {}, { dirApproved: true, needsApproval: false, status: d.status === 'Pemberkasan' ? 'Proses' : d.status }, 'Persetujuan Direktur diberikan');
      });
    } });
    if (can.finish) A.push({ key: 'finish', icon: 'check', label: 'Selesaikan', disabled: can.finishBlocked, title: can.finishBlocked ? 'Menunggu Persetujuan Direktur pihak pengaju' : '', fn: function () { finishDlg(d, act, 'finish'); } });
    if (can.dkAsk) A.push({ key: 'dkAsk', icon: 'send', label: d.dk && d.dk.dest ? 'Ubah tujuan kirim dokumen' : 'Minta kirim dokumen', disabled: !!(d.dk && d.dk.dest && d.dk.onway), title: d.dk && d.dk.onway ? 'Sedang dalam pengiriman' : '', fn: function () { dkAskDlg(d, reload); } });
    if (can.dkShip) A.push({ key: 'dkShip', icon: 'truck', label: 'Kirim dokumen', fn: function () { dkShipDlg(d, reload); } });
    if (can.docPhys) A.push({ key: 'docPhys', icon: 'file', label: d.docPhys ? 'Ubah dokumen fisik' : 'Catat dokumen fisik', fn: function () { dkPhysDlg(d, act); } });
    if (can.resume) A.push({ key: 'resume', icon: 'play', label: 'Kembali proses', fn: function () {
      formDlg('Kembali proses', [{ key: 'note', label: 'Catatan penyelesaian masalah', type: 'textarea' }], 'Lanjutkan').then(function (r) { if (r) act('resume', { note: r.note }, { status: 'Kembali Proses' }, 'Kembali diproses'); });
    } });
    if (can.upload) A.push({ key: 'upload', icon: 'upload', label: 'Unggah dokumen susulan', fn: function () { uploadSusulan(d, ''); } });
    if (can.requestDoc) A.push({ key: 'requestDoc', icon: 'plus', label: 'Minta dokumen', fn: function () {
      formDlg('Minta dokumen tambahan', [{ key: 'name', label: 'Nama dokumen', required: true }, { key: 'note', label: 'Catatan', type: 'textarea' }], 'Kirim permintaan')
        .then(function (r) { if (r) act('docreq.create', r, null, 'Permintaan dokumen dikirim'); });
    } });
    if (can.emergency) A.push({ key: 'emergency', icon: 'bolt', label: 'Proses darurat', fn: function () {
      formDlg('Proses tanpa Persetujuan Direktur', [{ key: 'note', label: 'Alasan mendesak', type: 'textarea', required: true }], 'Proses sekarang')
        .then(function (r) { if (r) act('emergency', { note: r.note }, { status: 'Proses', emergency: true }, 'Diproses (darurat)'); });
    } });
    if (can.hold) A.push({ key: 'hold', icon: 'pause', label: 'Hold', fn: function () {
      formDlg('Hold pengajuan', [{ key: 'note', label: 'Masalah', type: 'textarea', required: true }], 'Hold').then(function (r) { if (r) act('hold', { note: r.note }, { status: 'Hold' }, 'Di-hold'); });
    } });
    if (can.recordCycle) A.push({ key: 'recordCycle', icon: 'calendar', label: 'Catat siklus berikutnya', fn: function () { finishDlg(d, act, 'cycle.record'); } });
    if (canInfo && !d.loading) A.push({ key: 'info', icon: 'upload', label: 'Bagikan dokumen hasil', fn: function () { Router.go('info/new/' + d.id); } });

    /* ----- Menu ⋮: pembatalan, koreksi & hapus permanen (jauh dari jari) ----- */
    var M = [];
    if (can.cancel) M.push({ label: 'Batalkan pengajuan', icon: 'trash', danger: true, fn: function () {
      var bl = window.Bill && Bill.ofReq(d.id);   // update-93
      if (bl) return confirmDlg('Pengajuan ini sudah ditagih. Tagihannya harus dibatalkan dulu oleh ' + Bill.cancelWho(bl) + '.', 'Lihat tagihan', { title: 'Belum bisa dibatalkan', cancel: 'Tutup', danger: false }).then(function (ok) { if (ok) Router.go('bill/' + bl.id); });
      var side = d.ownerId === DB.me.companyId ? 'Unit Kerja' : ((comp(d.companyId) || {}).type === 'kerja' ? 'Pengaju (Unit Kerja)' : 'Unit Usaha');
      formDlg('Batalkan pengajuan', [
        { type: 'note', text: 'Pembatalan bersifat final. Pengajuan tidak bisa dilanjutkan dan harus diajukan ulang. Untuk menghentikan sementara, gunakan Hold.' },
        { key: 'note', label: 'Alasan pembatalan (tercatat: dibatalkan oleh ' + side + ')', type: 'textarea', required: true }], 'Batalkan').then(function (r) {
        if (r) act('cancel', { note: r.note }, { status: 'Dibatalkan', cancel: { side: side, unit: (comp(DB.me.companyId) || {}).name || '', by: DB.me.name, note: r.note } }, 'Pengajuan dibatalkan');
      });
    } });
    if (role() === 'superadmin' && !(DB.me && DB.me.remote) && !d.loading) {
      fixButtons(d).forEach(function (b) { b.classList.remove('sm'); M.push(b); });
      if (d.status !== 'Selesai') M.push({ label: 'Hapus permanen…', icon: 'trash', danger: true, fn: function (ev) { purgeDialog(d, ev && ev.currentTarget); } });
    }

    var F = dtFrame(v, {
      back: 'track', code: d.code, badges: reqBadge(d), title: d.clientName, sub: d.serviceName + (c.code || c.name ? ' · ' + (c.code || c.name) : ''),
      steps: reqSteps(d), actions: A, menu: M, chat: { kind: 'req', refId: d.id, n: d.chatN || 0, ready: !d.loading && !d._cached },
      note: d.loading ? el('div', { class: 'xs muted' }, 'Memuat detail…') : null,
      actNote: can.finish && can.finishBlocked ? el('div', { class: 'note warn mt' }, 'Belum bisa Selesai: belum ada Persetujuan Direktur pihak pengaju.') : null
    });
    var col = F.col;

    if (d.status === 'Dibatalkan' && d.cancel) {
      var cx = d.cancel;
      col.append(el('div', { class: 'note err', style: 'padding:10px 12px' },
        el('b', null, 'Dibatalkan' + (cx.side ? ' oleh ' + cx.side : '')), (cx.unit ? ' · ' + cx.unit : '') + (cx.by ? ' · ' + cx.by : ''),
        cx.note ? el('div', { class: 'sm', style: 'margin-top:4px' }, 'Alasan: ' + cx.note) : null));
    }
    if (d.archiveState === 'diarsip') col.append(el('div', { class: 'note', html: ic('hdd', 'sm') + ' <b>Berkas diarsipkan ke harddisk</b> (label: ' + esc(d.archiveLabel) + ', ' + fmtDate(d.archivedAt) + '). Data & riwayat tetap tersedia; dokumen hubungi Superadmin.' }));
    else if (d.archiveState === 'siap') col.append(el('div', { class: 'note', html: ic('archive', 'sm') + ' Berkas sedang disiapkan untuk backup ke harddisk.' }));

    /* Informasi pengajuan */
    var inf = dtCard('Informasi pengajuan');
    inf.append(dtKv([['Pengaju', d.createdByName], ['Unit pengaju', kvUnit(d.companyId, d.companyName)], ['Jenis proses', d.jenis || '-'], ['Diajukan', fmtDate(d.createdAt)],
      d.summary ? ['Ringkasan', d.summary, true] : null]));
    col.append(inf);
    var dkc = dkCard(d, reload); if (dkc) col.append(dkc);   // update-59: dokumen fisik
    var fc = finCard('req', d); if (fc) col.append(fc);

    /* Checklist (tampilan baca; pemeriksaan lewat Tindakan → Periksa checklist) */
    var nRecv = items.filter(function (i) { return i.received; }).length;
    var ck = dtCard(reqSide ? 'Surat Formulir Checklist' : 'Checklist', reqSide ? null : (items.length ? nRecv + '/' + items.length + ' diterima' : ''));
    var ckl = el('div', { class: 'dt-ck' });
    if (reqSide && !(d.checklists || []).length) ckl.append(el('p', { class: 'muted', style: 'margin:0' }, d.checkDone ? 'Surat belum tersedia.' : 'Berkas sedang diperiksa oleh unit kerja. Surat akan tersedia di sini setelah pemeriksaan selesai.'));
    if (!reqSide) items.forEach(function (it) {
      var k = !it.received ? (d.checkDone || it.status ? 'no' : 'wait') : it.status === 'lengkap' ? 'ok' : it.status === 'perbaikan' ? 'fix' : 'warn';
      var txt = !it.received ? (d.checkDone ? 'Belum diterima' : 'Belum diperiksa') : ((CK_ST.find(function (x) { return x[0] === it.status; }) || [0, 'Diterima'])[1]);
      ckl.append(el('div', { class: 'dt-cki ' + k }, el('span', { class: 'dt-cko', html: ic(k === 'ok' ? 'check' : k === 'fix' || k === 'warn' ? 'alert' : 'minus', 'sm') }),
        el('div', { class: 'grow' }, el('div', null, it.label), it.note ? el('small', null, it.note) : null), el('em', null, txt)));
    });
    if (!items.length && !reqSide) ckl.append(el('p', { class: 'muted', style: 'margin:0' }, 'Tidak ada daftar persyaratan untuk layanan ini.'));
    (d.checklists || []).forEach(function (x) {
      var dl = function (id, ext, mime) { return el('button', { class: 'btn sm soft', type: 'button', onclick: function (e) { downloadDoc({ id: id, name: x.letterNo.replace(/\//g, '-') + '.' + ext, mime: mime }, e.currentTarget); } }, ext === 'pdf' ? 'PDF' : 'Word'); };
      ckl.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }),
        el('div', { class: 'grow' }, el('b', null, 'Surat Checklist v' + x.version), el('small', null, x.letterNo + ' · ' + x.checkerName + ' · ' + (CK_RES[x.result] || x.result))),
        el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, dl(x.docId, 'pdf', 'application/pdf'), x.docxId ? dl(x.docxId, 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') : null,
          Wa.btn({ id: x.docId, name: x.letterNo.replace(/\//g, '-') + '.pdf', mime: 'application/pdf' }))));
    });
    ck.append(ckl); col.append(ck);

    /* Jawaban formulir */
    var ans = d.answers || [];
    if (ans.length || d.clientAddress) col.append(el('details', { class: 'dt-card dt-more' }, el('summary', null, el('span', null, 'Jawaban formulir'), el('small', null, String(ans.filter(function (a) { return a.type !== 'section'; }).length)), icEl('down', 'sm')),
      el('dl', { class: 'kv', html: (d.clientAddress ? '<dt>Alamat klien</dt><dd>' + GEO.html(d.clientLoc || d.clientAddress) + '</dd>' : '') + ans.map(function (a) {
        return a.type === 'section' ? '<div class="sec">' + esc(a.label) + '</div>' : '<dt>' + esc(a.label) + '</dt><dd>' + (a.type === 'location' ? GEO.html(a.value) : esc(a.display != null ? a.display : a.value)) + '</dd>';
      }).join('') })));

    /* Dokumen & permintaan susulan */
    var maxMB = Number(DB.cfg.uploadMaxMB) || 200;
    var docs = (d.documents || []).filter(function (x) { return x.kind !== 'checklist'; });
    var dc = dtCard('Dokumen', fmtSize(d.usedBytes || 0) + ' / ' + maxMB + ' MB'), dbox = el('div', { class: 'dt-docs' });
    (d.docRequests || []).forEach(function (q) {
      dbox.append(el('div', { class: 'note ' + (q.status === 'diminta' ? 'warn' : '') }, el('div', { class: 'between' },
        el('div', null, el('b', null, 'Susulan: ' + q.name), q.note ? el('div', { class: 'sm' }, q.note) : null),
        el('div', { class: 'row' }, el('span', { html: stChip(q.status === 'diterima' ? 'Selesai' : q.status === 'ditarik' ? 'Dibatalkan' : q.status === 'diunggah' ? 'Terjadwal' : 'Menunggu', q.status) }),
          can.upload && q.status !== 'diterima' && q.status !== 'ditarik' ? el('button', { class: 'btn sm primary', type: 'button', onclick: function () { uploadSusulan(d, q.id); } }, 'Unggah') : null,
          can.requestDoc && q.status === 'diminta' ? el('button', { class: 'btn sm', type: 'button', onclick: function () {
            confirmDlg('Tarik permintaan dokumen "' + q.name + '"?', 'Tarik').then(function (ok) { if (ok) act('docreq.cancel', { docReqId: q.id }, null, 'Permintaan ditarik'); });
          } }, 'Tarik') : null,
          can.requestDoc && q.status === 'diunggah' ? el('button', { class: 'btn sm', type: 'button', onclick: function () { act('docreq.accept', { docReqId: q.id }, null, 'Dokumen diterima'); } }, 'Terima') : null))));
    });
    docs.forEach(function (x) {
      dbox.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }),
        el('div', { class: 'grow' }, el('b', null, x.name), el('small', null, (x.kind === 'susulan' ? 'Susulan · ' : '') + fmtSize(x.size) + ' · ' + x.uploadedByName + ' · ' + fmtDate(x.createdAt))),
        DocCache.has[x.id] ? el('span', { class: 'off-badge', title: 'Tersimpan di perangkat, bisa dibuka tanpa sinyal' }, 'offline') : null,
        x.archived && !DocCache.has[x.id] ? null : Wa.btn(x),
        x.archived && !DocCache.has[x.id] ? el('span', { class: 'st st-Menunggu', title: 'Sudah dipindah ke harddisk backup' }, x.archived) :
        el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Unduh ' + x.name, html: ic('download', 'sm'), onclick: function (e) { downloadDoc(x, e.currentTarget); } })));
    });
    Outbox.uploadsFor('request', d.id).forEach(function (u) {
      dbox.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('upload', 'sm') }),
        el('div', { class: 'grow' }, el('b', null, u.name), el('div', { class: 'progress', 'data-up': u.opId }, el('i', { style: 'width:' + Math.round((u.p || 0) * 100) + '%' })),
          el('small', null, 'Susulan · ' + fmtSize(u.size) + ' · tersimpan di perangkat')),
        el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(u)),
        el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Batalkan unggahan', html: ic('trash', 'sm'), onclick: function () { Outbox.cancel(u.opId); Router.paint(Router.cur); } })));
    });
    if (!dbox.children.length) dbox.append(el('p', { class: 'muted', style: 'margin:0' }, 'Belum ada dokumen.'));
    dc.append(dbox); col.append(dc);
    if (can.upload) dropZone(dc, function (list) { uploadSusulanFiles(d, '', list); }, { label: 'Lepas untuk mengunggah dokumen susulan' });

    /* Dokumen hasil & informasi dari Unit Kerja */
    var infos = (d.infos || []).slice();
    (DB.infos || []).forEach(function (i) {
      if (i.target === 'request' && i.targetIds && i.targetIds[0] === d.id && !infos.some(function (x) { return x.id === i.id; })) infos.unshift(i);
    });
    if (infos.length) {
      var ic2 = dtCard('Dokumen hasil & informasi', String(infos.length)), ib = el('div', { class: 'dt-docs' });
      infos.sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }).forEach(function (i) { ib.append(infoCard(i, { noTarget: true, onChange: reload })); });
      ic2.append(ib); col.append(ic2);
    }
    if (d.cycle) { var cy = dtCard('Siklus berikutnya'); cy.append(dtKv([['Siklus', d.cycle.name], ['Status', el('span', { html: stChip(d.cycle.status, cycleBadge(d.cycle)[1]) })], ['Jatuh tempo', fmtIso(d.cycle.dueDate)], ['Berlaku hingga', fmtIso(d.cycle.validUntil)]])); col.append(cy); }
    if (d.prevCycle) col.append(el('div', { class: 'note' }, 'Pengajuan ini adalah siklus "' + d.prevCycle.name + '" dari ', el('a', { href: '#/req/' + d.prevCycle.requestId }, 'pengajuan sebelumnya'), '.'));

    /* Progres pekerjaan */
    F.prog.append(dtTimeline((d.history || []).map(function (h) {
      return { t: h.action, s: (h.byName || '') + ' · ' + fmtDate(h.at, true), note: h.note, tone: /Hold|tolak|batal/i.test(h.action) ? 'bad' : /Selesai|ersetujuan|izin|diterima/.test(h.action) ? 'good' : '' };
    }), d.loading ? 'Memuat…' : 'Belum ada aktivitas.'));

    dtRunPending(d, F);

    /* Pemeriksaan checklist (Admin Unit Kerja) — dibuka dari Tindakan */
    function checkEditor() {
      var ed = clone(items);
      var cnt = el('span', { class: 'muted sm' });
      var recount = function () { cnt.textContent = ed.filter(function (i) { return i.received; }).length + ' dari ' + ed.length + ' diterima'; };
      var wrap = el('div', null, el('div', { class: 'between', style: 'margin-bottom:6px' }, el('span'), cnt));
      ed.forEach(function (it) {
        var noteIn;
        var syncNote = function () {
          var req = needNote(it);
          noteIn.placeholder = req ? 'Detail / alasan (wajib untuk ' + (it.status === 'perbaikan' ? 'Perlu Perbaikan' : 'Belum Lengkap') + ')' : 'Catatan (opsional)';
          noteIn.classList.toggle('need', req && !String(it.note || '').trim());
        };
        var sel = el('select', { 'aria-label': 'Status ' + it.label, onchange: function (e) { it.status = e.target.value; syncNote(); } }, el('option', { value: '' }, '— Status —'),
          CK_ST.map(function (o) { return el('option', { value: o[0], selected: it.status === o[0] }, o[1]); }));
        var stWrap = el('div', { class: 'ck-st' }, sel);
        var box = el('input', { type: 'checkbox', checked: it.received, onchange: function (e) {
          it.received = e.target.checked; if (!it.received) { it.status = ''; sel.value = ''; } else if (!it.status) { it.status = 'lengkap'; sel.value = 'lengkap'; }
          stWrap.hidden = !it.received; row.classList.toggle('on', it.received); recount(); syncNote();
        } });
        stWrap.hidden = !it.received;
        var row = el('div', { class: 'ck-row' + (it.received ? ' on' : '') },
          el('label', { class: 'ck-head' }, box, el('span', { class: 'b' }, it.label), el('small', { class: 'muted' }, 'Diterima')),
          el('div', { class: 'ck-body' }, stWrap, noteIn = el('input', { class: 'ck-note', value: it.note || '', oninput: function (e) { it.note = e.target.value; syncNote(); } })));
        syncNote();
        wrap.append(row);
      });
      if (!ed.length) wrap.append(el('p', { class: 'muted' }, 'Tidak ada daftar persyaratan untuk layanan ini.'));
      recount();
      modal({ title: 'Periksa checklist', body: wrap, sticky: true, actions: [
        { label: 'Tutup' },
        { label: 'Simpan', cls: 'soft', onClick: function (close) { close(); act('check.save', { items: ed }, null, 'Checklist disimpan'); } },
        { label: 'Selesaikan pemeriksaan', cls: 'primary', onClick: function (close) {
          var lack = ed.filter(function (i) { return needNote(i) && !String(i.note || '').trim(); });
          if (lack.length) return toast('Isi detail / alasan untuk "' + lack[0].label + '" (' + (lack[0].status === 'perbaikan' ? 'Perlu Perbaikan' : 'Belum Lengkap') + ')', 'err');
          var miss = ed.filter(function (i) { return !i.received || i.status !== 'lengkap'; }).length;
          formDlg('Selesaikan pemeriksaan', [
            { key: 'result', label: 'Hasil pemeriksaan', type: 'select', value: miss ? 'perbaikan' : 'lengkap', options: [['lengkap', 'Lengkap → minta Persetujuan Direktur'], ['perbaikan', 'Perlu Perbaikan'], ['belum', 'Belum Lengkap']] },
            { key: 'note', label: 'Catatan pemeriksa (tampil di surat)', type: 'textarea' }], 'Selesaikan & buat surat').then(function (r) {
            if (!r) return;
            var go = function () { close(); act('check.finish', { items: ed, result: r.result, note: r.note }, { checkDone: true, checkResult: r.result, needsApproval: r.result === 'lengkap' && !d.dirApproved }, 'Pemeriksaan selesai — surat checklist (PDF & Word) dibuat'); };
            if (r.result === 'lengkap' && miss) confirmDlg(miss + ' persyaratan belum diterima / belum lengkap / perlu perbaikan. Tetap tandai Lengkap? (mis. dokumen dikirim di luar aplikasi)', 'Ya, tandai Lengkap', { danger: false }).then(function (ok) { if (ok) go(); });
            else go();
          });
        } }] });
    }
  }

};

function finishDlg(d, act, kind) {
  var none = false, f = { name: '', dueDate: '', validUntil: '' };
  var body = el('div', null,
    el('label', { class: 'opt' }, el('input', { type: 'checkbox', onchange: function (e) { none = e.target.checked; box.style.opacity = none ? .4 : 1; } }), 'Tidak ada siklus berikutnya'));
  var box = el('div', null,
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama siklus berikutnya'), el('input', { value: f.name, list: 'cycNames', placeholder: 'mis. Surveilan 1, Pembaruan, Renewal', oninput: function (e) { f.name = e.target.value; } }),
      el('datalist', { id: 'cycNames' }, ['Surveilan 1', 'Surveilan 2', 'Pembaruan', 'Renewal', 'Resertifikasi', 'Perpanjangan'].map(function (n) { return el('option', { value: n }); }))),
    el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jatuh tempo'), el('input', { type: 'date', oninput: function (e) { f.dueDate = e.target.value; } })),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Berlaku hingga'), el('input', { type: 'date', oninput: function (e) { f.validUntil = e.target.value; } }))));
  var note = el('textarea', { placeholder: 'Catatan (opsional)', style: 'min-height:70px' });
  var asked = d.dk && d.dk.dest, phys = kind === 'finish' && !asked ? dkPhysBox({}) : null;   // update-59
  var physNote = kind === 'finish' && asked ? el('div', { class: 'note mt' }, icEl('file', 'sm'), ' Dokumen fisik sudah tercatat (' + (DK_ST[d.dk.state] || ['', 'Diminta kirimkan'])[1] + ', ' +
    d.dk.items.filter(function (i) { return i.st === 'sent'; }).length + '/' + d.dk.items.length + ' terkirim).') : null;
  body.append(box, phys ? phys.el : physNote, kind === 'finish' ? note : null);
  modal({ title: kind === 'finish' ? 'Selesaikan pengajuan' : 'Catat siklus berikutnya', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c) {
    if (!none && (!f.name || !f.dueDate)) return toast('Isi nama siklus & jatuh tempo, atau centang "Tidak ada siklus"', 'err');
    var pv = phys ? phys.value() : {}; if (!pv) return;
    c();
    act(kind, Object.assign({ note: note.value, noCycle: none, cycle: none ? null : f }, pv), kind === 'finish' ? { status: 'Selesai', cycleState: none ? 'none' : 'recorded', docPhys: pv.docPhys } : { cycleState: 'recorded' }, kind === 'finish' ? 'Pengajuan selesai' : 'Siklus dicatat');
  } }] });
}

function uploadSusulan(d, docRequestId) {
  pickFiles(true).then(function (list) { uploadSusulanFiles(d, docRequestId, list); }).catch(function (e) { toast(e.message, 'err'); });
}
function uploadSusulanFiles(d, docRequestId, list) {
  (function () {
    list.forEach(function (f) {
      Outbox.upload(f, { type: 'request', requestId: d.id, docRequestId: docRequestId || '' }).then(function () {
        toast(navigator.onLine ? 'Mengunggah ' + f.name + '…' : f.name + ' disimpan di perangkat — terunggah otomatis saat ada sinyal', 'ok');
        if (Router.cur && Router.cur.key === 'req/' + d.id) Router.paint(Router.cur);
      }).catch(function (e) { toast(f.name + ': ' + e.message, 'err'); });
    });
  })();
}

/* ================= Detail pesanan support ================= */
var PageOrder = {
  render: function (v, params) {
    var id = params[0], cached = LS.get('so_' + id, null), row = DB.orders[id];
    if (cached) PageOrder.paint(v, Object.assign({ _cached: true }, cached)); else if (row) PageOrder.paint(v, Object.assign({ loading: true, logs: [], can: {} }, row)); else v.innerHTML = loadingHtml();
    return API.call('so.get', { id: id }).then(function (d) {
      LS.set('so_' + id, d);
      if (Router.cur && Router.cur.el === v) PageOrder.paint(v, d);
    }).catch(function (e) { if (!cached && !row) v.innerHTML = emptyHtml('alert', e.message); });
  },
  paint: function (v, d) {
    var can = d.can || {};
    var act = function (a, payload, predict, msg) {
      var r = DB.orders[d.id]; if (r && predict) { Object.assign(r, predict, { pending: true }); changed('orders'); }
      var det = LS.get('so_' + d.id, null); if (det && predict) { Object.assign(det, predict, { can: {} }); LS.set('so_' + d.id, det); PageOrder.paint(v, det); }
      toast(msg, 'ok');
      return Outbox.push('so.act', Object.assign({ id: d.id, act: a }, payload), msg).then(function (res) {
        DB.orders[d.id] = Object.assign(DB.orders[d.id] || {}, res, { pending: false }); changed('orders');
        if (Router.cur && Router.cur.el === v) Router.paint(Router.cur);
      }).catch(function (e) { toast(e.message, 'err'); if (Router.cur && Router.cur.el === v) Router.paint(Router.cur); });
    };
    if (isKr(d)) return krPaint(v, d, act);   // update-86
    function rejectSo() { formDlg('Tolak pesanan', [{ key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Tolak').then(function (r) { if (r) act('cancel', r, { status: 'Dibatalkan' }, 'Pesanan ditolak'); }); }
    function releaseSo() { formDlg('Lepas pesanan', [{ key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Lepas').then(function (r) { if (r) act('release', r, { status: 'Diterima', assigneeId: '', assigneeName: '' }, 'Pesanan dilepas'); }); }
    var msgr = d.jenis === 'messenger';
    function cancelSo() { formDlg('Batalkan pesanan', [{ key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Batalkan').then(function (r) { if (r) act('cancel', r, { status: 'Dibatalkan' }, 'Pesanan dibatalkan'); }); }
    function assignDlg() {
      var f = { assigneeId: d.assigneeId || '', vehicleId: d.vehicleId || '', schedDate: d.schedDate || isoDate(), schedTime: d.schedTime || '09:00' };
      var staff = (DB.staff || []).filter(function (s) { return s.subRole !== 'Tim Kreatif'; }), veh = (DB.vehicles || []).filter(function (x) { return x.status === 'aktif'; });
      if (!f.assigneeId && staff[0]) f.assigneeId = staff[0].id;
      modal({ title: msgr && d.status !== 'Terjadwal' ? 'Tugaskan pesanan' : d.status === 'Menunggu' ? 'Jadwalkan pesanan' : 'Ubah jadwal', body: el('div', null,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Petugas'), el('select', { onchange: function (e) { f.assigneeId = e.target.value; } }, staff.map(function (s) { return el('option', { value: s.id, selected: s.id === f.assigneeId }, s.name + ' · ' + s.subRole); }))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kendaraan (opsional)'), el('select', { onchange: function (e) { f.vehicleId = e.target.value; } }, el('option', { value: '' }, '— Tanpa kendaraan —'), veh.map(function (x) { return el('option', { value: x.id, selected: x.id === f.vehicleId }, x.name + ' · ' + x.plate); }))),
        el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tanggal pelaksanaan'), el('input', { type: 'date', value: f.schedDate, oninput: function (e) { f.schedDate = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Waktu WIB'), el('input', { type: 'time', value: f.schedTime, oninput: function (e) { f.schedTime = e.target.value; } })))),
        actions: [{ label: 'Batal' }, { label: 'Simpan penugasan', cls: 'primary', onClick: function (close) {
          if (!f.assigneeId) return toast('Belum ada petugas. Superadmin perlu menambahkan akun Tim Support.', 'err');
          var s = staff.find(function (x) { return x.id === f.assigneeId; }) || {};
          close();
          act('assign', f, { status: 'Terjadwal', assigneeId: f.assigneeId, assigneeName: s.name, schedDate: f.schedDate, schedTime: f.schedTime }, 'Ditugaskan ke ' + s.name);
        } }] });
    }
    var stops = d.stops || [], next = stops.find(function (x) { return !x.doneAt; });
    var fL = d.fromLoc || (d.fromAddr ? { text: d.fromAddr } : null), tL = d.toLoc || (d.toAddr ? { text: d.toAddr } : null);

    var A = [];
    function acceptDlg() {
      var f = { schedDate: d.needDate || isoDate(), schedTime: d.needTime || '09:00' };
      modal({ title: 'Jadwalkan pesanan', body: el('div', null,
        el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tanggal'), el('input', { type: 'date', value: f.schedDate, oninput: function (e) { f.schedDate = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jam WIB'), el('input', { type: 'time', value: f.schedTime, oninput: function (e) { f.schedTime = e.target.value; } }))),
        el('p', { class: 'xs muted', style: 'margin:4px 0 0' }, 'Tanpa memilih petugas — setelah dijadwalkan, pesanan masuk ke daftar Tersedia tim Messenger.')),
        actions: [{ label: 'Batal' }, { label: 'Simpan jadwal', cls: 'primary', onClick: function (close) {
          if (!f.schedDate || !f.schedTime) return toast('Isi tanggal dan jam', 'err');
          close(); act('accept', f, { status: 'Diterima', acceptedAt: Date.now(), schedDate: f.schedDate, schedTime: f.schedTime }, 'Dijadwalkan · masuk ke tim Messenger');
        } }] });
    }
    if (can.accept) { A.push({ key: 'accept', icon: 'check', label: 'Jadwalkan', fn: acceptDlg }); A.push({ key: 'reject', icon: 'x', label: 'Tolak', fn: rejectSo }); }
    if (can.take) A.push({ key: 'take', icon: 'truck', label: 'Ambil pesanan', fn: function () { act('take', {}, { status: 'Terjadwal', assigneeId: (DB.me || {}).id, assigneeName: (DB.me || {}).name }, 'Pesanan diambil'); } });
    if (can.assign) A.push({ key: 'assign', icon: 'calendar', label: msgr && d.status === 'Diterima' ? 'Tugaskan' : d.status === 'Menunggu' ? 'Jadwalkan' : 'Ubah jadwal', fn: assignDlg });
    if (can.start) A.push({ key: 'start', icon: 'play', label: 'Mulai tugas', fn: function () { act('start', {}, { status: 'Berjalan', stage: 'Mulai' }, 'Tugas dimulai'); } });
    if (can.stop && next) { var ni = stops.indexOf(next) + 1; A.push({ key: 'stop', icon: 'pin', label: 'Tiba di titik ' + ni + (next.loc && next.loc.text ? ' · ' + next.loc.text : ''), fn: function () { stopDoneDlg(d, next, ni, act); } }); }
    if (can.progress) A.push({ key: 'progress', icon: 'send', label: 'Catat progres', fn: function () { progressDlg(d, act); } });
    if ((can.start || can.stop || can.progress) && (next && next.loc || fL || tL)) A.push({ key: 'map', icon: 'route', label: 'Buka rute di peta', fn: function () {
      if (next && next.loc) GEO.open(GEO.dirUrl(next.loc)); else GEO.open(GEO.dirUrl(tL || fL, null, tL && fL ? fL : null));
    } });
    if (can.transfer) A.push({ key: 'transfer', icon: 'swap', label: 'Alihkan', fn: function () { transferDlg(d, act); } });
    if (can.fail) A.push({ key: 'fail', icon: 'x', danger: true, label: soFailName(d), fn: function () {
      formDlg(soFailName(d), [{ key: 'note', label: 'Alasan', type: 'textarea', required: true, placeholder: msgr ? 'mis. Alamat tutup, tidak ada penerima' : 'mis. Penumpang tidak ada di lokasi' }], 'Simpan')
        .then(function (r) { if (r) act('fail', r, { status: 'Gagal' }, soFailName(d)); });
    } });
    if (can.release) A.push({ key: 'release', icon: 'refresh', label: 'Lepas pesanan', fn: releaseSo });
    var M = [];
    if (can.cancel && !can.accept) M.push({ label: 'Batalkan pesanan', icon: 'trash', danger: true, fn: cancelSo });
    if (role() === 'superadmin' && !(DB.me && DB.me.remote) && !d.loading) {
      soFixButtons(d).forEach(function (b) { M.push(b); });
      if (d.status !== 'Selesai') M.push({ label: 'Hapus permanen…', icon: 'trash', danger: true, fn: function (ev) { soPurgeDialog(d, ev && ev.currentTarget); } });
    }

    var ro = role();
    var F = dtFrame(v, {
      back: ro === 'admin_us' ? 'ops' : ro === 'team_us' ? 'today' : 'track/support', code: d.code,
      badges: stChip(d.status, soLabel(d)) + (d.schedDate && (d.status === 'Terjadwal' || d.status === 'Berjalan') ? ' <span class="st st-Terjadwal">' + (d.schedDate === isoDate() ? 'Hari ini' : fmtIso(d.schedDate)) + ' · ' + esc(d.schedTime || '') + '</span>' : ''),
      title: d.serviceName + (d.clientName ? ' · ' + d.clientName : ''),
      sub: soRoute(d) + (d.est && d.est.km ? ' · ±' + Math.round(d.est.km) + ' km' : ''),
      steps: soSteps(d), actions: A, menu: M, note: d.loading ? el('div', { class: 'xs muted' }, 'Memuat detail…') : (d.assignFrom && role() === 'admin_us' && !can.assign ? el('div', { class: 'xs muted' }, 'Menunggu diambil tim Messenger · bisa ditugaskan langsung mulai pukul ' + (function (t) { return pad(t.getHours()) + '.' + pad(t.getMinutes()); })(new Date(d.assignFrom))) : null),
      chat: { kind: 'so', refId: d.id, n: d.chatN || 0, ready: !d.loading && !d._cached }
    });
    var col = F.col;
    if (d.trip || (role() === 'admin_us' || role() === 'team_us') && tripOfOrder(d.id)) {
      var tb = d.trip, tf = tripOfOrder(d.id);
      col.append(el('div', { class: 'note tp-note' }, icEl('car', 'sm'), el('span', null, el('b', null, (tb && tb.status === 'Selesai') || (tf && tf.status === 'Selesai') ? 'Dijalankan dalam perjalanan bersama' : 'Digabung dalam perjalanan bersama'), el('br'),
        tb ? 'Titik Anda: ' + tb.mine.join(', ') + ' dari ' + tb.total + ' · ' + (tb.assigneeName || '') + ' · ' + (tb.schedTime || '') : (tf ? tf.orderIds.length + ' pesanan · ' + (tf.assigneeName || '') + ' · ' + (tf.schedTime || '') : '')),
        tf ? el('button', { class: 'btn sm', type: 'button', onclick: function () { Router.go('trip/' + tf.id); } }, 'Buka perjalanan') : null));
    }
    var inf = dtCard('Informasi pesanan');
    inf.append(dtKv([['Pemesan', d.requesterName], ['Unit pemesan', kvUnit(d.requesterCompanyId)], ['Jenis layanan', d.serviceName],
      ['Tanggal pengajuan', fmtDate(d.createdAt)], ['Jadwal', d.schedDate && d.status !== 'Menunggu' ? fmtIso(d.schedDate) + ' · ' + (d.schedTime || '') + ' WIB' : 'Belum dijadwalkan'],
      ['Petugas', (d.assigneeName || (d.status === 'Diterima' ? 'Menunggu diambil messenger' : 'Belum ditugaskan')) + (d.vehicleName ? ' · ' + d.vehicleName : '')], d.item ? ['Barang / keterangan', d.item, true] : null,
      d.dkReq ? ['Kirim dokumen pengajuan', d.dkReq.id ? el('a', { href: '#/req/' + d.dkReq.id }, d.dkReq.code + ' · ' + d.dkReq.client) : d.dkReq.code + ' · ' + d.dkReq.client, true] : null]));   // update-59
    col.append(inf);
    var fc = finCard('so', d); if (fc) col.append(fc);
    if (stops.length) col.append(stopsCard(d, can, act));
    else if (fL || tL || d.est) {
      var rc = dtCard('Rute'), rl = el('div', { class: 'dt-route' });
      if (fL || d.fromArea) rl.append(el('div', { class: 'dt-stop' }, el('span', { class: 'dt-sn' }, '1'), el('div', { class: 'grow' }, el('b', null, d.fromArea || 'Jemput'), el('small', null, fL ? GEO.label(fL) : (d.fromAddr || ''))),
        fL ? el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Navigasi ke jemput', html: ic('pin', 'sm'), onclick: function () { GEO.open(GEO.dirUrl(fL)); } }) : null));
      if (tL || d.toArea) rl.append(el('div', { class: 'dt-stop' }, el('span', { class: 'dt-sn' }, '2'), el('div', { class: 'grow' }, el('b', null, d.toArea || 'Tujuan'), el('small', null, tL ? GEO.label(tL) : (d.toAddr || ''))),
        tL ? el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Navigasi ke tujuan', html: ic('flag', 'sm'), onclick: function () { GEO.open(GEO.dirUrl(tL)); } }) : null));
      rc.append(rl);
      if (d.est) rc.append(el('div', { class: 'dt-pad', html: estHtml(d.est, false) }));
      if (fL && tL) rc.append(el('div', { class: 'dt-pad' }, el('button', { class: 'btn soft sm', type: 'button', onclick: function () { GEO.open(GEO.dirUrl(tL, d.officeLoc && (d.officeLoc.text || GEO.has(d.officeLoc)) ? d.officeLoc : null, fL)); } }, icEl('route', 'sm'), ' Rute lengkap di Google Maps')));
      col.append(rc);
    }
    if ((d.answers || []).length) col.append(el('details', { class: 'dt-card dt-more' }, el('summary', null, el('span', null, 'Rincian pesanan'), el('small', null, String(d.answers.filter(function (a) { return a.type !== 'section'; }).length)), icEl('down', 'sm')),
      el('dl', { class: 'kv', html: d.answers.map(function (a) { return a.type === 'section' ? '<div class="sec">' + esc(a.label) + '</div>' : '<dt>' + esc(a.label) + '</dt><dd>' + (a.type === 'location' ? GEO.html(a.value) : esc(a.display)) + '</dd>'; }).join('') })));
    F.prog.append(dtTimeline((d.logs || []).map(function (l) {
      return { t: l.action, s: (l.byName || '') + ' · ' + fmtDate(l.at, true), note: l.note, tone: /Selesai|Tiba|selesai/.test(l.action) ? 'good' : /batal|Batal|^Gagal/.test(l.action) ? 'bad' : '',
        extra: l.photoId ? el('button', { class: 'iconbtn', type: 'button', title: 'Foto bukti', 'aria-label': 'Unduh foto bukti', html: ic('download', 'sm'), onclick: function (e) { downloadDoc({ id: l.photoId, name: 'bukti.jpg', mime: 'image/jpeg' }, e.currentTarget); } }) : null };
    }), d.loading ? 'Memuat…' : 'Belum ada aktivitas.'));
    dtRunPending(d, F);
  }

};

/** Order multi-titik: daftar titik (urutan pemesan), navigasi per titik, tandai selesai (urutan bebas), saran rute terpendek (info). */
function stopsCard(d, can, act) {
  var stops = d.stops, KIND = { jemput: 'Jemput', antar: 'Antar' };
  var next = stops.find(function (x) { return !x.doneAt; });
  var card = el('div', { class: 'card' }, el('div', { class: 'between' }, el('h3', { style: 'margin:0' }, 'Titik (' + stops.length + ')'),
    el('span', { class: 'xs muted' }, stops.filter(function (x) { return x.doneAt; }).length + '/' + stops.length + ' selesai')));
  var list = el('div', { class: 'stops mt' });
  stops.forEach(function (x, i) {
    var row = el('div', { class: 'stop' + (x.doneAt ? ' done' : '') + (x === next ? ' next' : '') },
      el('span', { class: 'stop-no' }, x.doneAt ? '✓' : String(i + 1)),
      el('div', { class: 'grow', style: 'min-width:0' },
        el('div', { class: 't' }, el('span', { class: 'st ' + (x.kind === 'jemput' ? 'st-Terjadwal' : 'st-Proses') }, KIND[x.kind] || ''), ' ', x.loc ? x.loc.text : ''),
        x.loc && x.loc.mark ? el('div', { class: 'xs muted' }, 'Patokan: ' + x.loc.mark) : '',
        x.name || x.phone ? el('div', { class: 'xs' }, (x.name || '') + (x.phone ? ' · ' : ''), x.phone ? el('a', { href: 'tel:' + x.phone.replace(/[^0-9+]/g, ''), class: 'maplink' }, x.phone) : '') : '',
        x.note ? el('div', { class: 'xs muted' }, x.note) : '',
        x.doneAt ? el('div', { class: 'xs loc-ok' }, 'Selesai ' + fmtDate(x.doneAt, true) + (x.doneBy ? ' · ' + x.doneBy : '')) : '',
        el('div', { class: 'row', style: 'gap:6px;margin-top:6px;flex-wrap:wrap' },
          x.loc ? el('button', { class: 'btn soft sm', type: 'button', onclick: function () { GEO.open(GEO.dirUrl(x.loc)); } }, icEl('pin', 'sm'), ' Navigasi') : '',
          can.stop && !x.doneAt ? el('button', { class: 'btn primary sm', type: 'button', onclick: function () { stopDoneDlg(d, x, i + 1, act); } }, icEl('check', 'sm'), ' Tandai selesai') : '')));
    list.append(row);
  });
  card.append(list);
  if (d.estLegs) card.append(el('div', { class: 'mt', html: estLegsHtml(d.estLegs, false) }));
  else card.append(el('div', { class: 'mt', html: estLegsHtml(null) }));
  var opt = el('div', { class: 'mt' });
  var drawOpt = function (o) {
    opt.innerHTML = '';
    if (o) {
      var no = function (id) { return stops.findIndex(function (x) { return x.id === id; }) + 1; };
      opt.append(el('div', { class: 'note', style: 'padding:10px 12px' },
        el('div', { class: 'b' }, 'Saran rute terpendek' + (o.fromLast ? ' (dari titik terakhir selesai)' : ' (dari kantor Unit Support)')),
        el('div', null, 'Titik ' + o.order.map(no).join(' → ') + ' · ' + GEO.km(o.km) + ' · ' + GEO.min(o.min) + (d.est ? '  (rute pemesan ' + GEO.km(d.est.km) + ')' : '')),
        el('div', { class: 'xs muted' }, 'Dihitung ' + fmtDate(o.at, true) + (o.byName ? ' oleh ' + o.byName : ''))));
    }
    if (can.optimize) opt.append(el('button', { class: 'btn soft sm', style: 'margin-top:8px', type: 'button', onclick: function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('so.act', { id: d.id, act: 'optimize' }).then(function (r) { busy(b, false); d.optEst = r.optEst; drawOpt(r.optEst); })
        .catch(function (er) { busy(b, false); toast(er.network ? 'Butuh sinyal untuk saran rute' : er.message, 'err'); });
    } }, icEl('route', 'sm'), o ? ' Hitung ulang saran rute' : ' Saran rute terpendek'));
  };
  drawOpt(d.optEst);
  card.append(opt);
  return card;
}
function stopDoneDlg(d, x, no, act) {
  var f = { stopId: x.id, note: '', photo: '' }, prev = el('div', { class: 'xs muted' });
  modal({ title: 'Titik ' + no + ' selesai', body: el('div', null,
    el('p', { class: 'sm muted', style: 'margin-top:0' }, (x.kind === 'jemput' ? 'Jemput' : 'Antar') + ' · ' + (x.loc ? x.loc.text : '')),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan'), el('textarea', { style: 'min-height:60px', oninput: function (e) { f.note = e.target.value; } })),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Foto bukti (opsional)'), el('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: function (e) {
      var fl = e.target.files[0]; if (!fl) return;
      compressImage(fl, 1280, 0.75).then(function (url) { f.photo = url.split(',')[1]; prev.textContent = 'Foto siap (' + fmtSize(f.photo.length * 0.75) + ')'; }).catch(function (er) { toast(er.message, 'err'); });
    } }), prev)),
    actions: [{ label: 'Batal' }, { label: 'Tandai selesai', cls: 'primary', onClick: function (c) {
      c();
      var left = d.stops.filter(function (y) { return !y.doneAt && y.id !== x.id; }).length;
      act('stop', f, { stage: left ? 'Titik ' + no + ' selesai' : 'Selesai diantar', status: left ? 'Berjalan' : 'Selesai' }, left ? 'Titik ' + no + ' selesai' : 'Semua titik selesai');
    } }] });
}
function progressDlg(d, act) {
  var stages = d.stages || ['Dijemput / berangkat', 'Dalam perjalanan', 'Selesai diantar'];
  var f = { stage: stages[Math.min(stages.indexOf(d.stage) + 1, stages.length - 1)] || stages[0], note: '', photo: '' };
  var prev = el('div', { class: 'xs muted' });
  var body = el('div', null,
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tahap'), el('select', { onchange: function (e) { f.stage = e.target.value; } }, stages.map(function (s) { return el('option', { value: s, selected: s === f.stage }, s); }))),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan'), el('textarea', { style: 'min-height:70px', oninput: function (e) { f.note = e.target.value; } })),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Foto bukti (opsional)'), el('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: function (e) {
      var fl = e.target.files[0]; if (!fl) return;
      compressImage(fl, 1280, 0.75).then(function (url) { f.photo = url.split(',')[1]; prev.textContent = 'Foto siap (' + fmtSize(f.photo.length * 0.75) + ')'; }).catch(function (er) { toast(er.message, 'err'); });
    } }), prev));
  modal({ title: 'Catat progres', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c) {
    c(); var last = f.stage === stages[stages.length - 1];
    act('progress', f, { stage: f.stage, status: last ? 'Selesai' : 'Berjalan' }, last ? 'Tugas selesai' : 'Progres: ' + f.stage);
  } }] });
}
function transferDlg(d, act) {
  var others = (DB.staff || []).filter(function (s) { return s.id !== d.assigneeId && s.subRole !== 'Tim Kreatif'; });
  if (!others.length) return toast('Tidak ada rekan lain untuk dialihkan', 'err');
  formDlg('Alihkan tugas', [{ key: 'toUserId', label: 'Alihkan ke', type: 'select', options: others.map(function (s) { return [s.id, s.name + ' · ' + s.subRole]; }) },
    { key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Alihkan').then(function (r) {
    if (!r) return;
    var s = others.find(function (x) { return x.id === r.toUserId; }) || {};
    act('transfer', r, { assigneeId: s.id, assigneeName: s.name }, 'Dialihkan ke ' + s.name);
    if (role() === 'team_us') Router.go('today');
  });
}

/* ================= Dashboard (dihitung lokal dari cache, instan) ================= */
var PageDash = {
  keep: true,
  render: function (v) {
    var now = new Date();
    var st = v._st = v._st || { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)), preset: 'month', unit: '', q: '', cum: false, all: false, tab: 0, f: { basis: 'created', status: [], svc: [] } };
    if (!st.f) st.f = { basis: 'created', status: [], svc: [] };
    var r = role(), isSo = r === 'admin_us', canTrack = !isSo && navOf(r) && navOf(r).some(function (n) { return n[0] === 'track'; });
    var from = new Date(st.from + 'T00:00:00').getTime(), to = new Date(st.to + 'T23:59:59').getTime();
    var inUnit = function (x) { return !st.unit || x.ownerId === st.unit || x.companyId === st.unit || x.supportId === st.unit || x.requesterCompanyId === st.unit; };
    var all = (isSo ? orderList() : reqList()).filter(function (x) { return !x.pending && inUnit(x); });
    var cT = function (x) { return Number(x.createdAt) || 0; };
    var fT = function (x) { return isSo ? (x.status === 'Selesai' ? Number(x.updatedAt) || 0 : 0) : Number(x.finishedAt) || 0; };
    var within = function (t, a, b) { return t > 0 && t >= a && t <= b; };
    var per = all.filter(function (x) { return within(cT(x), from, to); });
    var span = to - from, prevN = all.filter(function (x) { return within(cT(x), from - span - 1000, from - 1000); }).length;
    var bucket = function (s) { return isSo ? (s === 'Diterima' ? 'Menunggu' : s) : (s === 'Proses' || s === 'Kembali Proses' ? 'Diproses' : s === 'Ditolak' ? 'Dibatalkan' : s); };
    var count = function (list) { var o = {}; list.forEach(function (x) { var k = bucket(x.status); o[k] = (o[k] || 0) + 1; }); return o; };
    var cp = count(per), ca = count(all);
    // [label, warna kotak, warna grafik, tujuan Tracking]
    var cards = isSo ? [['Menunggu', 'warn', '#9a5b00'], ['Terjadwal', 'info', '#1d4e89'], ['Berjalan', 'ok2', '#3a8f63'], ['Selesai', 'ok', '#16794a'], ['Gagal', 'mute', '#c0392b'], ['Dibatalkan', 'mute', '#c9d2de']]
      : [['Pemberkasan', 'warn', '#9a5b00', { tile: 'Pemberkasan' }], ['Diproses', 'info', '#1d4e89', { tile: 'Proses' }], ['Hold', 'gray', '#8a96a8', { tile: 'Hold' }], ['Selesai', 'ok', '#16794a', { tile: 'Selesai' }],
        ['Dibatalkan', 'mute', '#c9d2de', { special: 'Dibatalkan' }], ['Tidak Aktif', 'mute', '#e3e8ef', { special: 'Tidak Aktif' }]];
    var units = DB.companies.filter(function (c) { return all.some(function (x) { return [x.ownerId, x.companyId, x.supportId, x.requesterCompanyId].indexOf(c.id) >= 0; }); });
    var unitName = st.unit ? (comp(st.unit) || {}).name || 'Unit' : 'Semua unit';
    var label = dashPeriodLabel(st);
    var noun = isSo ? 'pesanan' : 'pengajuan';
    var diff = prevN ? Math.round((per.length - prevN) * 100 / prevN) : null;
    var cmp = st.preset === 'month' || st.preset === 'last' ? 'dari ' + BULAN[new Date(from - 864e5).getMonth()].slice(0, 3) : 'dari periode sebelumnya';
    var late = isSo ? [] : all.filter(function (x) { return slaLate(x); });
    var lc = late.filter(function (x) { return slaLate(x).kind === 'check'; }).length;
    var done = all.filter(function (x) { return within(fT(x), from, to); }), doneOld = done.filter(function (x) { return cT(x) < from; }).length;

    /* ----- Rekapitulasi: baris sesuai filter ----- */
    var F = st.f, useFin = !isSo && F.basis === 'finished';
    var svcs = all.map(function (x) { return x.serviceName || '-'; }).filter(function (s, i, a) { return a.indexOf(s) === i; }).sort();
    F.svc = F.svc.filter(function (s) { return svcs.indexOf(s) >= 0; });
    var rk = all.filter(function (x) {
      return within(useFin ? fT(x) : cT(x), from, to) && (!F.status.length || F.status.indexOf(bucket(x.status)) >= 0) && (!F.svc.length || F.svc.indexOf(x.serviceName || '-') >= 0);
    });
    var nF = (useFin ? 1 : 0) + F.status.length + F.svc.length;
    var q = st.q.toLowerCase();
    var rows = rk.filter(function (x) { return !q || [x.clientName, x.serviceName, x.code, x.assigneeName, x.fromArea, x.toArea].join(' ').toLowerCase().indexOf(q) >= 0; });

    v.innerHTML = '<div class="db-head"><div class="db-title"><small>Diperbarui ' + fmtDate(DB.since + 3000, true) + '</small></div>' +
      '<div class="db-pick"><button class="btn db-per" type="button" id="per">' + ic('calendar', 'sm') + '<span>' + esc(label) + '</span>' + ic('down', 'sm') + '</button>' +
      '<button class="btn db-unit" type="button" id="unit"><span>' + esc(unitName) + '</span>' + ic('down', 'sm') + '</button></div>' +
      '<div class="tk-tabs db-tabs" role="tablist" aria-label="Halaman dashboard"><button type="button" role="tab" data-tab="0" aria-selected="' + (st.tab === 0) + '">Ringkasan</button><button type="button" role="tab" data-tab="1" aria-selected="' + (st.tab === 1) + '">Rekapitulasi' + (nF ? ' <span class="dt-n">' + nF + '</span>' : '') + '</button></div></div>';
    var pager = el('div', { class: 'hp tk-pager db-pager' });
    var p0 = el('div', { class: 'hp-pane', role: 'tabpanel' }), p1 = el('div', { class: 'hp-pane', role: 'tabpanel' });
    // ---------- Ringkasan ----------
    var svcPer = {};
    per.forEach(function (x) { var k = x.serviceName || '-', o = svcPer[k] = svcPer[k] || { name: k, total: 0, done: 0, cancel: 0 }; o.total++; var b = bucket(x.status); if (b === 'Selesai' || b === 'Tidak Aktif') o.done++; if (b === 'Dibatalkan' || b === 'Gagal') o.cancel++; });
    var svcList = Object.keys(svcPer).map(function (k) { return svcPer[k]; }).sort(function (a, b) { return b.total - a.total; });
    var mx = Math.max.apply(null, [1].concat(svcList.map(function (x) { return x.total; })));
    var svcChart = svcList.length ? '<div class="db-bars">' + svcList.slice(0, 6).map(function (x) {
      var run = Math.max(0, x.total - x.done - x.cancel);
      return '<div class="db-bar"><div class="db-bt"><span>' + esc(x.name) + '</span><b>' + x.total + '</b></div><div class="db-stack" style="width:' + Math.round(x.total * 100 / mx) + '%">' +
        (x.done ? '<i class="ok" style="flex:' + x.done + '"></i>' : '') + (run ? '<i class="run" style="flex:' + run + '"></i>' : '') + (x.cancel ? '<i class="no" style="flex:' + x.cancel + '"></i>' : '') + '</div></div>';
    }).join('') + '</div><div class="db-leg3"><span><i class="ok"></i>Selesai</span><span><i class="run"></i>Berjalan</span><span><i class="no"></i>Batal</span></div>' : '<p class="muted">Tidak ada data pada periode ini.</p>';
    p0.innerHTML = '<div class="db-body">' +
      '<div class="tk-sec"><h2>Statistik periode terpilih</h2><span>' + esc(unitName) + '</span></div>' +
      '<div class="db-stats"><' + (canTrack ? 'button type="button" data-tk="all"' : 'div') + ' class="db-total"><span class="db-ti">' + ic(isSo ? 'truck' : 'clipboard') + '</span><span class="grow"><small>Total ' + noun + '</small><b>' + per.length + '</b>' +
        (diff !== null ? '<em class="' + (diff >= 0 ? 'up' : 'down') + '">' + (diff >= 0 ? '▲' : '▼') + Math.abs(diff) + '% ' + esc(cmp) + '</em>' : '') + '</span></' + (canTrack ? 'button' : 'div') + '>' +
        '<div class="db-tiles">' + cards.map(function (c, i) {
          var tag = canTrack && c[3] ? 'button type="button" data-tk="' + i + '"' : 'div';
          return '<' + tag + ' class="db-tile ' + c[1] + '"><b>' + (cp[c[0]] || 0) + '</b><span>' + c[0] + '</span></' + tag.split(' ')[0] + '>';
        }).join('') + '</div></div>' +
      '<' + (canTrack ? 'button type="button" id="doneN"' : 'div') + ' class="db-done">' + ic('check') + '<span class="grow"><b>Diselesaikan periode ini: ' + done.length + ' ' + noun + '</b>' +
        (doneOld ? '<small>termasuk ' + doneOld + ' ' + noun + ' dari periode sebelumnya</small>' : '') + '</span>' + (canTrack ? ic('right', 'sm') : '') + '</' + (canTrack ? 'button' : 'div') + '>' +
      (late.length ? '<button type="button" class="db-sla" id="slaN">' + ic('clock') + '<span class="grow"><b>' + late.length + ' ' + noun + ' lewat ' + (Number(DB.cfg.slaDays) || 3) + ' hari kerja</b><small>' +
        lc + ' belum diperiksa · ' + (late.length - lc) + ' menunggu persetujuan</small></span>' + ic('right', 'sm') + '</button>' : '') +
      '<div class="db-charts"><div class="tk-sec"><h2>Grafik</h2><span class="db-arrows"><button class="iconbtn" type="button" data-sl="-1" aria-label="Grafik sebelumnya">' + ic('left', 'sm') + '</button><button class="iconbtn" type="button" data-sl="1" aria-label="Grafik berikutnya">' + ic('right', 'sm') + '</button></span></div>' +
        '<div class="db-track" id="trk" role="region" aria-label="Grafik, geser kiri-kanan">' +
          dashChart('Komposisi status', dashDonut(cards.map(function (c) { return [c[0], cp[c[0]] || 0, c[2]]; }), per.length, noun, canTrack)) +
          dashChart('Tren ' + (span > 100 * 864e5 ? 'per bulan' : 'per minggu'), dashTrend(all, from, to, isSo)) +
          (isSo ? '' : '<section class="db-chart" id="chSvc"><div class="dt-h"><h2>Per layanan</h2></div><div class="db-cin">' + svcChart + '</div></section>' +
            '<section class="db-chart" id="chAvg" hidden><div class="dt-h"><h2>Rata-rata waktu</h2></div><div class="db-cin"></div></section>') +
        '</div><div class="db-dots" id="dots"></div></div>' +
      '<button type="button" class="dt-card db-cum" id="cum">' + ic('grid') + '<b>Statistik kumulatif</b><small>' + all.length + ' ' + noun + '</small>' + ic(st.cum ? 'up' : 'down', 'sm') + '</button>' +
      (st.cum ? '<div class="db-tiles cum">' + cards.map(function (c) { return '<div class="db-tile ' + c[1] + '"><b>' + (ca[c[0]] || 0) + '</b><span>' + c[0] + '</span></div>'; }).join('') + '</div>' : '') + '</div>';
    // ---------- Rekapitulasi ----------
    var chip = function (t, k) { return '<button type="button" class="tk-chip" data-rm="' + esc(k) + '" aria-label="Hapus filter ' + esc(t) + '">' + esc(t) + ' ' + ic('x', 'sm') + '</button>'; };
    var chips = (useFin ? chip('Dasar: Selesai', 'b:') : '') + F.status.map(function (s) { return chip(s, 's:' + s); }).join('') + F.svc.map(function (s) { return chip(s, 'v:' + s); }).join('');
    var soTables = '';
    if (isSo) {
      var km = function (x) { return x.est && x.est.km ? Number(x.est.km) : 0; }, r1 = function (n) { return String(Math.round(n * 10) / 10).replace('.', ','); };
      var bySvc = {}, byStaff = {}, krL = rk.filter(isKr), byKr = {};
      krL.forEach(function (x) { if (!x.assigneeName) return; var b = byKr[x.assigneeName] = byKr[x.assigneeName] || { n: 0, done: 0, rev: 0, d: [] }; b.n++; if (x.status === 'Selesai') b.done++; b.rev += (x.kr || {}).rev || 0; if (x.kr && x.kr.days != null) b.d.push(x.kr.days); });
      rk.forEach(function (x) {
        var a = bySvc[x.serviceName || '-'] = bySvc[x.serviceName || '-'] || { n: 0, km: 0 }; a.n++; a.km += km(x);
        if (isKr(x)) return;
        if (x.assigneeName) { var b = byStaff[x.assigneeName] = byStaff[x.assigneeName] || { n: 0, done: 0, pts: 0, km: 0 }; b.n++; if (x.status === 'Selesai') b.done++; b.pts += (x.stops || []).length || 2; b.km += km(x); }
      });
      var ks = Object.keys(bySvc).sort(function (a, b) { return bySvc[b].n - bySvc[a].n; }), kp = Object.keys(byStaff).sort(function (a, b) { return byStaff[b].n - byStaff[a].n; });
      soTables = '<section class="dt-card"><div class="dt-h"><h2>Per layanan</h2><span>pesanan · km</span></div>' + (ks.length ? '<div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>Layanan</th><th class="r">Pesanan</th><th class="r">Total km</th><th class="r">Rata-rata</th></tr></thead><tbody>' +
        ks.map(function (k) { var a = bySvc[k]; return '<tr><td class="b">' + esc(k) + '</td><td class="r">' + a.n + '</td><td class="r">' + r1(a.km) + '</td><td class="r">' + (a.n ? r1(a.km / a.n) + ' km' : '–') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted dt-pad" style="padding-top:12px">Tidak ada data.</p>') + '</section>' +
        '<section class="dt-card"><div class="dt-h"><h2>Per petugas</h2><span>sesuai filter</span></div>' + (kp.length ? '<div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>Petugas</th><th class="r">Pesanan</th><th class="r">Selesai</th><th class="r">Titik</th><th class="r">Total km</th></tr></thead><tbody>' +
        kp.map(function (k) { var b = byStaff[k]; return '<tr><td class="b">' + esc(k) + '</td><td class="r">' + b.n + '</td><td class="r">' + b.done + '</td><td class="r">' + b.pts + '</td><td class="r">' + r1(b.km) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted dt-pad" style="padding-top:12px">Belum ada petugas pada data ini.</p>') + '</section>';
    }
    if (isSo && krL.length) soTables += '<section class="dt-card"><div class="dt-h"><h2>Tim Kreatif</h2><span>sesuai filter</span></div>' + (Object.keys(byKr).length ? '<div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>Petugas</th><th class="r">Pekerjaan</th><th class="r">Selesai</th><th class="r">Revisi</th><th class="r">Rata-rata hari</th></tr></thead><tbody>' +
      Object.keys(byKr).sort(function (a, b) { return byKr[b].n - byKr[a].n; }).map(function (k) { var b = byKr[k]; return '<tr><td class="b">' + esc(k) + '</td><td class="r">' + b.n + '</td><td class="r">' + b.done + '</td><td class="r">' + b.rev + '</td><td class="r">' + (b.d.length ? r1(b.d.reduce(function (x, y) { return x + y; }, 0) / b.d.length) : '–') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="muted dt-pad">Belum ada yang diambil.</p>') + '</section>';
    p1.innerHTML = '<div class="db-body">' +
      '<div class="db-rbar"><button class="btn primary" type="button" id="flt">' + ic('filter', 'sm') + ' Filter' + (nF ? ' · ' + nF : '') + '</button><button class="btn db-xls" type="button" id="xls">' + ic('download', 'sm') + ' Excel</button></div>' +
      (chips ? '<div class="tk-chips db-fchips">' + chips + '</div>' : '') +
      '<div class="dt-card db-sum"><span class="db-ti">' + ic(useFin ? 'check' : isSo ? 'truck' : 'clipboard') + '</span><span class="grow"><small>' + (nF ? 'Sesuai filter' : 'Semua ' + noun + ' periode ini') + '</small><b>' + rk.length + ' ' + noun + '</b></span></div>' +
      (isSo ? soTables : '<div id="rk" class="db-rk"></div>') +
      '<section class="dt-card"><div class="dt-h"><h2>Daftar ' + noun + '</h2><span>' + rows.length + '</span></div>' +
        '<div class="dt-pad" style="padding-top:12px"><label class="tk-search">' + ic('search') + '<input id="q" type="search" aria-label="Cari" placeholder="Cari klien, layanan, kode" value="' + esc(st.q) + '"></label></div>' +
        '<div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>' + (isSo ? 'Pesanan' : 'Nama perusahaan klien') + '</th><th>' + (isSo ? 'Petugas' : 'Layanan') + '</th><th>' + (useFin ? 'Selesai' : 'Diajukan') + '</th><th>Status</th></tr></thead><tbody>' +
        (rows.length ? rows.slice(0, st.all ? 500 : 10).map(function (x) {
          return '<tr data-go="' + (isSo ? 'so/' : 'req/') + x.id + '" style="cursor:pointer"><td class="b">' + esc(isSo ? (x.serviceName || '') + (soRoute(x) ? ' · ' + soRoute(x) : '') : x.clientName) + '</td><td>' + esc(isSo ? x.assigneeName || '-' : x.serviceName) + '</td><td>' + fmtDate(useFin ? fT(x) : cT(x)) + '</td><td>' + stChip(x.status) + '</td></tr>';
        }).join('') : '<tr><td colspan="4" class="muted" style="text-align:center">Tidak ada data yang sesuai</td></tr>') + '</tbody></table></div>' +
        (rows.length > 10 ? '<button type="button" class="db-all" id="all">' + (st.all ? 'Tampilkan lebih sedikit' : 'Tampilkan semua (' + rows.length + ')') + '</button>' : '') + '</section></div>';
    pager.append(p0, p1); v.append(pager);
    var head = v.firstElementChild;
    var mark = function () { Array.prototype.forEach.call(head.querySelectorAll('[data-tab]'), function (x) { x.setAttribute('aria-selected', String(Number(x.dataset.tab) === st.tab)); }); };
    var pg = HPager(pager, function (i) { var ch = st.tab !== i; st.tab = i; mark(); if (ch && window.Motion) setTimeout(function () { Motion.replay(v); }, 60); });
    pg.go(st.tab, false);

    var reRender = function () { var y = window.scrollY; PageDash.render(v); window.scrollTo(0, y); };
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { reRender(); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    $('#per', v).onclick = function () { dashPeriodSheet(st, reRender); };
    $('#unit', v).onclick = function () {
      var pick = st.unit;
      var body = el('div', { class: 'tk-radio', role: 'radiogroup', 'aria-label': 'Unit' }, [['', 'Semua unit']].concat(units.map(function (c) { return [c.id, c.name]; })).map(function (o) {
        return el('label', null, el('input', { type: 'radio', name: 'dbu', checked: o[0] === st.unit, onchange: function () { pick = o[0]; } }), el('b', null, o[1]));
      }));
      modal({ sheet: true, title: 'Unit', body: body, actions: [{ label: 'Batal' }, { label: 'Terapkan', cls: 'primary', onClick: function (c) { st.unit = pick; c(); reRender(); } }] });
    };
    $('#flt', v).onclick = function () { dashFilterSheet(st, isSo, svcs, reRender); };
    if ($('#slaN', v)) $('#slaN', v).onclick = function () { Router.go(navOf(role()) && navOf(role()).some(function (n) { return n[0] === 'tasks'; }) ? 'tasks' : 'track'); };
    $('#cum', v).onclick = function () { st.cum = !st.cum; reRender(); };
    if ($('#all', v)) $('#all', v).onclick = function () { st.all = !st.all; reRender(); };
    $('#xls', v).onclick = function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('dash.export', { from: st.from, to: st.to, companyId: st.unit, kind: isSo ? 'so' : 'req', basis: useFin ? 'finished' : 'created', status: F.status, services: F.svc }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
        .catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
    };
    var goTrack = function (target, fin) {
      TrackPreset = Object.assign({ tile: '', special: '' }, target || {}, { from: st.from, to: st.to, unit: st.unit, basis: fin ? 'finished' : 'created', label: label, unitName: st.unit ? unitName : '', all: st.preset === 'all' });
      Router.go('track');
    };
    v.onclick = function (e) {
      var tb = e.target.closest('[data-tab]');
      if (tb) { st.tab = Number(tb.dataset.tab); pg.go(st.tab, true); mark(); return; }
      var rm = e.target.closest('[data-rm]');
      if (rm) {
        var k = rm.dataset.rm, val = k.slice(2);
        if (k === 'b:') F.basis = 'created'; else if (k[0] === 's') F.status = F.status.filter(function (x) { return x !== val; }); else F.svc = F.svc.filter(function (x) { return x !== val; });
        reRender(); return;
      }
      if (e.target.closest('#doneN')) { goTrack(null, true); return; }
      var tk = e.target.closest('[data-tk]');
      if (tk) { goTrack(tk.dataset.tk === 'all' ? null : cards[Number(tk.dataset.tk)][3]); return; }
      var dt = e.target.closest('[data-dot]');
      if (dt) { var tr = $('#trk', v); tr.scrollTo({ left: Number(dt.dataset.dot) * (tr.firstElementChild.offsetWidth + 14), behavior: 'smooth' }); return; }
      var s = e.target.closest('[data-sl]');
      if (s) { var tr2 = $('#trk', v); tr2.scrollBy({ left: Number(s.dataset.sl) * (tr2.firstElementChild.offsetWidth + 14), behavior: 'smooth' }); return; }
      var t = e.target.closest('[data-go]'); if (t) Router.go(t.dataset.go);
    };
    dashDots(v);
    if (!isSo) { dashRekap(v, st); dashAvg(v, st); }
  }
};
/** Lembar Filter Rekapitulasi: dasar tanggal (pengajuan), status & layanan boleh beberapa sekaligus. */
function dashFilterSheet(st, isSo, svcs, done) {
  var f = { basis: st.f.basis, status: st.f.status.slice(), svc: st.f.svc.slice() };
  var STS = isSo ? ['Menunggu', 'Diterima', 'Terjadwal', 'Berjalan', 'Selesai', 'Gagal', 'Dibatalkan'] : ['Pemberkasan', 'Diproses', 'Hold', 'Selesai', 'Dibatalkan', 'Tidak Aktif'];
  var group = function (title, items, arr) {
    return el('div', { class: 'db-fg' }, el('div', { class: 'db-fl' }, title), el('div', { class: 'tk-radio db-checks' }, items.map(function (t) {
      return el('label', null, el('input', { type: 'checkbox', checked: arr.indexOf(t) >= 0, onchange: function (e) { var i = arr.indexOf(t); if (e.target.checked && i < 0) arr.push(t); if (!e.target.checked && i >= 0) arr.splice(i, 1); } }), el('b', null, t));
    })));
  };
  var seg = null;
  if (!isSo) {
    seg = el('div', { class: 'db-seg', role: 'radiogroup', 'aria-label': 'Dasar tanggal' });
    var paintSeg = function () { Array.prototype.forEach.call(seg.children, function (b) { b.setAttribute('aria-selected', String(b.dataset.b === f.basis)); }); };
    [['created', 'Diajukan'], ['finished', 'Selesai']].forEach(function (o) { seg.append(el('button', { type: 'button', role: 'radio', 'data-b': o[0], onclick: function () { f.basis = o[0]; paintSeg(); } }, o[1])); });
    paintSeg();
  }
  var body = el('div', { class: 'db-fsheet' }, seg ? el('div', { class: 'db-fg' }, el('div', { class: 'db-fl' }, 'Dasar tanggal'), seg) : null, group('Status', STS, f.status), svcs.length ? group('Layanan', svcs, f.svc) : null);
  modal({ sheet: true, title: 'Filter', body: body, actions: [
    { label: 'Reset', onClick: function (c) { st.f = { basis: 'created', status: [], svc: [] }; st.all = false; c(); done(); } },
    { label: 'Tampilkan', cls: 'primary', onClick: function (c) { st.f = f; st.all = false; c(); done(); } }] });
}
var BULAN_L = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function dashPeriodLabel(st) {
  if (st.preset === 'all') return 'Sepanjang waktu';
  var f = st.from.split('-'), t = st.to.split('-');
  var last = new Date(Number(t[0]), Number(t[1]), 0).getDate();
  if (f[2] === '01' && f[0] === t[0] && f[1] === t[1] && Number(t[2]) === last) return BULAN_L[Number(f[1]) - 1] + ' ' + f[0];
  if (f[0] === t[0] && f[1] === '01' && f[2] === '01' && t[1] === '12' && t[2] === '31') return 'Tahun ' + f[0];
  return fmtIso(st.from) + ' – ' + fmtIso(st.to);
}
function dashPeriodSheet(st, done) {
  var n = new Date(), y = n.getFullYear(), m = n.getMonth();
  var P = { month: [new Date(y, m, 1), new Date(y, m + 1, 0)], last: [new Date(y, m - 1, 1), new Date(y, m, 0)], q3: [new Date(y, m - 2, 1), new Date(y, m + 1, 0)], year: [new Date(y, 0, 1), new Date(y, 11, 31)], all: [new Date(2000, 0, 1), new Date(y, 11, 31)] };
  var pick = st.preset || 'custom', f = { from: st.from, to: st.to };
  var dates = el('div', { class: 'grid2 db-dates' },
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Dari'), el('input', { type: 'date', value: st.from, oninput: function (e) { f.from = e.target.value; setPick('custom'); } })),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Sampai'), el('input', { type: 'date', value: st.to, oninput: function (e) { f.to = e.target.value; setPick('custom'); } })));
  var radios = {};
  var setPick = function (p) { pick = p; Object.keys(radios).forEach(function (k) { radios[k].checked = k === p; }); dates.classList.toggle('off', p !== 'custom'); };
  var body = el('div', null, el('div', { class: 'tk-radio', role: 'radiogroup', 'aria-label': 'Periode' }, [['month', 'Bulan ini'], ['last', 'Bulan lalu'], ['q3', '3 bulan terakhir'], ['year', 'Tahun ini'], ['all', 'Sepanjang waktu'], ['custom', 'Pilih tanggal']].map(function (o) {
    return el('label', null, radios[o[0]] = el('input', { type: 'radio', name: 'dbp', checked: o[0] === pick, onchange: function () { setPick(o[0]); } }), el('b', null, o[1]));
  })), dates);
  setPick(pick);
  modal({ sheet: true, title: 'Periode', body: body, actions: [{ label: 'Batal' }, { label: 'Terapkan', cls: 'primary', onClick: function (c) {
    if (pick === 'custom') { if (!f.from || !f.to || f.from > f.to) return toast('Periksa tanggal awal dan akhir', 'err'); st.from = f.from; st.to = f.to; }
    else { st.from = isoDate(P[pick][0]); st.to = isoDate(P[pick][1]); }
    st.preset = pick; c(); done();
  } }] });
}
function dashChart(title, inner) { return '<section class="db-chart"><div class="dt-h"><h2>' + esc(title) + '</h2></div><div class="db-cin">' + inner + '</div></section>'; }
function dashDonut(segs, total, noun, link) {
  var S = 132, T = 18, r = (S - T) / 2, C = 2 * Math.PI * r, off = 0, out = '';
  segs.forEach(function (s) {
    if (!s[1] || !total) return;
    var L = C * s[1] / total;
    out += '<circle cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + r + '" fill="none" stroke="' + s[2] + '" stroke-width="' + T + '" stroke-dasharray="' + Math.max(L - (segs.length > 1 ? 2 : 0), 0.1).toFixed(1) + ' ' + C.toFixed(1) + '" stroke-dashoffset="' + (-off).toFixed(1) + '" transform="rotate(-90 ' + S / 2 + ' ' + S / 2 + ')"/>';
    off += L;
  });
  if (!total) out = '<circle cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + r + '" fill="none" stroke="var(--line2)" stroke-width="' + T + '"/>';
  return '<div class="db-donut"><svg viewBox="0 0 ' + S + ' ' + S + '" width="' + S + '" height="' + S + '" role="img" aria-label="Komposisi status">' + out +
    '<text x="' + S / 2 + '" y="' + (S / 2 - 1) + '" text-anchor="middle" font-size="26" font-weight="800" fill="currentColor">' + total + '</text><text x="' + S / 2 + '" y="' + (S / 2 + 16) + '" text-anchor="middle" font-size="11" class="db-mut">' + noun + '</text></svg>' +
    '<div class="db-leg">' + segs.map(function (s, i) { return '<' + (link ? 'button type="button" data-tk="' + i + '"' : 'div') + ' class="db-li"><i style="background:' + s[2] + '"></i><span>' + esc(s[0]) + '</span><b>' + s[1] + '</b></' + (link ? 'button' : 'div') + '>'; }).join('') + '</div></div>';
}
/** Tren: jumlah diajukan & selesai per minggu (≤100 hari) atau per bulan, di dalam periode terpilih. */
function dashTrend(all, from, to, isSo) {
  var monthly = to - from > 100 * 864e5;
  if (to - from > 3 * 366 * 864e5) { var tMin = Math.min.apply(null, all.map(function (x) { return Number(x.createdAt) || to; }).concat([to])); from = Math.max(from, new Date(new Date(tMin).getFullYear(), new Date(tMin).getMonth(), 1).getTime()); }
  var keys = [], lab = [];
  if (monthly) { var d = new Date(from); d = new Date(d.getFullYear(), d.getMonth(), 1); while (d.getTime() <= to && keys.length < 36) { keys.push(d.getTime()); lab.push(BULAN[d.getMonth()].slice(0, 3)); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); } }
  else { var w = new Date(from); w.setHours(0, 0, 0, 0); w.setDate(w.getDate() - ((w.getDay() + 6) % 7)); while (w.getTime() <= to && keys.length < 16) { keys.push(w.getTime()); lab.push(w.getDate() + ' ' + BULAN[w.getMonth()].slice(0, 3)); w = new Date(w.getTime() + 7 * 864e5); } }
  if (!keys.length) return '<p class="muted">Tidak ada data.</p>';
  var idx = function (t) { if (!t || t < from || t > to) return -1; for (var i = keys.length - 1; i >= 0; i--) if (t >= keys[i]) return i; return -1; };
  var A = keys.map(function () { return 0; }), B = keys.map(function () { return 0; });
  all.forEach(function (x) {
    var i = idx(Number(x.createdAt)); if (i >= 0) A[i]++;
    var fT = isSo ? (x.status === 'Selesai' ? Number(x.updatedAt) : 0) : Number(x.finishedAt);
    var j = idx(fT); if (j >= 0) B[j]++;
  });
  var W = 320, H = 150, pl = 26, pr = 10, pt = 10, pb = 22, mx = Math.max(4, Math.max.apply(null, A.concat(B)));
  var step = mx <= 4 ? 1 : Math.ceil(mx / 4);
  mx = step * 4;
  var X = function (i) { return keys.length === 1 ? (pl + W - pr) / 2 : pl + i * (W - pl - pr) / (keys.length - 1); }, Y = function (v) { return pt + (H - pt - pb) * (1 - v / mx); };
  var g = '';
  for (var v = 0; v <= mx; v += step) g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" class="db-grid"/><text x="' + (pl - 6) + '" y="' + (Y(v) + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" class="db-mut">' + v + '</text>';
  var pts = function (arr) { return arr.map(function (v, i) { return X(i).toFixed(1) + ',' + Y(v).toFixed(1); }).join(' L'); };
  var area = 'M' + pts(A) + ' L' + X(A.length - 1).toFixed(1) + ',' + Y(0).toFixed(1) + ' L' + X(0).toFixed(1) + ',' + Y(0).toFixed(1) + ' Z';
  var every = Math.ceil(keys.length / 5);
  var xl = lab.map(function (t, i) { return (i % every === 0 || i === lab.length - 1) && !(i !== lab.length - 1 && lab.length - 1 - i < every && i % every === 0 && i !== 0) ? '<text x="' + X(i).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="9.5" class="db-mut">' + esc(t) + '</text>' : ''; }).join('');
  var n = keys.length - 1;
  return '<div class="db-leg2"><span><i class="a"></i>Diajukan ' + A.reduce(function (a, b) { return a + b; }, 0) + '</span><span><i class="b"></i>Selesai ' + B.reduce(function (a, b) { return a + b; }, 0) + '</span></div>' +
    '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Tren ' + (monthly ? 'per bulan' : 'per minggu') + '">' + g +
    '<path d="' + area + '" class="db-area"/><path d="M' + pts(A) + '" class="db-la"/><path d="M' + pts(B) + '" class="db-lb"/>' +
    '<circle cx="' + X(n).toFixed(1) + '" cy="' + Y(A[n]).toFixed(1) + '" r="3.5" class="db-da"/><circle cx="' + X(n).toFixed(1) + '" cy="' + Y(B[n]).toFixed(1) + '" r="3.5" class="db-db"/>' + xl + '</svg>';
}
function dashDots(v) {
  var tr = $('#trk', v), dots = $('#dots', v); if (!tr || !dots) return;
  var draw = function () {
    var kids = Array.prototype.filter.call(tr.children, function (c) { return !c.hidden; });
    var w = (kids[0] ? kids[0].offsetWidth : 1) + 14, vis = Math.max(1, Math.round(tr.clientWidth / w)), pages = Math.max(1, kids.length - vis + 1);
    var cur = Math.min(pages - 1, Math.round(tr.scrollLeft / w));
    dots.innerHTML = pages > 1 ? kids.slice(0, pages).map(function (k, i) { return '<button type="button" data-dot="' + i + '" class="' + (i === cur ? 'on' : '') + '" aria-label="Grafik ' + (i + 1) + '"><i></i></button>'; }).join('') : '';
  };
  tr.addEventListener('scroll', function () { clearTimeout(tr._t); tr._t = setTimeout(draw, 60); }, { passive: true });
  tr._redraw = draw;
  setTimeout(draw, 0);
}

/** Rekap kinerja dari server sesuai filter: rata-rata waktu (khusus Unit Kerja & Superadmin), per layanan, per orang. */
function dashRekapLoad(st, params, cb, fail) {
  var key = 'rekap_' + JSON.stringify(params);
  var c = LS.get(key, null);
  if (c) cb(c);
  st._rk = st._rk || {};
  if (c && Date.now() - (st._rk[key] || 0) < 60000) return;   // render ulang (ketik, sinkron) tidak memanggil server lagi
  st._rk[key] = Date.now();
  API.call('dash.rekap', params).then(function (k) { LS.set(key, k); cb(k); }).catch(function (e) { if (!c && fail) fail(e); });
}
function dashRekap(v, st) {
  var box = $('#rk', v); if (!box) return;
  var params = { from: st.from, to: st.to, basis: st.f.basis, companyId: st.unit, status: st.f.status, services: st.f.svc };
  var num = function (x) { return x === null || x === undefined ? '–' : String(x).replace('.', ','); };
  var paint = function (k) {
    if (!box.isConnected) return;
    var h = '';
    if (k.showTime && k.avg) h += '<section class="dt-card"><div class="dt-h"><h2>Rata-rata waktu</h2><span>hari kerja</span></div><div class="db-avg">' +
      [['Pemeriksaan pertama', k.avg.check], ['Persetujuan Direktur', k.avg.approve], ['Pengerjaan (tanpa Hold)', k.avg.work], ['Selesai', k.avg.done]].map(function (c, i) {
        return '<div><small>' + c[0] + '</small><b>' + (i === 3 ? c[1] : num(c[1])) + '</b><span>' + (i === 3 ? 'pengajuan' : c[1] === null ? '' : 'hari') + '</span></div>';
      }).join('') + '</div></section>';
    if (k.perUnit && k.perUnit.length > 1) h += '<section class="dt-card"><div class="dt-h"><h2>Per unit pengaju</h2><span>' + k.perUnit.length + ' unit</span></div><div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>Unit</th><th class="r">Jumlah</th><th class="r">Selesai</th><th class="r">Batal</th></tr></thead><tbody>' +
      k.perUnit.map(function (x) { var c = comp(x.id); return '<tr><td class="b"><span class="kv-unit">' + (c ? unitMark(c) : '') + '<span>' + esc(c ? c.name : x.name) + '</span></span></td><td class="r">' + x.total + '</td><td class="r">' + x.done + '</td><td class="r">' + x.cancel + '</td></tr>'; }).join('') +
      '</tbody></table></div></section>';
    h += '<section class="dt-card"><div class="dt-h"><h2>Per layanan</h2><span>' + k.perService.length + ' layanan</span></div>' + (k.perService.length ? '<div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>Layanan</th><th class="r">Jumlah</th><th class="r">Selesai</th><th class="r">Batal</th>' + (k.showTime ? '<th class="r">Rata-rata kerja</th>' : '') + '</tr></thead><tbody>' +
      k.perService.map(function (x) { return '<tr><td class="b">' + esc(x.name) + '</td><td class="r">' + x.total + '</td><td class="r">' + x.done + '</td><td class="r">' + x.cancel + '</td>' + (k.showTime ? '<td class="r">' + (x.work === null ? '–' : num(x.work) + ' hari') + '</td>' : '') + '</tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="muted dt-pad" style="padding-top:12px">Tidak ada data yang sesuai.</p>') + '</section>';
    if (k.perPerson) h += '<section class="dt-card"><div class="dt-h"><h2>Per orang</h2><span>jumlah aksi di periode ini</span></div>' + (k.perPerson.length ? '<div class="scroll-x"><table class="tbl db-tbl"><thead><tr><th>Nama</th>' +
      k.acts.map(function (a) { return '<th class="r">' + esc(a.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      k.perPerson.map(function (p) { return '<tr><td class="b">' + esc(p.name) + '<div class="xs muted" style="font-weight:400">' + esc(p.role) + '</div></td>' + k.acts.map(function (a) { return '<td class="r">' + (p.counts[a.key] || 0) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="muted dt-pad" style="padding-top:12px">Belum ada aksi pada periode ini.</p>') + '</section>';
    box.innerHTML = h;
  };
  box.innerHTML = '<section class="dt-card"><p class="muted dt-pad" style="padding-top:12px">Memuat rekap…</p></section>';
  dashRekapLoad(st, params, paint, function (e) { if (box.isConnected) box.innerHTML = '<section class="dt-card"><p class="muted dt-pad" style="padding-top:12px">' + esc(e.network ? 'Butuh sinyal untuk memuat rekap.' : e.message) + '</p></section>'; });
}
/** Grafik Rata-rata waktu di Ringkasan: dari pekerjaan yang selesai di periode (tanpa filter). */
function dashAvg(v, st) {
  var num = function (x) { return x === null || x === undefined ? '–' : String(x).replace('.', ','); };
  dashRekapLoad(st, { from: st.from, to: st.to, basis: 'finished', companyId: st.unit, status: [], services: [] }, function (k) {
    var ca = $('#chAvg', v); if (!ca || !ca.isConnected) return;
    if (!(k.showTime && k.avg)) { ca.hidden = true; return; }
    var sla = Number(DB.cfg.slaDays) || 3, list = [['Pemeriksaan pertama', k.avg.check, sla], ['Persetujuan Direktur', k.avg.approve, sla], ['Pengerjaan', k.avg.work, null]];
    var m2 = Math.max.apply(null, [sla * 1.5].concat(list.map(function (x) { return Number(x[1]) || 0; }))) * 1.1;
    ca.hidden = false;
    $('.db-cin', ca).innerHTML = '<div class="db-bars">' + list.map(function (x) {
      var val = Number(x[1]) || 0, okc = x[2] && x[1] !== null && val <= x[2];
      return '<div class="db-bar"><div class="db-bt"><span>' + x[0] + '</span><b>' + (x[1] === null ? '–' : num(x[1]) + ' hari') + '</b></div><div class="db-track1"><i class="' + (okc ? 'ok' : 'run') + '" style="width:' + (val * 100 / m2).toFixed(1) + '%"></i>' +
        (x[2] ? '<em style="left:' + (x[2] * 100 / m2).toFixed(1) + '%"></em>' : '') + '</div></div>';
    }).join('') + '</div><div class="db-leg3"><span><em></em>Batas SLA ' + sla + ' hari kerja</span></div>';
    var tr = $('#trk', v); if (tr && tr._redraw) tr._redraw();
  });
}

/* ================= MyTask (update-42) ================= */
var TASK_IC = { kirim: 'send', cuti: 'calendar', rawat: 'wrench', izin: 'check', susulan: 'upload', siklus: 'calendar', berkas: 'upload', periksa: 'clipboard', jadwal: 'clock', terlambat: 'alert', tugas: 'truck', ringkas: 'grid', tagihan: 'wallet', dana: 'send', bersih: 'broom', rusak: 'wrench', desain: 'brush', hasil: 'image' };
var TASK_CAT = [['req', 'Pengajuan', ['izin', 'periksa', 'berkas', 'susulan', 'siklus', 'kirim'], 'warn'], ['so', 'Support', ['jadwal', 'terlambat', 'tugas', 'desain', 'hasil'], 'info'], ['keu', 'Keuangan', ['tagihan', 'dana'], 'info'], ['ga', 'Kebersihan', ['bersih', 'rusak'], 'warn'], ['hr', 'Cuti & aset', ['cuti', 'rawat'], 'ok'], ['sum', 'Ringkasan', ['ringkas'], 'gray']];
/** Tombol di kartu MyTask: label + aksi yang langsung dijalankan di halaman tujuan. */
function taskAct(x) {
  var isReq = /^req\//.test(x.link || ''), isSo = /^so\//.test(x.link || '');
  switch (x.type) {
    case 'periksa': return { label: 'Periksa', act: isReq ? 'check' : '' };
    case 'izin': return { label: 'Setujui', act: isReq ? 'approve' : '' };
    case 'berkas': return { label: 'Lengkapi', act: isReq ? 'upload' : '' };
    case 'susulan': return /^Tinjau/.test(x.title) ? { label: 'Tinjau' } : { label: 'Unggah', act: isReq ? 'upload' : '' };
    case 'siklus': return isReq ? { label: 'Catat siklus', act: 'recordCycle' } : { label: 'Ajukan' };
    case 'kirim': return /^Minta/.test(x.title) ? { label: 'Minta kirim', act: 'dkAsk' } : { label: 'Kirim', act: 'dkShip' };   // update-61
    case 'hasil': return { label: 'Tinjau' };
    case 'desain': return { label: 'Buka' };
    case 'jadwal': if (/^Belum diambil 1 hari kerja/.test(x.title)) return { label: 'Tunjuk', act: 'assign' }; return { label: 'Jadwalkan', act: isSo ? 'assign' : '' };
    case 'tugas': return { label: 'Buka' };
    case 'cuti': case 'rusak': return { label: 'Tinjau' };
    case 'bersih': return { label: 'Alihkan' };
    case 'tagihan': return { label: /^(\S+)/.exec(x.title)[1].replace('Persetujuan', 'Tinjau') };
    case 'dana': return { label: /^(\S+)/.exec(x.title)[1].replace('Persetujuan', 'Tinjau') };
    case 'terlambat': case 'rawat': return { label: 'Lihat' };
    default: return { label: 'Buka' };
  }
}
function agoText(ms) {
  ms = Number(ms) || 0; if (!ms) return '';
  var d = Date.now() - ms, m = Math.round(d / 60000);
  if (d < 0) { var days = Math.ceil(-d / 864e5); return days <= 1 ? 'hari ini' : days + ' hari lagi'; }
  if (m < 60) return m <= 1 ? 'baru saja' : m + ' menit lalu';
  if (m < 1440) return Math.round(m / 60) + ' jam lalu';
  var dd = Math.round(m / 1440); return dd === 1 ? 'kemarin' : dd < 31 ? dd + ' hari lalu' : fmtDate(ms);
}
var PageTasks = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { cat: '' };
    var all = (DB.tasks || []).slice().sort(function (a, b) { return (Number(a.at) || 0) - (Number(b.at) || 0); });
    var cats = TASK_CAT.map(function (c) { return { c: c, n: all.filter(function (x) { return c[2].indexOf(x.type) >= 0; }).length }; }).filter(function (c) { return c.n; });
    if (st.cat && !cats.some(function (c) { return c.c[0] === st.cat; })) st.cat = '';
    v.innerHTML = (cats.length > 1 ? '<div class="mn-head">' : '<div class="mn-head" hidden>') +
      (cats.length > 1 ? '<div class="tk-tiles" role="tablist" aria-label="Kategori" style="grid-template-columns:repeat(' + cats.length + ',minmax(0,1fr))">' + cats.map(function (c) {
        var on = st.cat === c.c[0];
        return '<button type="button" role="tab" class="tk-tile ' + c.c[3] + (on ? ' on' : '') + '" data-cat="' + c.c[0] + '" aria-selected="' + on + '"><b>' + c.n + '</b><span>' + c.c[1] + '</span></button>';
      }).join('') + '</div>' : '') + '</div>';
    var body = el('div', { class: 'tk-body' }), h = '';
    TASK_CAT.forEach(function (c) {
      if (st.cat && st.cat !== c[0]) return;
      var list = all.filter(function (x) { return c[2].indexOf(x.type) >= 0; });
      if (!list.length) return;
      h += '<div class="tk-sec"><h2>' + c[1] + '</h2><span>' + list.length + '</span></div><div class="tk-list">' + list.map(function (x, i) {
        var a = taskAct(x), tone = x.type === 'terlambat' ? 'err' : c[3];
        return '<div class="tk-card mt-card" data-i="' + all.indexOf(x) + '"><div class="tk-row" style="align-items:flex-start"><span class="mt-ic ' + tone + '">' + ic(TASK_IC[x.type] || 'task', 'sm') + '</span>' +
          '<div class="grow" style="min-width:0"><div class="tk-t">' + esc(x.title) + '</div><div class="tk-s">' + esc(x.sub || '') + '</div>' + (x.at ? '<div class="tk-meta">' + esc(agoText(x.at)) + '</div>' : '') + '</div>' +
          '<button class="btn sm ' + (a.act ? 'primary' : 'tk-out') + '" type="button" data-act="' + (a.act || '') + '">' + esc(a.label) + '</button></div></div>';
      }).join('') + '</div>';
    });
    if (!h) h = emptyHtml('check', 'Semua beres', { sub: 'Tidak ada yang menunggu tindakan Anda', tone: 'ok' });
    body.innerHTML = h;
    v.append(body);
    v.onclick = function (e) {
      var c = e.target.closest('[data-cat]');
      if (c) { st.cat = st.cat === c.dataset.cat ? '' : c.dataset.cat; PageTasks.render(v); return; }
      var card = e.target.closest('[data-i]'); if (!card) return;
      var x = all[Number(card.dataset.i)], b = e.target.closest('[data-act]');
      if (b && b.dataset.act && x.link) { var p = x.link.split('/'); PendingDo = { id: p[1], act: b.dataset.act }; }
      Router.go(x.link);
    };
  }
};

/* ================= Notifikasi (update-42) ================= */
function notifIcon(n) {
  var t = (n.title + ' ' + n.body).toLowerCase();
  if (/kerusakan|sedang ditangani|sudah diperbaiki/.test(t)) return ['wrench', /diperbaiki/.test(t) ? 'ok' : 'warn'];
  if (/^(diminta ulang|sudah diulang|tugas tambahan)/.test(t)) return ['broom', 'info'];
  return /batal|tolak|hold|terlambat|lewat/.test(t) ? ['alert', 'err'] : /perbaikan|belum lengkap|perlu/.test(t) ? ['alert', 'warn'] : /selesai|disetujui|persetujuan diberikan|diterima|lengkap/.test(t) ? ['check', 'ok'] :
    /support|pesanan|jadwal|titik|tugas/.test(t) ? ['truck', 'info'] : /cuti/.test(t) ? ['calendar', 'ok'] : /dokumen|susulan|unggah|informasi/.test(t) ? ['file', 'info'] : ['bell', 'warn'];
}
var PageNotif = {
  render: function (v) {
    var st = v._st = v._st || { tab: 'all' };
    var list = (DB.notifs || []).slice().sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); });
    var unread = list.filter(function (n) { return !n.read; });
    var keepY = window.scrollY;
    v.innerHTML = '<div class="tk-head has-tabs">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman notifikasi"><button type="button" role="tab" data-t="all" aria-selected="' + (st.tab === 'all') + '">Semua</button><button type="button" role="tab" data-t="unread" aria-selected="' + (st.tab === 'unread') + '">Belum dibaca ' + (unread.length ? '<span class="dt-n">' + unread.length + '</span>' : '') + '</button>' +
      (DB.unread ? '<span class="tk-tools"><button class="btn sm" id="ra" type="button">' + ic('check', 'sm') + ' Tandai dibaca</button></span>' : '') + '</div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    var grp = function (arr) {
      if (!arr.length) return emptyHtml('bell', st.tab === 'unread' ? 'Tidak ada notifikasi baru' : 'Belum ada notifikasi');
      var today = isoDate(), ys = isoDate(new Date(Date.now() - 864e5)), h = '', last = null, g = '';
      arr.forEach(function (n) {
        var dd = isoDate(new Date(Number(n.createdAt) || Date.now())), lab = dd === today ? 'Hari ini' : dd === ys ? 'Kemarin' : dd > isoDate(new Date(Date.now() - 7 * 864e5)) ? 'Minggu ini' : 'Lebih lama';
        if (lab !== last) { if (g) h += g + '</div>'; h += '<div class="tk-sec"><h2>' + lab + '</h2></div>'; g = '<div class="tk-list">'; last = lab; }
        var icn = notifIcon(n);
        g += '<div class="tk-card nt-card' + (n.read ? '' : ' unread') + '" data-id="' + esc(n.id) + '" data-l="' + esc(n.link || '') + '"><div class="tk-row" style="align-items:flex-start"><span class="mt-ic ' + icn[1] + '">' + ic(icn[0], 'sm') + '</span>' +
          '<div class="grow" style="min-width:0"><div class="tk-t">' + esc(n.title) + '</div><div class="tk-s">' + esc(n.body || '') + '</div><div class="tk-meta">' + esc(agoText(n.createdAt)) + '</div></div>' + (n.read ? '' : '<i class="nt-dot" aria-label="Belum dibaca"></i>') + '</div></div>';
      });
      return h + g + '</div>';
    };
    [list, unread].forEach(function (arr, i) { var p = el('div', { class: 'hp-pane', role: 'tabpanel' }); p.innerHTML = '<div class="tk-body">' + grp(arr) + '</div>'; pager.append(p); });
    v.append(pager);
    var head = v.firstElementChild, keys = ['all', 'unread'];
    var mark = function () { Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (x) { x.setAttribute('aria-selected', String(x.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
    pg.go(keys.indexOf(st.tab), false);
    window.scrollTo(0, keepY);
    var ra = $('#ra', v);
    if (ra) ra.onclick = function () { DB.notifs.forEach(function (n) { n.read = true; }); DB.unread = 0; changed('notif'); Outbox.push('notif.read', { all: true }, 'Tandai dibaca'); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-t]');
      if (t) { st.tab = t.dataset.t; pg.go(keys.indexOf(st.tab), true); mark(); return; }
      var x = e.target.closest('[data-id]'); if (!x) return;
      var n = DB.notifs.find(function (k) { return k.id === x.dataset.id; });
      if (n && !n.read) { n.read = true; DB.unread = Math.max(0, DB.unread - 1); changed('notif'); Outbox.push('notif.read', { ids: [n.id] }, 'Tandai dibaca'); }
      var l = x.dataset.l; if (l && l !== 'notif') Router.go(l);
    };
  }
};

/* ================= Akun ================= */
/* ================= update-52: Hiburan · Boni (khusus HP) ================= */
function canPlayBoni() {
  if (Native.kind === 'android') return true;
  if (Native.kind) return false;   // EXE
  return !!(window.matchMedia && matchMedia('(pointer: coarse)').matches) && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}
var PageBoni = {
  render: function (v) {
    if (!canPlayBoni() || (DB.me && DB.me.remote)) { v.innerHTML = emptyHtml('lock', 'Boni hanya bisa dimainkan di HP.'); return; }
    v.innerHTML = '';
    v.append(el('iframe', { class: 'boni-frame', src: 'boni/index.html', title: 'Boni', allow: 'autoplay' }));
  }
};

/* update-54: jadwalkan notifikasi HP Boni (makan, minum, rokok) dari data Boni di perangkat.
 * Dihitung saat aplikasi dibuka, saat ke latar belakang, dan saat keluar dari Boni. APK v1.4.4+. */
var BoniNotify = {
  sync: function () {
    try {
      if (Native.kind !== 'android' || (LS.get('nativeCaps', []) || []).indexOf('boni.schedule') < 0 || !DB.me || DB.me.remote) return;
      var raw = localStorage.getItem('boni_v1_' + DB.me.id), S = raw ? JSON.parse(raw) : null, items = [];
      if (S && S.phase === 'room' && S.n) {
        var now = Date.now(), H = 3600e3, age = (Number(S.age) || 0) + Math.max(0, now - (Number(S.last) || now)) / H;
        var st = age < 24 ? 'egg' : age < 84 ? 'bayi' : age < 192 ? 'remaja' : 'dewasa';
        var nm = String(DB.me.name || 'Kawan').trim().split(/\s+/)[0];
        var say = function (w) { return st === 'bayi' ? 'mau… ' + w + '…' : st === 'remaja' ? 'Boni mau ' + w + ' dong!' : nm + ', Boni mau ' + w + ' dong!'; };
        var plan = function (kind, key, rate, word, emo) {
          var v = Number(S.n[key]); if (isNaN(v)) return;
          v -= Math.max(0, now - (Number(S.last) || now)) / H * rate;   // turun sejak terakhir disimpan
          var at = v <= 30 ? now + 5 * 60e3 : now + (v - 30) / rate * H;
          items.push({ kind: kind, at: Math.round(at), title: 'Boni ' + emo, body: say(word) });
        };
        if (st !== 'egg') {
          plan('makan', 'lapar', 6, 'madang', '🍚');
          plan('minum', 'haus', 7, 'nen', '🍼');
          if (st === 'dewasa') plan('rokok', 'rokok', 5, 'udud', '🚬');
        }
      }
      Native.call('boni.schedule', { items: items }).catch(function () {});
    } catch (e) { /* abaikan */ }
  }
};
document.addEventListener('visibilitychange', function () { if (document.hidden) BoniNotify.sync(); });
Bus.on('show', function (v) { if (v && v.key !== 'boni' && BoniNotify._in) BoniNotify.sync(); BoniNotify._in = !!(v && v.key === 'boni'); });

var PageAccount = {
  render: function (v) {
    var u = DB.me || {};
    var plat = esc(deviceLabel());
    var build = /^\d{9,}$/.test(String(CFG.UI_VERSION)) ? 'build ' + fmtDate(Number(CFG.UI_VERSION) * 1000, true) : 'build ' + esc(CFG.UI_VERSION || '-');
    v.innerHTML = '<div class="head"><h2>Akun</h2></div><div class="grid2"><div class="card"><div class="row"><div class="av-edit">' +
      '<button type="button" class="avatar big" id="avb" title="' + (u.remote ? 'Foto profil' : 'Ganti foto profil') + '">' + avatarHtml(u.name, DB.photo) + '</button>' +
      (u.remote ? '' : '<span class="av-cam" aria-hidden="true">' + ic('camera', 'sm') + '</span>') + '</div>' +
      '<div><div class="b" style="font-size:var(--t-num)">' + esc(u.name) + '</div><div class="muted">@' + esc(u.username) + ' · ' + esc(u.roleLabel) + (u.subRole ? ' (' + esc(u.subRole) + ')' : '') + '</div><div class="muted">' + esc(u.companyName || '') + '</div></div></div>' +
      '<dl class="kv mt"><dt>Perangkat</dt><dd>' + plat + '</dd><dt>Versi</dt><dd title="' + build + '"><span id="appv">' + APP_VERSION + '</span> <span class="muted xs">(' + build + ')</span>' + (Native.available ? ' <button type="button" class="linkbtn" id="updc">Periksa pembaruan</button>' : '') + '</dd><dt>Notifikasi</dt><dd>' + (S.platform === 'android' ? (S.fcm ? 'Push aktif (FCM)' : 'Token FCM belum ada') : S.platform === 'windows' ? 'Tray Windows' : 'Di dalam aplikasi') + '</dd>' +
      '<dt>Antrean offline</dt><dd>' + Outbox.pending() + ' item</dd><dt>Dokumen offline</dt><dd id="dcu">…</dd>' +
      '<dt>Privasi</dt><dd><a class="linkbtn" href="privacy.html">Kebijakan privasi</a></dd></dl>' +
      '<label class="switch-row mt"><span>' + ic('moon', 'sm') + ' Mode gelap</span><input type="checkbox" id="dk"' + (document.documentElement.classList.contains('dark') ? ' checked' : '') + '><i class="sw"></i></label>' +
      '<div class="row mt"><button class="btn soft" id="tn" type="button">' + ic('bell', 'sm') + ' Tes notifikasi</button><button class="btn soft" id="rs" type="button">' + ic('refresh', 'sm') + ' Sinkron ulang</button>' +
      (u.role === 'dir_uk' || u.role === 'superadmin' ? '<a class="btn soft" href="#/builder">' + ic('layers', 'sm') + ' Builder layanan</a>' : '') +
      (u.remote ? '<button class="btn danger" id="rx" type="button">' + ic('logout', 'sm') + ' Keluar remote</button>' : '<button class="btn danger" id="lo" type="button">' + ic('logout', 'sm') + ' Keluar</button>') + '</div></div>' +
      (u.remote ? '<div class="card"><h3>Remote workspace</h3><p class="muted">Anda sedang bertindak atas nama <b>' + esc(u.name) + '</b>. Semua tindakan tercatat sebagai "' + esc(u.name) + ' (oleh ' + esc(u.remote.actorName) + ')". Ganti password tidak tersedia selama remote.</p></div>' :
      (canPlayBoni() ? '<a class="card boni-card" href="#/boni"><span class="boni-ic"><svg viewBox="0 0 120 150" aria-hidden="true"><ellipse cx="60" cy="78" rx="44" ry="60" fill="#bfeee3" stroke="#3aa58c" stroke-width="5"/><circle cx="44" cy="60" r="9" fill="#8fdcc7"/><circle cx="76" cy="90" r="11" fill="#8fdcc7"/><circle cx="50" cy="110" r="7" fill="#8fdcc7"/></svg></span>' +
        '<span class="grow"><b>Hiburan · Boni</b><small>Rawat Boni, alien kecil yang jatuh dari langit</small></span>' + ic('right', 'sm') + '</a>' : '') +
      '<form class="card" id="pf"><h3>Ganti password</h3><div class="fld"><label class="lbl">Password lama</label><input name="o" type="password" required></div>' +
      '<div class="fld"><label class="lbl">Password baru (min. 6)</label><input name="n" type="password" minlength="6" required></div><button class="btn primary" id="pb">Simpan password</button>' +
      '</form>') +
      (!u.remote && (u.role === 'dir_uu' || u.role === 'dir_uk' || u.role === 'superadmin') ? '<div class="card" id="rw" style="grid-column:1/-1"><div class="between"><h3 style="margin:0">' + ic('users', 'sm') + ' Remote workspace</h3><span class="muted sm" id="rwn"></span></div>' +
        '<input type="search" id="rwq" placeholder="Cari nama, peran, atau perusahaan…" style="margin:6px 0 10px"><div id="rwl">' + loadingHtml() + '</div></div>' : '') +
      '</div>';
    $('#dk', v).onchange = function (e) { App.setDark(e.target.checked); };
    if ($('#lo', v)) $('#lo', v).onclick = function () {
      var n = Outbox.pending();
      confirmDlg(n ? 'Masih ada ' + n + ' perintah/unggahan yang belum terkirim. Keluar sekarang akan MEMBATALKANNYA. Lanjutkan?' : 'Keluar dari PSCorp di perangkat ini?', n ? 'Keluar & batalkan' : 'Keluar').then(function (ok) { if (ok) App.logout(); });
    };
    DocCache.usage().then(function (u) {
      var x = $('#dcu', v); if (!x) return;
      x.innerHTML = '';
      x.append(document.createTextNode(u.count ? u.count + ' file · ' + fmtSize(u.bytes) + ' ' : 'Belum ada'));
      if (u.count) x.append(el('button', { class: 'linkbtn', type: 'button', onclick: function () {
        confirmDlg('Hapus ' + u.count + ' dokumen yang tersimpan di perangkat ini? Dokumen tetap aman di server dan bisa diunduh lagi saat ada sinyal.', 'Hapus').then(function (ok) {
          if (ok) DocCache.clear().then(function () { DocCache.has = {}; toast('Dokumen offline dihapus', 'ok'); Router.paint(Router.cur); });
        });
      } }, 'Kosongkan'));
    });
    var qc = el('div', { class: 'card', id: 'qcard', style: 'grid-column:1/-1' });
    var drawQ = function () {
      qc.innerHTML = '';
      var n = Outbox.pending();
      qc.append(el('div', { class: 'between' }, el('h3', { style: 'margin:0', html: ic('upload', 'sm') + ' Antrean offline' }),
        n ? el('button', { class: 'btn sm primary', type: 'button', onclick: function () { Outbox.flush(true); toast('Mencoba mengirim…'); } }, 'Kirim sekarang') : null));
      qc.append(el('p', { class: 'sm muted' }, n ? 'Perintah & unggahan di bawah tersimpan di perangkat dan terkirim otomatis begitu ada sinyal' + (Native.kind === 'android' ? ', termasuk saat aplikasi ditutup' : '') + '.' : 'Semua perintah sudah terkirim.'));
      Outbox.items().forEach(function (i) {
        qc.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(i.kind === 'upload' ? 'upload' : 'clock') }),
          el('div', { class: 'grow' }, el('div', { class: 't' }, i.label),
            i.kind === 'upload' ? el('div', { class: 'progress', 'data-up': i.opId }, el('i', { style: 'width:' + Math.round((i.p || 0) * 100) + '%' })) : null,
            el('div', { class: 's' }, fmtDate(i.at, true) + (i.kind === 'upload' ? ' · ' + fmtSize(i.size) : '') + (i.err && i.err !== 'Menunggu sinyal' ? ' · ' + i.err : ''))),
          el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(i)),
          el('button', { class: 'iconbtn danger', type: 'button', title: 'Batalkan', html: ic('x', 'sm'), onclick: function () {
            confirmDlg('Batalkan "' + i.label + '"? Perintah ini tidak akan dikirim.', 'Batalkan').then(function (ok) { if (ok) { Outbox.cancel(i.opId); drawQ(); } });
          } })));
      });
      if (Outbox.failed.length) {
        qc.append(el('div', { class: 'between mt' }, el('b', { class: 'sm' }, 'Gagal terkirim'), el('button', { class: 'linkbtn', type: 'button', onclick: function () { Outbox.clearFailed(); drawQ(); } }, 'Bersihkan')));
        Outbox.failed.slice().reverse().forEach(function (f) { qc.append(el('div', { class: 'sm', style: 'padding:6px 0;border-bottom:1px solid var(--line2)' }, el('b', null, f.label), ' — ', el('span', { class: 'muted' }, f.err + ' · ' + fmtDate(f.at, true)))); });
      }
    };
    drawQ(); qc._draw = drawQ;
    $('.grid2', v).append(qc);
    if (!PageAccount._qb) { PageAccount._qb = true; Bus.on('outbox', function () { var q = $('#qcard'); if (q && q._draw) q._draw(); }); }
    if (!u.remote) $('#avb', v).onclick = function () {
      var b = this;
      var inp = el('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: function () {
        var f = inp.files[0]; inp.remove(); if (!f) return;
        busy(b, true);
        var tryAt = function (sz) { return compressImage(f, sz, 0.82, 'image/webp').then(function (u2) { return u2.length > 38000 && sz > 96 ? tryAt(sz - 48) : u2; }); };
        tryAt(256).then(function (data) { return API.call('profile.photo', { data: data }); }).then(function (r) {
          DB.photo = r.photo; saveDb(); App.header && App.header(); $('#btnAvatar').innerHTML = avatarHtml(DB.me.name, DB.photo); Router.paint(Router.cur); toast('Foto profil diperbarui', 'ok');
        }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mengganti foto profil' : e.message, 'err'); }).finally(function () { busy(b, false); });
      } });
      if (DB.photo) {
        modal({ mini: true, title: 'Foto profil', body: el('p', { class: 'cmsg' }, 'Ganti foto atau hapus foto profil Anda?'), actions: [
          { label: 'Hapus foto', onClick: function (c) { c(); API.call('profile.photo', { data: '' }).then(function () { DB.photo = ''; saveDb(); $('#btnAvatar').innerHTML = avatarHtml(DB.me.name, ''); Router.paint(Router.cur); toast('Foto profil dihapus', 'ok'); }).catch(function (e) { toast(e.message, 'err'); }); } },
          { label: 'Ganti foto', cls: 'primary', onClick: function (c) { c(); document.body.append(inp); inp.click(); } }] });
      } else { document.body.append(inp); inp.click(); }
    };
    if ($('#updc', v)) $('#updc', v).onclick = function () { Updater.check(true); };
    if (Native.available) Updater.info().then(function (i) { var x = $('#appv', v); if (x && i && i.version) x.textContent = i.version; });
    if ($('#rx', v)) $('#rx', v).onclick = function (e) { busy(e.currentTarget, true); Remote.stop(); };
    if ($('#rw', v)) {
      var all = [], box = $('#rwl', v);
      var drawRw = function () {
        var q = $('#rwq', v).value.toLowerCase().trim();
        var list = all.filter(function (t) { return !q || (t.name + ' ' + t.username + ' ' + t.roleLabel + ' ' + t.companyName).toLowerCase().indexOf(q) >= 0; });
        box.innerHTML = list.length ? '' : '<p class="muted">Tidak ada akun.</p>';
        list.slice(0, 80).forEach(function (t) {
          box.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'avatar', style: 'width:38px;height:38px;display:grid;place-items:center;font-size:var(--t-sub);border-width:2px', html: avatarHtml(t.name, t.photo) }),
            el('div', { class: 'grow' }, el('div', { class: 't' }, t.name), el('div', { class: 's' }, t.roleLabel + ' · ' + (t.companyName || '-') + (t.remoteBy && !t.remoteMine ? ' · sedang dibuka ' + t.remoteBy : ''))),
            el('button', { class: 'btn sm ' + (t.remoteMine ? 'primary' : 'soft'), type: 'button', disabled: !!(t.remoteBy && !t.remoteMine), onclick: function (e) {
              var b = e.currentTarget;
              confirmDlg('Masuk ke ruang kerja ' + t.name + ' (' + t.roleLabel + ')? ' + t.name + ' akan menerima notifikasi dan akunnya terkunci sementara sampai Anda keluar remote.', 'Masuk', { title: 'Remote workspace', danger: false })
                .then(function (ok) { if (!ok) return; busy(b, true); return Remote.start(t); }).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
            } }, t.remoteMine ? 'Lanjutkan' : 'Masuk')));
        });
        $('#rwn', v).textContent = all.length + ' akun';
      };
      $('#rwq', v).oninput = drawRw;
      API.call('remote.targets').then(function (l) { all = l; drawRw(); }).catch(function (e) { box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
    }
    $('#rs', v).onclick = function () { UiUpdate.again(); Sync.run(true).then(function () { toast('Data disinkronkan', 'ok'); }).catch(function (e) { toast(e.message, 'err'); }); };
    $('#tn', v).onclick = function () { API.call('notif.test').then(function () { toast('Notifikasi tes dikirim', 'ok'); setTimeout(Sync.check, 1500); }).catch(function (e) { toast(e.message, 'err'); }); };
    if ($('#pf', v)) $('#pf', v).onsubmit = function (e) {
      e.preventDefault(); var b = $('#pb', v); busy(b, true);
      API.call('auth.changePassword', { oldPassword: e.target.o.value, newPassword: e.target.n.value }).then(function () { toast('Password diganti', 'ok'); e.target.reset(); })
        .catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
    };
  }
};

/* ================= Login ================= */
var PageLogin = {
  pub: true,
  render: function (v) {
    var cfg = DB.cfg || {};
    var tag = function (cls) { return '<div class="tag' + (cls ? ' ' + cls : '') + '"><span class="txt">#KolaborasiMajuBersama</span><svg viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true"><path class="s1" d="M6 16 C 70 8, 150 6, 230 9 S 360 13, 394 7"/><path class="s2" d="M120 22 C 190 16, 260 15, 330 18"/></svg></div>'; };
    v.innerHTML = '<div class="lgp" id="lgp"><div class="hero"><div class="copy">' + tag('') + '<small>' + esc(cfg.appName || 'PSCorp') + ' · E-commerce layanan internal</small></div>' +
      '<div class="team"><img src="img/team-1.webp" alt=""><img src="img/team-2.webp" alt=""><img src="img/team-3.webp" alt=""></div></div>' +
      '<div class="side"><form class="card login" id="lf"><div class="logo"><img src="' + esc(cfg.appLogo || 'img/logo.png') + '" alt="PSCorp"></div>' +
      '<div class="ctw">' + tag('ctag') + '</div>' +
      '<div class="fld"><label class="lbl">Username</label><input name="u" autocomplete="username" autocapitalize="none" required></div>' +
      '<div class="fld"><label class="lbl">Password</label><input name="p" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn primary block" id="lb">Masuk</button></form></div></div>';
    var lg = $('#lgp', v);
    Bumper.whenGone(function () { requestAnimationFrame(function () { lg.classList.add('on'); }); });
    $('#lf', v).onsubmit = function (e) {
      e.preventDefault(); var b = $('#lb', v); busy(b, true);
      Demo.pick(e.target.u.value).then(function () { return API.call('auth.login', { username: e.target.u.value, password: e.target.p.value }); }).then(function (r) { return App.loggedIn(r); })
        .catch(function (er) { busy(b, false); toast(er.message, 'err'); });
    };
  }
};
