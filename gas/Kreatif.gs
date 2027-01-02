/**
 * Kreatif.gs — Tim Kreatif Unit Support (update-86): desain & promosi layanan.
 * Pesanan disimpan bersama pesanan support lain (SupportOrders), tetapi alurnya sendiri:
 *   Menunggu → diambil anggota tim (isi target) → Berjalan [Dikerjakan → Ditinjau → Revisi …] → Selesai.
 * - Menerima, menolak, dan mengerjakan ada di Tim Kreatif; Admin Unit Support hanya mengetahui.
 * - Bila 1 hari kerja belum ada yang mengambil, Admin boleh menunjuk langsung (seperti Tim Messenger).
 * - Jumlah revisi tidak dibatasi, hanya dihitung.
 * - Berkas referensi & hasil tersimpan di Drive Unit Support (lewat Penyimpan Unit), daftarnya di Spreadsheet unit itu.
 * Data tambahan (batas ambil, revisi, waktu) ditaruh di kolom optEst sebagai JSON {kr:1,…}: kolom itu hanya
 * dipakai saran rute, yang tidak ada di pesanan ini, sehingga susunan kolom database tidak berubah.
 */
const KR = { WORK: 'Dikerjakan', SENT: 'Ditinjau', REV: 'Revisi' };
const KR_MAX_FILES = 20;

function krData_(o) { const d = o && o.optEst ? parseJson_(o.optEst, null) : null; return d && d.kr ? d : null; }
function soIsKr_(o) { return !!krData_(o); }
function krIds_(supportId) { return usersWhere_(function (u) { return u.role === 'kreatif_us' && u.companyId === supportId && u.status === 'active'; }); }
function krStaff_(companyId) {
  return readAll_('Users').filter(function (u) { return u.role === 'kreatif_us' && u.companyId === companyId && u.status === 'active'; })
    .map(function (u) { return { id: u.id, name: u.name, subRole: 'Tim Kreatif' }; });
}
function krPool_(o) { return o.status === SO.WAIT && !o.assigneeId; }
/** Batas ambil: 1 hari kerja (kalender Unit Support) sejak pesanan dibuat. */
function krDeadline_(from, unitId) {
  let t = from + 864e5;
  for (let i = 0; i < 90; i++) {
    const left = 1 - workDays_(from, t, unitId);
    if (left < 1e-6) break;
    t += Math.max(60000, Math.ceil(left * 864e5));
  }
  return t;
}
function krStale_(o) { const d = krData_(o); return !!d && krPool_(o) && Date.now() >= Number(d.assignAt); }
/** Bagian Tim Kreatif di data pesanan yang dikirim ke aplikasi. */
function krOut_(o) {
  const d = krData_(o);
  if (!d) return null;
  return { assignAt: Number(d.assignAt) || 0, rev: Number(d.rev) || 0, ver: Number(d.ver) || 0, takenAt: Number(d.takenAt) || 0, sentAt: Number(d.sentAt) || 0, doneAt: Number(d.doneAt) || 0,
    days: d.doneAt && d.takenAt ? Math.round(workDays_(d.takenAt, d.doneAt, o.supportId) * 10) / 10 : null };
}
function krNoteReq_(note, what) { if (!note) throw err_(what + ' wajib diisi', 'VALIDATION'); }
function krDate_(s) {
  s = str_(s, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw err_('Isi target selesai', 'VALIDATION');
  if (s < Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd')) throw err_('Target selesai tidak boleh sudah lewat', 'VALIDATION');
  return s;
}

/** Boleh mengunggah berkas pesanan kreatif: pemesan (referensi) atau Tim Kreatif unit itu (hasil). */
function krUploadTo_(u, supportId) {
  const c = company_(str_(supportId, 40));
  if (!c || c.type !== 'support') throw err_('Unit Support tidak ditemukan');
  if (SO_REQUESTERS.indexOf(u.role) < 0 && !(u.role === 'kreatif_us' && u.companyId === c.id)) throw err_('Anda tidak bisa mengunggah berkas ini', 'FORBIDDEN');
  return c.id;
}
/** Tempelkan berkas yang sudah diunggah ke pesanan; dicatat di Spreadsheet Unit Support. */
function krAttach_(o, u, ids, kind, ver) {
  ids = (Array.isArray(ids) ? ids : []).slice(0, KR_MAX_FILES).map(function (x) { return str_(x, 40); });
  const list = readAll_('Documents').filter(function (d) { return ids.indexOf(d.id) >= 0 && d.kind === 'sofile' && d.cartUserId === u.id && d.ownerId === o.supportId; });
  list.forEach(function (d) {
    d.cartUserId = ''; d.requestIds = 'so:' + o.id; d.kind = kind; d.docRequestId = ver ? 'v' + ver : '';
    update_('Documents', d);
    uInsert_(o.supportId, 'Dokumen', d);
  });
  return list.length;
}

/** payload: {opId, serviceId, needDate, answers, docIds} — tanpa klien, alamat, dan rute. */
function krCreate_(p, u, s, owner) {
  const errors = {};
  const today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.needDate || ''))) errors.needDate = 'Wajib diisi';
  else if (p.needDate < today) errors.needDate = 'Tanggal sudah lewat';
  const fields = svcFields_(s).filter(function (f) { return f.type !== 'file'; });
  const v = lgValidate_(fields, p.answers || {});
  Object.assign(errors, v.errors);
  if (Object.keys(errors).length) { const e = err_('Periksa kembali isian', 'VALIDATION'); e.data = { errors: errors }; throw e; }
  const now = Date.now();
  const o = { id: uid_('o'), code: nextCode_(owner.code || 'SO'), serviceId: s.id, serviceName: s.name, supportId: owner.id, requesterId: u.id, requesterName: u.name, requesterCompanyId: u.companyId,
    clientName: '', fromArea: '', fromAddr: '', toArea: '', toAddr: '', item: '', needDate: p.needDate, needTime: '', answers: JSON.stringify(answersOut_(fields, v)),
    status: SO.WAIT, assigneeId: '', assigneeName: '', vehicleId: '', schedDate: p.needDate, schedTime: '', stage: '', createdAt: now, updatedAt: now,
    optEst: JSON.stringify({ kr: 1, assignAt: krDeadline_(now, owner.id), rev: 0, ver: 0 }) };
  withLock_(function () {
    unitSs_(owner.id);   // penyimpanan bermasalah → batal sebelum tercatat
    insert_('SupportOrders', o);
    uInsert_(owner.id, 'Pesanan', o);
    addSoLog_(o, u, 'Permintaan dibuat', '');
    krAttach_(o, u, p.docIds, 'soref', 0);
  });
  PropertiesService.getScriptProperties().setProperty('KR_POOL', '1');
  const sub = u.name + ' · dibutuhkan ' + o.needDate;
  notifyUsers_(krIds_(owner.id), 'Permintaan baru: ' + s.name, sub, 'so/' + o.id);
  notifyUsers_(supportAdmins_(owner.id), 'Permintaan untuk Tim Kreatif: ' + s.name, sub, 'so/' + o.id);
  return orderOut_(o);
}

