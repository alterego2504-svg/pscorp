/**
 * Wipe.gs — Bersihkan Data (update-93, khusus Superadmin): hapus permanen data lama per jenis & per bulan.
 *
 * - Bulan mengikuti tanggal datanya TUNTAS (selesai / dibatalkan), bukan tanggal dibuat.
 * - Bulan berjalan dan 3 bulan sebelumnya terkunci.
 * - Data yang masih terkait sesuatu yang belum tuntas ditampilkan terkunci beserta alasannya.
 * - Tagihan & invoice tidak pernah ikut dihapus; Superadmin hanya melihat statusnya, tanpa nilai.
 * - Berkas pindah ke Sampah Drive (bisa dipulihkan 30 hari); catatannya tidak bisa dipulihkan.
 */
const WIPE_KEEP = 3;
const WIPE_TYPES = { req: 'Pengajuan', so: 'Pesanan Support', clean: 'Checklist GA', dmg: 'Laporan kerusakan', info: 'Informasi', event: 'Kegiatan', leave: 'Cuti & izin' };
const WIPE_MAX = { req: 5, so: 10, clean: 20, dmg: 20, info: 20, event: 40, leave: 60 };
const WIPE_WORD = 'HAPUS';
const WIPE_MOD = ['clean', 'dmg', 'event', 'leave'];

function wipeGuard_(ctx) { if (ctx.user.role !== 'superadmin' || ctx.session.actorId) throw err_('Hanya Superadmin yang bisa membersihkan data', 'FORBIDDEN'); }
function wipeType_(t) {
  t = String(t || '');
  if (!WIPE_TYPES[t]) throw err_('Jenis data tidak dikenal', 'VALIDATION');
  return t;
}
/** yyyymm terakhir yang boleh dihapus. */
function wipeLimit_() { const t = todayNum_(), m = Math.floor(t / 10000) * 12 + Math.floor(t / 100) % 100 - 1 - WIPE_KEEP - 1; return Math.floor(m / 12) * 100 + m % 12 + 1; }
function wipeYm_(ms) { return Math.floor(Number(fmtDate_(Number(ms) || 0, 'yyyyMMdd')) / 100); }

