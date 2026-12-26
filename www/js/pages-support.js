/* PSCorp — Unit Support: Operasional, Sumber Daya (Admin), Tugas Saya & Riwayat (Tim). */
'use strict';
function soNowKey() { var d = new Date(); return isoDate(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function soLate(o) { return (o.status === 'Menunggu' || o.status === 'Terjadwal') && (o.schedDate + ' ' + o.schedTime) < soNowKey(); }
function soIcon(o) { var s = svcById(o.serviceId); return s && s.icon === 'car' ? 'car' : 'box'; }

function taskCard(o, opts) {
  opts = opts || {};
  return '<div class="task' + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '"><div class="top"><div class="ic" style="display:grid;place-items:center;width:50px;height:50px;border-radius:15px;background:var(--soft);color:var(--navy)">' + ic(soIcon(o)) + '</div>' +
    '<div class="grow b" style="font-size:17px">' + esc(o.serviceName) + '</div>' + stChip(soLate(o) ? 'Hold' : o.status, soLate(o) ? 'Terlambat' : o.status) + '</div>' +
    (o.clientName ? '<div class="b mt">' + esc(o.clientName) + '</div>' : '') +
    '<div class="route">' + ic('pin', 'sm') + esc(o.fromArea) + ' → ' + esc(o.toArea) + ((o.stops || []).length ? ' <span class="est-chip">' + o.stops.length + ' titik</span>' : '') + (o.est ? ' <span class="est-chip">' + GEO.km(o.est.km) + ' · ' + GEO.min(o.est.min) + '</span>' : '') + '</div>' +
    '<div class="foot">' + ic('clock', 'sm') + '<b>' + esc(o.schedTime) + ' WIB</b><span class="muted sm">' + (o.schedDate !== isoDate() ? fmtIso(o.schedDate) : '') + '</span><div class="grow"></div><span class="muted">' +
    esc(opts.who === 'requester' ? o.requesterName : (o.assigneeName || 'Belum ditugaskan')) + '</span></div>' +
    (opts.actions ? '<div class="row mt" style="flex-wrap:nowrap">' + opts.actions + '</div>' : '') + '</div>';
}

/* ---------- update-42: kartu pesanan gaya baru ---------- */
function soDayLabel(iso) {
  if (!iso) return 'Tanpa tanggal';
  var t = isoDate(), tm = isoDate(new Date(Date.now() + 864e5)), ys = isoDate(new Date(Date.now() - 864e5));
  var d = new Date(iso + 'T00:00:00'), nm = HARI[d.getDay()] + ' ' + d.getDate() + ' ' + BULAN[d.getMonth()];
  return iso === t ? 'Hari ini · ' + nm : iso === tm ? 'Besok · ' + nm : iso === ys ? 'Kemarin · ' + nm : nm + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
}
function soCard2(o, opt) {
  opt = opt || {};
  var stops = o.stops || [], done = stops.filter(function (x) { return x.doneAt; }).length, late = soLate(o);
  var sub = o.status === 'Menunggu' && o.needDate ? 'Dibutuhkan ' + fmtIso(o.needDate) + ' · ' : '';
  sub += esc(o.fromArea || '') + (o.toArea ? ' → ' + esc(o.toArea) : '') + (stops.length ? ' · ' + stops.length + ' titik' : '') + (o.est && o.est.km ? ' · ±' + Math.round(o.est.km) + ' km' : '');
  var badge = opt.time ? '<span class="st st-Terjadwal">' + esc(o.schedTime || '') + '</span>' : late ? '<span class="st mn-err">Terlambat</span>' : stChip(o.status);
  var mid = opt.noBar ? '' : stops.length && o.status === 'Berjalan' ? '<div class="tk-dots">' + stops.map(function (x) { return '<i class="' + (x.doneAt ? 'on' : '') + '"></i>'; }).join('<b></b>') + '<span>' + done + '/' + stops.length + ' titik</span></div>' : stepsHtml(soSteps(o));
  return '<div class="tk-card' + (opt.urgent ? ' urgent' : '') + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '">' +
    '<div class="tk-top"><div class="grow"><div class="tk-t">' + esc(o.serviceName + (o.clientName ? ' · ' + o.clientName : '')) + '</div><div class="tk-s">' + sub + '</div></div><div class="tk-bd">' + badge + '</div></div>' + mid +
    '<div class="tk-row"><span class="tk-meta">' + esc(o.code) + ' · ' + esc(opt.meta || '') + '</span>' + (opt.btn || '') + '</div></div>';
}

/* ================= Operasional (Admin Unit Support) ================= */
var OPS_TILES = { aktif: [['Menunggu', 'warn'], ['Terjadwal', 'info'], ['Berjalan', 'ok'], ['Terlambat', 'err']], riwayat: [['Selesai', 'ok'], ['Dibatalkan', 'gray']] };
var PageOps = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: 'aktif', q: '', date: '', tile: { aktif: '', riwayat: '' } };
    var keepY = window.scrollY, q = st.q.toLowerCase();
    var base = orderList().filter(function (o) { return (!st.date || o.schedDate === st.date || (!o.schedDate && o.needDate === st.date)) && (!q || [o.serviceName, o.clientName, o.assigneeName, o.fromArea, o.toArea, o.code, o.requesterName].join(' ').toLowerCase().indexOf(q) >= 0); });
    var inTile = function (o, t) { return t === 'Terlambat' ? soLate(o) : o.status === t; };
    v.innerHTML = '<div class="tk-head has-tabs">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman operasional"><button type="button" role="tab" data-t="aktif" aria-selected="' + (st.tab === 'aktif') + '">Aktif</button><button type="button" role="tab" data-t="riwayat" aria-selected="' + (st.tab === 'riwayat') + '">Riwayat</button>' +
      '<span class="tk-tools"><label class="btn ops-date">' + ic('calendar', 'sm') + '<span>' + (st.date ? fmtIso(st.date) : 'Semua tanggal') + '</span><input id="dt" type="date" aria-label="Pilih tanggal" value="' + esc(st.date) + '"></label>' +
      (st.date ? '<button class="iconbtn" type="button" id="dtx" aria-label="Semua tanggal">' + ic('x', 'sm') + '</button>' : '') + '</span></div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    ['aktif', 'riwayat'].forEach(function (tab) {
      var tiles = OPS_TILES[tab], pool = base.filter(function (o) { return tab === 'aktif' ? ['Menunggu', 'Terjadwal', 'Berjalan'].indexOf(o.status) >= 0 : ['Selesai', 'Dibatalkan'].indexOf(o.status) >= 0; });
      var tile = st.tile[tab], list = tile ? pool.filter(function (o) { return inTile(o, tile); }) : pool;
      var html = '<div class="tk-panel"><div class="tk-bar"><label class="tk-search">' + ic('search') + '<input class="ops-q" type="search" aria-label="Cari" placeholder="Cari pesanan atau petugas" value="' + esc(st.q) + '"></label></div>' +
        '<div class="tk-tiles" role="tablist" aria-label="Status" style="grid-template-columns:repeat(' + tiles.length + ',minmax(0,1fr))">' + tiles.map(function (t) {
          var n = pool.filter(function (o) { return inTile(o, t[0]); }).length, on = tile === t[0];
          return '<button type="button" role="tab" class="tk-tile ' + t[1] + (on ? ' on' : '') + '" data-tile="' + t[0] + '" aria-selected="' + on + '"><b>' + n + '</b><span>' + t[0] + '</span></button>';
        }).join('') + '</div></div>';
      var b = '', urgent = [];
      if (tab === 'aktif') {
        if (!tile) urgent = list.filter(function (o) { return o.status === 'Menunggu'; });
        var rest = list.filter(function (o) { return urgent.indexOf(o) < 0; }).sort(function (a, z) { return ((a.schedDate || a.needDate) + a.schedTime).localeCompare((z.schedDate || z.needDate) + z.schedTime); });
        if (urgent.length) b += '<div class="tk-urg"><div class="tk-sec"><h2>Perlu dijadwalkan</h2><span>' + urgent.length + '</span></div><div class="tk-stack">' +
          urgent.sort(function (a, z) { return String(a.needDate).localeCompare(z.needDate); }).map(function (o) { return soCard2(o, { urgent: true, meta: o.requesterName, btn: '<button class="btn primary sm" type="button" data-do="assign">Jadwalkan</button>' }); }).join('') + '</div></div>';
        b += '<div class="tk-rest">' + soGroups(rest, function (o) { return o.schedDate || o.needDate; }, function (o) {
          return soCard2(o, { meta: (o.assigneeName || 'Belum ditugaskan') + (o.schedTime ? ' · ' + o.schedTime : ''), btn: o.status === 'Menunggu' ? '<button class="btn sm tk-out" type="button" data-do="assign">Jadwalkan</button>' : '' });
        }) + '</div>';
      } else {
        var hist = list.sort(function (a, z) { return Number(z.updatedAt) - Number(a.updatedAt); }).slice(0, st.lim || 60);
        b += '<div class="tk-rest">' + soGroups(hist, function (o) { return isoDate(new Date(Number(o.updatedAt) || Date.now())); }, function (o) {
          return soCard2(o, { meta: (o.assigneeName || '-') + ' · ' + (o.status === 'Selesai' ? 'selesai ' : 'dibatalkan ') + fmtDate(o.updatedAt, true) });
        }) + (list.length > hist.length ? '<button class="btn tk-more" type="button" data-more>Tampilkan lebih banyak</button>' : '') + '</div>';
      }
      if (!list.length) b += emptyHtml('truck', 'Tidak ada pesanan');
      var pane = el('div', { class: 'hp-pane', 'data-pane': tab, role: 'tabpanel' });
      pane.innerHTML = html + '<div class="tk-body' + (urgent.length ? ' two' : '') + '">' + b + '</div>';
      pager.append(pane);
    });
    v.append(pager);
    var head = v.firstElementChild;
    var mark = function () { Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (x) { x.setAttribute('aria-selected', String(x.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = i ? 'riwayat' : 'aktif'; mark(); });
    pg.go(st.tab === 'riwayat' ? 1 : 0, false);
    window.scrollTo(0, keepY);
    Array.prototype.forEach.call(v.querySelectorAll('.ops-q'), function (qi) {
      qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { var tab = st.tab; PageOps.render(v); var x = v.querySelector('[data-pane="' + tab + '"] .ops-q'); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } }, 250); };
    });
    $('#dt', v).onchange = function (e) { st.date = e.target.value; PageOps.render(v); };
    if ($('#dtx', v)) $('#dtx', v).onclick = function () { st.date = ''; PageOps.render(v); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-do],[data-t],[data-tile],[data-more],[data-go]'); if (!t) return;
      var pane = t.closest('[data-pane]');
      if (t.dataset.do) { e.stopPropagation(); var c = t.closest('[data-go]'); PendingDo = { id: c.dataset.go.split('/')[1], act: t.dataset.do }; Router.go(c.dataset.go); }
      else if (t.dataset.t) { st.tab = t.dataset.t; pg.go(st.tab === 'riwayat' ? 1 : 0, true); mark(); }
      else if (t.dataset.tile) { var tb = pane.dataset.pane; st.tile[tb] = st.tile[tb] === t.dataset.tile ? '' : t.dataset.tile; PageOps.render(v); }
      else if (t.hasAttribute('data-more')) { st.lim = (st.lim || 60) + 60; PageOps.render(v); }
      else if (t.dataset.go.indexOf('tmp_') < 0) Router.go(t.dataset.go);
    };
  }
};
/** Kelompokkan kartu per hari (keyFn → yyyy-mm-dd). */
function soGroups(list, keyFn, cardFn) {
  var h = '', last = null, grp = '';
  list.forEach(function (o) {
    var k = keyFn(o) || '';
    if (k !== last) { if (grp) h += grp + '</div>'; h += '<div class="tk-sec"><h2>' + esc(soDayLabel(k)) + '</h2></div>'; grp = '<div class="tk-list">'; last = k; }
    grp += cardFn(o);
  });
  return h + (grp ? grp + '</div>' : '');
}