function krCan_(u, o) {
  const adm = u.role === 'admin_us' && o.supportId === u.companyId, team = u.role === 'kreatif_us' && o.supportId === u.companyId;
  const mine = team && o.assigneeId === u.id, own = o.requesterId === u.id, run = o.status === SO.RUN, pool = krPool_(o);
  return {
    take: team && pool,
    reject: (team && pool) || (mine && run),
    target: mine && run,
    send: mine && run && o.stage !== KR.SENT,
    approve: own && run && o.stage === KR.SENT,
    revise: own && run && o.stage === KR.SENT,
    assign: adm && krStale_(o),
    transfer: (mine || adm) && run,
    cancel: own && pool
  };
}

function krGet_(u, o) {
  const det = uRead_(o.supportId, 'Pesanan').find(function (x) { return x.id === o.id; }) || {};
  const docs = readAll_('Documents').filter(function (d) { return d.requestIds === 'so:' + o.id; });
  return Object.assign(orderOut_(o), {
    answers: parseJson_(det.answers, []),
    logs: uRead_(o.supportId, 'LogProgres').filter(function (l) { return l.orderId === o.id; }).sort(function (a, b) { return (b.at - a.at) || (b._row - a._row); })
      .map(function (l) { return { at: l.at, byName: l.byName, action: l.action, stage: l.stage, note: l.note }; }),
    refs: docs.filter(function (d) { return d.kind === 'soref'; }).map(docOut_),
    results: docs.filter(function (d) { return d.kind === 'sohasil'; }).map(docOut_),
    chatN: chatCount_('so', o.id), can: krCan_(u, o)
  });
}