/* ---------- daftar: tiap baris {id, ym, day | at, t, s, lock, warn, rows} ---------- */
function wipeCo_(id) { return (company_(id) || {}).name || ''; }
/** Status tagihan per pengajuan: '' = aman. Membaca spreadsheet Unit Pusat bila modul Keuangan sudah diatur. */
function wipeBills_() {
  const out = { on: pstReady_(), lock: {}, seen: {} };
  if (!out.on) return out;
  const by = {}; readAll_('Tagihan').forEach(function (b) { if (b.status !== BS.BATAL) (by[b.packId] = by[b.packId] || []).push(b); });
  readAll_('Paket').forEach(function (pk) {
    const open = (by[pk.id] || []).find(function (b) { return b.status !== BS.LUNAS; });
    const why = pk.status === 'batal' || pk.status === 'lunas' ? '' : open ? 'Tagihan: ' + BS_LABEL[open.status] : 'Pelunasan belum ditagih';
    jobsOf_(pk).forEach(function (j) { out.seen[j.requestId] = 1; if (why) out.lock[j.requestId] = why; });
  });
  return out;
}
const WIPE_SO_END = ['Selesai', 'Dibatalkan', 'Gagal'];
function wipeRows_(type) {
  if (WIPE_MOD.indexOf(type) >= 0 && !moduleReady_()) return [];
  const today = todayNum_(), dayYm = function (d) { return Math.floor(Number(d) / 100); };
  if (type === 'req') {
    const bills = wipeBills_(), reqs = readAll_('Requests'), byId = {}, ord = {}, cyc = {};
    reqs.forEach(function (r) { byId[r.id] = r; });
    const live = function (r) { return [ST.SELESAI, ST.NONAKTIF, ST.BATAL, ST.TOLAK].indexOf(r.status) < 0; };
    readAll_('SupportOrders').forEach(function (o) { if (o.reqId) (ord[o.reqId] = ord[o.reqId] || []).push(o); });
    readAll_('Cycles').forEach(function (y) { (cyc[y.requestId] = cyc[y.requestId] || []).push(y); });
    return reqs.map(function (r) {
      const os = ord[r.id] || [], run = os.find(function (o) { return WIPE_SO_END.indexOf(o.status) < 0; });
      const next = (cyc[r.id] || []).find(function (y) { return y.status === 'terjadwal' && byId[y.nextRequestId] && live(byId[y.nextRequestId]); });
      let at = Number(r.finishedAt) || Number(r.cancelledAt) || Number(r.updatedAt) || Number(r.createdAt), lock = '';
      if (r.status === ST.NONAKTIF) at = Math.max(at, Number(r.updatedAt) || 0);
      os.forEach(function (o) { at = Math.max(at, Number(o.updatedAt) || 0); });
      if (live(r)) { lock = 'Masih ' + r.status; at = Number(r.createdAt); }
      else if (bills.lock[r.id]) lock = bills.lock[r.id];
      else if ((cyc[r.id] || []).some(function (y) { return y.status === 'aktif'; })) lock = 'Siklus masih aktif';
      else if (next) lock = 'Siklus lanjutan masih berjalan';
      else if (run) lock = 'Pesanan ' + run.code + ' masih ' + run.status;
      else if (r.status === ST.SELESAI && r.docPhys === 'ada' && r.docOut !== 'lengkap') lock = 'Dokumen fisik belum lengkap dikirim';
      return { id: r.id, ym: wipeYm_(at), at: at, t: r.clientName, s: r.code + ' · ' + r.serviceName + ' · ' + (r.status === ST.TOLAK ? ST.BATAL : r.status), lock: lock,
        warn: !lock && bills.on && !bills.seen[r.id] && (r.status === ST.SELESAI || r.status === ST.NONAKTIF) ? 'Belum ditagih' : '', rows: [r] };
    });
  }
  if (type === 'so') {
    const reqs = {}; readAll_('Requests').forEach(function (r) { reqs[r.id] = r; });
    return readAll_('SupportOrders').map(function (o) {
      const end = WIPE_SO_END.indexOf(o.status) >= 0, t = end ? orderTripAny_(o) : null, at = Number(end ? o.updatedAt : o.createdAt) || Number(o.createdAt);
      const lock = !end ? 'Masih ' + o.status : o.reqId && reqs[o.reqId] ? 'Ikut pengajuan ' + reqs[o.reqId].code : t && (t.status === TRIP.RUN || t.status === TRIP.SCHED) ? 'Perjalanan bersama masih ' + t.status : '';
      return { id: o.id, ym: wipeYm_(at), at: at, t: o.serviceName + (o.clientName ? ' · ' + o.clientName : ''), s: o.code + ' · ' + o.requesterName + ' · ' + ((o.status === SO.FAIL && o.stage) || o.status), lock: lock, rows: [o] };
    });
  }
  if (type === 'clean') {   // satu baris = satu unit, satu hari
    const m = {};
    readAll_('CleanLogs').forEach(function (l) { const k = l.companyId + '|' + Number(l.day); (m[k] = m[k] || []).push(l); });
    return Object.keys(m).map(function (k) {
      const l = m[k], day = Number(l[0].day);
      return { id: k, ym: dayYm(day), day: day, t: wipeCo_(l[0].companyId), s: l.length + ' area', lock: day >= today ? 'Masih berjalan' : '', rows: l };
    });
  }
  if (type === 'dmg') return readAll_('Damages').map(function (d) {
    const end = dmgClosed_(d), at = Number(end ? d.doneAt : d.createdAt) || Number(d.createdAt);
    return { id: d.id, ym: wipeYm_(at), at: at, t: d.title, s: wipeCo_(d.companyId) + ' · ' + d.place + ' · ' + (DMG_ST[d.status] || d.status), lock: end ? '' : 'Masih ' + (DMG_ST[d.status] || d.status), rows: [d] };
  });
  if (type === 'info') {
    const reqs = {}; readAll_('Requests').forEach(function (r) { reqs[r.id] = r; });
    return readAll_('Infos').map(function (i) {
      const r = i.target === 'request' ? reqs[String(i.targetIds)] : null, gone = i.deleted && String(i.deleted) !== 'false';
      return { id: i.id, ym: wipeYm_(i.createdAt), at: Number(i.createdAt), t: i.title, s: i.createdByName + (gone ? ' · Sudah dihapus pembuat' : ''), lock: r && !gone ? 'Ikut pengajuan ' + r.code : '', rows: [i] };
    });
  }
  if (type === 'event') return readAll_('Events').map(function (e) {
    return { id: e.id, ym: dayYm(e.endDay), day: Number(e.endDay), t: e.title, s: e.createdByName + (evOn_(e) ? '' : ' · Sudah dihapus pembuat'), lock: Number(e.endDay) >= today ? 'Belum lewat' : '', rows: [e] };
  });
  // cuti: satu baris = satu ajuan; tahun berjalan dipakai menghitung sisa jatah
  const m = {}, year = Math.floor(today / 10000);
  readAll_('Leaves').forEach(function (l) { const k = String(l.batchId || l.id); (m[k] = m[k] || []).push(l); });
  const LS = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', recorded: 'Tercatat', expired: 'Terlewat', cancelled: 'Dibatalkan' };
  return Object.keys(m).map(function (k) {
    const l = m[k], days = l.map(function (x) { return Number(x.day); }).sort(), last = days[days.length - 1];
    return { id: k, ym: dayYm(last), day: last, t: l[0].userName, s: (LEAVE_TYPES[l[0].type] || l[0].type) + ' · ' + daysLabel_(days) + ' · ' + (LS[lvSt_(l[0])] || l[0].status), lock: Math.floor(last / 10000) >= year ? 'Masih dihitung di jatah cuti ' + Math.floor(last / 10000) : '', rows: l };
  });
}

