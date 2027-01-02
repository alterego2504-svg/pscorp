/* PSCorp — modul Keuangan: tagihan antarunit (update-82).
 * Memakai kerangka yang sama dengan Tracking (tk-*), Detail Pengajuan (dtFrame), dan Catatan Unit (kf-*, kr-*).
 * Data (DB.keu) dikirim server hanya untuk akun yang berhak dan setelah penyimpanan keuangan Unit Pusat diatur. */
'use strict';
var Bill = (function () {
  /* ---------- peran ---------- */
  var ROLE = { admin_uu: 'adm_uu', dir_uu: 'dir_uu', fin_uk: 'adm_uk', admin_uk: 'adm_uk', dir_uk: 'dir_uk', dir_pst: 'pusat', fin_pst: 'pusat' };
  var who = function () { return ROLE[role()] || ''; };
  var isAdm = function () { return who().slice(0, 3) === 'adm'; };
  var K = function () { return DB.keu || { ready: [], settle: [], bills: [] }; };
  var on = function () { return !!(DB.me && DB.me.keu && who()); };
  var mine = function () { return DB.me ? DB.me.companyId : ''; };
  var isOwn = function (b) { return b.ownerId === mine(); };
  var canPay = function (b) { return isAdm() && !isOwn(b); };
  var canApprove = function (b) { return who().slice(0, 3) === 'dir' && b.approverId === mine() && !isOwn(b); };
  /** update-93: verifikasi → Unit Pusat; revisi → Unit Kerja; setelah itu s.d. lunas → Direktur unit usaha. */
  var canCancel = function (b) { return b.cancelBy === 'pusat' ? who() === 'pusat' : b.cancelBy === 'owner' ? isAdm() && isOwn(b) : b.cancelBy === 'payer' && canApprove(b); };
  var cn = function (id) { return (comp(id) || {}).name || '-'; };
  var byId = function (id) { return K().bills.find(function (b) { return b.id === id; }) || null; };
  /** Tindakan yang ditunggu dari akun ini: [label tombol, alasan] */
  function need(b) {
    var s = b.status;
    if (who() === 'pusat') return s === 'verifikasi' ? ['Verifikasi', 'Menunggu verifikasi'] : null;
    if (isAdm() && isOwn(b)) return s === 'revisi' ? ['Revisi', 'Perlu direvisi'] : s === 'cek' ? ['Cek', 'Bukti bayar masuk'] : null;
    if (canPay(b)) return s === 'bayar' ? ['Bayar', 'Menunggu pembayaran'] : null;
    return canApprove(b) && s === 'persetujuan' ? ['Tinjau', 'Menunggu persetujuan'] : null;
  }

  /* ---------- hitungan (rumus sama dengan server) ---------- */
  function taxCalc(amount, taxes) {
    var list = (taxes || []).map(function (t) { var r = Number(t.rate) || 0; return { name: t.name || 'Pajak', sign: t.sign < 0 ? -1 : 1, rate: r, amount: Math.round(amount * r / 100) }; });
    return { list: list, total: amount + list.reduce(function (a, t) { return a + t.sign * t.amount; }, 0) };
  }
  var row = function (k, v, big) { return '<div class="kf-r' + (big ? ' bl-tot' : '') + '"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>'; };
  /** o: {total, dpOn, dp, kind, amount, taxes (null = belum ditentukan Pusat), dpTotal} */
  function calcRows(o) {
    var h = row('Jumlah tagihan', rp(o.total));
    if (o.taxes === null) {
      if (o.dpOn && o.kind === 'dp') return h + row('Sisa pelunasan nanti', rp(o.total - o.dp)) + row('Ditagih sekarang: DP', rp(o.amount), 1);
      return h + (o.dpOn ? row('DP lunas', '− ' + rp(o.dp)) : '') + row('Pelunasan, sebelum pajak', rp(o.amount), 1);
    }
    var c = taxCalc(o.amount, o.taxes);
    if (o.dpOn) h += o.kind === 'dp' ? row('DP', rp(o.dp)) : row('DP lunas', '− ' + rp(o.dp)) + row('Sisa pelunasan', rp(o.amount));
    c.list.forEach(function (t) { h += row(t.name + ' ' + String(t.rate).replace('.', ',') + '%', (t.sign < 0 ? '− ' : '+ ') + rp(t.amount)); });
    h += row(o.dpOn ? 'Dibayar sekarang' : 'Total dibayar', rp(c.total), 1);
    if (o.dpOn && o.kind === 'dp') h += row('Sisa pelunasan, sebelum pajak', rp(o.total - o.dp));
    if (o.dpOn && o.kind !== 'dp') h += row('DP dibayar, dengan pajak', rp(o.dpTotal)) + row('Total seluruhnya', rp(o.dpTotal + c.total), 1);
    return h;
  }
  function terbilang(n) {
    n = Math.floor(Math.abs(Number(n) || 0)); if (!n) return '';
    var s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
    var t = function (x) {
      x = Math.floor(x);
      return x < 12 ? s[x] : x < 20 ? t(x - 10) + ' belas' : x < 100 ? t(x / 10) + ' puluh ' + t(x % 10) : x < 200 ? 'seratus ' + t(x - 100) : x < 1000 ? t(x / 100) + ' ratus ' + t(x % 100) :
        x < 2000 ? 'seribu ' + t(x - 1000) : x < 1e6 ? t(x / 1000) + ' ribu ' + t(x % 1000) : x < 1e9 ? t(x / 1e6) + ' juta ' + t(x % 1e6) : x < 1e12 ? t(x / 1e9) + ' miliar ' + t(x % 1e9) : t(x / 1e12) + ' triliun ' + t(x % 1e12);
    };
    return t(n).replace(/\s+/g, ' ').trim() + ' rupiah';
  }
  /** Isian rupiah: titik ribuan otomatis, terbilang di bawahnya. */
  function money(label, value, cb, sub) {
    var say = el('div', { class: 'help bl-say', 'aria-live': 'polite' });
    var i = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '0', 'aria-label': label });
    var show = function (n) { i.value = n ? n.toLocaleString('id-ID') : ''; say.textContent = terbilang(n); };
    i.addEventListener('input', function () { var n = Number(i.value.replace(/\D/g, '').slice(0, 13)) || 0; show(n); cb(n); });
    show(Number(value) || 0);
    return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), sub ? el('div', { class: 'help' }, sub) : null, el('div', { class: 'kf-money' }, el('span', { class: 'kf-rp' }, 'Rp'), i), say);
  }

  /* ---------- status ---------- */
  // status: [warna chip PSCorp, label, label kotak, warna kotak]
  var ST = { verifikasi: ['Menunggu', 'Menunggu verifikasi', 'Verifikasi', 'warn'], revisi: ['Hold', 'Perlu revisi', 'Revisi', 'err'], persetujuan: ['Menunggu', 'Menunggu persetujuan', 'Persetujuan', 'warn'],
    bayar: ['Proses', 'Belum dibayar', 'Belum bayar', 'info'], cek: ['Menunggu', 'Menunggu pengecekan', 'Pengecekan', 'gray'], lunas: ['Selesai', 'Lunas', 'Lunas', 'ok'], batal: ['Dibatalkan', 'Dibatalkan', 'Batal', 'gray'] };
  var rev = function (n) { return n ? 'Rev' + n : 'v1'; };
  var stOf = function (b) { return b.hidden && b.status === 'verifikasi' ? 'revisi' : b.status; };
  function badge(b) {
    if (b.late) return stChip('late', 'Lewat ' + b.late + ' hari');
    if (b.hidden && b.status !== 'batal') return stChip('Menunggu', 'Sedang direvisi');
    return stChip(ST[b.status][0], ST[b.status][1]);
  }
  function steps(b) {
    var i = { verifikasi: 0, revisi: 0, persetujuan: 1, bayar: 2, cek: 3, lunas: 4 }[b.status];
    return ['Verifikasi', 'Persetujuan', 'Bayar', 'Lunas'].map(function (l, k) {
      return [l, b.status === 'batal' ? 'off' : b.status === 'lunas' ? 'ok' : k < i ? 'done' : k > i ? 'todo' : b.status === 'revisi' ? 'hold' : b.status === 'bayar' ? 'cur' : 'curw'];
    });
  }
  var dayTxt = function (n) { n = Number(n); return n ? n % 100 + ' ' + BULAN[Math.floor(n / 100) % 100 - 1] + ' ' + Math.floor(n / 10000) : '-'; };
  var jobsTitle = function (l) { return l.length === 1 ? l[0].clientName : l.length + ' pekerjaan'; };
  var side = function (b) { return who() === 'pusat' ? cn(b.ownerId) + ' ke ' + cn(b.companyId) : isOwn(b) ? 'Ke ' + cn(b.companyId) : 'Dari ' + cn(b.ownerId); };
  var kindTxt = function (b) { return b.kind === 'dp' ? 'DP' : 'Pelunasan'; };
  function card(b) {
    var a = need(b), names = b.jobs.length === 1 ? b.jobs[0].serviceName : b.jobs.map(function (j) { return j.clientName; }).join(', ');
    var tempo = b.dueDay && (b.status === 'persetujuan' || b.status === 'bayar') ? ' · tempo ' + dayTxt(b.dueDay) : '';
    return '<div class="tk-card' + (a ? ' urgent' : '') + '" data-go="bill/' + esc(b.id) + '"><div class="tk-top">' + tkMark(who() === 'pusat' || isOwn(b) ? b.companyId : b.ownerId) +
      '<div class="grow"><div class="tk-t">' + esc(jobsTitle(b.jobs)) + '</div><div class="tk-s">' + esc(side(b)) + '</div><div class="tk-s bl-1">' + esc(names) + '</div></div><div class="tk-bd">' + badge(b) + '</div></div>' + stepsHtml(steps(b)) +
      '<div class="tk-row"><b class="kf-amt grow">' + (b.hidden ? '–' : rp(b.total)) + '</b>' + (a ? '<button class="btn primary sm" type="button" data-act="' + esc(b.id) + '">' + a[0] + '</button>' : '') + '</div>' +
      '<div class="tk-row"><span class="tk-meta">' + esc(b.no || b.code) + ' · ' + kindTxt(b) + ' · ' + rev(b.rev) + tempo + '</span></div></div>';
  }
  /** Pelunasan lebih dulu, lalu yang paling lama lewat tempo, lalu yang terbaru. */
  var sortB = function (a, b) { return (a.kind === 'dp') - (b.kind === 'dp') || b.late - a.late || b.updatedAt - a.updatedAt; };
  var hit = function (q, parts) { q = String(q || '').toLowerCase().trim(); return !q || q.split(/\s+/).every(function (w) { return parts.join(' ').toLowerCase().indexOf(w) >= 0; }); };

  /* ---------- kerangka halaman (sama dengan Tracking) ---------- */
  var LINKS = { ready: ['Siap ditagih', 'list'], open: ['Buka tagihan', 'lock'], bills: ['Tagihan', 'file'], finrep: ['Laporan', 'grid'] };
  /** Peran yang punya satu menu "Keuangan": halaman lainnya lewat ikon di ujung tab. */
  var SOLO = { admin_uk: ['ready', 'bills', 'finrep'], dir_uk: ['open', 'bills', 'finrep'], admin_uu: ['bills', 'finrep'], dir_uu: ['bills', 'finrep'] };
  function tools(cur) {
    var l = SOLO[role()]; if (!l) return '';
    return '<span class="tk-tools">' + l.filter(function (k) { return k !== cur; }).map(function (k) { return '<a class="iconbtn" href="#/' + k + '" title="' + LINKS[k][0] + '" aria-label="' + LINKS[k][0] + '">' + ic(LINKS[k][1], 'sm') + '</a>'; }).join('') + '</span>';
  }
  /** o: {cur, label, tabs: [[key, nama, jumlah?]], state, ph, panel(key) → html, body(key) → html, two(key)} */
  function listPage(v, o) {
    var st = o.state, keys = o.tabs.map(function (t) { return t[0]; }), keepY = window.scrollY, panes = {};
    if (keys.indexOf(st.tab) < 0) st.tab = keys[0];
    v.innerHTML = '<div class="tk-head has-tabs"><div class="tk-tabs" role="tablist" aria-label="' + o.label + '">' + o.tabs.map(function (t) {
      return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + (t[2] ? ' <span class="dt-n">' + t[2] + '</span>' : '') + '</button>';
    }).join('') + (o.tools || tools(o.cur)) + '</div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    var draw = function () { keys.forEach(function (k) { if (o.panel) $('.bl-tiles', panes[k]).innerHTML = o.panel(k); var b = o.body(k); $('.tk-body', panes[k]).className = 'tk-body' + (/^<div class="tk-urg"/.test(b) && /<div class="tk-rest"><div/.test(b) ? ' two' : ''); $('.tk-body', panes[k]).innerHTML = b; }); };
    keys.forEach(function (k) {
      panes[k] = el('div', { class: 'hp-pane', role: 'tabpanel', html: '<div class="tk-panel"><div class="tk-bar"><label class="tk-search">' + ic('search') + '<input class="tk-q" type="search" aria-label="Cari" placeholder="' + o.ph + '" value="' + esc(st.q || '') + '"></label></div>' + (o.panel ? '<div class="bl-tiles"></div>' : '') + '</div><div class="tk-body"></div>' });
      pager.append(panes[k]);
    });
    v.append(pager); draw();
    var mark = function () { $$('.tk-tabs [data-t]', v).forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
    pg.go(keys.indexOf(st.tab), false); window.scrollTo(0, keepY);
    $$('.tk-q', v).forEach(function (q) { q.oninput = function () { st.q = q.value; $$('.tk-q', v).forEach(function (x) { if (x !== q) x.value = q.value; }); clearTimeout(st.t); st.t = setTimeout(draw, 200); }; });
    $$('.tk-tabs [data-t]', v).forEach(function (b) { b.onclick = function () { st.tab = b.dataset.t; mark(); pg.go(keys.indexOf(st.tab), true); }; });
    return draw;
  }
  var sec = function (t, n) { return '<div class="tk-sec"><h2>' + esc(t) + '</h2><span>' + (n == null ? '' : n) + '</span></div>'; };
  var guardOn = function (v) { if (on() && DB.keu) return true; v.innerHTML = DB.me && DB.me.keu ? loadingHtml() : emptyHtml('lock', 'Modul Keuangan belum diatur'); return false; };

  /* ---------- perintah ke server ---------- */
  function run(btn, action, payload, msg) {
    busy(btn, true);
    return API.call(action, payload).then(function (r) { if (msg) toast(msg, 'ok'); return Sync.run().catch(function () {}).then(function () { return r; }); })
      .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mengirim perintah ini' : e.message, 'err'); if (!e.network) Sync.run().catch(function () {}); throw e; }).finally(function () { busy(btn, false); });
  }
  var opId = function () { return 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); };
  var quiet = function () {};

  /* ---------- Siap ditagih (Admin Unit Kerja) ---------- */
  var PageReady = {
    keep: true,
    render: function (v) {
      if (!guardOn(v)) return;
      var st = v._st = v._st || { tab: 'selesai', q: '', sel: {} }, R = K().ready, S2 = K().settle, map = {};
      R.forEach(function (r) { map[r.id] = r; });
      Object.keys(st.sel).forEach(function (id) { if (!map[id] || !map[id].ok) delete st.sel[id]; });
      var unitSel = function () { var k = Object.keys(st.sel)[0]; return k ? map[k].companyId : ''; };
      var bar = el('div', { class: 'actions-bar bl-bar', hidden: true });
      var body = function (key) {
        var src = R.filter(function (r) { return (r.status === 'Selesai') === (key === 'selesai') && hit(st.q, [r.clientName, r.code, r.serviceName, r.summary, cn(r.companyId)]); });
        src.sort(function (a, b) { return (b.finishedAt || b.startedAt) - (a.finishedAt || a.startedAt); });
        var h = '', lock = unitSel(), g = {};
        if (key === 'selesai' && S2.length && !st.q) h += sec('Pelunasan setelah DP', S2.length) + '<div class="tk-stack">' + S2.map(function (s) {
          return '<div class="tk-card urgent"><div class="tk-top">' + tkMark(s.companyId) + '<div class="grow"><div class="tk-t">' + esc(jobsTitle(s.jobs)) + '</div><div class="tk-s">Ke ' + esc(cn(s.companyId)) + ' · DP ' + rp(s.dpAmount) + ' lunas</div></div></div>' +
            '<div class="tk-row"><b class="kf-amt grow">' + rp(s.rest) + '</b><button class="btn primary sm" type="button" data-settle="' + esc(s.packId) + '">Tagih pelunasan</button></div></div>';
        }).join('') + '</div>';
        src.forEach(function (r) { (g[r.companyId] = g[r.companyId] || []).push(r); });
        Object.keys(g).sort(function (a, b) { return cn(a).localeCompare(cn(b)); }).forEach(function (cid) {
          h += sec(cn(cid), g[cid].length) + '<div class="tk-list">' + g[cid].map(function (r) {
            var sel = !!st.sel[r.id], off = !r.ok || (lock && lock !== cid), t0 = r.status === 'Selesai' ? r.finishedAt : r.startedAt;
            return '<div class="tk-card bl-pick' + (sel ? ' on' : '') + (off ? ' off' : '') + '"' + (off ? '' : ' data-pick="' + esc(r.id) + '" role="checkbox" tabindex="0" aria-checked="' + sel + '"') + '><div class="tk-top"><span class="bl-ck' + (r.ok ? '' : ' no') + '">' + ic(r.ok ? 'check' : 'lock', 'sm') + '</span>' +
              '<div class="grow"><div class="tk-t">' + esc(r.clientName) + '</div><div class="tk-s">' + esc(r.serviceName) + (r.summary ? ' · ' + esc(r.summary) : '') + '</div></div><div class="tk-bd">' + stChip(r.status) + '</div></div>' +
              '<div class="tk-row"><span class="tk-meta">' + esc(r.code) + (t0 ? ' · ' + (r.status === 'Selesai' ? 'selesai ' : 'proses sejak ') + fmtDate(t0) : '') + (r.ok ? (r.openedBy ? ' · dibuka ' + esc(r.openedBy) : '') : ' · belum dibuka Direktur') + '</span></div></div>';
          }).join('') + '</div>';
        });
        return h || emptyHtml(st.q ? 'search' : 'check', st.q ? 'Tidak ada yang cocok' : key === 'selesai' ? 'Semua pekerjaan sudah ditagih' : 'Tidak ada pekerjaan yang sedang proses');
      };
      var foot = function () {
        var ids = Object.keys(st.sel); bar.hidden = !ids.length; bar.innerHTML = '';
        if (ids.length) bar.append(el('div', { class: 'grow bl-sum' }, el('b', null, ids.length + ' pekerjaan'), el('small', { class: 'muted' }, cn(unitSel()))),
          el('button', { class: 'btn primary', type: 'button', onclick: function () { Router.go('billnew/' + ids.join(',')); } }, ids.length > 1 ? 'Gabungkan tagihan' : 'Buat tagihan'));
      };
      var draw = listPage(v, { cur: 'ready', label: 'Siap ditagih', state: st, ph: 'Cari klien, kode, layanan', tabs: [['selesai', 'Selesai'], ['proses', 'Proses']], body: body });
      v.append(bar); foot();
      v.onclick = function (e) {
        var t = e.target.closest('[data-pick],[data-settle]'); if (!t) return;
        if (t.dataset.pick) { var id = t.dataset.pick; if (st.sel[id]) delete st.sel[id]; else st.sel[id] = 1; draw(); return foot(); }
        settleDlg(S2.find(function (s) { return s.packId === t.dataset.settle; }), t);
      };
      v.onkeydown = function (e) { var t = e.target.closest && e.target.closest('[data-pick]'); if (t && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); t.click(); } };
    }
  };
  var calcBox = function (o) { var c = dtCard('Hitungan', null); c.classList.add('bl-calc'); c.append(el('div', { class: 'bl-rows', html: calcRows(o) })); return c; };
  function settleDlg(s, btn) {
    if (!s) return;
    var op = opId();
    modal({ title: 'Tagih pelunasan', body: el('div', null, el('p', { class: 'cmsg', style: 'margin-top:0' }, jobsTitle(s.jobs) + ' · ' + cn(s.companyId)), calcBox({ total: s.total, dpOn: true, dp: s.dpAmount, kind: 'pelunasan', amount: s.rest, taxes: null })),
      actions: [{ label: 'Batal' }, { label: 'Ajukan ke Pusat', cls: 'primary', onClick: function (c) { c(); run(btn, 'bill.settle', { opId: op, packId: s.packId }, 'Pelunasan diajukan ke Pusat').then(function (b) { Router.go('bill/' + b.id); }).catch(quiet); } }] });
  }

  /* ---------- Buka tagihan (Direktur Unit Kerja) ---------- */
  var PageOpen = {
    keep: true,
    render: function (v) {
      if (!guardOn(v)) return;
      var st = v._st = v._st || { tab: 'tutup', q: '' }, proc = K().ready.filter(function (r) { return r.status !== 'Selesai'; });
      listPage(v, { cur: 'open', label: 'Buka tagihan', state: st, ph: 'Cari klien, kode, layanan', tabs: [['tutup', 'Proses'], ['buka', 'Sudah dibuka']], body: function (k) {
        var l = proc.filter(function (r) { return !!r.ok === (k === 'buka') && hit(st.q, [r.clientName, r.code, r.serviceName, r.summary, cn(r.companyId)]); });
        return l.length ? '<div class="tk-list">' + l.map(function (r) {
          return '<div class="tk-card bl-still"><div class="tk-top">' + tkMark(r.companyId) + '<div class="grow"><div class="tk-t">' + esc(r.clientName) + '</div><div class="tk-s">' + esc(r.serviceName) + (r.summary ? ' · ' + esc(r.summary) : '') + '</div></div><div class="tk-bd">' + stChip(r.status) + '</div></div>' +
            '<div class="tk-row"><span class="tk-meta">' + esc(r.code) + (r.ok ? ' · dibuka ' + fmtDate(r.openedAt) : r.startedAt ? ' · proses sejak ' + fmtDate(r.startedAt) : '') + '</span><button type="button" class="btn sm' + (r.ok ? '' : ' tk-out') + '" data-un="' + esc(r.id) + '" data-on="' + (r.ok ? 0 : 1) + '">' + (r.ok ? 'Tutup lagi' : 'Buka tagihan') + '</button></div></div>';
        }).join('') + '</div>' : emptyHtml(st.q ? 'search' : 'lock', st.q ? 'Tidak ada yang cocok' : k === 'buka' ? 'Belum ada yang dibuka' : 'Tidak ada pekerjaan yang sedang proses');
      } });
      v.onclick = function (e) {
        var t = e.target.closest('[data-un]'); if (!t) return;
        var o = t.dataset.on === '1'; run(t, 'bill.unlock', { requestId: t.dataset.un, on: o }, o ? 'Tagihan dibuka' : 'Tagihan ditutup').catch(quiet);
      };
    }
  };

  /* ---------- Formulir tagihan & revisi (Admin Unit Kerja) ---------- */
  function form(v, o) {
    var st = v._st = v._st || { op: opId(), jobs: o.jobs, dp: o.dp }, dpBox = el('div'), calc = el('div');
    var sum = function () { return st.jobs.reduce(function (a, j) { return a + (Number(j.amount) || 0); }, 0); };
    var draw = function () {
      var t = sum(), kind = o.dpPaid ? 'pelunasan' : st.dp.on ? 'dp' : 'pelunasan', dp = o.dpPaid || (st.dp.on ? Number(st.dp.amount) || 0 : 0);
      calc.innerHTML = ''; calc.append(calcBox({ total: t, dpOn: !!(o.dpPaid || st.dp.on), dp: dp, kind: kind, amount: kind === 'dp' ? dp : t - dp, taxes: null }));
    };
    var dpDraw = function () {
      dpBox.innerHTML = ''; if (!st.dp.on) return;
      dpBox.append(el('div', { style: 'height:12px' }), money('Nominal DP', st.dp.amount, function (n) { st.dp.amount = n; draw(); }),
        el('div', { class: 'fld', style: 'margin-bottom:0' }, el('label', { class: 'lbl' }, 'Catatan', el('span', { class: 'req' }, ' *')), el('textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Catatan DP', oninput: function (e) { st.dp.note = e.target.value; } }, st.dp.note || '')));
    };
    var send = function (e) {
      var bad = st.jobs.find(function (j) { return !(Number(j.amount) > 0); });
      if (bad) return toast('Isi tagihan ' + bad.clientName, 'err');
      if (st.dp.on && !o.dpPaid) {
        if (!(st.dp.amount > 0)) return toast('Isi nominal DP', 'err');
        if (st.dp.amount >= sum()) return toast('Nominal DP harus lebih kecil dari jumlah tagihan', 'err');
        if (!String(st.dp.note || '').trim()) return toast('Catatan DP wajib diisi', 'err');
      }
      if (o.dpPaid && sum() <= o.dpPaid) return toast('Jumlah tagihan harus lebih besar dari DP yang sudah dibayar', 'err');
      o.submit({ opId: st.op, jobs: st.jobs.map(function (j) { return { requestId: j.requestId, amount: Number(j.amount) }; }), dp: { on: !!st.dp.on, amount: Number(st.dp.amount) || 0, note: st.dp.note } }, e.currentTarget);
    };
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left', 'sm'), onclick: function () { if (history.length > 1) history.back(); else Router.go(App.home()); } }), el('h2', null, o.title)),
      el('div', { class: 'dt-col bl-form' },
        o.note ? el('div', { class: 'note warn' }, el('b', null, o.note[0]), el('div', { class: 'sm', style: 'margin-top:4px;white-space:pre-line' }, o.note[1])) : null,
        el('div', { class: 'card' }, el('div', { class: 'between mb' }, el('h3', { style: 'margin:0' }, 'Tagihan'), el('span', { class: 'sm muted' }, o.sub)),
          st.jobs.map(function (j) { return money(j.clientName, j.amount, function (n) { j.amount = n; draw(); }, j.serviceName + (j.summary ? ' · ' + j.summary : '')); })),
        o.dpPaid ? null : el('div', { class: 'card' }, el('label', { class: 'switch-row' }, el('span', null, 'Pakai DP'), el('input', { type: 'checkbox', checked: st.dp.on, onchange: function (e) { st.dp.on = e.target.checked; dpDraw(); draw(); } }), el('i', { class: 'sw' })), dpBox),
        calc, el('button', { class: 'btn primary block', type: 'button', onclick: send }, o.label)));
    dpDraw(); draw();
  }
  var toJob = function (id, r, amount) { return { requestId: id, clientName: r.clientName, serviceName: r.serviceName, summary: r.summary, amount: amount }; };
  var PageNew = {
    live: false,
    render: function (v, params) {
      if (!guardOn(v)) return;
      var ids = String(params[0] || '').split(','), rs = ids.map(function (id) { return K().ready.find(function (r) { return r.id === id && r.ok; }); }).filter(Boolean);
      if (!rs.length || rs.length !== ids.length) { v.innerHTML = emptyHtml('file', 'Pekerjaan ini sudah ditagih atau belum bisa ditagih', { btn: { label: 'Kembali', href: '#/ready' } }); return; }
      form(v, { title: rs.length > 1 ? 'Tagihan gabungan' : 'Tagihan baru', sub: 'Ke ' + cn(rs[0].companyId), dp: { on: false, amount: 0, note: '' }, label: 'Ajukan ke Pusat', jobs: rs.map(function (r) { return toJob(r.id, r, 0); }),
        submit: function (p, btn) { run(btn, 'bill.create', p, 'Tagihan diajukan ke Pusat').then(function (b) { location.replace('#/bill/' + b.id); }).catch(quiet); } });
    }
  };
  var PageRevise = {
    live: false,
    render: function (v, params) {
      if (!guardOn(v)) return;
      var b = byId(params[0]);
      if (!b || b.status !== 'revisi' || !isOwn(b)) { v.innerHTML = emptyHtml('file', 'Tagihan ini tidak sedang direvisi', { btn: { label: 'Kembali', href: '#/bills' } }); return; }
      var paid = b.kind === 'pelunasan' && b.pack.dpOn ? b.pack.dpAmount : 0;
      form(v, { title: 'Revisi ' + rev(b.rev + 1), sub: 'Ke ' + cn(b.companyId), note: ['Catatan ' + b.noteBy + ' · ' + rev(b.rev), b.note], dpPaid: paid, dp: { on: b.pack.dpOn && !paid, amount: b.pack.dpAmount, note: b.pack.dpNote },
        label: 'Ajukan ' + rev(b.rev + 1), jobs: b.jobs.map(function (j) { return toJob(j.requestId, j, j.amount); }),
        submit: function (p, btn) { p.id = b.id; run(btn, 'bill.revise', p, rev(b.rev + 1) + ' diajukan ke Pusat').then(function () { location.replace('#/bill/' + b.id); }).catch(quiet); } });
    }
  };

  /* ---------- Daftar tagihan ---------- */
  var OpenAct = null;   // tombol di kartu → detail langsung ke tab Tindakan
  var PageBills = {
    keep: true,
    render: function (v) {
      if (!guardOn(v)) return;
      var st = v._st = v._st || { q: '', tile: {} }, w = who(), B = K().bills, uk = w.slice(-2) === 'uk', open = function (b) { return b.status !== 'lunas' && b.status !== 'batal'; };
      var T = w === 'pusat' ? [['verif', 'Verifikasi', function (b) { return b.status === 'verifikasi'; }], ['jalan', 'Berjalan', function (b) { return open(b) && b.status !== 'verifikasi'; }, ['revisi', 'persetujuan', 'bayar', 'cek']]] :
        uk ? [['jalan', 'Berjalan', function (b) { return open(b) && isOwn(b); }, ['verifikasi', 'revisi', 'persetujuan', 'bayar', 'cek']]].concat(B.some(function (b) { return !isOwn(b); }) ? [['masuk', 'Masuk', function (b) { return open(b) && !isOwn(b); }, ['persetujuan', 'bayar', 'cek']]] : []) :
          [['jalan', 'Tagihan', open, ['persetujuan', 'bayar', 'cek', 'revisi']]];
      T.push(['selesai', 'Selesai', function (b) { return !open(b); }, ['lunas', 'batal']]);
      var tab = function (k) { return T.find(function (t) { return t[0] === k; }); };
      var draw = listPage(v, { cur: 'bills', label: 'Tagihan', state: st, ph: 'Cari klien, unit, nomor', tabs: T.map(function (t) { return [t[0], t[1], t[0] === 'verif' ? B.filter(t[2]).length : 0]; }),
        panel: function (k) {
          var t = tab(k), all = B.filter(t[2]); if (!t[3]) return '';
          return '<div class="tk-tiles" role="tablist" aria-label="Status" style="grid-template-columns:repeat(' + t[3].length + ',minmax(0,1fr))">' + t[3].map(function (s) {
            var f = st.tile[k] === s; return '<button type="button" role="tab" class="tk-tile ' + ST[s][3] + (f ? ' on' : '') + '" data-tile="' + s + '" data-k="' + k + '" aria-selected="' + f + '"><b>' + all.filter(function (b) { return stOf(b) === s; }).length + '</b><span>' + ST[s][2] + '</span></button>';
          }).join('') + '</div>';
        },
        body: function (k) {
          var f = st.tile[k], l = B.filter(tab(k)[2]).filter(function (b) { return (!f || stOf(b) === f) && hit(st.q, [b.no, b.code, cn(b.ownerId), cn(b.companyId)].concat(b.jobs.map(function (j) { return j.clientName + ' ' + j.serviceName + ' ' + j.code; }))); }).sort(sortB);
          var a = l.filter(need), r = l.filter(function (b) { return !need(b); }), h = '';
          if (!l.length) return emptyHtml(st.q ? 'search' : 'file', st.q || f ? 'Tidak ada yang cocok' : k === 'verif' ? 'Tidak ada yang menunggu verifikasi' : 'Belum ada tagihan');
          if (a.length) h += '<div class="tk-urg">' + sec('Perlu tindakan Anda', a.length) + '<div class="tk-stack">' + a.map(card).join('') + '</div></div>';
          return h + '<div class="tk-rest">' + (r.length ? sec(k === 'selesai' ? 'Selesai' : a.length ? 'Lainnya' : 'Semua', r.length) + '<div class="tk-list">' + r.map(card).join('') + '</div>' : '') + '</div>';
        } });
      v.onclick = function (e) {
        var t = e.target.closest('[data-tile],[data-act],[data-go]'); if (!t) return;
        if (t.dataset.tile) { st.tile[t.dataset.k] = st.tile[t.dataset.k] === t.dataset.tile ? '' : t.dataset.tile; return draw(); }
        if (t.dataset.act) { OpenAct = t.dataset.act; return Router.go('bill/' + t.dataset.act); }
        Router.go(t.dataset.go);
      };
    }
  };

  /* ---------- berkas: unduh & WhatsApp ---------- */
  var cache = {};
  function getFile(p) {
    var k = JSON.stringify(p); if (cache[k]) return Promise.resolve(cache[k]);
    return API.call('bill.file', p).then(function (f) { if (Object.keys(cache).length > 8) cache = {}; cache[k] = f; return f; });
  }
  var save = function (f) { return saveB64Parts([f.data], f.name, f.mime); };
  function shareWa(f) {
    if (Native.kind === 'android') return Native.call('shareFile', { name: f.name, mime: f.mime, parts: [f.data] });
    var s = atob(f.data), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
    return navigator.share({ files: [new File([a], f.name, { type: f.mime })] }).catch(function (e) {
      if (e && e.name === 'AbortError') return;
      if (e && e.name === 'NotAllowedError') return toast('Berkas sudah siap. Ketuk lagi tombol WhatsApp.', 'ok');
      throw e;
    });
  }
  var fileRun = function (e, p, fn) { var t = e.currentTarget; busy(t, true); getFile(p).then(fn).catch(function (er) { toast(er.network ? 'Butuh sinyal untuk mengambil berkas' : er.message || 'Gagal menyiapkan berkas', 'err'); }).finally(function () { busy(t, false); }); };
  /** Sama dengan baris "Surat Checklist" di Detail Pengajuan. */
  function invoiceCard(b) {
    var c = dtCard('Invoice', null), p = function (fmt) { return { id: b.id, format: fmt, v: b.updatedAt }; };
    c.append(el('div', { class: 'dt-docs' }, el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }), el('div', { class: 'grow' }, el('b', null, 'Invoice ' + kindTxt(b)), el('small', null, b.no + (b.rev ? ' · ' + rev(b.rev) : ''))),
      el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, el('button', { class: 'btn sm soft', type: 'button', onclick: function (e) { fileRun(e, p('pdf'), save); } }, 'PDF'), el('button', { class: 'btn sm soft', type: 'button', onclick: function (e) { fileRun(e, p('docx'), save); } }, 'Word'),
        Wa.can() ? el('button', { class: 'iconbtn wa-btn', type: 'button', title: 'Bagikan ke WhatsApp', 'aria-label': 'Bagikan invoice ke WhatsApp', html: ic('whatsapp', 'sm'), onclick: function (e) { fileRun(e, p('pdf'), shareWa); } }) : null))));
    return c;
  }
  /** Kuitansi (update-97): hanya PDF, ada setelah Unit Kerja menyatakan lunas. */
  function receiptCard(b) {
    var c = dtCard('Kuitansi', null), p = { id: b.id, doc: 'kuitansi', v: b.paidAt };
    c.append(el('div', { class: 'dt-docs' }, el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }), el('div', { class: 'grow' }, el('b', null, 'Kuitansi ' + kindTxt(b)), el('small', null, b.receipt || fmtDate(b.paidAt))),
      el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, el('button', { class: 'btn sm soft', type: 'button', onclick: function (e) { fileRun(e, p, save); } }, 'PDF'),
        Wa.can() ? el('button', { class: 'iconbtn wa-btn', type: 'button', title: 'Bagikan ke WhatsApp', 'aria-label': 'Bagikan kuitansi ke WhatsApp', html: ic('whatsapp', 'sm'), onclick: function (e) { fileRun(e, p, shareWa); } }) : null))));
    return c;
  }
  function proofView(b, f, e) {
    fileRun(e, { id: b.id, fileId: f.id }, function (x) {
      if (!/^image\/(png|jpe?g|webp)$/.test(x.mime)) return save(x);
      modal({ title: f.name, body: el('img', { src: 'data:' + x.mime + ';base64,' + x.data, alt: 'Bukti bayar', style: 'width:100%;border-radius:12px;display:block' }), actions: [{ label: 'Unduh', onClick: function () { save(x); } }, { label: 'Tutup', cls: 'primary' }] });
    });
  }
  /** Foto diperkecil di perangkat (sisi terpanjang 1600 px) supaya cepat dikirim; PDF apa adanya. */
  function proofFile(f) {
    var raw = function (blob, name, mime) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { if (blob.size > 5 * 1048576) return rej(new Error(name + ' lebih dari 5 MB')); res({ name: name, mime: mime, data: String(r.result).split(',')[1] || '' }); }; r.onerror = function () { rej(new Error('Berkas tidak bisa dibaca')); }; r.readAsDataURL(blob); }); };
    if (!/^image\//.test(f.type)) return raw(f, f.name, f.type || 'application/pdf');
    return new Promise(function (res) { var i = new Image(); i.onload = function () { res(i); }; i.onerror = function () { res(null); }; i.src = URL.createObjectURL(f); }).then(function (i) {
      if (!i) return raw(f, f.name, f.type);
      var s = Math.min(1, 1600 / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.round(i.width * s); c.height = Math.round(i.height * s);
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height);
      return new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.82); }).then(function (x) { return x && x.size < f.size ? raw(x, f.name.replace(/\.[^.]+$/, '') + '.jpg', 'image/jpeg') : raw(f, f.name, f.type); });
    });
  }

  /* ---------- lembar tindakan ---------- */
  var noteDlg = function (title, label, ok) { return formDlg(title, [{ key: 'note', label: label, type: 'textarea', required: true }], ok).then(function (r) { return r && r.note; }); };
  function verifyDlg(b, btn) {
    var tx = clone(b.taxes || []), box = el('div'), calc = el('div');
    var redraw = function () { calc.innerHTML = ''; calc.append(calcBox(calcO(b, tx))); };
    var rows = function () {
      box.innerHTML = '';
      tx.forEach(function (t, i) {
        box.append(el('div', { class: 'bl-tax' }, el('input', { type: 'text', placeholder: 'Nama pajak', 'aria-label': 'Nama pajak', maxlength: 40, value: t.name || '', oninput: function (e) { t.name = e.target.value; redraw(); } }),
          el('div', { class: 'bl-seg' }, [[1, 'plus', 'Ditambah'], [-1, 'minus', 'Dikurangi']].map(function (x) { return el('button', { type: 'button', class: t.sign === x[0] ? 'on' : '', 'aria-label': x[2], title: x[2], 'aria-pressed': String(t.sign === x[0]), html: ic(x[1], 'sm'), onclick: function () { t.sign = x[0]; rows(); redraw(); } }); })),
          el('span', { class: 'bl-rate' }, el('input', { type: 'text', inputmode: 'decimal', placeholder: '0', 'aria-label': 'Persentase', value: t.rate ? String(t.rate).replace('.', ',') : '', oninput: function (e) { var x = e.target.value.replace(/[^\d.,]/g, '').replace('.', ','); if (x !== e.target.value) e.target.value = x; t.rate = Number(x.replace(',', '.')) || 0; redraw(); } })),
          el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus pajak', html: ic('trash', 'sm'), onclick: function () { tx.splice(i, 1); rows(); redraw(); } })));
      });
      if (tx.length < 10) box.append(el('button', { class: 'btn soft block', type: 'button', onclick: function () { tx.push({ name: '', sign: 1, rate: 0 }); rows(); redraw(); var x = $$('.bl-tax', box).pop(); if (x) $('input', x).focus(); } }, icEl('plus', 'sm'), ' Tambah pajak'));
    };
    rows(); redraw();
    var op = opId();
    modal({ title: 'Verifikasi tagihan', sticky: true, body: el('div', { class: 'dt-col' }, el('div', null, el('label', { class: 'lbl' }, 'Pajak'), box), calc), actions: [{ label: 'Batal' }, { label: 'Verifikasi', cls: 'primary', onClick: function (close) {
      var bad = tx.find(function (x) { return !String(x.name || '').trim() || !(x.rate > 0) || x.rate > 100; });
      if (bad) return toast(String(bad.name || '').trim() ? 'Isi persentase ' + bad.name : 'Isi nama pajak', 'err');
      confirmDlg('Total ' + rp(taxCalc(b.amount, tx).total) + ' diteruskan ke ' + cn(b.companyId) + '.' + (tx.length ? '' : ' Tagihan ini tanpa pajak.'), 'Verifikasi', { danger: false }).then(function (ok) {
        if (!ok) return; close();
        run(btn, 'bill.verify', { opId: op, id: b.id, rev: b.rev, taxes: tx.map(function (x) { return { name: x.name.trim(), sign: x.sign, rate: x.rate }; }) }, 'Tagihan diteruskan ke unit usaha').catch(quiet);
      });
    } }] });
  }
  function proofDlg(b, btn) {
    var files = [], list = el('div', { class: 'dt-docs', style: 'padding:0' }), op = opId();
    var inp = el('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: function (e) { Array.prototype.slice.call(e.target.files || []).forEach(function (f) { if (files.length < 3) files.push(f); }); inp.value = ''; draw(); } });
    var add = el('button', { class: 'btn soft block mt', type: 'button', onclick: function () { inp.click(); } }, icEl('camera', 'sm'), ' Foto atau pilih berkas');
    var draw = function () {
      list.innerHTML = ''; add.hidden = files.length >= 3;
      files.forEach(function (f, i) { list.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic(/^image/.test(f.type) ? 'image' : 'file', 'sm') }), el('div', { class: 'grow' }, el('b', null, f.name), el('small', null, fmtSize(f.size))), el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus ' + f.name, html: ic('trash', 'sm'), onclick: function () { files.splice(i, 1); draw(); } }))); });
    };
    draw();
    modal({ title: 'Kirim bukti bayar', body: el('div', null, calcTiny(b), list, add, inp), actions: [{ label: 'Batal' }, { label: 'Kirim bukti', cls: 'primary', onClick: function (close, ev) {
      if (!files.length) return toast('Pilih foto atau berkas bukti bayar', 'err');
      var t = ev.currentTarget; busy(t, true);
      Promise.all(files.map(proofFile)).then(function (l) { return run(btn, 'bill.proof', { opId: op, id: b.id, files: l }, 'Bukti bayar terkirim').then(close); }).catch(function (e) { if (!e.code && !e.network) toast(e.message, 'err'); }).finally(function () { busy(t, false); });
    } }] });
  }
  var calcTiny = function (b) { return el('div', { class: 'note', style: 'margin-bottom:10px' }, el('b', null, rp(b.total)), b.account ? el('div', { class: 'sm' }, 'Ke ' + b.account.bank + ' ' + b.account.number + ' a.n. ' + b.account.holder) : null); };
  function paidDlg(b, btn) {
    var ok = false, op = opId();
    modal({ title: 'Nyatakan lunas', body: el('div', null, calcTiny(b), el('label', { class: 'opt', style: 'margin:0' }, el('input', { type: 'checkbox', onchange: function (e) { ok = e.target.checked; } }), el('span', null, 'Dana sudah masuk ke rekening'))), actions: [{ label: 'Batal' }, { label: 'Nyatakan lunas', cls: 'primary', onClick: function (close) {
      if (!ok) return toast('Centang dulu bila dana sudah masuk ke rekening', 'err');
      close(); run(btn, 'bill.act', { opId: op, id: b.id, act: 'paid', confirm: true }, 'Tagihan lunas').catch(quiet);
    } }] });
  }
  var calcO = function (b, taxes) { return { total: b.pack.total, dpOn: b.pack.dpOn, dp: b.pack.dpAmount, kind: b.kind, amount: b.amount, taxes: taxes, dpTotal: b.pack.dpTotal }; };

  /* ---------- Detail tagihan (kerangka Detail Pengajuan) ---------- */
  var PageBill = {
    render: function (v, params) {
      if (!guardOn(v)) return;
      var b = byId(params[0]);
      if (!b) { v.innerHTML = emptyHtml('file', 'Tagihan tidak ditemukan', { btn: { label: 'Lihat semua tagihan', href: '#/bills' } }); return; }
      var w = who(), own = isOwn(b), A = [], M = [], s = b.status, was = $('.dt-pages', v) && v._id === b.id && v._s === s ? $('.dt-pages', v).dataset.p : ''; v._id = b.id; v._s = s;
      var go = function (t, act, p, msg) { return run(t, 'bill.act', Object.assign({ opId: opId(), id: b.id, act: act }, p), msg).catch(quiet); };
      var withNote = function (icon, label, act, title, ok, msg, extra) { return { icon: icon, label: label, fn: function (t) { noteDlg(title, act === 'reopen' ? 'Alasan' : 'Catatan', ok).then(function (n) { if (n) go(t && t.nodeType ? t : null, act, Object.assign({ note: n }, extra), msg); }); } }; };
      if (w === 'pusat' && s === 'verifikasi') A.push({ icon: 'check', label: 'Verifikasi tagihan', disabled: !b.account, title: b.account ? '' : 'Rekening unit penagih belum diisi', fn: function (t) { verifyDlg(b, t); } }, withNote('refresh', 'Kembalikan ke Unit Kerja', 'return', 'Kembalikan ke Unit Kerja', 'Kembalikan', 'Tagihan dikembalikan', { rev: b.rev }));
      if (w === 'pusat' && s === 'persetujuan') A.push({ icon: 'refresh', label: 'Tarik kembali', fn: function (t) { confirmDlg('Tagihan kembali ke verifikasi supaya pajaknya bisa diperbaiki. Jatuh tempo dihitung ulang setelah diverifikasi lagi.', 'Tarik kembali', { title: 'Tarik kembali tagihan?', danger: false }).then(function (ok) { if (ok) go(t, 'recall', {}, 'Tagihan ditarik kembali'); }); } });
      if (canApprove(b) && s === 'persetujuan') A.push({ icon: 'check', label: 'Setujui tagihan', fn: function (t) { confirmDlg('Setujui pembayaran ' + rp(b.total) + ' ke ' + cn(b.ownerId) + '?', 'Setujui', { danger: false }).then(function (ok) { if (ok) go(t, 'approve', { rev: b.rev, total: b.total }, 'Tagihan disetujui'); }); } },
        withNote('refresh', 'Ajukan banding', 'appeal', 'Ajukan banding', 'Ajukan banding', 'Banding terkirim', { rev: b.rev }));
      if (canPay(b) && s === 'bayar') A.push({ icon: 'upload', label: 'Kirim bukti bayar', fn: function (t) { proofDlg(b, t); } });
      if (isAdm() && own) {
        if (s === 'revisi') A.push({ icon: 'edit', label: 'Revisi tagihan', fn: function () { Router.go('billrev/' + b.id); } });
        if (s === 'cek') A.push({ icon: 'check', label: 'Nyatakan lunas', fn: function (t) { paidDlg(b, t); } }, withNote('refresh', 'Kembalikan bukti bayar', 'reject', 'Kembalikan bukti bayar', 'Kembalikan', 'Bukti bayar dikembalikan'));
        var se = b.kind === 'dp' && s === 'lunas' && K().settle.find(function (x) { return x.packId === b.packId; });
        if (se) A.push({ icon: 'file', label: 'Tagih pelunasan', fn: function (t) { settleDlg(se, t); } });
      }
      if (canCancel(b)) M.push({ icon: 'trash', label: 'Batalkan tagihan', danger: true, fn: function (t) {   // update-93
        confirmDlg((K().bills.some(function (x) { return x.packId === b.packId && x.id !== b.id && x.status !== 'batal'; }) ? 'Tagihan DP dan Pelunasannya dibatalkan sekaligus. ' : '') + (b.jobs.length > 1 ? b.jobs.length + ' pekerjaan' : 'Pekerjaannya') + ' kembali ke Siap Ditagih. Tagihan yang dibatalkan tidak bisa dipulihkan.', 'Batalkan tagihan', { title: 'Batalkan tagihan?', cancel: 'Tutup' })
          .then(function (ok) { if (ok) go(t && t.nodeType ? t : null, 'cancel', {}, 'Tagihan dibatalkan'); });
      } });
      if (w === 'pusat' && s === 'lunas') { var ro = withNote('refresh', 'Batalkan status lunas', 'reopen', 'Batalkan status lunas', 'Batalkan status lunas', 'Status lunas dibatalkan'); ro.danger = true; M.push(ro); }

      var F = dtFrame(v, { back: 'bills', code: b.no || b.code, badges: badge(b) + stChip('Dibatalkan', rev(b.rev)) + stChip('Proses', kindTxt(b)), title: jobsTitle(b.jobs), sub: side(b), steps: steps(b), actions: A, menu: M,
        actNote: w === 'pusat' && s === 'verifikasi' && !b.account ? el('div', { class: 'note warn' }, 'Rekening ' + cn(b.ownerId) + ' belum diisi. Isi dulu di menu Rekening.') : null });
      var col = F.col, note = function (cls, t, x) { col.append(el('div', { class: 'note ' + cls }, t ? el('b', null, t) : null, el('div', { class: 'sm', style: 'white-space:pre-line' + (t ? ';margin-top:4px' : '') }, x))); };
      if (s === 'revisi' && b.note) note('warn', 'Catatan ' + b.noteBy + ' · ' + rev(b.rev), b.note);
      if (s === 'bayar' && b.returnNote) note('warn', 'Bukti bayar dikembalikan', b.returnNote);
      var stop = b.jobs.filter(function (j) { return ['Hold', 'Dibatalkan', 'Ditolak'].indexOf(j.status) >= 0; });
      if (stop.length && s !== 'lunas' && s !== 'batal') note('err', 'Perhatikan status pekerjaan', stop.map(function (j) { return j.clientName + ': ' + j.status; }).join('\n'));
      if (b.hidden && s !== 'batal') note('', '', 'Tagihan sedang direvisi. Nilainya tampil lagi setelah diverifikasi Pusat.');
      var live = ['persetujuan', 'bayar', 'cek', 'lunas'].indexOf(s) >= 0;
      if (!b.hidden) col.append(calcBox(calcO(b, live || (s === 'batal' && b.dueDay) ? b.taxes : null)));
      if (b.no && live) col.append(invoiceCard(b));
      if (b.paidAt && b.receipt !== undefined) col.append(receiptCard(b));
      if (b.account && (s === 'persetujuan' || s === 'bayar')) {
        var tf = dtCard('Transfer ke', null), copy = el('button', { class: 'iconbtn', type: 'button', title: 'Salin nomor rekening', 'aria-label': 'Salin nomor rekening', html: ic('copy', 'sm'), onclick: function () { var n = String(b.account.number).replace(/\D/g, ''); (navigator.clipboard ? navigator.clipboard.writeText(n) : Promise.reject()).then(function () { toast('Nomor rekening disalin', 'ok'); }).catch(function () { toast(n); }); } });
        tf.append(el('div', { class: 'dt-docs' }, el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('wallet', 'sm') }), el('div', { class: 'grow' }, el('b', null, b.account.number), el('small', null, b.account.bank + ' · a.n. ' + b.account.holder)), copy))); col.append(tf);
      }
      if (b.proofs.length && (s === 'cek' || s === 'lunas' || s === 'batal')) {
        var pc = dtCard('Bukti bayar', null); pc.append(el('div', { class: 'dt-docs' }, b.proofs.map(function (f) { return el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic(/^image/.test(f.mime) ? 'image' : 'file', 'sm') }), el('div', { class: 'grow' }, el('b', null, f.name), el('small', null, b.proofByName + ' · ' + fmtDate(b.proofAt, true))), el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Lihat ' + f.name, html: ic('eye', 'sm'), onclick: function (e) { proofView(b, f, e); } })); }))); col.append(pc);
      }
      var jc = dtCard('Pekerjaan', String(b.jobs.length));
      jc.append(el('div', { class: 'bl-rows', html: b.jobs.map(function (j) { return '<div class="kf-r"><div style="min-width:0"><b>' + esc(j.clientName) + '</b><small>' + esc(j.serviceName) + (j.summary ? ' · ' + esc(j.summary) : '') + '</small><small>' + esc(j.code) + (j.status ? ' · ' + esc(j.status) : '') + '</small></div>' + (b.hidden ? '' : '<b>' + rp(j.amount) + '</b>') + '</div>'; }).join('') }));
      col.append(jc);
      if (b.pack.dpOn && b.pack.dpNote) note('', 'Catatan DP', b.pack.dpNote);
      var inf = dtCard('Informasi tagihan', null);
      inf.append(dtKv([['Penagih', kvUnit(b.ownerId)], ['Tertagih', kvUnit(b.companyId)], ['Diajukan', b.createdByName + ', ' + fmtDate(b.createdAt)], ['Diverifikasi', b.verifiedAt ? b.verifiedByName + ', ' + fmtDate(b.verifiedAt) : '-'], ['Jatuh tempo', dayTxt(b.dueDay)], ['Disetujui', b.approvedAt ? b.approvedByName + ', ' + fmtDate(b.approvedAt) : '-'], b.paidAt ? ['Lunas', b.paidByName + ', ' + fmtDate(b.paidAt), true] : null]));
      col.append(inf);
      var tl = dtTimeline(b.history.slice().reverse().map(function (h) { return { t: h.act + ' · ' + rev(h.rev), s: h.by + ' · ' + fmtDate(h.at, true), note: h.note, tone: /kembali|banding|batal/i.test(h.act) ? 'bad' : /Lunas|setujui|verifikasi/i.test(h.act) ? 'good' : '' }; }), 'Belum ada aktivitas.');
      $('h2', tl).textContent = 'Riwayat'; F.prog.append(tl);
      if (A.length && (OpenAct === b.id || was === 'act')) requestAnimationFrame(function () { F.show('act', true); });
      OpenAct = null;
    }
  };

  /* ---------- Laporan (kerangka Catatan Unit) ---------- */
  var PageReport = {
    keep: true,
    render: function (v) {
      if (!guardOn(v)) return;
      var n = new Date(), st = v._st = v._st || { preset: 'month', from: isoDate(new Date(n.getFullYear(), n.getMonth(), 1)), to: isoDate(new Date(n.getFullYear(), n.getMonth() + 1, 0)), tab: '' };
      var num = function (s) { return Number(String(s).replace(/-/g, '')); }, rng = function () { return st.preset === 'all' ? {} : { from: num(st.from), to: num(st.to) }; };
      var key = 'bill_rep_' + JSON.stringify(rng()), c = LS.get(key, null);
      if (c) PageReport.paint(v, st, c, rng); else if (!v.firstElementChild) v.innerHTML = loadingHtml();
      return API.call('bill.report', rng()).then(function (d) { LS.set(key, d); if (Router.cur && Router.cur.el === v) PageReport.paint(v, st, d, rng); })
        .catch(function (e) { if (!c) v.innerHTML = emptyHtml('alert', e.network ? 'Offline — buka kembali saat terhubung.' : e.message); else if (e.network) toast('Offline — menampilkan data tersimpan'); });
    },
    paint: function (v, st, d, rng) {
      var w = who(), T = (w === 'pusat' ? [['owners', 'Per unit kerja'], ['payers', 'Per unit usaha']] : w.slice(-2) === 'uk' ? [['payers', 'Per unit usaha']] : [['owners', 'Per unit kerja']]).concat([['services', 'Per layanan'], ['taxes', 'Pajak']]);
      var keys = T.map(function (t) { return t[0]; }), s = d.sum, keepY = window.scrollY; if (keys.indexOf(st.tab) < 0) st.tab = keys[0];
      v.innerHTML = '<div class="kf-head"><div class="tk-tabs" role="tablist" aria-label="Laporan tagihan">' + T.map(function (t) { return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<div class="kf-tools"><button class="btn db-per" type="button" id="per">' + ic('calendar', 'sm') + '<span>' + esc(dashPeriodLabel(st)) + '</span>' + ic('down', 'sm') + '</button><button class="btn kf-xls" type="button" id="xls" aria-label="Ekspor Excel" title="Ekspor Excel">' + ic('download', 'sm') + '</button></div>' +
        '<div class="kf-tiles">' + [['Ditagihkan', s.total, 'info'], ['Dibayar', s.paid, 'ok'], ['Belum dibayar', s.left, 'warn']].map(function (t) { return '<div class="kf-tile ' + t[2] + '"><b>' + rpShort(t[1]) + '</b><span>' + t[0] + '</span></div>'; }).join('') + '</div></div>';
      var pager = el('div', { class: 'hp tk-pager' });
      T.forEach(function (t) {
        var l = d[t[0]] || [], mx = Math.max.apply(null, l.map(function (x) { return x.total; }).concat([1])), tax = t[0] === 'taxes', unit = t[0] === 'services' ? 'layanan' : tax ? 'pajak' : 'unit';
        pager.append(el('div', { class: 'hp-pane', role: 'tabpanel', html: '<div class="tk-body">' + (l.length ? '<section class="dt-card kr-card"><div class="dt-h"><h2>' + t[1] + '</h2><span>' + l.length + ' ' + unit + (t[0] === 'services' ? ' · sebelum pajak' : '') + '</span></div><div class="kr-list">' + l.map(function (x) {
          return '<div class="kr-row"><div class="kr-t"><span>' + esc(x.name) + ' <small>· ' + x.count + (tax ? ' · ' + (x.sign < 0 ? 'dikurangi' : 'ditambah') : '') + '</small></span><b>' + (tax ? (x.sign < 0 ? '− ' : '+ ') : '') + rp(x.total) + '</b></div>' +
            (tax ? '' : '<div class="db-stack" style="width:' + Math.max(2, Math.round(x.total * 100 / mx)) + '%">' + (x.paid ? '<i class="ok" style="flex:' + x.paid + '"></i>' : '') + (x.left ? '<i class="kr-left" style="flex:' + x.left + '"></i>' : '') + '</div><div class="kr-s">' + (x.paid ? '<span class="ok">Dibayar ' + rpShort(x.paid) + '</span>' : '') + (x.left ? '<span class="warn">Sisa ' + rpShort(x.left) + '</span>' : '<span class="mut">Lunas</span>') + '</div>') + '</div>';
        }).join('') + '</div></section>' : emptyHtml('sheet', tax ? 'Belum ada pajak di periode ini' : 'Belum ada tagihan di periode ini')) + '</div>' }));
      });
      v.append(pager);
      var mark = function () { $$('.tk-tabs [data-t]', v).forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.t === st.tab)); }); }, pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
      pg.go(keys.indexOf(st.tab), false); window.scrollTo(0, keepY);
      $$('.tk-tabs [data-t]', v).forEach(function (b) { b.onclick = function () { st.tab = b.dataset.t; mark(); pg.go(keys.indexOf(st.tab), true); }; });
      $('#per', v).onclick = function () { dashPeriodSheet(st, function () { PageReport.render(v); }); };
      $('#xls', v).onclick = function (e) { var t = e.currentTarget; busy(t, true); API.call('bill.export', rng()).then(save).catch(function (er) { toast(er.network ? 'Butuh sinyal untuk ekspor' : er.message, 'err'); }).finally(function () { busy(t, false); }); };
    }
  };

  /* ---------- Rekening Unit Kerja & pengaturan invoice (Unit Pusat) ---------- */
  var PageAccounts = {
    keep: true,
    render: function (v) {
      if (!guardOn(v)) return;
      var acc = {}, units = DB.companies.filter(function (c) { return c.type === 'kerja' && c.status !== 'disabled'; }); (K().accounts || []).forEach(function (a) { acc[a.companyId] = a; });
      v.innerHTML = '<div class="tk-body bl-top">' + (units.length ? sec('Rekening unit kerja', units.length) + '<div class="tk-list">' + units.map(function (c) {
        var a = acc[c.id];
        return '<div class="tk-card" data-c="' + esc(c.id) + '"><div class="tk-top">' + tkMark(c.id) + '<div class="grow"><div class="tk-t">' + esc(c.name) + '</div><div class="tk-s">' + (a ? esc(a.bank + ' · ' + a.number) + '<br>a.n. ' + esc(a.holder) : 'Nomor rekening untuk invoice') + '</div></div><div class="tk-bd">' + (a ? '<span class="iconbtn">' + ic('edit', 'sm') + '</span>' : stChip('Hold', 'Belum diisi')) + '</div></div></div>';
      }).join('') + '</div>' : emptyHtml('wallet', 'Belum ada Unit Kerja')) + '<button class="btn soft block" type="button" id="blset">' + ic('settings', 'sm') + ' Pengaturan invoice</button></div>';
      $('#blset', v).onclick = function () { Router.go('finset'); };
      v.onclick = function (e) {
        var t = e.target.closest('[data-c]'); if (!t) return; var c = comp(t.dataset.c), a = acc[c.id] || {};
        formDlg('Rekening ' + c.name, [{ key: 'bank', label: 'Nama bank', required: true, value: a.bank || '' }, { key: 'number', label: 'Nomor rekening', required: true, value: a.number || '' }, { key: 'holder', label: 'Atas nama', required: true, value: a.holder || '' }], 'Simpan').then(function (r) {
          if (r) run(null, 'bill.account', { companyId: c.id, bank: r.bank, number: r.number, holder: r.holder }, 'Rekening disimpan').catch(quiet);
        });
      };
    }
  };
  var PageSet = {
    live: false,
    render: function (v) {
      if (!guardOn(v)) return;
      v.innerHTML = loadingHtml();
      return API.call('bill.settings').then(function (s) {
        var val = Object.assign({}, s), prev = el('img', { src: s.kopLogo || 'img/logo.png', alt: '', style: 'height:52px;max-width:140px;object-fit:contain' });
        var inp = function (k, label, help, type) { return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), help ? el('div', { class: 'help' }, help) : null, type === 'area' ? el('textarea', { rows: 2, oninput: function (e) { val[k] = e.target.value; } }, s[k] || '') : el('input', { type: type || 'text', value: s[k] == null ? '' : s[k], oninput: function (e) { val[k] = e.target.value; } })); };
        v.innerHTML = '';
        v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left', 'sm'), onclick: function () { if (history.length > 1) history.back(); else Router.go('accounts'); } }), el('h2', null, 'Pengaturan invoice')),
          el('div', { class: 'dt-col bl-form' },
            el('div', { class: 'card' }, el('h3', { style: 'margin:0 0 10px' }, 'Nomor & jatuh tempo'), inp('invoicePattern', 'Pola nomor invoice', 'Penanda: {KODE}, {TAHUN}, {BULAN}, {BULAN_ROMAWI}, {NO}'),
              el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nomor urut direset'), el('select', { onchange: function (e) { val.invoiceReset = e.target.value; } }, [['month', 'Setiap bulan'], ['year', 'Setiap tahun']].map(function (o) { return el('option', { value: o[0], selected: s.invoiceReset === o[0] }, o[1]); }))), inp('dueWorkDays', 'Jatuh tempo (hari kerja)', null, 'number'))),
            el('div', { class: 'card' }, el('h3', { style: 'margin:0 0 10px' }, 'Kop invoice & kuitansi'),
              el('div', { class: 'row mb', style: 'gap:12px;align-items:center' }, prev, el('label', { class: 'btn soft sm', style: 'position:relative' }, 'Unggah logo', el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) { var f = e.target.files[0]; if (f) compressDocLogo(f).then(function (u) { val.kopLogo = u; prev.src = u; }).catch(function (er) { toast(er.message, 'err'); }); } })), el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { val.kopLogo = ''; prev.src = 'img/logo.png'; } }, 'Pakai logo PSCorp')),
              inp('kopName', 'Nama'), inp('kopAddress', 'Alamat', null, 'area'), el('div', { class: 'grid2' }, inp('kopPhone', 'Telepon'), inp('kopEmail', 'Email')), el('div', { class: 'grid2' }, inp('signTitle', 'Salam penutup tanda tangan'), inp('footNote', 'Catatan kaki'))),
            el('button', { class: 'btn primary block', type: 'button', onclick: function (e) { run(e.currentTarget, 'bill.settings.save', { settings: val }, 'Pengaturan disimpan').catch(quiet); } }, 'Simpan pengaturan')));
      }).catch(function (e) { v.innerHTML = emptyHtml('alert', e.network ? 'Butuh sinyal untuk membuka pengaturan' : e.message); });
    }
  };

  /* ---------- menu ---------- */
  var MENU = { fin_uk: [['ready', 'Siap Ditagih', 'list'], ['bills', 'Tagihan', 'file'], ['track', 'Tracking', 'clipboard'], ['finrep', 'Laporan', 'grid'], ['tasks', 'MyTask', 'task'], ['info', 'Informasi', 'megaphone'], ['keu', 'Keuangan Internal', 'sheet'], ['leave', 'Cuti', 'calendar'], ['scan', 'Pindai QR', 'qr']] };
  MENU.dir_pst = MENU.fin_pst = [['bills', 'Tagihan', 'file'], ['accounts', 'Rekening', 'wallet'], ['finrep', 'Laporan', 'grid'], ['info', 'Informasi', 'megaphone'], ['tasks', 'MyTask', 'task'], ['leave', 'Cuti', 'calendar'], ['inv', 'Inventaris', 'box'], ['scan', 'Pindai QR', 'qr']];
  var ROUTES = ['ready', 'open', 'bills', 'bill', 'billnew', 'billrev', 'finrep', 'accounts', 'finset'];
  return {
    on: on, need: need, tools: tools,
    kit: { sec: sec, hit: hit, listPage: listPage, money: money, proofFile: proofFile, save: save, shareWa: shareWa, run: run, opId: opId },   // dipakai Pengajuan Keuangan
    /** Tagihan berlaku yang memuat pengajuan ini (hanya akun yang melihat tagihannya). */
    ofReq: function (id) { return on() ? K().bills.find(function (b) { return b.status !== 'batal' && b.jobs.some(function (j) { return j.requestId === id; }); }) || null : null; },
    cancelWho: function (b) { return b.cancelBy === 'pusat' ? 'Unit Pusat' : b.cancelBy === 'owner' ? 'Admin Finance ' + cn(b.ownerId) : 'Direktur ' + cn(b.approverId); },
    nav: function (r, items) {
      if (!on() || r !== role()) return items;
      if (MENU[r]) return MENU[r];
      // update-101: tagihan (Keuangan) dan catatan internal unit = dua menu terpisah
      if (!SOLO[r]) return items;
      var out = items.slice(); out.splice(out.findIndex(function (n) { return n[0] === 'keu'; }), 0, [SOLO[r][0], 'Keuangan', 'wallet']);
      return out;
    },
    alias: function (top) {
      if (!on() || ROUTES.indexOf(top) < 0) return '';
      if (SOLO[role()]) return SOLO[role()][0];
      return { bill: 'bills', billrev: 'bills', billnew: 'ready', finset: 'accounts' }[top] || top;
    },
    pages: { ready: PageReady, open: PageOpen, make: PageNew, revise: PageRevise, bills: PageBills, bill: PageBill, report: PageReport, accounts: PageAccounts, set: PageSet }
  };
})();