/** Aksi pesanan kreatif. Dipanggil dari hSupportAct_ (sudah di dalam once_). */
function krAct_(p, ctx) {
  const u = ctx.user, notice = [];
  const out = withLock_(function () {
    const o0 = findBy_('SupportOrders', 'id', p.id);
    if (p.act === 'take' && u.role === 'kreatif_us' && o0 && o0.supportId === u.companyId && o0.assigneeId && o0.assigneeId !== u.id) throw err_('Sudah diambil oleh ' + o0.assigneeName, 'VALIDATION');
    const o = getVisibleOrder_(u, p.id), d = krData_(o), can = krCan_(u, o), note = str_(p.note, 500), link = 'so/' + o.id;
    const need = function (k, msg) { if (!can[k]) throw err_(msg || 'Aksi tidak diizinkan', 'FORBIDDEN'); };
    const mate = function (id) {
      const t = krStaff_(o.supportId).find(function (x) { return x.id === id; });
      if (!t) throw err_('Pilih anggota Tim Kreatif', 'VALIDATION');
      return t;
    };
    const say = function (to, title, body) { notice.push([to.filter(function (x, i, a) { return x && x !== u.id && a.indexOf(x) === i; }), title, body, link]); };
    const start = function (t, target) { Object.assign(o, { assigneeId: t.id, assigneeName: t.name, status: SO.RUN, stage: KR.WORK, schedDate: target }); d.takenAt = Date.now(); };
    const adms = supportAdmins_(o.supportId);
    switch (p.act) {
      case 'take': {
        if (!can.take) throw err_(o.assigneeName ? 'Sudah diambil oleh ' + o.assigneeName : 'Permintaan ini sudah tidak tersedia', 'VALIDATION');
        start(u, krDate_(p.target));
        addSoLog_(o, u, 'Diambil oleh ' + u.name, 'Target selesai ' + o.schedDate + (note ? ' — ' + note : ''));
        say([o.requesterId], 'Permintaan dikerjakan', o.serviceName + ' · ' + u.name + ' · target ' + o.schedDate);
        break;
      }
      case 'assign': {
        need('assign', 'Beri kesempatan Tim Kreatif mengambil dulu (1 hari kerja)');
        const t = mate(p.assigneeId);
        start(t, krDate_(p.target));
        addSoLog_(o, u, 'Ditugaskan ke ' + t.name, 'Target selesai ' + o.schedDate + (note ? ' — ' + note : ''));
        say([t.id], 'Tugas baru: ' + o.serviceName, 'Dari ' + o.requesterName + ' · target ' + o.schedDate);
        say([o.requesterId], 'Permintaan dikerjakan', o.serviceName + ' · ' + t.name + ' · target ' + o.schedDate);
        break;
      }
      case 'target': {
        need('target');
        const old = o.schedDate;
        o.schedDate = krDate_(p.target);
        if (o.schedDate === old) throw err_('Pilih tanggal lain', 'VALIDATION');
        krNoteReq_(note, 'Alasan');
        addSoLog_(o, u, 'Target diubah ke ' + o.schedDate, note);
        say([o.requesterId], 'Target selesai diubah', o.serviceName + ' · ' + old + ' → ' + o.schedDate + ' — ' + note);
        break;
      }
      case 'transfer': {
        need('transfer');
        krNoteReq_(note, 'Alasan pengalihan');
        const t = mate(p.toUserId), from = o.assigneeName, prev = o.assigneeId;
        if (t.id === o.assigneeId) throw err_('Pilih anggota lain', 'VALIDATION');
        o.assigneeId = t.id; o.assigneeName = t.name;
        addSoLog_(o, u, 'Dialihkan dari ' + from + ' ke ' + t.name, note);
        say([t.id], 'Tugas dialihkan kepada Anda', o.serviceName + ' · target ' + o.schedDate + ' — ' + note);
        say([prev, o.requesterId].concat(adms), 'Tugas dialihkan', o.code + ': ' + from + ' → ' + t.name + ' — ' + note);
        break;
      }
      case 'send': {
        need('send');
        const n = krAttach_(o, u, p.docIds, 'sohasil', Number(d.ver || 0) + 1);
        if (!n && !/https?:\/\//i.test(note)) throw err_('Lampirkan berkas hasil, atau tulis tautannya di catatan', 'VALIDATION');
        d.ver = Number(d.ver || 0) + 1; d.sentAt = Date.now(); o.stage = KR.SENT;
        addSoLog_(o, u, 'Hasil versi ' + d.ver + ' dikirim', note);
        say([o.requesterId], 'Hasil siap ditinjau', o.serviceName + ' · versi ' + d.ver + ' dari ' + u.name);
        break;
      }
      case 'revise':
        need('revise');
        krNoteReq_(note, 'Catatan revisi');
        d.rev = Number(d.rev || 0) + 1; o.stage = KR.REV;
        addSoLog_(o, u, 'Revisi ' + d.rev + ' diminta', note);
        say([o.assigneeId], 'Minta revisi: ' + o.serviceName, 'Revisi ' + d.rev + ' — ' + note);
        break;
      case 'approve':
        need('approve');
        o.status = SO.DONE; o.stage = ''; d.doneAt = Date.now();
        addSoLog_(o, u, 'Hasil disetujui · Selesai', note);
        say([o.assigneeId], 'Hasil disetujui', o.serviceName + ' · ' + o.requesterName + (note ? ' — ' + note : ''));
        say(adms, 'Pekerjaan Tim Kreatif selesai', o.code + ' · ' + o.serviceName + ' · ' + o.assigneeName + (d.rev ? ' · ' + d.rev + ' revisi' : ''));
        break;
      case 'cancel': {
        const team = u.role === 'kreatif_us';
        need(team ? 'reject' : 'cancel', 'Pekerjaan yang sudah diambil hanya bisa dibatalkan Tim Kreatif');
        krNoteReq_(note, 'Alasan');
        const pool = krPool_(o);
        o.status = SO.CANCEL; o.stage = '';
        addSoLog_(o, u, team && pool ? 'Ditolak' : 'Dibatalkan', note);
        say([o.requesterId, o.assigneeId].concat(adms, pool && !team ? krIds_(o.supportId) : []), team && pool ? 'Permintaan ditolak' : 'Permintaan dibatalkan', o.serviceName + ' · ' + u.name + ' — ' + note);
        break;
      }
      default: throw err_('Aksi tidak dikenal');
    }
    o.optEst = JSON.stringify(d); o.updatedAt = Date.now();
    update_('SupportOrders', o);
    const sync = {};
    ['status', 'assigneeId', 'assigneeName', 'schedDate', 'stage', 'updatedAt'].forEach(function (k) { sync[k] = o[k]; });
    uPatch_(o.supportId, 'Pesanan', o.id, sync);
    return orderOut_(o);
  });
  notice.forEach(function (n) { if (n[0].length) notifyUsers_(n[0], n[1], n[2], n[3]); });
  return out;
}

/** Berkala: permintaan yang 1 hari kerja belum diambil → ingatkan tim dan Admin (sekali). */
function krRemind_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KR_POOL')) return 0;
  const pool = function () { return readAll_('SupportOrders').filter(function (o) { return o.status === SO.WAIT && soIsKr_(o) && !o.poolRemind; }); };
  if (!pool().length) { props.deleteProperty('KR_POOL'); return 0; }
  if (!pool().some(krStale_)) return 0;
  let due = [];
  withLock_(function () {
    due = pool().filter(krStale_);
    due.forEach(function (o) { o.poolRemind = Date.now(); update_('SupportOrders', o); });
  });
  due.forEach(function (o) {
    notifyUsers_(krIds_(o.supportId), 'Belum diambil 1 hari kerja', o.code + ' · ' + o.serviceName + ' · dibutuhkan ' + o.needDate, 'so/' + o.id);
    notifyUsers_(supportAdmins_(o.supportId), 'Belum diambil 1 hari kerja', o.code + ' · ' + o.serviceName + ' — Anda bisa menunjuk langsung', 'so/' + o.id);
  });
  return due.length;
}