/** payload: {type, ym} ; ym kosong = bulan terlama yang bisa dihapus. */
function hWipeList_(p, ctx) {
  wipeGuard_(ctx);
  const type = wipeType_(p.type), lim = wipeLimit_(), all = wipeRows_(type).filter(function (x) { return x.ym <= lim; }), m = {};
  all.forEach(function (x) { const o = m[x.ym] = m[x.ym] || { ym: x.ym, n: 0, free: 0 }; o.n++; if (!x.lock) o.free++; });
  const months = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return a.ym - b.ym; });
  const ym = m[Number(p.ym)] ? Number(p.ym) : ((months.find(function (x) { return x.free; }) || months[0] || {}).ym || 0);
  const rows = all.filter(function (x) { return x.ym === ym; }).sort(function (a, b) { return !!a.lock - !!b.lock || (a.day || a.at) - (b.day || b.at); });
  return { type: type, limit: lim, ym: ym, months: months, max: WIPE_MAX[type], word: WIPE_WORD,
    rows: rows.map(function (x) { return { id: x.id, t: x.t, s: x.s, d: x.day ? dayLabel_(x.day) : dayLabel_(fmtDate_(x.at, 'yyyyMMdd')), lock: x.lock || '', warn: x.warn || '' }; }) };
}
/** Hanya baris yang benar-benar boleh dihapus SAAT INI. */
function wipePick_(type, ids) {
  const want = {}, lim = wipeLimit_(); (Array.isArray(ids) ? ids : []).forEach(function (x) { want[String(x)] = 1; });
  return wipeRows_(type).filter(function (x) { return want[x.id] && !x.lock && x.ym <= lim; });
}

