/**
 * Support.gs — layanan Unit Support (antar dokumen, driver & kendaraan). Tanpa persetujuan.
 * Status: Menunggu → Terjadwal → Berjalan → Selesai (atau Dibatalkan).
 * update-68 (khusus Messenger): Menunggu → Diterima (admin menerima + menjadwalkan; masuk ke daftar Tersedia tim Messenger)
 *   → Terjadwal (messenger mengambil sendiri) → Berjalan → Selesai. Admin baru boleh menugaskan langsung
 *   setelah 1 jam belum diambil; Tim Backup hanya lewat penugasan admin. Driver tetap ditugaskan admin.
 */
const SO = { WAIT: 'Menunggu', ACC: 'Diterima', SCHED: 'Terjadwal', RUN: 'Berjalan', DONE: 'Selesai', CANCEL: 'Dibatalkan', FAIL: 'Gagal' };
/** update-92: pesanan yang sudah berangkat tetapi tidak berhasil. Messenger: Gagal Dikirimkan, Driver: Gagal Terlaksana. */
function soFailLabel_(o) { return soIsMsgr_(o) ? 'Gagal Dikirimkan' : 'Gagal Terlaksana'; }
const SO_POOL_WAIT = 3600000;   // 1 jam: setelah ini admin boleh menugaskan pesanan Messenger yang belum diambil
function soIsMsgr_(o) { return !soIsKr_(o) && soTypeOf_(o.serviceId) !== 'driver'; }
function isMsgrStaff_(u) { return !!u && u.role === 'team_us' && (u.subRole || 'Messenger') === 'Messenger'; }
/** Pesanan Messenger yang sudah diterima admin dan belum diambil siapa pun. */
function soInPool_(o) { return o.status === SO.ACC && !o.assigneeId; }
function msgrStaffIds_(supportId) { return usersWhere_(function (u) { return isMsgrStaff_(u) && u.companyId === supportId && u.status === 'active'; }); }
const SO_STAGES = ['Dijemput / berangkat', 'Dalam perjalanan', 'Selesai diantar'];
const SO_REQUESTERS = ['marketing', 'admin_uu', 'admin_uk', 'marketing_uk'];

function canSeeOrder_(u, o) {
  return canSeeOrder0_(u, o) || (!!o.reqId && dkOrderSeen_(u, o));   // update-59: pihak pengaju melihat pengiriman dokumennya
}
function canSeeOrder0_(u, o) {
  switch (u.role) {
    case 'superadmin': return true;
    case 'admin_us': return o.supportId === u.companyId;
    case 'team_us': return o.assigneeId === u.id || (soInPool_(o) && o.supportId === u.companyId && isMsgrStaff_(u));
    case 'kreatif_us': return o.supportId === u.companyId && soIsKr_(o) && (o.assigneeId === u.id || krPool_(o));
    case 'marketing': case 'marketing_uk': return o.requesterId === u.id;
    case 'dir_uu': { const c = company_(o.requesterCompanyId); return o.requesterCompanyId === u.companyId || (c && c.parentId === u.companyId); }
    case 'admin_uu': case 'admin_uk': case 'dir_uk': return o.requesterCompanyId === u.companyId;
    default: return false;
  }
}

