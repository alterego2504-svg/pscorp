/**
 * Trip.gs — Gabung perjalanan (update-47), khusus layanan Driver.
 * Admin Unit Support memilih beberapa pesanan Driver lalu menjadwalkannya sebagai satu perjalanan:
 * satu driver, satu kendaraan, satu jam berangkat. Rute: semua jemput dulu, lalu semua tujuan;
 * alamat yang sama dari beberapa pesanan digabung menjadi satu titik.
 * Setiap pesanan tetap utuh (status, log, biaya, pemesan hanya melihat pesanannya sendiri).
 */
const TRIP = { SCHED: 'Terjadwal', RUN: 'Berjalan', DONE: 'Selesai', SPLIT: 'Dipisah' };

function soTypeOf_(serviceId) {
  const s = findBy_('Services', 'id', serviceId) || {};
  if (s.jenisDefault === 'driver' || s.jenisDefault === 'messenger' || s.jenisDefault === 'kreatif') return s.jenisDefault;
  return /driver|sopir|supir|antar jemput/i.test(s.name || '') ? 'driver' : 'messenger';
}

/** Peta pesanan → perjalanan aktif (Terjadwal/Berjalan) dalam satu permintaan. */
function tripMap_() {
  if (_mem.__tripMap) return _mem.__tripMap;
  const m = {};
  readAll_('Trips').forEach(function (t) {
    if (t.status === TRIP.SPLIT) return;
    parseJson_(t.orderIds, []).forEach(function (id) { m[id] = t; });
  });
  return (_mem.__tripMap = m);
}
function orderTrip_(o) { const t = tripMap_()[o.id]; return t && (t.status === TRIP.SCHED || t.status === TRIP.RUN) ? t : null; }
function orderTripAny_(o) { return tripMap_()[o.id] || null; }
function bustTrips_() { delete _mem.__tripMap; bust_('Trips'); }