/* ---------- Excel sebelum dihapus ---------- */
function wipeCell_(v) { v = v === null || v === undefined ? '' : v; return typeof v === 'string' ? (/^[=+\-@]/.test(v) ? "'" : '') + v.slice(0, 45000) : v; }
function hWipeExport_(p, ctx) {
  wipeGuard_(ctx);
  const type = wipeType_(p.type), pick = wipePick_(type, p.ids);
  if (!pick.length) throw err_('Tidak ada data untuk diunduh', 'VALIDATION');
  const rows = [].concat.apply([], pick.map(function (x) { return x.rows; })), dt = function (t) { return Number(t) ? fmtDate_(Number(t), 'yyyy-MM-dd HH:mm') : ''; }, tabs = [];
  const add = function (name, head, list) { if (list.length) tabs.push({ name: name, rows: [head].concat(list.map(function (r) { return r.map(wipeCell_); })) }); };
  const ids = {}; rows.forEach(function (r) { ids[r.id] = r; });
  const chats = function (kind) {
    if (!moduleReady_()) return;
    add('Chat', ['Kode', 'Waktu', 'Nama', 'Pesan'], readAll_('Chats').filter(function (c) { return c.kind === kind && ids[c.refId] && !isTrue_(c.deleted); }).map(function (c) { return [ids[c.refId].code, dt(c.createdAt), c.userName, c.text]; }));
  };
  const units = function (key) { const u = {}; rows.forEach(function (r) { u[r[key]] = 1; }); return Object.keys(u); };
  const isi = function (a) { return parseJson_(a, []).map(function (x) { return (x.label || x.id || '') + ': ' + (Array.isArray(x.display || x.value) ? (x.display || x.value).join(', ') : typeof (x.display || x.value) === 'object' ? JSON.stringify(x.display || x.value) : String(x.display || x.value || '')); }).join('\n'); };
  if (type === 'req') {
    const det = {}, his = [], cek = [], os = {};
    units('ownerId').forEach(function (c) {
      uRead_(c, 'Pengajuan').forEach(function (x) { if (ids[x.id]) det[x.id] = x; });
      uRead_(c, 'Riwayat').forEach(function (h) { if (ids[h.requestId]) his.push([ids[h.requestId].code, dt(h.at), h.byName, h.action, h.status, h.note]); });
      uRead_(c, 'Checklist').forEach(function (k) { if (ids[k.requestId]) cek.push([ids[k.requestId].code, k.version, dt(k.createdAt), k.checkerName, k.letterNo, CHECK_RESULT[normResult_(k.result)] || k.result]); });
    });
    add('Pengajuan', ['Kode', 'Klien', 'Alamat klien', 'Layanan', 'Ringkasan', 'Unit Usaha', 'Unit Kerja', 'Pengaju', 'Status', 'Diajukan', 'Disetujui', 'Penyetuju', 'Selesai', 'Penyelesai', 'Dibatalkan', 'Dibatalkan oleh', 'Alasan batal', 'Isian'],
      rows.map(function (r) { const d = det[r.id] || {}; return [r.code, r.clientName, d.clientAddress, r.serviceName, r.summary, wipeCo_(r.companyId), wipeCo_(r.ownerId), r.createdByName, r.status, dt(r.createdAt), dt(r.approvedAt), r.approvedByName, dt(r.finishedAt), r.finishedByName, dt(r.cancelledAt), r.cancelByName, r.cancelNote, isi(d.answers)]; }));
    add('Riwayat', ['Kode', 'Waktu', 'Oleh', 'Aktivitas', 'Status', 'Catatan'], his);
    add('Checklist', ['Kode', 'Versi', 'Tanggal', 'Pemeriksa', 'Nomor surat', 'Hasil'], cek);
    add('Siklus', ['Kode', 'Siklus', 'Jatuh tempo', 'Berlaku sampai', 'Status'], readAll_('Cycles').filter(function (y) { return ids[y.requestId]; }).map(function (y) { return [ids[y.requestId].code, y.name, y.dueDate, y.validUntil, y.status]; }));
    const files = []; readAll_('Documents').forEach(function (d) { String(d.requestIds || '').split(',').forEach(function (k) { if (ids[k]) files.push([ids[k].code, d.name, d.uploadedByName, dt(d.createdAt)]); }); });
    add('Nama dokumen', ['Kode', 'Nama berkas', 'Diunggah oleh', 'Waktu'], files);
    readAll_('SupportOrders').forEach(function (o) { if (ids[o.reqId]) os[o.id] = o; });
    add('Pengiriman dokumen', ['Kode pengajuan', 'Kode pesanan', 'Layanan', 'Petugas', 'Status', 'Selesai'], Object.keys(os).map(function (k) { const o = os[k]; return [ids[o.reqId].code, o.code, o.serviceName, o.assigneeName, (o.status === SO.FAIL && o.stage) || o.status, dt(o.updatedAt)]; }));
    chats('req');
  } else if (type === 'so') {
    const det = {}, logs = [];
    units('supportId').forEach(function (c) {
      uRead_(c, 'Pesanan').forEach(function (x) { if (ids[x.id]) det[x.id] = x; });
      uRead_(c, 'LogProgres').forEach(function (l) { if (ids[l.orderId]) logs.push([ids[l.orderId].code, dt(l.at), l.byName, l.action, l.note]); });
    });
    add('Pesanan', ['Kode', 'Layanan', 'Klien', 'Pemesan', 'Unit pemesan', 'Petugas', 'Status', 'Dipesan', 'Jadwal', 'Terakhir', 'Titik', 'Isian'], rows.map(function (o) {
      return [o.code, o.serviceName, o.clientName, o.requesterName, wipeCo_(o.requesterCompanyId), o.assigneeName, (o.status === SO.FAIL && o.stage) || o.status, dt(o.createdAt), String(o.schedDate || o.needDate || '') + ' ' + String(o.schedTime || o.needTime || ''), dt(o.updatedAt),
        parseJson_(o.stops, []).map(function (x, i) { return (i + 1) + '. ' + (STOP_KINDS[x.kind] || '') + ' ' + ((x.loc && x.loc.text) || ''); }).join('\n'), isi((det[o.id] || {}).answers)];
    }));
    add('Riwayat', ['Kode', 'Waktu', 'Oleh', 'Aktivitas', 'Catatan'], logs);
    chats('so');
  } else if (type === 'clean') {
    add('Checklist', ['Tanggal', 'Unit', 'Petugas', 'Area', 'Status', 'Dikirim', 'Terlambat', 'Jumlah foto', 'Catatan Admin'], rows.map(function (l) { return [dayLabel_(l.day), wipeCo_(l.companyId), l.staffName, l.areaName, CLEAN_ST[l.status] || l.status, dt(l.sentAt), isTrue_(l.late) ? 'Ya' : '', Number(l.photoN) || 0, l.redoNote]; }));
    const job = []; rows.forEach(function (l) { parseJson_(l.items, []).forEach(function (i) { job.push([dayLabel_(l.day), wipeCo_(l.companyId), l.staffName, l.areaName, i.t, i.ok === undefined ? '' : i.ok ? 'Ya' : 'Tidak', i.note]); }); });
    add('Pekerjaan', ['Tanggal', 'Unit', 'Petugas', 'Area', 'Pekerjaan', 'Dikerjakan', 'Catatan petugas'], job);
  } else if (type === 'dmg') {
    add('Kerusakan', ['Dilaporkan', 'Unit', 'Lokasi', 'Kerusakan', 'Keterangan', 'Pelapor', 'Status', 'Ditangani', 'Diselesaikan oleh', 'Selesai', 'Catatan'], rows.map(function (d) { return [dt(d.createdAt), wipeCo_(d.companyId), d.place, d.title, d.note, d.byName, DMG_ST[d.status] || d.status, dt(d.takenAt), d.doneBy, dt(d.doneAt), d.doneNote]; }));
  } else if (type === 'info') {
    add('Informasi', ['Tanggal', 'Judul', 'Isi', 'Pembuat'], rows.map(function (i) { return [dt(i.createdAt), i.title, i.body, i.createdByName]; }));
  } else if (type === 'event') {
    add('Kegiatan', ['Kegiatan', 'Lokasi', 'Mulai', 'Selesai', 'Jam', 'Pembuat'], rows.map(function (e) { return [e.title, e.location, dayLabel_(e.startDay), dayLabel_(e.endDay), evTime_(e.startTime) + ' - ' + evTime_(e.endTime), e.createdByName]; }));
    add('Kehadiran', ['Kegiatan', 'Tanggal', 'Nama', 'Unit', 'Waktu scan'], readAll_('Attendance').filter(function (a) { return ids[a.eventId]; }).map(function (a) { return [ids[a.eventId].title, dayLabel_(a.day), a.userName, wipeCo_(a.companyId), dt(a.at)]; }));
  } else {
    add('Cuti', ['Tanggal', 'Nama', 'Unit', 'Jenis', 'Status', 'Catatan', 'Diputuskan oleh', 'Catatan keputusan'], rows.slice().sort(function (a, b) { return Number(a.day) - Number(b.day); }).map(function (l) { return [dayLabel_(l.day), l.userName, wipeCo_(l.companyId), LEAVE_TYPES[l.type] || l.type, lvSt_(l), l.note, l.decidedByName, l.decisionNote]; }));
  }
  log_(ctx.user.id, 'wipe_export', WIPE_TYPES[type] + ' · ' + pick.length);
  return xlsx_('Sebelum-dihapus-' + WIPE_TYPES[type].replace(/[^A-Za-z]+/g, '-') + '-' + (Number(p.ym) || 'data') + '.xlsx', tabs);
}