function orderOut_(o) {
  const v = o.vehicleId ? findBy_('Vehicles', 'id', o.vehicleId) : null;
  return {
    id: o.id, code: o.code, reqId: o.reqId || '', serviceId: o.serviceId, serviceName: o.serviceName, supportId: o.supportId, requesterId: o.requesterId,
    requesterName: o.requesterName, requesterCompanyId: o.requesterCompanyId, clientName: o.clientName, fromArea: o.fromArea,
    toArea: o.toArea, needDate: o.needDate, needTime: o.needTime, status: o.status, assigneeId: o.assigneeId,
    assigneeName: o.assigneeName, vehicleId: o.vehicleId, vehicleName: v ? v.name + ' · ' + v.plate : '', schedDate: o.schedDate, schedTime: o.schedTime,
    stage: o.stage, createdAt: o.createdAt, updatedAt: o.updatedAt, acceptedAt: Number(o.acceptedAt) || 0, jenis: soIsKr_(o) ? 'kreatif' : soIsMsgr_(o) ? 'messenger' : 'driver', kr: krOut_(o),
    fromLoc: locClean_(o.fromLoc), toLoc: locClean_(o.toLoc), officeLoc: locClean_((company_(o.supportId) || {}).location),
    est: estOut_(o), stops: parseJson_(o.stops, []), estLegs: parseJson_(o.estLegs, null), optEst: soIsKr_(o) ? null : parseJson_(o.optEst, null), trip: tripBrief_(o)
  };
}
/** Estimasi tersimpan: ruas A (kantor → jemput), ruas B (jemput → tujuan), total. */
function estOut_(o) {
  const n = function (x) { return x === '' || x === null || x === undefined ? null : Number(x); };
  const a = n(o.distA), b = n(o.distB);
  if (a === null && b === null) return null;
  return { distA: a, durA: n(o.durA), distB: b, durB: n(o.durB),
    km: Math.round(((a || 0) + (b || 0)) * 10) / 10, min: (n(o.durA) || 0) + (n(o.durB) || 0) };
}

function getVisibleOrder_(u, id) {
  const o = findBy_('SupportOrders', 'id', id);
  if (!o || !canSeeOrder_(u, o)) throw err_('Pesanan tidak ditemukan');
  return o;
}

function supportAdmins_(supportId) { return usersWhere_(function (u) { return u.role === 'admin_us' && u.companyId === supportId; }); }

function addSoLog_(o, u, action, note, photoId) {
  uInsert_(o.supportId, 'LogProgres', { id: uid_('l'), orderId: o.id, at: Date.now(), by: u.id, byName: u.name, action: action, stage: o.stage, note: str_(note, 500), photoId: photoId || '' });
}