/** Titik pesanan (pesanan lama tanpa daftar titik → dibuat dari alamat jemput & tujuan). */
function orderStops_(o) {
  let st = parseJson_(o.stops, []);
  if (!st.length) {
    const f = locClean_(o.fromLoc) || (o.fromAddr ? { text: o.fromAddr } : null), t = locClean_(o.toLoc) || (o.toAddr ? { text: o.toAddr } : null);
    st = [f ? { id: 't1', kind: 'jemput', loc: f, name: '', phone: '', note: '', doneAt: '', doneBy: '', photoId: '' } : null,
      t ? { id: 't2', kind: 'antar', loc: t, name: '', phone: '', note: '', doneAt: '', doneBy: '', photoId: '' } : null].filter(Boolean);
  }
  return st;
}
function locKey_(l) {
  if (!l) return '';
  if (locHasPt_(l)) return Number(l.lat).toFixed(4) + ',' + Number(l.lng).toFixed(4);
  return String(l.text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
/** Gabungkan titik semua pesanan: jemput dulu, lalu tujuan; lokasi sama → satu titik. */
function tripStops_(orders) {
  const out = [];
  ['jemput', 'antar'].forEach(function (kind) {
    const byKey = {};
    orders.forEach(function (o) {
      orderStops_(o).filter(function (s) { return s.kind === kind; }).forEach(function (s) {
        const k = locKey_(s.loc) || (o.id + s.id);
        let ts = byKey[k];
        if (!ts) { ts = byKey[k] = { id: 'p' + (out.length + 1), kind: kind, loc: s.loc, label: areaLabel_(s.loc), refs: [], names: [], doneAt: '', doneBy: '' }; out.push(ts); }
        ts.refs.push({ orderId: o.id, stopId: s.id });
        if (kind === 'jemput' && s.name) String(s.name).split(',').forEach(function (n) { n = n.trim(); if (n && ts.names.indexOf(n) < 0) ts.names.push(n); });
      });
    });
  });
  return out;
}
function tripEst_(supportId, stops) {
  try {
    const m = stopsEstimate_(supportId, stops.map(function (s) { return { kind: s.kind, loc: s.loc }; }));
    return m && m.legs.length ? m.legs : null;
  } catch (e) { console.warn('estimasi perjalanan: ' + e.message); return null; }
}

function canSeeTrip_(u, t) {
  if (u.role === 'superadmin') return true;
  if (u.role === 'admin_us') return t.supportId === u.companyId;
  if (u.role === 'team_us') return t.assigneeId === u.id;
  return false;
}
function tripOut_(t) {
  const ids = parseJson_(t.orderIds, []);
  const orders = ids.map(function (id) { return findBy_('SupportOrders', 'id', id); }).filter(Boolean);
  const v = t.vehicleId ? findBy_('Vehicles', 'id', t.vehicleId) : null;
  const legs = parseJson_(t.estLegs, null);
  const stops = parseJson_(t.stops, []);
  return {
    id: t.id, supportId: t.supportId, orderIds: ids, status: t.status, assigneeId: t.assigneeId, assigneeName: t.assigneeName,
    vehicleId: t.vehicleId, vehicleName: v ? v.name + ' · ' + v.plate : '', schedDate: t.schedDate, schedTime: t.schedTime,
    stops: stops, estLegs: legs, km: legs ? Math.round(legs.reduce(function (a, l) { return a + (Number(l.km) || 0); }, 0) * 10) / 10 : null,
    fromArea: stops.length ? stops[0].label : '', toArea: stops.length ? stops[stops.length - 1].label : '',
    orders: orders.map(function (o) { return { id: o.id, code: o.code, serviceName: o.serviceName, requesterName: o.requesterName, companyName: (company_(o.requesterCompanyId) || {}).name || '', status: o.status }; }),
    createdByName: t.createdByName, createdAt: Number(t.createdAt) || 0, updatedAt: Number(t.updatedAt) || 0
  };
}
function tripsFor_(u) {
  if (['superadmin', 'admin_us', 'team_us'].indexOf(u.role) < 0) return [];
  const old = Date.now() - 14 * 864e5;
  return readAll_('Trips').filter(function (t) {
    return canSeeTrip_(u, t) && t.status !== TRIP.SPLIT && (t.status !== TRIP.DONE || Number(t.updatedAt) >= old);
  }).map(tripOut_);
}
/** Ringkas untuk pemesan: hanya keterangan bahwa pesanannya digabung (tanpa data pesanan lain). */
function tripBrief_(o) {
  const t = orderTripAny_(o);
  if (!t) return null;
  const stops = parseJson_(t.stops, []);
  const mine = [];
  stops.forEach(function (s, i) { if ((s.refs || []).some(function (r) { return r.orderId === o.id; })) mine.push(i + 1); });
  return { id: t.id, n: parseJson_(t.orderIds, []).length, total: stops.length, mine: mine, assigneeName: t.assigneeName, schedDate: t.schedDate, schedTime: t.schedTime, status: t.status };
}

function saveTrip_(t) { t.updatedAt = Date.now(); update_('Trips', t); bustTrips_(); }

function hTripCreate_(p, ctx) {
  const u = ctx.user;
  if (u.role !== 'admin_us') throw err_('Hanya Admin Unit Support yang bisa menggabungkan perjalanan', 'FORBIDDEN');
  const ids = listArg_(p.orderIds);
  if (ids.length < 2) throw err_('Pilih minimal 2 pesanan', 'VALIDATION');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.schedDate || '') || !/^\d{2}:\d{2}$/.test(p.schedTime || '')) throw err_('Isi tanggal dan jam berangkat', 'VALIDATION');
  const t = staffOf_(u.companyId).find(function (x) { return x.id === p.assigneeId; });
  if (!t) throw err_('Pilih driver', 'VALIDATION');
  if (p.vehicleId) { const v = findBy_('Vehicles', 'id', p.vehicleId); if (!v || v.companyId !== u.companyId) throw err_('Kendaraan tidak valid', 'VALIDATION'); }
  return withLock_(function () {
    const orders = ids.map(function (id) { return findBy_('SupportOrders', 'id', id); });
    orders.forEach(function (o, i) {
      if (!o || o.supportId !== u.companyId) throw err_('Pesanan ' + ids[i] + ' tidak ditemukan');
      if (soTypeOf_(o.serviceId) !== 'driver') throw err_(o.code + ' bukan layanan Driver', 'VALIDATION');
      if (o.status !== SO.WAIT && o.status !== SO.SCHED) throw err_(o.code + ' sudah ' + o.status.toLowerCase(), 'VALIDATION');
      if (orderTrip_(o)) throw err_(o.code + ' sudah ada di perjalanan bersama lain', 'VALIDATION');
    });
    const now = Date.now();
    orders.forEach(function (o) { if (!parseJson_(o.stops, []).length) o.stops = JSON.stringify(orderStops_(o)); });
    const stops = tripStops_(orders);
    const trip = { id: uid_('tr'), supportId: u.companyId, orderIds: JSON.stringify(ids), assigneeId: t.id, assigneeName: t.name, vehicleId: str_(p.vehicleId, 40),
      schedDate: p.schedDate, schedTime: p.schedTime, stops: JSON.stringify(stops), status: TRIP.SCHED, estLegs: '', createdBy: u.id, createdByName: u.name, createdAt: now, updatedAt: now };
    const legs = tripEst_(u.companyId, stops);
    if (legs) trip.estLegs = JSON.stringify(legs);
    unitSs_(u.companyId);   // penyimpanan bermasalah → batal sebelum tercatat
    insert_('Trips', trip);
    bustTrips_();
    orders.forEach(function (o) {
      Object.assign(o, { assigneeId: t.id, assigneeName: t.name, vehicleId: trip.vehicleId, schedDate: p.schedDate, schedTime: p.schedTime, status: SO.SCHED, updatedAt: now });
      update_('SupportOrders', o);
      try { uPatch_(o.supportId, 'Pesanan', o.id, { assigneeId: t.id, assigneeName: t.name, vehicleId: trip.vehicleId, schedDate: p.schedDate, schedTime: p.schedTime, status: SO.SCHED, updatedAt: now }); } catch (e) { console.warn(e.message); }
      addSoLog_(o, u, 'Digabung dalam perjalanan bersama · ' + t.name, p.schedDate + ' ' + p.schedTime);
      notifyUsers_([o.requesterId], 'Pesanan dijadwalkan', o.serviceName + ' · ' + p.schedDate + ' ' + p.schedTime + ' oleh ' + t.name + ' (perjalanan bersama)', 'so/' + o.id);
    });
    notifyUsers_([t.id], 'Tugas baru: Perjalanan bersama', ids.length + ' pesanan · ' + p.schedDate + ' ' + p.schedTime, 'trip/' + trip.id);
    return tripOut_(trip);
  });
}