/* ================= Sumber Daya ================= */
var PageResources = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: 'staff', q: '' };
    var staff = DB.staff || [], veh = DB.vehicles || [];
    var active = function (id) { return orderList().filter(function (o) { return o.assigneeId === id && ['Terjadwal', 'Berjalan'].indexOf(o.status) >= 0; }).length; };
    v.innerHTML = '<div class="head"><h2>Sumber Daya</h2><div class="grow"></div><button class="btn primary" id="addv" type="button">' + ic('plus', 'sm') + ' Kendaraan</button></div>' +
      '<div class="chips"><button class="chip' + (st.tab === 'staff' ? ' on' : '') + '" data-tab="staff" type="button">Petugas aktif</button><button class="chip' + (st.tab === 'veh' ? ' on' : '') + '" data-tab="veh" type="button">Kendaraan</button></div>' +
      (st.tab === 'staff' ? '<div class="card"><div class="list">' + (staff.length ? staff.map(function (s) {
        return '<div class="li" data-staff="' + esc(s.id) + '"><div class="ic">' + ic('user') + '</div><div class="grow"><div class="t">' + esc(s.name) + '</div><div class="s">' + esc(s.subRole) + ' · ' + active(s.id) + ' tugas aktif</div></div>' + ic('right', 'sm') + '</div>';
      }).join('') : emptyHtml('users', 'Belum ada akun Tim Support. Superadmin menambahkannya di Organisasi.')) + '</div></div>'
        : '<div class="card"><div class="list">' + (veh.length ? veh.map(function (x) {
          return '<div class="li" data-veh="' + esc(x.id) + '"><div class="ic">' + ic('car') + '</div><div class="grow"><div class="t">' + esc(x.name) + '</div><div class="s">' + esc(x.plate) + '</div></div>' + stChip(x.status === 'aktif' ? 'Selesai' : 'Dibatalkan', x.status === 'aktif' ? 'Aktif' : 'Nonaktif') + '</div>';
        }).join('') : emptyHtml('car', 'Belum ada kendaraan')) + '</div></div>');
    function editVeh(x) {
      x = x || { name: '', plate: '', status: 'aktif' };
      formDlg(x.id ? 'Ubah kendaraan' : 'Tambah kendaraan', [{ key: 'name', label: 'Nama kendaraan', value: x.name, required: true, placeholder: 'mis. Toyota Innova' },
        { key: 'plate', label: 'Nomor polisi', value: x.plate, placeholder: 'B 1234 PS' }, { key: 'status', label: 'Status', type: 'select', value: x.status, options: [['aktif', 'Aktif'], ['nonaktif', 'Nonaktif']] }], 'Simpan')
        .then(function (r) { if (!r) return; API.call('vehicle.save', Object.assign({ id: x.id }, r)).then(function (list) { DB.vehicles = list; changed('veh'); toast('Kendaraan tersimpan', 'ok'); }).catch(function (e) { toast(e.message, 'err'); }); });
    }
    $('#addv', v).onclick = function () { editVeh(); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-tab],[data-veh],[data-staff]'); if (!t) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; PageResources.render(v); }
      else if (t.dataset.veh) editVeh(veh.find(function (x) { return x.id === t.dataset.veh; }));
      else if (t.dataset.staff) {
        var s = staff.find(function (x) { return x.id === t.dataset.staff; });
        var list = orderList().filter(function (o) { return o.assigneeId === s.id && ['Terjadwal', 'Berjalan'].indexOf(o.status) >= 0; });
        var close = modal({ title: s.name + ' · ' + s.subRole, body: list.length ? list.map(function (o) { return taskCard(o); }).join('') : '<p class="muted">Tidak ada tugas aktif.</p>', actions: [{ label: 'Tutup' }] });
        $$('.task', $('#modalRoot')).forEach(function (n) { n.onclick = function () { close(); Router.go(n.dataset.go); }; });
      }
    };
  }
};