/** payload: {opId, serviceId, clientName, fromArea, fromAddr, toArea, toAddr, item, needDate, needTime, answers} */
function hSupportCreate_(p, ctx) {
  const u = ctx.user;
  if (SO_REQUESTERS.indexOf(u.role) < 0) throw err_('Peran Anda tidak dapat memesan layanan support', 'FORBIDDEN');
  return once_(p.opId, function () {
    const s = findBy_('Services', 'id', p.serviceId);
    const owner = s ? company_(s.ownerId) : null;
    if (!s || !isTrue_(s.active) || !owner || owner.type !== 'support') throw err_('Layanan support tidak tersedia');
    if (s.jenisDefault === 'kreatif') return krCreate_(p, u, s, owner);   // update-86
    // update-59: kirim dokumen dari Dokumen Keluar → alamat jemput/tujuan & barang ditetapkan dari permintaan pengaju
    const dk = p.dk && p.dk.reqId ? dkOrderPrep_(u, p.dk, s) : null;
    if (dk) { p.stops = dk.stops; p.item = dk.item; p.clientName = dk.r.clientName; }
    const req = { needDate: 'Tanggal', needTime: 'Jam' };
    const errors = {};
    Object.keys(req).forEach(function (k) { if (!str_(p[k])) errors[k] = 'Wajib diisi'; });
    // update-45: cukup alamat jemput & tujuan (wajib); label area dibuat otomatis
    if (!Array.isArray(p.stops) || !p.stops.length) {
      if (!locClean_(p.fromLoc) && !str_(p.fromAddr)) errors.fromLoc = 'Alamat jemput wajib diisi';
      if (!locClean_(p.toLoc) && !str_(p.toAddr)) errors.toLoc = 'Alamat tujuan wajib diisi';
    }
    if (p.needDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.needDate)) errors.needDate = 'Format tanggal salah';
    const fields = svcFields_(s);
    const v = lgValidate_(fields, p.answers || {});
    Object.assign(errors, v.errors);
    if (Object.keys(errors).length) { const e = err_('Periksa kembali isian', 'VALIDATION'); e.data = { errors: errors }; throw e; }
    const now = Date.now();
    let dkNote = null;
    // lokasi jemput & tujuan + estimasi (terkunci saat order dikirim; peta gagal → order tetap dibuat)
    // multi-titik (2–5 titik berurutan sesuai isian pemesan) atau order biasa (1 jemput + 1 tujuan)
    const stops = stopsClean_(p.stops);
    if (Array.isArray(p.stops) && p.stops.length && stops.length < 2) { const e = err_('Isi minimal 2 titik alamat', 'VALIDATION'); e.data = { errors: { stops: 'Minimal 2 titik' } }; throw e; }
    if (stops.length && (!stops.some(function (x) { return x.kind === 'jemput'; }) || !stops.some(function (x) { return x.kind === 'antar'; }))) {
      const e = err_('Isi minimal 1 alamat jemput dan 1 alamat tujuan', 'VALIDATION'); e.data = { errors: { stops: 'Jemput & tujuan wajib' } }; throw e;
    }
    const fromLoc = stops.length ? stops[0].loc : locClean_(p.fromLoc) || (str_(p.fromAddr) ? { text: str_(p.fromAddr, 300) } : null);
    const toLoc = stops.length ? stops[stops.length - 1].loc : locClean_(p.toLoc) || (str_(p.toAddr) ? { text: str_(p.toAddr, 300) } : null);
    const fromArea = str_(p.fromArea, 80) || areaLabel_(fromLoc), toArea = str_(p.toArea, 80) || areaLabel_(toLoc);
    let est = { distA: '', durA: '', distB: '', durB: '' }, legs = null;
    try {
      if (stops.length) {
        const m = stopsEstimate_(owner.id, stops);
        if (m && m.legs.length) {
          legs = m.legs;
          const first = m.fromOffice ? m.legs[0] : null, rest = m.fromOffice ? m.legs.slice(1) : m.legs;
          if (first) { est.distA = first.km; est.durA = first.min; }
          est.distB = Math.round(rest.reduce(function (a, l) { return a + l.km; }, 0) * 10) / 10; est.durB = rest.reduce(function (a, l) { return a + l.min; }, 0);
        }
      } else est = supportEstimate_(owner.id, fromLoc, toLoc);
    } catch (e) { console.warn('estimasi: ' + e.message); }
    const o = {
      id: uid_('o'), code: nextCode_(owner.code || 'SO'), serviceId: s.id, serviceName: s.name, supportId: owner.id, requesterId: u.id, requesterName: u.name,
      requesterCompanyId: u.companyId, clientName: str_(p.clientName, 150), fromArea: fromArea, fromAddr: fromLoc ? fromLoc.text : '',
      toArea: toArea, toAddr: toLoc ? toLoc.text : '', item: str_(p.item, 200), needDate: p.needDate, needTime: str_(p.needTime, 5),
      answers: JSON.stringify(answersOut_(fields, v)), status: SO.WAIT, assigneeId: '', assigneeName: '', vehicleId: '', schedDate: p.needDate,
      schedTime: str_(p.needTime, 5), stage: '', createdAt: now, updatedAt: now,
      fromLoc: fromLoc ? JSON.stringify(fromLoc) : '', toLoc: toLoc ? JSON.stringify(toLoc) : '', distA: est.distA, durA: est.durA, distB: est.distB, durB: est.durB,
      stops: stops.length ? JSON.stringify(stops) : '', estLegs: legs ? JSON.stringify(legs) : '', optEst: '', reqId: dk ? dk.r.id : ''
    };
    withLock_(function () {
      unitSs_(owner.id);   // penyimpanan bermasalah → batal sebelum tercatat
      insert_('SupportOrders', o);
      uInsert_(owner.id, 'Pesanan', o);
      addSoLog_(o, u, 'Pesanan dibuat', '');
      if (dk) dkNote = dkAddShip_(dk, u, 'support', o);
    });
    if (dkNote) sendNotices_([dkNote]);
    notifyUsers_(supportAdmins_(owner.id), 'Pesanan baru: ' + s.name, soRoute_(o) + ' · ' + o.needDate + ' ' + o.needTime, 'so/' + o.id);
    return orderOut_(o);
  });
}