function hTripGet_(p, ctx) {
  const t = findBy_('Trips', 'id', p.id);
  if (!t || !canSeeTrip_(ctx.user, t)) throw err_('Perjalanan tidak ditemukan');
  const out = tripOut_(t);
  out.can = tripCan_(ctx.user, t);
  return out;
}
function tripCan_(u, t) {
  const adm = u.role === 'admin_us' && t.supportId === u.companyId, mine = u.role === 'team_us' && t.assigneeId === u.id;
  return { reschedule: adm && t.status === TRIP.SCHED, split: adm && t.status === TRIP.SCHED, start: mine && t.status === TRIP.SCHED, stop: mine && t.status === TRIP.RUN };
}

function hTripAct_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    const t = findBy_('Trips', 'id', p.id);
    if (!t || !canSeeTrip_(u, t)) throw err_('Perjalanan tidak ditemukan');
    const can = tripCan_(u, t), now = Date.now();
    const orders = parseJson_(t.orderIds, []).map(function (id) { return findBy_('SupportOrders', 'id', id); }).filter(Boolean);
    const saveOrder = function (o, patch) {
      Object.assign(o, patch, { updatedAt: now });
      update_('SupportOrders', o);
      try { uPatch_(o.supportId, 'Pesanan', o.id, Object.assign({}, patch, { updatedAt: now })); } catch (e) { console.warn(e.message); }
    };
    switch (p.act) {
      case 'reschedule': {
        if (!can.reschedule) throw err_('Tidak bisa diubah', 'FORBIDDEN');
        const st = staffOf_(t.supportId).find(function (x) { return x.id === p.assigneeId; });
        if (!st) throw err_('Pilih driver', 'VALIDATION');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(p.schedDate || '') || !/^\d{2}:\d{2}$/.test(p.schedTime || '')) throw err_('Isi tanggal dan jam berangkat', 'VALIDATION');
        const prev = t.assigneeId;
        Object.assign(t, { assigneeId: st.id, assigneeName: st.name, vehicleId: str_(p.vehicleId, 40), schedDate: p.schedDate, schedTime: p.schedTime });
        saveTrip_(t);
        orders.forEach(function (o) {
          saveOrder(o, { assigneeId: st.id, assigneeName: st.name, vehicleId: t.vehicleId, schedDate: p.schedDate, schedTime: p.schedTime });
          addSoLog_(o, u, 'Jadwal perjalanan bersama diubah · ' + st.name, p.schedDate + ' ' + p.schedTime);
          notifyUsers_([o.requesterId], 'Jadwal pesanan diubah', o.serviceName + ' · ' + p.schedDate + ' ' + p.schedTime + ' oleh ' + st.name, 'so/' + o.id);
        });
        notifyUsers_([st.id], 'Tugas baru: Perjalanan bersama', orders.length + ' pesanan · ' + p.schedDate + ' ' + p.schedTime, 'trip/' + t.id);
        if (prev && prev !== st.id) notifyUsers_([prev], 'Perjalanan bersama dialihkan', 'Kini ditangani ' + st.name, 'today');
        break;
      }
      case 'split': {
        if (!can.split) throw err_('Perjalanan yang sudah berangkat tidak bisa dipisah', 'FORBIDDEN');
        t.status = TRIP.SPLIT; saveTrip_(t);
        orders.forEach(function (o) { saveOrder(o, {}); addSoLog_(o, u, 'Dipisahkan dari perjalanan bersama', 'Jadwal tetap ' + o.schedDate + ' ' + o.schedTime + ' · ' + o.assigneeName); });
        notifyUsers_([t.assigneeId], 'Perjalanan bersama dipisah', orders.length + ' pesanan kini dijalankan masing-masing', 'today');
        break;
      }
      case 'start': {
        if (!can.start) throw err_('Hanya driver yang ditugaskan', 'FORBIDDEN');
        t.status = TRIP.RUN; saveTrip_(t);
        orders.forEach(function (o) {
          if (o.status !== SO.SCHED) return;
          saveOrder(o, { status: SO.RUN, stage: 'Mulai' });
          addSoLog_(o, u, 'Tugas dimulai (perjalanan bersama)', '');
          notifyUsers_([o.requesterId], 'Driver berangkat', o.serviceName + ' · ' + o.code, 'so/' + o.id);
        });
        break;
      }
      case 'stop': {
        if (!can.stop) throw err_('Hanya driver yang ditugaskan, saat perjalanan berjalan', 'FORBIDDEN');
        const stops = parseJson_(t.stops, []);
        const ts = stops.find(function (x) { return x.id === p.stopId; });
        if (!ts) throw err_('Titik tidak ditemukan');
        if (ts.doneAt) throw err_('Titik ini sudah ditandai');
        ts.doneAt = now; ts.doneBy = u.name;
        const no = stops.indexOf(ts) + 1;
        (ts.refs || []).forEach(function (r) {
          const o = orders.find(function (x) { return x.id === r.orderId; });
          if (!o || o.status !== SO.RUN) return;
          const os = parseJson_(o.stops, []), s = os.find(function (x) { return x.id === r.stopId; });
          if (!s || s.doneAt) return;
          s.doneAt = now; s.doneBy = u.name;
          const left = os.filter(function (x) { return !x.doneAt; }).length;
          saveOrder(o, { stops: JSON.stringify(os), stage: left ? 'Titik ' + (os.indexOf(s) + 1) + ' selesai' : SO_STAGES[SO_STAGES.length - 1], status: left ? SO.RUN : SO.DONE });
          addSoLog_(o, u, (ts.kind === 'jemput' ? 'Dijemput: ' : 'Tiba di lokasi: ') + (ts.label || (s.loc && s.loc.text) || ''), str_(p.note, 300));
          notifyUsers_([o.requesterId].concat(left ? [] : supportAdmins_(o.supportId)), left ? 'Progres perjalanan' : 'Pesanan selesai', o.serviceName + ' · ' + o.code + (left ? ' · sisa ' + left + ' titik' : ''), 'so/' + o.id);
        });
        t.stops = JSON.stringify(stops);
        if (!stops.some(function (x) { return !x.doneAt; })) {
          t.status = TRIP.DONE;
          orders.forEach(function (o) { if (o.status === SO.RUN) { saveOrder(o, { status: SO.DONE, stage: SO_STAGES[SO_STAGES.length - 1] }); addSoLog_(o, u, 'Perjalanan bersama selesai', ''); } });
        }
        saveTrip_(t);
        p._no = no;
        break;
      }
      default: throw err_('Aksi tidak dikenal');
    }
    const out = tripOut_(findBy_('Trips', 'id', t.id) || t);
    out.can = tripCan_(u, t);
    return out;
  });
}