/* ---------- penghapusan ---------- */
/** Hapus baris spreadsheet unit per blok. Tab yang tidak ada dilewati; galat lain menghentikan proses. */
function wipeUnit_(companyId, name, pred) {
  if (!unitSs_(companyId).getSheetByName(name)) return;
  const nums = uRead_(companyId, name).filter(pred).map(function (r) { return r._row; }).sort(function (a, b) { return b - a; }), sh = uSheet_(companyId, name);
  if (nums.length) sheetRoom_(sh, sh.getLastRow() + 5);
  for (let i = 0; i < nums.length;) { let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] - 1) j++; sh.deleteRows(nums[j], j - i + 1); i = j + 1; }
  delete _unit[companyId + ':' + name];
}
function wipeDel_(table, pred) { const l = readAll_(table).filter(pred); if (l.length) deleteRows_(table, l); return l; }
function wipeSet_(rows, key) { const m = {}; rows.forEach(function (r) { m[r[key || 'id']] = 1; }); return m; }
function wipeNotifs_(prefixes, ids) { wipeDel_('Notifications', function (n) { const l = String(n.link || ''); return prefixes.some(function (p) { return l.indexOf(p) === 0 && ids[l.slice(p.length)]; }); }); }
/** Dokumen milik kunci-kunci ini: berkas bersama hanya dilepas tautannya. Mengembalikan ID berkas yang harus dibuang. */
function wipeDocs_(keys) {
  const files = [], gone = [];
  readAll_('Documents').forEach(function (d) {
    const l = String(d.requestIds || '').split(',').filter(String), left = l.filter(function (k) { return !keys[k]; });
    if (left.length === l.length) return;
    if (left.length) { d.requestIds = left.join(','); update_('Documents', d); } else { gone.push(d); if (d.fileId) files.push(d.fileId); }
  });
  if (gone.length) deleteRows_('Documents', gone);
  return files;
}
function wipeUnitDocs_(companyId, keys) {
  if (!unitSs_(companyId).getSheetByName('Dokumen')) return;
  uRead_(companyId, 'Dokumen').forEach(function (x) {
    const l = String(x.requestIds || '').split(',').filter(String), left = l.filter(function (k) { return !keys[k]; });
    if (left.length && left.length < l.length) uPatch_(companyId, 'Dokumen', x.id, { requestIds: left.join(',') });
  });
  wipeUnit_(companyId, 'Dokumen', function (x) { const l = String(x.requestIds || '').split(',').filter(String); return l.length && l.every(function (k) { return keys[k]; }); });
}
function wipeOrders_(os) {
  if (!os.length) return [];
  const ids = wipeSet_(os), keys = {}; Object.keys(ids).forEach(function (k) { keys['so:' + k] = 1; });
  const files = wipeDocs_(keys);
  Object.keys(wipeSet_(os, 'supportId')).forEach(function (c) {
    wipeUnitDocs_(c, keys);
    wipeUnit_(c, 'LogProgres', function (l) { return ids[l.orderId]; });
    wipeUnit_(c, 'Pesanan', function (x) { return ids[x.id]; });
  });
  if (moduleReady_()) wipeDel_('Chats', function (c) { return c.kind === 'so' && ids[c.refId]; });
  const drop = [];
  readAll_('Trips').forEach(function (t) {
    const l = parseJson_(t.orderIds, []), left = l.filter(function (x) { return !ids[x]; });
    if (left.length === l.length) return;
    if (left.length) { t.orderIds = JSON.stringify(left); update_('Trips', t); } else drop.push(t);
  });
  if (drop.length) { deleteRows_('Trips', drop); wipeNotifs_(['trip/'], wipeSet_(drop)); }
  bustTrips_();
  wipeNotifs_(['so/', 'chat/so/'], ids);
  wipeDel_('SupportOrders', function (o) { return ids[o.id]; });
  return files;
}
function wipeInfos_(is) {
  if (!is.length) return [];
  const ids = wipeSet_(is), keys = {}; Object.keys(ids).forEach(function (k) { keys['info:' + k] = 1; });
  const files = wipeDocs_(keys);
  wipeDel_('Infos', function (i) { return ids[i.id]; });
  return files;
}
function wipeReqs_(rs) {
  const ids = wipeSet_(rs);
  let files = wipeOrders_(readAll_('SupportOrders').filter(function (o) { return ids[o.reqId]; }));
  files = files.concat(wipeInfos_(readAll_('Infos').filter(function (i) { return i.target === 'request' && ids[String(i.targetIds)]; })), wipeDocs_(ids));
  Object.keys(wipeSet_(rs, 'ownerId')).forEach(function (c) {
    if (unitSs_(c).getSheetByName('Checklist')) uRead_(c, 'Checklist').forEach(function (k) { if (ids[k.requestId] && k.docxId) files.push(k.docxId); });
    wipeUnitDocs_(c, ids);
    ['Riwayat', 'Checklist', 'PermintaanDokumen', 'Siklus'].forEach(function (t) { wipeUnit_(c, t, function (x) { return ids[x.requestId]; }); });
    if (unitSs_(c).getSheetByName(DK_TAB)) {
      delete _dk[c];
      const sh = dkSheet_(c); sheetRoom_(sh, sh.getLastRow() + 5); dkRead_(c).filter(function (x) { return ids[x.id]; }).map(function (x) { return x._row; }).sort(function (a, b) { return b - a; }).forEach(function (n) { sh.deleteRow(n); });
      delete _dk[c];
    }
    wipeUnit_(c, 'Pengajuan', function (x) { return ids[x.id]; });
  });
  wipeDel_('Cycles', function (y) { return ids[y.requestId]; });
  wipeDel_('DocRequests', function (x) { return ids[x.requestId]; });
  wipeDel_('Actions', function (x) { return ids[x.requestId]; });
  if (moduleReady_()) wipeDel_('Chats', function (c) { return c.kind === 'req' && ids[c.refId]; });
  wipeNotifs_(['req/', 'chat/req/'], ids);
  wipeDel_('Requests', function (r) { return ids[r.id]; });
  return files;
}