/** Daftar nama akun untuk PIC/penumpang Driver: unit pemesan, induk, dan anak perusahaannya (update-46). */
function hSupportPeople_(p, ctx) {
  const u = ctx.user;
  if (SO_REQUESTERS.indexOf(u.role) < 0) throw err_('Akses ditolak', 'FORBIDDEN');
  const me = company_(u.companyId) || {};
  const ids = {};
  readAll_('Companies').forEach(function (c) { if (c.id === me.id || (me.parentId && c.id === me.parentId) || c.parentId === me.id) ids[c.id] = c.name; });
  return readAll_('Users').filter(function (a) { return a.status === 'active' && ids[a.companyId]; })
    .map(function (a) { return { id: a.id, name: a.name, role: (ROLE_INFO[a.role] || {}).label || a.role, companyName: ids[a.companyId] }; })
    .sort(function (a, b) { return String(a.companyName).localeCompare(b.companyName) || String(a.name).localeCompare(b.name); });
}

function hSupportGet_(p, ctx) {
  const o = getVisibleOrder_(ctx.user, p.id);
  const u = ctx.user;
  if (soIsKr_(o)) return krGet_(u, o);   // update-86
  const adm = u.role === 'admin_us' && o.supportId === u.companyId;
  const mine = u.role === 'team_us' && o.assigneeId === u.id;
  const det = uRead_(o.supportId, 'Pesanan').find(function (x) { return x.id === o.id; }) || {};
  const tr = !orderTrip_(o);   // pesanan dalam perjalanan bersama diatur lewat perjalanannya
  const msgr = soIsMsgr_(o), poolOk = soInPool_(o) && Date.now() - Number(o.acceptedAt || 0) >= SO_POOL_WAIT;
  return Object.assign(orderOut_(o), {
    fromAddr: det.fromAddr || '', toAddr: det.toAddr || '', item: det.item || '',
    answers: parseJson_(det.answers, []),
    logs: uRead_(o.supportId, 'LogProgres').filter(function (l) { return l.orderId === o.id; }).sort(function (a, b) { return (b.at - a.at) || (b._row - a._row); })
      .map(function (l) { return { at: l.at, byName: l.byName, action: l.action, stage: l.stage, note: l.note, photoId: l.photoId }; }),
    stages: SO_STAGES,
    chatN: chatCount_('so', o.id),
    dkReq: o.reqId ? dkReqInfo_(u, o.reqId) : null,
    can: {
      assign: tr && adm && (msgr ? (poolOk || o.status === SO.SCHED) : (o.status === SO.WAIT || o.status === SO.SCHED)),
      accept: adm && msgr && o.status === SO.WAIT,
      take: tr && msgr && soInPool_(o) && isMsgrStaff_(u) && o.supportId === u.companyId,
      release: tr && msgr && mine && o.status === SO.SCHED,
      cancel: (adm || o.requesterId === u.id) && (o.status === SO.WAIT || o.status === SO.ACC || o.status === SO.SCHED),
      start: tr && mine && o.status === SO.SCHED,
      progress: tr && mine && o.status === SO.RUN && !parseJson_(o.stops, []).length,
      transfer: tr && (mine || adm) && (o.status === SO.SCHED || o.status === SO.RUN),
      stop: tr && mine && o.status === SO.RUN,
      fail: mine && o.status === SO.RUN,
      optimize: tr && (adm || (u.role === 'team_us' && o.supportId === u.companyId)) && [SO.WAIT, SO.ACC, SO.SCHED, SO.RUN].indexOf(o.status) >= 0
    },
    assignFrom: msgr && soInPool_(o) ? Number(o.acceptedAt || 0) + SO_POOL_WAIT : 0
  });
}

