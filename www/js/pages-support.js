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

/* ================= Operasional (Admin Unit Support) ================= */
var PageOps = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: 'aktif', q: '', date: '' };
    var tabs = [['aktif', 'Aktif'], ['riwayat', 'Riwayat'], ['belum', 'Belum dijadwalkan'], ['late', 'Terlambat']];
    var q = st.q.toLowerCase();
    var list = orderList().filter(function (o) {
      var ok = st.tab === 'aktif' ? ['Menunggu', 'Terjadwal', 'Berjalan'].indexOf(o.status) >= 0 : st.tab === 'riwayat' ? ['Selesai', 'Dibatalkan'].indexOf(o.status) >= 0 :
        st.tab === 'belum' ? o.status === 'Menunggu' : soLate(o);
      return ok && (!st.date || o.schedDate === st.date) && (!q || [o.serviceName, o.clientName, o.assigneeName, o.fromArea, o.toArea, o.code, o.requesterName].join(' ').toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return (a.schedDate + a.schedTime).localeCompare(b.schedDate + b.schedTime) * (st.tab === 'riwayat' ? -1 : 1); });
    v.innerHTML = '<div class="row mb"><div class="search">' + ic('search') + '<input id="q" type="search" placeholder="Cari pesanan atau petugas" value="' + esc(st.q) + '"></div></div>' +
      '<div class="chips">' + tabs.map(function (t) { return '<button class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="between mb"><h2 style="margin:0">Pesanan</h2><label class="btn soft sm" style="position:relative">' + ic('calendar', 'sm') + (st.date ? fmtIso(st.date) : 'Semua tanggal') +
      '<input id="dt" type="date" value="' + esc(st.date) + '" style="position:absolute;inset:0;opacity:0"></label></div>' +
      (list.length ? list.map(function (o) { return taskCard(o); }).join('') : emptyHtml('truck', 'Tidak ada pesanan'));
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageOps.render(v); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    $('#dt', v).onchange = function (e) { st.date = e.target.value; PageOps.render(v); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-tab],[data-go]'); if (!t) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; PageOps.render(v); } else if (t.dataset.go.indexOf('tmp_') < 0) Router.go(t.dataset.go);
    };
  }
};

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
    var st = v._st = v._st || { tab: 'today' };
    var today = isoDate(), tmr = isoDate(new Date(Date.now() + 864e5));
    var mine = orderList().filter(function (o) { return o.assigneeId === (DB.me || {}).id; });
    var open = mine.filter(function (o) { return o.status === 'Terjadwal' || o.status === 'Berjalan'; }).sort(function (a, b) { return (a.schedDate + a.schedTime).localeCompare(b.schedDate + b.schedTime); });
    var todays = open.filter(function (o) { return o.schedDate <= today; });
    var list = st.tab === 'today' ? todays : st.tab === 'tmr' ? open.filter(function (o) { return o.schedDate === tmr; }) :
      st.tab === 'next' ? open.filter(function (o) { return o.schedDate > tmr; }) : mine.filter(function (o) { return o.status === 'Selesai' || o.status === 'Dibatalkan'; });
    var run = todays.filter(function (o) { return o.status === 'Berjalan'; }).length;
    var d = new Date();
    var next = open.filter(function (o) { return o.schedDate > today; }).slice(0, 4);
    v.innerHTML = '<div class="hero"><div style="opacity:.85">' + HARI[d.getDay()] + ', ' + d.getDate() + ' ' + ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][d.getMonth()] + ' ' + d.getFullYear() + '</div>' +
      '<h2>' + todays.length + ' tugas hari ini</h2><div>' + run + ' berjalan · ' + (todays.length - run) + ' terjadwal</div>' + ic('box') + '</div>' +
      '<div class="chips mt">' + [['today', 'Hari ini'], ['tmr', 'Besok'], ['next', 'Mendatang'], ['hist', 'Riwayat']].map(function (t) { return '<button class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<h2 style="margin:6px 0 14px">Urutan tugas</h2>' +
      (list.length ? list.map(function (o) {
        var acts = '';
        if (o.status === 'Terjadwal' || o.status === 'Berjalan') acts = '<button class="btn soft grow" data-tr="' + o.id + '" type="button">' + ic('swap', 'sm') + ' Alihkan</button>' +
          (o.status === 'Terjadwal' ? '<button class="btn primary grow" data-start="' + o.id + '" type="button">' + ic('play', 'sm') + ' Mulai tugas</button>' : '<button class="btn primary grow" data-prog="' + o.id + '" type="button">' + ic('send', 'sm') + ' Catat progres</button>');
        return taskCard(o, { who: 'requester', actions: acts });
      }).join('') : emptyHtml('check', 'Tidak ada tugas')) +
      (st.tab === 'today' && next.length ? '<div class="card mt"><div class="between"><h3 style="margin:0">Tugas berikutnya</h3></div><div class="list">' + next.map(function (o) {
        return '<div class="li" data-go="so/' + o.id + '"><div class="ic">' + ic(soIcon(o)) + '</div><div class="grow"><div class="t">' + esc(o.clientName || o.serviceName) + '</div><div class="s">' + esc(o.fromArea) + ' → ' + esc(o.toArea) + ' · ' + fmtIso(o.schedDate) + '</div></div><b>' + esc(o.schedTime) + ' WIB</b></div>';
      }).join('') + '</div></div>' : '');
    var quick = function (id, a, payload, predict, msg) {
      var o = DB.orders[id]; Object.assign(o, predict, { pending: true }); changed('orders'); toast(msg, 'ok');
      Outbox.push('so.act', Object.assign({ id: id, act: a }, payload), msg).then(function (res) { DB.orders[id] = Object.assign(o, res, { pending: false }); changed('orders'); }).catch(function (e) { toast(e.message, 'err'); });
    };
    v.onclick = function (e) {
      var t = e.target.closest('[data-tab],[data-start],[data-prog],[data-tr],[data-go]'); if (!t) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; PageToday.render(v); return; }
      if (t.dataset.start) { e.stopPropagation(); return quick(t.dataset.start, 'start', {}, { status: 'Berjalan', stage: 'Mulai' }, 'Tugas dimulai'); }
      if (t.dataset.prog) { e.stopPropagation(); var o = DB.orders[t.dataset.prog]; if ((o.stops || []).length) return Router.go('so/' + o.id); return progressDlg(Object.assign({}, o), function (a, p, pr, m) { quick(o.id, a, p, pr, m); }); }
      if (t.dataset.tr) { e.stopPropagation(); var o2 = DB.orders[t.dataset.tr]; return transferDlg(o2, function (a, p, pr, m) { quick(o2.id, a, p, pr, m); }); }
      if (t.dataset.go) Router.go(t.dataset.go);
    };
  }
};
var PageTeamHistory = { keep: true, render: function (v) { v._st = { tab: 'hist' }; PageToday.render(v); } };