/** update-92: satu pesanan gagal di tengah perjalanan → titik yang hanya miliknya dilewati; bila tidak ada titik tersisa, perjalanan selesai. */
function tripFailOrder_(o, u) {
  const t = orderTrip_(o);
  if (!t || t.status !== TRIP.RUN) return;
  const run = {}, now = Date.now(), stops = parseJson_(t.stops, []);
  parseJson_(t.orderIds, []).forEach(function (id) { const x = id === o.id ? o : findBy_('SupportOrders', 'id', id); if (x && x.status === SO.RUN) run[id] = 1; });
  stops.forEach(function (s) { if (!s.doneAt && (s.refs || []).length && !s.refs.some(function (r) { return run[r.orderId]; })) { s.doneAt = now; s.doneBy = u.name; s.skip = 1; } });
  t.stops = JSON.stringify(stops);
  if (!stops.some(function (s) { return !s.doneAt; })) t.status = TRIP.DONE;
  saveTrip_(t);
}

/** Pesanan dibatalkan saat masih Terjadwal → keluar dari perjalanan; sisa < 2 pesanan → perjalanan dibubarkan. */
function tripDropOrder_(o) {
  const t = orderTrip_(o);
  if (!t || t.status !== TRIP.SCHED) return;
  const ids = parseJson_(t.orderIds, []).filter(function (id) { return id !== o.id; });
  if (ids.length < 2) { t.status = TRIP.SPLIT; saveTrip_(t); return; }
  const orders = ids.map(function (id) { return findBy_('SupportOrders', 'id', id); }).filter(Boolean);
  t.orderIds = JSON.stringify(ids);
  const stops = tripStops_(orders);
  t.stops = JSON.stringify(stops);
  const legs = tripEst_(t.supportId, stops); t.estLegs = legs ? JSON.stringify(legs) : '';
  saveTrip_(t);
}