function hSupportAct_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    if (soIsKr_(findBy_('SupportOrders', 'id', p.id))) return krAct_(p, ctx);   // update-86
    let notice = [];
    const out = withLock_(function () {
      const o = getVisibleOrder_(u, p.id);
      const adm = u.role === 'admin_us' && o.supportId === u.companyId;
      const mine = u.role === 'team_us' && o.assigneeId === u.id;
      const note = str_(p.note, 500);
      const need = function (ok, msg) { if (!ok) throw err_(msg || 'Aksi tidak diizinkan', 'FORBIDDEN'); };
      const staff = function (id) {
        const t = getUser_(id);
        if (!t || t.role !== 'team_us' || t.companyId !== o.supportId || t.status !== 'active') throw err_('Petugas tidak valid', 'VALIDATION');
        return t;
      };
      const inTrip = orderTrip_(o);
      if (inTrip && ['assign', 'start', 'stop', 'progress', 'transfer', 'optimize'].indexOf(p.act) >= 0) throw err_('Pesanan ini bagian dari perjalanan bersama. Atur lewat perjalanannya.', 'FORBIDDEN');
      switch (p.act) {
        case 'accept': {
          need(adm && soIsMsgr_(o) && o.status === SO.WAIT);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(p.schedDate || '') || !/^\d{2}:\d{2}$/.test(p.schedTime || '')) throw err_('Isi tanggal dan jam jadwal', 'VALIDATION');
          ensureHeader_('SupportOrders');
          o.status = SO.ACC; o.acceptedAt = Date.now(); o.poolRemind = ''; o.schedDate = p.schedDate; o.schedTime = p.schedTime;
          PropertiesService.getScriptProperties().setProperty('SO_POOL', '1');
          addSoLog_(o, u, 'Diterima & dijadwalkan', o.schedDate + ' ' + o.schedTime + ' · masuk ke daftar Tersedia tim Messenger' + (note ? ' — ' + note : ''));
          notice.push([[o.requesterId], 'Pesanan diterima', o.serviceName + ' · dijadwalkan ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id]);
          notice.push([msgrStaffIds_(o.supportId), 'Pesanan Messenger baru', soRoute_(o) + ' · jadwal ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id]);
          break;
        }
        case 'take': {
          if (o.status === SO.ACC && o.assigneeId || o.status !== SO.ACC) throw err_(o.assigneeName ? 'Sudah diambil oleh ' + o.assigneeName : 'Pesanan ini sudah tidak tersedia', 'VALIDATION');
          need(soIsMsgr_(o) && isMsgrStaff_(u) && o.supportId === u.companyId, 'Hanya tim Messenger yang bisa mengambil pesanan ini');
          Object.assign(o, { assigneeId: u.id, assigneeName: u.name, status: SO.SCHED });   // jadwal tetap dari admin
          addSoLog_(o, u, 'Diambil oleh ' + u.name, '');
          notice.push([[o.requesterId], 'Pesanan diambil messenger', o.serviceName + ' · dibawa ' + u.name, 'so/' + o.id]);
          notice.push([supportAdmins_(o.supportId), 'Pesanan diambil', o.code + ' · ' + u.name, 'so/' + o.id]);
          break;
        }
        case 'release': {
          need(mine && soIsMsgr_(o) && o.status === SO.SCHED);
          if (!note) throw err_('Alasan melepas pesanan wajib diisi', 'VALIDATION');
          const by = o.assigneeName;
          Object.assign(o, { assigneeId: '', assigneeName: '', vehicleId: '', status: SO.ACC });
          PropertiesService.getScriptProperties().setProperty('SO_POOL', '1');
          addSoLog_(o, u, 'Dilepas oleh ' + by, note);
          notice.push([msgrStaffIds_(o.supportId).filter(function (x) { return x !== u.id; }), 'Pesanan Messenger tersedia lagi', soRoute_(o) + ' · jadwal ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id]);
          notice.push([supportAdmins_(o.supportId), 'Pesanan dilepas', o.code + ' · ' + by + ' — ' + note, 'so/' + o.id]);
          break;
        }
        case 'assign': {
          if (soIsMsgr_(o)) {
            need(adm && (o.status === SO.SCHED || soInPool_(o)), 'Terima pesanan dulu; pesanan Messenger diambil sendiri oleh tim');
            if (soInPool_(o) && Date.now() - Number(o.acceptedAt || 0) < SO_POOL_WAIT) throw err_('Beri kesempatan tim Messenger mengambil dulu (1 jam sejak diterima)', 'VALIDATION');
          } else need(adm && (o.status === SO.WAIT || o.status === SO.SCHED));
          const t = staff(p.assigneeId);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(p.schedDate || '') || !/^\d{2}:\d{2}$/.test(p.schedTime || '')) throw err_('Isi tanggal dan waktu pelaksanaan', 'VALIDATION');
          if (p.vehicleId) { const v = findBy_('Vehicles', 'id', p.vehicleId); if (!v || v.companyId !== o.supportId) throw err_('Kendaraan tidak valid', 'VALIDATION'); }
          const prevAssignee = o.assigneeId;
          Object.assign(o, { assigneeId: t.id, assigneeName: t.name, vehicleId: str_(p.vehicleId, 40), schedDate: p.schedDate, schedTime: p.schedTime, status: SO.SCHED });
          addSoLog_(o, u, 'Ditugaskan ke ' + t.name, p.schedDate + ' ' + p.schedTime + (note ? ' — ' + note : ''));
          notice.push([[t.id], 'Tugas baru: ' + o.serviceName, soRoute_(o) + ' · ' + p.schedDate + ' ' + p.schedTime, 'so/' + o.id]);
          if (prevAssignee && prevAssignee !== t.id) notice.push([[prevAssignee], 'Tugas dialihkan', o.code + ' kini ditangani ' + t.name, 'tasks']);
          notice.push([[o.requesterId], 'Pesanan dijadwalkan', o.serviceName + ' · ' + p.schedDate + ' ' + p.schedTime + ' oleh ' + t.name, 'so/' + o.id]);
          break;
        }
        case 'cancel':
          need((adm || o.requesterId === u.id) && (o.status === SO.WAIT || o.status === SO.ACC || o.status === SO.SCHED));
          if (adm && o.status === SO.WAIT && soIsMsgr_(o) && !note) throw err_('Alasan menolak wajib diisi', 'VALIDATION');
          o.status = SO.CANCEL;
          addSoLog_(o, u, adm && soIsMsgr_(o) && !o.assigneeId ? 'Ditolak' : 'Dibatalkan', note);
          if (inTrip) tripDropOrder_(o);
          notice.push([[o.requesterId, o.assigneeId].concat(supportAdmins_(o.supportId)).filter(function (x) { return x && x !== u.id; }), 'Pesanan dibatalkan', o.serviceName + ' · ' + o.code, 'so/' + o.id]);
          break;
        case 'start':
          need(mine && o.status === SO.SCHED);
          o.status = SO.RUN; o.stage = 'Mulai';
          addSoLog_(o, u, 'Tugas dimulai', note);
          notice.push([[o.requesterId], 'Petugas berangkat', o.serviceName + ' · ' + o.assigneeName, 'so/' + o.id]);
          break;
        case 'progress': {
          need(mine && o.status === SO.RUN);
          if (parseJson_(o.stops, []).length) throw err_('Order multi-titik: tandai selesai per titik', 'VALIDATION');
          if (SO_STAGES.indexOf(p.stage) < 0) throw err_('Tahap tidak valid', 'VALIDATION');
          const photoId = p.photo ? savePhoto_(p.photo, 'bukti_' + o.code + '_' + Date.now() + '.jpg', o.id, o.supportId) : '';
          o.stage = p.stage;
          if (p.stage === SO_STAGES[SO_STAGES.length - 1]) o.status = SO.DONE;
          addSoLog_(o, u, p.stage, note, photoId);
          notice.push([[o.requesterId].concat(o.status === SO.DONE ? supportAdmins_(o.supportId) : []), o.status === SO.DONE ? 'Pesanan selesai' : 'Progres: ' + p.stage, o.serviceName + ' · ' + o.code, 'so/' + o.id]);
          break;
        }
        case 'stop': {
          // tandai satu titik selesai (urutan bebas); semua titik selesai → order Selesai
          need(mine && o.status === SO.RUN, 'Hanya petugas yang ditugaskan, saat tugas berjalan');
          const stops = parseJson_(o.stops, []);
          const st = stops.find(function (x) { return x.id === p.stopId; });
          if (!st) throw err_('Titik tidak ditemukan');
          if (st.doneAt) throw err_('Titik ini sudah ditandai selesai');
          st.photoId = p.photo ? savePhoto_(p.photo, 'bukti_' + o.code + '_' + st.id + '_' + Date.now() + '.jpg', o.id, o.supportId) : '';
          st.doneAt = Date.now(); st.doneBy = u.name;
          o.stops = JSON.stringify(stops);
          const no = stops.indexOf(st) + 1, left = stops.filter(function (x) { return !x.doneAt; }).length;
          o.stage = left ? 'Titik ' + no + ' selesai' : SO_STAGES[SO_STAGES.length - 1];
          if (!left) o.status = SO.DONE;
          addSoLog_(o, u, 'Titik ' + no + ' selesai: ' + (STOP_KINDS[st.kind] || '') + ' · ' + ((st.loc && st.loc.text) || ''), note, st.photoId);
          notice.push([[o.requesterId].concat(o.status === SO.DONE ? supportAdmins_(o.supportId) : []), o.status === SO.DONE ? 'Pesanan selesai' : 'Progres: titik ' + no + ' selesai', o.serviceName + ' · ' + o.code + (left ? ' · sisa ' + left + ' titik' : ''), 'so/' + o.id]);
          break;
        }
        case 'fail': {   // update-92: berakhir tanpa berhasil; barang dikembalikan ke pemesan di luar aplikasi
          need(mine && o.status === SO.RUN, 'Hanya petugas yang ditugaskan, saat tugas berjalan');
          if (!note) throw err_('Alasan wajib diisi', 'VALIDATION');
          const label = soFailLabel_(o);
          o.status = SO.FAIL; o.stage = label;
          addSoLog_(o, u, label, note);
          notice.push([[o.requesterId].concat(supportAdmins_(o.supportId)), label + ': ' + o.serviceName, o.code + ' · ' + u.name + ' — ' + note, 'so/' + o.id]);
          break;
        }
        case 'optimize': {
          // saran rute terpendek (informasi saja; tidak mengubah urutan pemesan, tidak mengunci pekerjaan)
          need((adm || u.role === 'team_us' && o.supportId === u.companyId) && [SO.WAIT, SO.ACC, SO.SCHED, SO.RUN].indexOf(o.status) >= 0, 'Saran rute hanya untuk Unit Support');
          const stops = parseJson_(o.stops, []);
          const done = stops.filter(function (x) { return x.doneAt; }).sort(function (a, b) { return Number(b.doneAt) - Number(a.doneAt); })[0];
          let best = null;
          try { best = stopsOptimize_(o.supportId, stops, done ? done.loc : null); } catch (e) { throw geoErr_(e); }
          if (!best) throw err_('Saran rute butuh minimal 2 titik tersisa yang punya titik lokasi', 'VALIDATION');
          o.optEst = JSON.stringify(Object.assign(best, { at: Date.now(), byName: u.name, fromLast: !!done }));
          break;
        }
        case 'transfer': {
          need((mine || adm) && (o.status === SO.SCHED || o.status === SO.RUN));
          if (!note) throw err_('Alasan pengalihan wajib diisi', 'VALIDATION');
          const t = staff(p.toUserId);
          if (t.id === o.assigneeId) throw err_('Pilih petugas lain', 'VALIDATION');
          const from = o.assigneeName;
          o.assigneeId = t.id; o.assigneeName = t.name;
          addSoLog_(o, u, 'Dialihkan dari ' + from + ' ke ' + t.name, note);
          notice.push([[t.id], 'Tugas dialihkan kepada Anda', o.serviceName + ' · ' + soRoute_(o) + ' — ' + note, 'so/' + o.id]);
          notice.push([supportAdmins_(o.supportId).filter(function (x) { return x !== u.id; }), 'Tugas dialihkan', o.code + ': ' + from + ' → ' + t.name + ' — ' + note, 'so/' + o.id]);
          break;
        }
        default: throw err_('Aksi tidak dikenal');
      }
      o.updatedAt = Date.now();
      update_('SupportOrders', o);
      const sync = {};
      ['status', 'assigneeId', 'assigneeName', 'vehicleId', 'schedDate', 'schedTime', 'stage', 'updatedAt', 'acceptedAt'].forEach(function (k) { sync[k] = o[k]; });
      uPatch_(o.supportId, 'Pesanan', o.id, sync);
      if (p.act === 'fail' && inTrip) tripFailOrder_(o, u);
      return orderOut_(o);
    });
    notice.forEach(function (n) { notifyUsers_(n[0], n[1], n[2], n[3]); });
    return out;
  });
}

/* ---------- Sumber daya ---------- */
function staffOf_(companyId) {
  return readAll_('Users').filter(function (u) { return u.role === 'team_us' && u.companyId === companyId && u.status === 'active'; })
    .map(function (u) { return { id: u.id, name: u.name, subRole: u.subRole || 'Messenger' }; });
}

function vehiclesOf_(companyId) {
  return readAll_('Vehicles').filter(function (v) { return v.companyId === companyId; })
    .map(function (v) { return { id: v.id, name: v.name, plate: v.plate, status: v.status }; });
}

function hVehicleSave_(p, ctx) {
  const u = ctx.user;
  const companyId = u.role === 'superadmin' ? p.companyId : u.companyId;
  const name = str_(p.name, 60), plate = str_(p.plate, 15).toUpperCase();
  if (!name) throw err_('Nama kendaraan wajib', 'VALIDATION');
  return withLock_(function () {
    const ex = p.id ? findBy_('Vehicles', 'id', p.id) : null;
    if (ex && ex.companyId !== companyId) throw err_('Kendaraan tidak ditemukan');
    const obj = { id: ex ? ex.id : uid_('v'), companyId: companyId, name: name, plate: plate, status: p.status === 'nonaktif' ? 'nonaktif' : 'aktif', createdAt: ex ? ex.createdAt : Date.now() };
    if (ex) { Object.assign(ex, obj); update_('Vehicles', ex); } else insert_('Vehicles', obj);
    return vehiclesOf_(companyId);
  });
}


/** Pesanan di daftar Tersedia yang sudah perlu perhatian admin: 1 jam sejak diterima dan jadwalnya hari ini atau sudah lewat. */
function soPoolStale_(o, now, today) { return soInPool_(o) && now - Number(o.acceptedAt || 0) >= SO_POOL_WAIT && String(o.schedDate || '') <= today; }
/** update-68: dipanggil trigger berkala — pesanan Messenger yang 1 jam belum diambil (jadwal hari ini) → ingatkan admin sekali. */
function soPoolRemind_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('SO_POOL')) return 0;
  const all = readAll_('SupportOrders');
  if (!all.some(soInPool_)) { props.deleteProperty('SO_POOL'); return 0; }
  const now = Date.now(), today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const find = function () { return readAll_('SupportOrders').filter(function (o) { return !o.poolRemind && Number(o.acceptedAt) && soPoolStale_(o, now, today); }); };
  let due = find();
  if (!due.length) return 0;
  withLock_(function () {
    due = find();   // pesanan yang baru saja diambil tidak ikut
    due.forEach(function (o) { o.poolRemind = now; update_('SupportOrders', o); });
  });
  due.forEach(function (o) {
    notifyUsers_(supportAdmins_(o.supportId), 'Belum diambil 1 jam', o.code + ' · ' + soRoute_(o) + ' — Anda bisa menugaskan langsung', 'so/' + o.id);
  });
  return due.length;
}
