/* PSCorp — Unit Support: Operasional, Sumber Daya (Admin), Tugas Saya & Riwayat (Tim). */
'use strict';
function soNowKey() { var d = new Date(); return isoDate(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function soLate(o) { if (isKr(o)) return krLate(o); return (o.status === 'Menunggu' || o.status === 'Diterima' || o.status === 'Terjadwal') && (o.schedDate + ' ' + o.schedTime) < soNowKey(); }
/** update-92: nama status untuk dibaca; pesanan yang tidak berhasil berbeda sebutan untuk Messenger dan Driver. */
function soFailName(o) { return soMsgr(o) ? 'Gagal Dikirimkan' : 'Gagal Terlaksana'; }
function soLabel(o) { return o.status === 'Gagal' ? soFailName(o) : o.status; }
function soEndWord(o) { return o.status === 'Selesai' ? 'selesai ' : o.status === 'Gagal' ? 'gagal ' : 'dibatalkan '; }
function soIcon(o) { var s = svcById(o.serviceId); return isKr(o) ? 'brush' : s && s.icon === 'car' ? 'car' : 'box'; }

function taskCard(o, opts) {
  opts = opts || {};
  return '<div class="task' + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '"><div class="top"><div class="ic" style="display:grid;place-items:center;width:50px;height:50px;border-radius:14px;background:var(--soft);color:var(--navy)">' + ic(soIcon(o)) + '</div>' +
    '<div class="grow b" style="font-size:var(--t-num)">' + esc(o.serviceName) + '</div>' + (isKr(o) ? soChip(o) : stChip(soLate(o) ? 'Hold' : o.status, soLate(o) ? 'Terlambat' : o.status)) + '</div>' +
    (o.clientName ? '<div class="b mt">' + esc(o.clientName) + '</div>' : '') +
    (isKr(o) ? '' : '<div class="route">' + ic('pin', 'sm') + esc(soRoute(o)) + (o.est ? ' <span class="est-chip">' + GEO.km(o.est.km) + ' · ' + GEO.min(o.est.min) + '</span>' : '') + '</div>') +
    '<div class="foot">' + ic('clock', 'sm') + '<b>' + (isKr(o) ? esc(krSub(o)) : esc(o.schedTime) + ' WIB') + '</b><span class="muted sm">' + (!isKr(o) && o.schedDate !== isoDate() ? fmtIso(o.schedDate) : '') + '</span><div class="grow"></div><span class="muted">' +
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
  if (isKr(o)) return krCard(o, opt);   // update-86
  var stops = o.stops || [], done = stops.filter(function (x) { return x.doneAt; }).length, late = soLate(o);
  var sub = (o.status === 'Menunggu' || o.status === 'Diterima') && o.needDate ? 'Dibutuhkan ' + fmtIso(o.needDate) + ' · ' : '';
  sub += esc(soRoute(o)) + (o.est && o.est.km ? ' · ±' + Math.round(o.est.km) + ' km' : '');
  var badge = opt.time ? '<span class="st st-Terjadwal">' + esc(o.schedTime || '') + '</span>' : late ? '<span class="st mn-err">Terlambat</span>' : stChip(o.status, soLabel(o));
  var mid = opt.noBar ? '' : stops.length && o.status === 'Berjalan' ? '<div class="tk-dots">' + stops.map(function (x) { return '<i class="' + (x.doneAt ? 'on' : '') + '"></i>'; }).join('<b></b>') + '<span>' + done + '/' + stops.length + ' titik</span></div>' : stepsHtml(soSteps(o));
  return '<div class="tk-card' + (opt.urgent ? ' urgent' : '') + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '">' +
    '<div class="tk-top"><div class="grow"><div class="tk-t">' + esc(o.serviceName + (o.clientName ? ' · ' + o.clientName : '')) + '</div><div class="tk-s">' + sub + '</div></div><div class="tk-bd">' + badge + '</div></div>' + mid +
    '<div class="tk-row"><span class="tk-meta">' + esc(o.code) + ' · ' + esc(opt.meta || '') + '</span>' + (opt.btn || '') + '</div></div>';
}

/* ================= Operasional (Admin Unit Support) ================= */
/* update-68: pesanan Messenger diterima admin lalu diambil sendiri oleh tim; admin boleh menugaskan setelah 1 jam */
var SO_POOL_WAIT = 3600000;
function soMsgr(o) { if (isKr(o)) return false; return o.jenis ? o.jenis === 'messenger' : soType(svcOfOrder(o)) === 'messenger'; }
function soPoolLate(o) { return o.status === 'Diterima' && !o.assigneeId && Date.now() - Number(o.acceptedAt || 0) >= SO_POOL_WAIT && String(o.schedDate || '') <= isoDate(); }
function isMsgrMe() { var me = DB.me || {}; return me.role === 'team_us' && (me.subRole || 'Messenger') === 'Messenger'; }
/** Jarak garis lurus (km) dari posisi saya ke titik jemput pertama pesanan. */
function soKmFrom(pos, o) {
  var s0 = (o.stops || [])[0], L = (s0 && s0.loc) || o.fromLoc;
  if (!pos || !L || L.lat == null || L.lng == null) return null;
  var R = 6371, r = Math.PI / 180, dLa = (L.lat - pos.lat) * r, dLo = (L.lng - pos.lng) * r;
  var a = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(pos.lat * r) * Math.cos(L.lat * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
var OPS_TILES = { aktif: [['Menunggu', 'warn'], ['Diterima', 'info'], ['Terjadwal', 'info'], ['Berjalan', 'ok'], ['Terlambat', 'err']], riwayat: [['Selesai', 'ok'], ['Gagal', 'err'], ['Dibatalkan', 'gray']] };
var PageOps = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: 'aktif', q: '', date: '', tile: { aktif: '', riwayat: '' } };
    var keepY = window.scrollY, q = st.q.toLowerCase();
    var base = orderList().filter(function (o) { return (!st.date || o.schedDate === st.date || (!o.schedDate && o.needDate === st.date)) && (!q || [o.serviceName, o.clientName, o.assigneeName, o.fromArea, o.toArea, o.code, o.requesterName].join(' ').toLowerCase().indexOf(q) >= 0); });
    var inTile = function (o, t) { return t === 'Terlambat' ? soLate(o) : o.status === t; };
    v.innerHTML = '<div class="tk-head has-tabs">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman operasional"><button type="button" role="tab" data-t="aktif" aria-selected="' + (st.tab === 'aktif') + '">Aktif</button><button type="button" role="tab" data-t="riwayat" aria-selected="' + (st.tab === 'riwayat') + '">Riwayat</button>' +
      '<span class="tk-tools">' + (role() === 'admin_us' ? (st.sel ? '<button class="btn sm" type="button" id="tpX">Batal</button>' : '<button class="btn sm tp-gab" type="button" id="tpGab">' + ic('car', 'sm') + ' Gabung</button>') : '') + '<label class="btn ops-date">' + ic('calendar', 'sm') + '<span>' + (st.date ? fmtIso(st.date).replace(/ \d{4}$/, '') : 'Tanggal') + '</span><input id="dt" type="date" aria-label="Pilih tanggal" value="' + esc(st.date) + '"></label>' +
      (st.date ? '<button class="iconbtn" type="button" id="dtx" aria-label="Semua tanggal">' + ic('x', 'sm') + '</button>' : '') + '</span></div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    ['aktif', 'riwayat'].forEach(function (tab) {
      var tiles = OPS_TILES[tab], pool = base.filter(function (o) { return tab === 'aktif' ? ['Menunggu', 'Diterima', 'Terjadwal', 'Berjalan'].indexOf(o.status) >= 0 : ['Selesai', 'Gagal', 'Dibatalkan'].indexOf(o.status) >= 0; });
      var tile = st.tile[tab], list = tile ? pool.filter(function (o) { return inTile(o, tile); }) : pool;
      var html = '<div class="tk-panel"><div class="tk-bar"><label class="tk-search">' + ic('search') + '<input class="ops-q" type="search" aria-label="Cari" placeholder="Cari pesanan atau petugas" value="' + esc(st.q) + '"></label></div>' +
        '<div class="tk-tiles" role="tablist" aria-label="Status" style="grid-template-columns:repeat(' + tiles.length + ',minmax(0,1fr))">' + tiles.map(function (t) {
          var n = pool.filter(function (o) { return inTile(o, t[0]); }).length, on = tile === t[0];
          return '<button type="button" role="tab" class="tk-tile ' + t[1] + (on ? ' on' : '') + '" data-tile="' + t[0] + '" aria-selected="' + on + '"><b>' + n + '</b><span>' + t[0] + '</span></button>';
        }).join('') + '</div></div>';
      var b = '', urgent = [];
      var inTrip = {}; activeTrips().forEach(function (t) { t.orderIds.forEach(function (id) { inTrip[id] = t; }); });
      if (tab === 'aktif' && st.sel) {
        var cands = base.filter(function (o) { return (o.status === 'Menunggu' || o.status === 'Terjadwal') && !inTrip[o.id] && !o.pending && soType(svcOfOrder(o)) === 'driver'; })
          .sort(function (a, z) { return ((a.schedDate || a.needDate) + (a.schedTime || a.needTime)).localeCompare((z.schedDate || z.needDate) + (z.schedTime || z.needTime)); });
        b += '<div class="tk-rest"><div class="tk-sec"><h2>Pilih pesanan Driver di tanggal yang sama</h2><span>' + st.sel.ids.length + ' dipilih</span></div>' +
          (cands.length ? soGroups(cands, function (o) { return o.schedDate || o.needDate; }, function (o) {
            var on = st.sel.ids.indexOf(o.id) >= 0, dis = !on && st.sel.date && (o.schedDate || o.needDate) !== st.sel.date;
            return '<div class="tk-card tp-sel' + (on ? ' on' : '') + (dis ? ' dis' : '') + '" data-sel="' + esc(o.id) + '"><div class="tk-top"><span class="tp-chk">' + (on ? ic('check', 'sm') : '') + '</span><div class="grow" style="min-width:0"><div class="tk-t">' + esc(o.serviceName + (o.clientName ? ' · ' + o.clientName : '')) + '</div>' +
              '<div class="tk-s">' + esc(soRoute(o)) + ' · ' + esc(o.schedTime || o.needTime || '') + '</div><div class="tk-meta">' + esc(o.code + ' · ' + (o.requesterName || '')) + ((o.stops || []).some(function (x) { return x.kind === 'jemput' && x.name; }) ? ' · penumpang: ' + esc((o.stops || []).filter(function (x) { return x.kind === 'jemput' && x.name; }).map(function (x) { return x.name; }).join(', ')) : '') + '</div></div><div class="tk-bd">' + stChip(o.status) + '</div></div></div>';
          }) : emptyHtml('car', 'Tidak ada pesanan Driver yang bisa digabung')) + '</div>';
        var pane0 = el('div', { class: 'hp-pane', 'data-pane': tab, role: 'tabpanel' });
        pane0.innerHTML = html + '<div class="tk-body">' + b + '</div>';
        pager.append(pane0);
        return;
      }
      if (tab === 'aktif') list = list.filter(function (o) { return !inTrip[o.id]; });
      if (tab === 'aktif') {
        if (!tile) urgent = list.filter(function (o) { return isKr(o) ? krStale(o) : o.status === 'Menunggu' || soPoolLate(o); });
        var rest = list.filter(function (o) { return urgent.indexOf(o) < 0; }).sort(function (a, z) { return ((a.schedDate || a.needDate) + a.schedTime).localeCompare((z.schedDate || z.needDate) + z.schedTime); });
        if (urgent.length) b += '<div class="tk-urg"><div class="tk-sec"><h2>Perlu tindakan</h2><span>' + urgent.length + '</span></div><div class="tk-stack">' +
          urgent.sort(function (a, z) { return String(a.needDate).localeCompare(z.needDate); }).map(function (o) { if (isKr(o)) return soCard2(o, { urgent: true, meta: 'belum diambil 1 hari kerja', btn: '<button class="btn primary sm" type="button" data-do="assign">Tunjuk</button>' }); var m = soMsgr(o); return soCard2(o, { urgent: true, meta: soPoolLate(o) ? 'belum diambil 1 jam' : o.requesterName, btn: o.status === 'Menunggu' && m ? '<button class="btn primary sm" type="button" data-do="accept">Jadwalkan</button>' : '<button class="btn primary sm" type="button" data-do="assign">' + (m ? 'Tugaskan' : 'Jadwalkan') + '</button>' }); }).join('') + '</div></div>';
        if (!tile) rest = rest.concat(activeTrips().filter(function (t) { return !st.date || t.schedDate === st.date; }).map(function (t) { return { _trip: t, schedDate: t.schedDate, schedTime: t.schedTime }; }))
          .sort(function (a, z) { return ((a.schedDate || a.needDate) + a.schedTime).localeCompare((z.schedDate || z.needDate) + z.schedTime); });
        b += '<div class="tk-rest">' + soGroups(rest, function (o) { return o.schedDate || o.needDate; }, function (o) {
          if (o._trip) return tripCardHtml(o._trip);
          if (isKr(o)) return soCard2(o, { meta: o.assigneeName || 'Menunggu diambil Tim Kreatif' });
          return soCard2(o, { meta: (o.assigneeName || (o.status === 'Diterima' ? 'Menunggu diambil messenger' : 'Belum ditugaskan')) + (o.schedTime ? ' · ' + o.schedTime : ''), btn: o.status === 'Menunggu' && !soMsgr(o) ? '<button class="btn sm tk-out" type="button" data-do="assign">Jadwalkan</button>' : '' });
        }) + '</div>';
      } else {
        var hist = list.sort(function (a, z) { return Number(z.updatedAt) - Number(a.updatedAt); }).slice(0, st.lim || 60);
        b += '<div class="tk-rest">' + soGroups(hist, function (o) { return isoDate(new Date(Number(o.updatedAt) || Date.now())); }, function (o) {
          if (isKr(o)) return soCard2(o, { meta: o.assigneeName || o.requesterName });
          return soCard2(o, { meta: (o.assigneeName || '-') + ' · ' + soEndWord(o) + fmtDate(o.updatedAt, true) });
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
    if (st.sel && st.tab === 'aktif') v.append(el('div', { class: 'tp-bar' }, el('b', null, st.sel.ids.length + ' pesanan dipilih'),
      el('button', { class: 'btn', type: 'button', disabled: st.sel.ids.length < 2, onclick: function () {
        var os = st.sel.ids.map(function (id) { return DB.orders[id]; }).filter(Boolean);
        tripMergeDlg(os, st.sel.date, function (t) { st.sel = null; Router.go('trip/' + t.id); });
      } }, 'Gabung perjalanan')));
    if ($('#tpGab', v)) $('#tpGab', v).onclick = function () { st.sel = { ids: [], date: '' }; st.tab = 'aktif'; st.tile.aktif = ''; PageOps.render(v); };
    if ($('#tpX', v)) $('#tpX', v).onclick = function () { st.sel = null; PageOps.render(v); };
    $('#dt', v).onchange = function (e) { st.date = e.target.value; PageOps.render(v); };
    if ($('#dtx', v)) $('#dtx', v).onclick = function () { st.date = ''; PageOps.render(v); };
    v.onclick = function (e) {
      var sl = e.target.closest('[data-sel]');
      if (sl && st.sel) {
        var oid = sl.dataset.sel, o0 = DB.orders[oid], dd = o0 ? (o0.schedDate || o0.needDate) : '', ix = st.sel.ids.indexOf(oid);
        if (ix >= 0) st.sel.ids.splice(ix, 1);
        else if (st.sel.date && dd !== st.sel.date) return toast('Pilih pesanan di tanggal yang sama (' + fmtIso(st.sel.date) + ')', 'err');
        else st.sel.ids.push(oid);
        st.sel.date = st.sel.ids.length ? (st.sel.date || dd) : '';
        PageOps.render(v); return;
      }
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
      tabBarHtml([['staff', 'Petugas aktif'], ['veh', 'Kendaraan']], st.tab) +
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
    tabSwipe(v, ['staff', 'veh'], st.tab, function (k) { st.tab = k; PageResources.render(v); });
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
    if (isKrMe()) return KrToday.render(v);   // update-86
    var msgrMe = isMsgrMe();
    var st = v._st = v._st || { tab: v._initTab || (msgrMe ? 'pool' : 'today'), sort: 'desak' };
    var keepY = window.scrollY;
    var today = isoDate(), tmr = isoDate(new Date(Date.now() + 864e5)), d = new Date();
    var myTrips = activeTrips().filter(function (t) { return t.assigneeId === (DB.me || {}).id; }), tripIds = {};
    myTrips.forEach(function (t) { t.orderIds.forEach(function (id) { tripIds[id] = 1; }); });
    var mine = orderList().filter(function (o) { return o.assigneeId === (DB.me || {}).id && !tripIds[o.id]; });
    var tRun = myTrips.filter(function (t) { return t.status === 'Berjalan'; }), tToday = myTrips.filter(function (t) { return t.status === 'Terjadwal' && t.schedDate <= today; }), tNext = myTrips.filter(function (t) { return t.status === 'Terjadwal' && t.schedDate > today; });
    var open = mine.filter(function (o) { return o.status === 'Terjadwal' || o.status === 'Berjalan'; }).sort(function (a, b) { return (a.schedDate + a.schedTime).localeCompare(b.schedDate + b.schedTime); });
    var running = open.filter(function (o) { return o.status === 'Berjalan'; });
    var todays = open.filter(function (o) { return o.status === 'Terjadwal' && o.schedDate <= today; });
    var upcoming = open.filter(function (o) { return o.status === 'Terjadwal' && o.schedDate > today; });
    var month = today.slice(0, 7);
    var hist = mine.filter(function (o) { return o.status === 'Selesai' || o.status === 'Gagal' || o.status === 'Dibatalkan'; }).sort(function (a, b) { return Number(b.updatedAt) - Number(a.updatedAt); });
    var doneMonth = hist.filter(function (o) { return o.status === 'Selesai' && isoDate(new Date(Number(o.updatedAt))).slice(0, 7) === month; }).length;
    var tabs = [['today', 'Hari ini'], ['next', 'Mendatang'], ['hist', 'Riwayat']];
    // update-68: daftar Tersedia — pesanan Messenger yang sudah diterima admin, dipilih sendiri oleh messenger
    var avail = msgrMe ? orderList().filter(function (o) { return o.status === 'Diterima' && !o.assigneeId; }) : [];
    if (msgrMe) tabs.unshift(['pool', 'Tersedia']);
    if (!msgrMe && st.tab === 'pool') st.tab = 'today';
    v.innerHTML = '<div class="tk-head has-tabs td-head">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman tugas">' + tabs.map(function (t) { return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="tk-tiles td-tiles' + (msgrMe ? ' td5' : '') + '">' + (msgrMe ? [['pool', avail.length, 'Tersedia', 'warn']] : []).concat([['today', todays.length + running.length + tToday.length + tRun.length, 'Hari ini', 'info'], ['today', running.length + tRun.length, 'Berjalan', 'ok'], ['next', upcoming.filter(function (o) { return o.schedDate === tmr; }).length, 'Besok', 'gray'], ['hist', doneMonth, 'Selesai bln ini', 'gray']]).map(function (t) {
        return '<button type="button" class="tk-tile ' + t[3] + '" data-jump="' + t[0] + '"><b>' + t[1] + '</b><span>' + t[2] + '</span></button>'; }).join('') + '</div>' + '</div>';
    var pager = el('div', { class: 'hp tk-pager td-pager' });
    // Hari ini
    var h1 = '';
    if (running.length || tRun.length) h1 += '<div class="tk-sec"><h2>Sedang berjalan</h2></div>' + tRun.map(function (t) { return '<div class="tk-stack">' + tripCardHtml(t, { btn: '<button class="btn primary sm" type="button">Buka</button>' }) + '</div>'; }).join('') + running.map(tdNowCard).join('');
    if (tToday.length) h1 += '<div class="tk-sec"><h2>Perjalanan bersama hari ini</h2><span>' + tToday.length + '</span></div><div class="tk-stack">' + tToday.map(function (t) { return tripCardHtml(t, { btn: '<button class="btn primary sm" type="button">Buka</button>' }); }).join('') + '</div>';
    if (todays.length) h1 += '<div class="tk-sec"><h2>' + (running.length ? 'Berikutnya hari ini' : 'Tugas hari ini') + '</h2><span>' + todays.length + '</span></div><div class="tk-list">' + todays.map(function (o) {
      return soCard2(o, { time: !soLate(o), noBar: true, meta: 'pemesan ' + (o.requesterName || '-') + (o.schedDate < today ? ' · ' + fmtIso(o.schedDate) : ''), btn: '<button class="btn primary sm" type="button" data-start="' + esc(o.id) + '">Mulai tugas</button>' });
    }).join('') + '</div>';
    if (!h1) h1 = emptyHtml('check', 'Tidak ada tugas hari ini');
    // (perjalanan bersama dihitung di kotak Hari ini/Berjalan)
    // Mendatang
    if (tNext.length) upcoming = upcoming.concat(tNext.map(function (t) { return { _trip: t, schedDate: t.schedDate, schedTime: t.schedTime }; })).sort(function (a, b) { return (a.schedDate + a.schedTime).localeCompare(b.schedDate + b.schedTime); });
    var h2 = upcoming.length ? soGroups(upcoming, function (o) { return o.schedDate; }, function (o) { return o._trip ? tripCardHtml(o._trip) : soCard2(o, { time: true, noBar: true, meta: 'pemesan ' + (o.requesterName || '-') }); }) : emptyHtml('calendar', 'Belum ada tugas mendatang');
    // Riwayat
    var hs = hist.slice(0, st.lim || 40);
    var h3 = hs.length ? soGroups(hs, function (o) { return isoDate(new Date(Number(o.updatedAt) || Date.now())); }, function (o) { return soCard2(o, { noBar: true, meta: soEndWord(o) + fmtDate(o.updatedAt, true) }); }) +
      (hist.length > hs.length ? '<button class="btn tk-more" type="button" data-more>Tampilkan lebih banyak</button>' : '') : emptyHtml('history', 'Belum ada riwayat');
    var hs0 = [h1, h2, h3];
    if (msgrMe) {
      var pos = PageToday.pos, km = function (o) { var k = soKmFrom(pos, o); return k == null ? 1e9 : k; };
      var sorted = avail.slice().sort(st.sort === 'dekat' && pos ? function (a, b) { return km(a) - km(b); } : function (a, b) { return ((a.schedDate || '') + (a.schedTime || '')).localeCompare((b.schedDate || '') + (b.schedTime || '')); });
      var h0 = '<div class="td-sort" role="group" aria-label="Urutkan"><button type="button" data-sort="desak" class="' + (st.sort !== 'dekat' ? 'on' : '') + '">' + ic('clock', 'sm') + ' Paling mendesak</button><button type="button" data-sort="dekat" class="' + (st.sort === 'dekat' ? 'on' : '') + '">' + ic('pin', 'sm') + ' Terdekat</button></div>';
      var poolCard = function (o) {
        var k = soKmFrom(pos, o);
        return soCard2(o, { time: true, noBar: true, meta: (k != null ? '±' + (k < 10 ? k.toFixed(1) : Math.round(k)) + ' km dari Anda · ' : '') + 'pemesan ' + (o.requesterName || '-'), btn: '<button class="btn primary sm" type="button" data-take="' + esc(o.id) + '">Ambil</button>' });
      };
      h0 += sorted.length ? (st.sort === 'dekat' && pos ? '<div class="tk-list">' + sorted.map(poolCard).join('') + '</div>' : soGroups(sorted, function (o) { return o.schedDate; }, poolCard)) : emptyHtml('check', 'Tidak ada pesanan tersedia', { sub: 'Pesanan baru muncul di sini setelah diterima admin' });
      hs0.unshift(h0);
    }
    hs0.forEach(function (h, i) { var p = el('div', { class: 'hp-pane', 'data-pane': tabs[i][0], role: 'tabpanel' }); p.innerHTML = '<div class="tk-body">' + h + '</div>'; pager.append(p); });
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
      var t = e.target.closest('[data-t],[data-jump],[data-start],[data-stop],[data-prog],[data-map],[data-more],[data-sort],[data-take],[data-go]'); if (!t) return;
      if (t.dataset.sort) {
        st.sort = t.dataset.sort;
        if (st.sort === 'dekat' && navigator.geolocation) {
          return navigator.geolocation.getCurrentPosition(function (p) { PageToday.pos = { lat: p.coords.latitude, lng: p.coords.longitude }; PageToday.render(v); },
            function () { toast('Lokasi tidak tersedia — diurutkan paling mendesak', 'err'); st.sort = 'desak'; PageToday.render(v); }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 });
        }
        PageToday.render(v); return;
      }
      if (t.dataset.take) {
        e.stopPropagation(); var me = DB.me || {}, oid = t.dataset.take;
        var o0 = DB.orders[oid]; Object.assign(o0, { status: 'Terjadwal', assigneeId: me.id, assigneeName: me.name, pending: true }); changed('orders'); toast('Pesanan diambil', 'ok');
        return API.call('so.act', { id: oid, act: 'take', opId: 'take_' + oid + '_' + Date.now() }).then(function (res) { DB.orders[oid] = Object.assign(o0, res, { pending: false }); changed('orders'); })
          .catch(function (er) { Object.assign(o0, { status: 'Diterima', assigneeId: '', assigneeName: '', pending: false }); changed('orders'); toast(er.message, 'err'); Sync.run().catch(function () {}); });
      }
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
  }).join('') + '</div>' : '<div class="tk-s">' + esc(soRoute(o)) + (o.stage ? ' · ' + esc(o.stage) : '') + '</div>';
  return '<div class="tk-card td-now" data-go="so/' + esc(o.id) + '"><div class="tk-top"><div class="grow"><div class="tk-t">' + esc(o.serviceName + (o.clientName ? ' · ' + o.clientName : '')) + '</div><div class="tk-s">pemesan ' + esc(o.requesterName || '-') + ' · ' + esc(o.code) + '</div></div><div class="tk-bd">' + stChip('Berjalan') + '</div></div>' +
    (stops.length ? '<div class="tk-dots">' + stops.map(function (x) { return '<i class="' + (x.doneAt ? 'on' : '') + '"></i>'; }).join('<b></b>') + '<span>' + done + '/' + stops.length + ' titik</span></div>' : '') + list +
    '<div class="td-btns">' + (nx ? '<button class="btn primary" type="button" data-stop="' + esc(o.id) + '">Tiba di titik ' + (stops.indexOf(nx) + 1) + '</button>' : '<button class="btn primary" type="button" data-prog="' + esc(o.id) + '">Catat progres</button>') +
    '<button class="btn td-map" type="button" data-map="' + esc(o.id) + '">' + ic('route', 'sm') + ' Buka peta</button></div></div>';
}
var PageTeamHistory = { keep: true, render: function (v) { v._initTab = 'hist'; PageToday.render(v); } };


/* ================= Gabung perjalanan (update-47, khusus Driver) ================= */
function activeTrips() { return (DB.trips || []).filter(function (t) { return t.status === 'Terjadwal' || t.status === 'Berjalan'; }); }
function tripOfOrder(id) { return (DB.trips || []).find(function (t) { return t.status !== 'Dipisah' && t.orderIds.indexOf(id) >= 0; }) || null; }
function tripRoute(t) { return (t.fromArea || '') + ' → ' + (t.toArea || '') + ' - ' + (t.stops || []).length + ' titik' + (t.km ? ' · ±' + Math.round(t.km) + ' km' : ''); }
/** Keterangan titik: jemput → nama penumpang; tujuan → "Tiba di lokasi N" (tanpa nama, karena siapa yang turun bisa berubah di jalan). */
function tripStopSub(t, s) {
  if (s.kind === 'jemput') return 'Jemput' + ((s.names || []).length ? ' · ' + s.names.join(', ') : '');
  return 'Tiba di lokasi ' + ((t.stops || []).filter(function (x) { return x.kind === 'antar'; }).indexOf(s) + 1);
}
function tripCardHtml(t, opt) {
  opt = opt || {};
  return '<div class="tk-card tp-card" data-go="trip/' + esc(t.id) + '"><div class="tk-top"><span class="tp-ic">' + ic('car', 'sm') + '</span><div class="grow" style="min-width:0"><div class="tk-t">Perjalanan bersama · ' + t.orderIds.length + ' pesanan</div><div class="tk-s">' + esc(tripRoute(t)) + '</div></div><div class="tk-bd">' + stChip(t.status) + '</div></div>' +
    '<div class="tp-codes">' + (t.orders || []).map(function (o) { return '<span>' + esc(o.code + (o.companyName ? ' · ' + o.companyName : '')) + '</span>'; }).join('') + '</div>' +
    '<div class="tk-row"><span class="tk-meta">' + esc((t.assigneeName || '-') + (t.vehicleName ? ' · ' + t.vehicleName : '') + ' · ' + (t.schedTime || '')) + '</span>' + (opt.btn || '') + '</div></div>';
}
function svcOfOrder(o) { return (DB.services || []).find(function (s) { return s.id === o.serviceId; }) || { name: o.serviceName }; }
/** Pratinjau rute gabungan di perangkat (aturan sama dengan server: jemput dulu, lokasi sama digabung). */
function tripPreview(orders) {
  var key = function (l) { return !l ? '' : GEO.has(l) ? Number(l.lat).toFixed(4) + ',' + Number(l.lng).toFixed(4) : String(l.text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  var label = function (l) { if (!l) return '-'; if (l.src === 'unit' && l.unitId && comp(l.unitId)) return comp(l.unitId).name; return String(l.text || '').split(',')[0].trim(); };
  var out = [];
  ['jemput', 'antar'].forEach(function (kind) {
    var by = {};
    orders.forEach(function (o) {
      var st = (o.stops || []).length ? o.stops : [{ kind: 'jemput', loc: o.fromLoc || (o.fromAddr ? { text: o.fromAddr } : null) }, { kind: 'antar', loc: o.toLoc || (o.toAddr ? { text: o.toAddr } : null) }];
      st.filter(function (s) { return s.kind === kind && s.loc; }).forEach(function (s) {
        var k = key(s.loc) || (o.id + out.length), x = by[k];
        if (!x) { x = by[k] = { kind: kind, label: label(s.loc), names: [], codes: [] }; out.push(x); }
        if (x.codes.indexOf(o.code) < 0) x.codes.push(o.code);
        if (kind === 'jemput' && s.name) String(s.name).split(',').forEach(function (n) { n = n.trim(); if (n && x.names.indexOf(n) < 0) x.names.push(n); });
      });
    });
  });
  return out;
}
function tripScheduleDlg(title, init, onSave) {
  var f = Object.assign({}, init);
  var staff = (DB.staff || []).filter(function (s) { return s.subRole !== 'Tim Kreatif'; }).sort(function (a, b) { return (b.subRole === 'Driver') - (a.subRole === 'Driver') || String(a.name).localeCompare(b.name); });
  var veh = (DB.vehicles || []).filter(function (x) { return x.status === 'aktif'; });
  if (!f.assigneeId && staff[0]) f.assigneeId = staff[0].id;
  var body = el('div', null,
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Driver'), el('select', { onchange: function (e) { f.assigneeId = e.target.value; } }, staff.map(function (s) { return el('option', { value: s.id, selected: s.id === f.assigneeId }, s.name + ' · ' + s.subRole); }))),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kendaraan'), el('select', { onchange: function (e) { f.vehicleId = e.target.value; } }, el('option', { value: '' }, '— Tanpa kendaraan —'), veh.map(function (x) { return el('option', { value: x.id, selected: x.id === f.vehicleId }, x.name + ' · ' + x.plate); }))),
    el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tanggal'), el('input', { type: 'date', value: f.schedDate, oninput: function (e) { f.schedDate = e.target.value; } })),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jam berangkat'), el('input', { type: 'time', value: f.schedTime, oninput: function (e) { f.schedTime = e.target.value; } }))),
    init.preview || null);
  modal({ title: title, body: body, actions: [{ label: 'Batal' }, { label: init.okLabel || 'Simpan', cls: 'primary', onClick: function (close, ev) {
    if (!f.assigneeId) return toast('Belum ada driver. Tambahkan akun Tim Support.', 'err');
    if (!f.schedDate || !f.schedTime) return toast('Isi tanggal dan jam berangkat', 'err');
    var b = ev.currentTarget; busy(b, true);
    onSave(f).then(function () { close(); }, function (e) { toast(e.network ? 'Butuh sinyal untuk menyimpan perjalanan' : e.message, 'err'); }).finally(function () { busy(b, false); });
  } }] });
}
function tripMergeDlg(orders, date, done) {
  var pv = tripPreview(orders);
  var prev = el('div', { class: 'tp-prev' }, el('div', { class: 'lbl' }, 'Rute gabungan'), el('div', { class: 'tp-route' }, pv.map(function (s, i) {
    var n = pv.filter(function (x) { return x.kind === 'antar'; }).indexOf(s) + 1;
    return el('div', { class: 'tp-st ' + s.kind }, el('span', null, String(i + 1)), el('div', null, el('b', null, s.label),
      el('small', null, (s.kind === 'jemput' ? 'Jemput' + (s.names.length ? ' · ' + s.names.join(', ') : '') : 'Tiba di lokasi ' + n) + ' · ' + s.codes.join(', '))));
  })));
  var times = orders.map(function (o) { return o.schedTime || o.needTime || ''; }).filter(Boolean).sort();
  tripScheduleDlg('Gabung perjalanan', { schedDate: date, schedTime: times[0] || '08:00', vehicleId: '', okLabel: 'Gabung & jadwalkan', preview: el('div', null, el('div', { class: 'xs muted', style: 'margin-bottom:8px' }, orders.map(function (o) { return o.code; }).join(' · ')), prev) }, function (f) {
    return API.call('trip.create', Object.assign({ orderIds: orders.map(function (o) { return o.id; }) }, f)).then(function (t) {
      DB.trips = (DB.trips || []).concat([t]); changed('orders'); toast('Perjalanan bersama dijadwalkan', 'ok');
      Sync.run(false).catch(function () {}); done(t);
    });
  });
}