/* ================= Tugas Saya (Tim Support) ================= */
var PageToday = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: v._initTab || 'today' };
    var keepY = window.scrollY;
    var today = isoDate(), tmr = isoDate(new Date(Date.now() + 864e5)), d = new Date();
    var mine = orderList().filter(function (o) { return o.assigneeId === (DB.me || {}).id; });
    var open = mine.filter(function (o) { return o.status === 'Terjadwal' || o.status === 'Berjalan'; }).sort(function (a, b) { return (a.schedDate + a.schedTime).localeCompare(b.schedDate + b.schedTime); });
    var running = open.filter(function (o) { return o.status === 'Berjalan'; });
    var todays = open.filter(function (o) { return o.status === 'Terjadwal' && o.schedDate <= today; });
    var upcoming = open.filter(function (o) { return o.status === 'Terjadwal' && o.schedDate > today; });
    var month = today.slice(0, 7);
    var hist = mine.filter(function (o) { return o.status === 'Selesai' || o.status === 'Dibatalkan'; }).sort(function (a, b) { return Number(b.updatedAt) - Number(a.updatedAt); });
    var doneMonth = hist.filter(function (o) { return o.status === 'Selesai' && isoDate(new Date(Number(o.updatedAt))).slice(0, 7) === month; }).length;
    var tabs = [['today', 'Hari ini'], ['next', 'Mendatang'], ['hist', 'Riwayat']];
    v.innerHTML = '<div class="tk-head has-tabs td-head"><div class="td-date">' + HARI[d.getDay()] + ', ' + d.getDate() + ' ' + BULAN_L[d.getMonth()] + ' ' + d.getFullYear() + '</div>' +
      '<div class="tk-tiles td-tiles">' + [['today', todays.length + running.length, 'Hari ini', 'info'], ['today', running.length, 'Berjalan', 'ok'], ['next', upcoming.filter(function (o) { return o.schedDate === tmr; }).length, 'Besok', 'gray'], ['hist', doneMonth, 'Selesai bln ini', 'gray']].map(function (t) {
        return '<button type="button" class="tk-tile ' + t[3] + '" data-jump="' + t[0] + '"><b>' + t[1] + '</b><span>' + t[2] + '</span></button>'; }).join('') + '</div>' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman tugas">' + tabs.map(function (t) { return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div></div>';
    var pager = el('div', { class: 'hp tk-pager td-pager' });
    // Hari ini
    var h1 = '';
    if (running.length) h1 += '<div class="tk-sec"><h2>Sedang berjalan</h2></div>' + running.map(tdNowCard).join('');
    if (todays.length) h1 += '<div class="tk-sec"><h2>' + (running.length ? 'Berikutnya hari ini' : 'Tugas hari ini') + '</h2><span>' + todays.length + '</span></div><div class="tk-list">' + todays.map(function (o) {
      return soCard2(o, { time: !soLate(o), noBar: true, meta: 'pemesan ' + (o.requesterName || '-') + (o.schedDate < today ? ' · ' + fmtIso(o.schedDate) : ''), btn: '<button class="btn primary sm" type="button" data-start="' + esc(o.id) + '">Mulai tugas</button>' });
    }).join('') + '</div>';
    if (!h1) h1 = emptyHtml('check', 'Tidak ada tugas hari ini');
    // Mendatang
    var h2 = upcoming.length ? soGroups(upcoming, function (o) { return o.schedDate; }, function (o) { return soCard2(o, { time: true, noBar: true, meta: 'pemesan ' + (o.requesterName || '-') }); }) : emptyHtml('calendar', 'Belum ada tugas mendatang');
    // Riwayat
    var hs = hist.slice(0, st.lim || 40);
    var h3 = hs.length ? soGroups(hs, function (o) { return isoDate(new Date(Number(o.updatedAt) || Date.now())); }, function (o) { return soCard2(o, { noBar: true, meta: (o.status === 'Selesai' ? 'selesai ' : 'dibatalkan ') + fmtDate(o.updatedAt, true) }); }) +
      (hist.length > hs.length ? '<button class="btn tk-more" type="button" data-more>Tampilkan lebih banyak</button>' : '') : emptyHtml('history', 'Belum ada riwayat');
    [h1, h2, h3].forEach(function (h, i) { var p = el('div', { class: 'hp-pane', 'data-pane': tabs[i][0], role: 'tabpanel' }); p.innerHTML = '<div class="tk-body">' + h + '</div>'; pager.append(p); });
    v.append(pager);
    var head = v.firstElementChild, keys = tabs.map(function (t) { return t[0]; });
    var mark = function () { Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (x) { x.setAttribute('aria-selected', String(x.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
    pg.go(keys.indexOf(st.tab), false);
    window.scrollTo(0, keepY);
    var quick = function (id, a, payload, predict, msg) {
      var o = DB.orders[id]; Object.assign(o, predict, { pending: true }); changed('orders'); toast(msg, 'ok');
      return Outbox.push('so.act', Object.assign({ id: id, act: a }, payload), msg).then(function (res) { DB.orders[id] = Object.assign(o, res, { pending: false }); changed('orders'); }).catch(function (e) { toast(e.message, 'err'); });
    };
    v.onclick = function (e) {
      var t = e.target.closest('[data-t],[data-jump],[data-start],[data-stop],[data-prog],[data-map],[data-more],[data-go]'); if (!t) return;
      if (t.dataset.t || t.dataset.jump) { st.tab = t.dataset.t || t.dataset.jump; pg.go(keys.indexOf(st.tab), true); mark(); return; }
      if (t.hasAttribute('data-more')) { st.lim = (st.lim || 40) + 40; PageToday.render(v); return; }
      if (t.dataset.start) { e.stopPropagation(); return quick(t.dataset.start, 'start', {}, { status: 'Berjalan', stage: 'Mulai' }, 'Tugas dimulai'); }
      if (t.dataset.stop) {
        e.stopPropagation(); var o = DB.orders[t.dataset.stop], stops = o.stops || [], nx = stops.find(function (x) { return !x.doneAt; });
        if (nx) return stopDoneDlg(Object.assign({}, o), nx, stops.indexOf(nx) + 1, function (a, p, pr, m) {
          var oo = DB.orders[o.id]; if (oo.stops) { var s = oo.stops.find(function (x) { return x.id === nx.id; }); if (s) s.doneAt = Date.now(); }
          quick(o.id, a, p, pr, m);
        });
        return;
      }
      if (t.dataset.prog) { e.stopPropagation(); var o2 = DB.orders[t.dataset.prog]; return progressDlg(Object.assign({}, o2), function (a, p, pr, m) { quick(o2.id, a, p, pr, m); }); }
      if (t.dataset.map) {
        e.stopPropagation(); var o3 = DB.orders[t.dataset.map], n3 = (o3.stops || []).find(function (x) { return !x.doneAt; });
        var loc = n3 && n3.loc ? n3.loc : (o3.toLoc || o3.fromLoc || (o3.toAddr ? { text: o3.toAddr } : null));
        if (loc) GEO.open(GEO.dirUrl(loc)); else toast('Lokasi belum tersedia — buka detail pesanan', 'err');
        return;
      }
      if (t.dataset.go) Router.go(t.dataset.go);
    };
  }
};
/** Kartu besar tugas yang sedang berjalan: titik rute + tombol aksi utama. */
function tdNowCard(o) {
  var stops = o.stops || [], nx = stops.find(function (x) { return !x.doneAt; }), done = stops.filter(function (x) { return x.doneAt; }).length;
  var list = stops.length ? '<div class="td-stops">' + stops.map(function (x, i) {
    var k = x.doneAt ? 'ok' : x === nx ? 'next' : 'todo';
    return '<div class="td-stop ' + k + '"><span>' + (x.doneAt ? '✓' : i + 1) + '</span><div class="grow"><b>' + esc(x.loc ? x.loc.text : '-') + '</b>' + (x.note || x.name ? '<small>' + esc([x.name, x.note].filter(Boolean).join(' · ')) + '</small>' : '') + '</div>' + (k === 'next' ? '<em>Berikutnya</em>' : '') + '</div>';
  }).join('') + '</div>' : '<div class="tk-s">' + esc(o.fromArea || '') + ' → ' + esc(o.toArea || '') + (o.stage ? ' · ' + esc(o.stage) : '') + '</div>';
  return '<div class="tk-card td-now" data-go="so/' + esc(o.id) + '"><div class="tk-top"><div class="grow"><div class="tk-t">' + esc(o.serviceName + (o.clientName ? ' · ' + o.clientName : '')) + '</div><div class="tk-s">pemesan ' + esc(o.requesterName || '-') + ' · ' + esc(o.code) + '</div></div><div class="tk-bd">' + stChip('Berjalan') + '</div></div>' +
    (stops.length ? '<div class="tk-dots">' + stops.map(function (x) { return '<i class="' + (x.doneAt ? 'on' : '') + '"></i>'; }).join('<b></b>') + '<span>' + done + '/' + stops.length + ' titik</span></div>' : '') + list +
    '<div class="td-btns">' + (nx ? '<button class="btn primary" type="button" data-stop="' + esc(o.id) + '">Tiba di titik ' + (stops.indexOf(nx) + 1) + '</button>' : '<button class="btn primary" type="button" data-prog="' + esc(o.id) + '">Catat progres</button>') +
    '<button class="btn td-map" type="button" data-map="' + esc(o.id) + '">' + ic('route', 'sm') + ' Buka peta</button></div></div>';
}
var PageTeamHistory = { keep: true, render: function (v) { v._initTab = 'hist'; PageToday.render(v); } };