/** MyTask: tim (tersedia & dikerjakan), Admin (perlu ditunjuk), pemesan (hasil menunggu ditinjau). */
function krTasks_(u) {
  const team = u.role === 'kreatif_us', adm = u.role === 'admin_us', out = [];
  if (!team && !adm && SO_REQUESTERS.indexOf(u.role) < 0) return out;
  const today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'), pool = [];
  readAll_('SupportOrders').forEach(function (o) {
    if ((o.status !== SO.WAIT && o.status !== SO.RUN) || !soIsKr_(o) || !canSeeOrder_(u, o)) return;
    const add = function (type, title, sub, at) { out.push({ type: type, title: title, sub: sub, link: 'so/' + o.id, at: Number(at) || 0 }); };
    if (team && krPool_(o)) pool.push(o);
    else if (team && o.stage !== KR.SENT) add('desain', (o.stage === KR.REV ? 'Revisi: ' : '') + o.serviceName, o.requesterName + ' · target ' + o.schedDate + (o.schedDate < today ? ' · terlambat' : ''), o.updatedAt);
    else if (adm && krStale_(o)) add('jadwal', 'Belum diambil 1 hari kerja: ' + o.serviceName, 'Tunjuk anggota Tim Kreatif', krData_(o).assignAt);
    else if (o.requesterId === u.id && o.stage === KR.SENT) add('hasil', 'Tinjau hasil: ' + o.serviceName, 'Versi ' + krData_(o).ver + ' dari ' + o.assigneeName, o.updatedAt);
  });
  if (pool.length) out.push({ type: 'desain', title: pool.length + ' permintaan tersedia', sub: pool[0].serviceName + (pool.length > 1 ? ', dan lainnya' : ''), link: 'today', at: Math.max.apply(null, pool.map(function (o) { return Number(o.createdAt) || 0; })) });
  return out;
}