var PageTrip = {
  render: function (v, params) {
    var id = params[0], cached = LS.get('trip_' + id, null) || activeTrips().concat(DB.trips || []).find(function (t) { return t.id === id; });
    if (cached) PageTrip.paint(v, Object.assign({ can: {} }, cached, { loading: !cached.can })); else v.innerHTML = loadingHtml();
    return API.call('trip.get', { id: id }).then(function (t) { LS.set('trip_' + id, t); if (Router.cur && Router.cur.el === v) PageTrip.paint(v, t); })
      .catch(function (e) { if (!cached) v.innerHTML = emptyHtml('alert', e.message); else if (e.network) toast('Offline — menampilkan data tersimpan'); });
  },
  paint: function (v, t) {
    var can = t.can || {}, stops = t.stops || [], next = stops.find(function (x) { return !x.doneAt; });
    var act = function (a, payload, msg) {
      toast(msg, 'ok');
      return API.call('trip.act', Object.assign({ id: t.id, act: a }, payload || {})).then(function (r) {
        LS.set('trip_' + t.id, r); Sync.run(false).catch(function () {});
        if (Router.cur && Router.cur.el === v) PageTrip.paint(v, r);
      }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk perjalanan bersama' : e.message, 'err'); });
    };
    var A = [];
    if (can.start) A.push({ icon: 'play', label: 'Mulai perjalanan', fn: function () { act('start', {}, 'Perjalanan dimulai'); } });
    if (can.stop && next) { var ni = stops.indexOf(next) + 1; A.push({ icon: 'pin', label: 'Tiba di titik ' + ni + ' · ' + ((next.loc && next.loc.text ? String(next.loc.text).split(',')[0] : next.label) || ''), fn: function () {
      confirmDlg('Tandai tiba di titik ' + ni + ' · ' + (next.label || '') + '?', 'Tiba', { title: tripStopSub(t, next) }).then(function (ok) { if (ok) act('stop', { stopId: next.id }, 'Titik ' + ni + ' ditandai'); });
    } }); }
    if ((can.start || can.stop) && next && next.loc) A.push({ icon: 'route', label: 'Buka rute di peta', fn: function () { GEO.open(GEO.dirUrl(next.loc)); } });
    if (can.reschedule) A.push({ icon: 'calendar', label: 'Ubah jadwal', fn: function () {
      tripScheduleDlg('Ubah jadwal perjalanan', { assigneeId: t.assigneeId, vehicleId: t.vehicleId, schedDate: t.schedDate, schedTime: t.schedTime }, function (f) { return act('reschedule', f, 'Jadwal diubah'); });
    } });
    var M = [];
    if (can.split) M.push({ label: 'Pisahkan perjalanan', icon: 'swap', danger: true, fn: function () {
      confirmDlg('Pisahkan perjalanan ini? Setiap pesanan kembali berjalan sendiri dengan jadwal dan driver yang sama.', 'Pisahkan').then(function (ok) { if (ok) act('split', {}, 'Perjalanan dipisah').then(function () { Router.go(role() === 'team_us' ? 'today' : 'ops'); }); });
    } });
    var steps = [['Terjadwal', 'Terjadwal'], ['Berjalan', 'Berjalan'], ['Selesai', 'Selesai']], idx = ['Terjadwal', 'Berjalan', 'Selesai'].indexOf(t.status);
    var F = dtFrame(v, {
      back: role() === 'team_us' ? 'today' : 'ops', code: 'Perjalanan bersama',
      badges: stChip(t.status) + ' <span class="st st-Terjadwal">' + t.orderIds.length + ' pesanan</span>',
      title: 'Perjalanan bersama', sub: tripRoute(t),
      steps: steps.map(function (s, i) { return [s[1], i < idx ? 'done' : i === idx ? (t.status === 'Selesai' ? 'ok' : t.status === 'Berjalan' ? 'curg' : 'cur') : 'off']; }),
      actions: A, menu: M, note: t.loading ? el('div', { class: 'xs muted' }, 'Memuat…') : null
    });
    var inf = dtCard('Informasi perjalanan');
    inf.append(dtKv([['Driver', t.assigneeName], ['Kendaraan', t.vehicleName || '-'], ['Berangkat', (t.schedDate ? fmtIso(t.schedDate) : '-') + ' · ' + (t.schedTime || '') + ' WIB'], ['Perkiraan jarak', t.km ? '±' + String(t.km).replace('.', ',') + ' km' : '-'], ['Digabung oleh', t.createdByName || '-'], ['Pesanan', String(t.orderIds.length)]]));
    F.col.append(inf);
    var rc = dtCard('Rute perjalanan', stops.filter(function (x) { return x.doneAt; }).length + '/' + stops.length), rl = el('div', { class: 'dt-route' });
    stops.forEach(function (s, i) {
      var k = s.doneAt ? 'done' : s === next ? 'next' : '';
      rl.append(el('div', { class: 'dt-stop tp-stop ' + k }, el('span', { class: 'dt-sn' }, s.doneAt ? '✓' : String(i + 1)),
        el('div', { class: 'grow' }, el('b', null, (s.loc && s.loc.text ? String(s.loc.text).split(',')[0] : s.label) || '-'), el('small', null, tripStopSub(t, s) + (s.label ? ' · ' + s.label : '')),
          s.doneAt ? el('small', { class: 'tp-done' }, (s.kind === 'jemput' ? 'Dijemput ' : 'Tiba ') + fmtDate(s.doneAt, true)) : null),
        s.loc && (GEO.has(s.loc) || s.loc.text) && !s.doneAt ? el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Navigasi', html: ic('pin', 'sm'), onclick: function () { GEO.open(GEO.dirUrl(s.loc)); } }) : null));
    });
    rc.append(rl); F.col.append(rc);
    var oc = dtCard('Pesanan dalam perjalanan', String((t.orders || []).length)), ol = el('div', { class: 'dt-docs' });
    (t.orders || []).forEach(function (o) {
      ol.append(el('button', { type: 'button', class: 'tp-order', onclick: function () { Router.go('so/' + o.id); } },
        el('div', { class: 'grow' }, el('b', null, o.code + ' · ' + o.serviceName), el('small', null, o.requesterName + (o.companyName ? ' · ' + o.companyName : ''))), el('span', { html: stChip(o.status) })));
    });
    oc.append(ol); F.col.append(oc);
  }
};