/** payload: {opId, type, ids (maks. WIPE_MAX), word}. Diperiksa ulang di dalam giliran: yang berubah sejak dilihat akan dilewati. */
function hWipeRun_(p, ctx) {
  wipeGuard_(ctx);
  const type = wipeType_(p.type), ids = (Array.isArray(p.ids) ? p.ids : []).map(String);
  if (String(p.word || '').trim().toUpperCase() !== WIPE_WORD) throw err_('Ketik ' + WIPE_WORD + ' untuk konfirmasi', 'VALIDATION');
  if (!ids.length || ids.length > WIPE_MAX[type]) throw err_('Maksimal ' + WIPE_MAX[type] + ' data sekali kirim', 'VALIDATION');
  return once_(p.opId, function () {
    let files = [];
    const done = withLock_(function () {
      const pick = wipePick_(type, ids);
      if (!pick.length) return [];
      const rows = [].concat.apply([], pick.map(function (x) { return x.rows; })), set = wipeSet_(rows);
      const photos = function () { rows.forEach(function (r) { parseJson_(r.photos, []).forEach(function (x) { if (x.f) files.push(x.f); }); }); };
      if (type === 'req') files = wipeReqs_(rows);
      else if (type === 'so') files = wipeOrders_(rows);
      else if (type === 'info') files = wipeInfos_(rows);
      else if (type === 'clean') { photos(); deleteRows_('CleanLogs', rows); wipeNotifs_(['clean/'], set); cleanBust_(); }
      else if (type === 'dmg') { photos(); deleteRows_('Damages', rows); wipeNotifs_(['damage/'], set); cleanBust_(); }
      else if (type === 'event') { wipeDel_('Attendance', function (a) { return set[a.eventId]; }); deleteRows_('Events', rows); wipeNotifs_(['event/'], set); }
      else deleteRows_('Leaves', rows);
      return pick.map(function (x) { return x.id; });
    });
    files.forEach(trashFile_);   // di luar giliran, supaya pengguna lain tidak menunggu
    if (done.length) log_(ctx.user.id, 'wipe', WIPE_TYPES[type] + ' · ' + done.length + ' data · ' + files.length + ' berkas · ' + done.join(','));
    return { done: done, files: files.length };
  });
}
