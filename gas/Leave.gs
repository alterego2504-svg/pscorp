/**
 * Leave.gs — Izin & Cuti.
 * Jenis: cuti (perlu persetujuan, memotong saldo 12/tahun, diajukan ≥ H+3 kalender),
 *        sakit (pencatatan, boleh mundur, notifikasi ke penyetuju),
 *        khusus = izin penugasan khusus (pencatatan, hari ini/ke depan, notifikasi).
 * Tanggal disimpan sebagai angka yyyymmdd (aman dari konversi tanggal otomatis Sheets).
 * Penyetuju: Marketing/Admin UU → Direktur UU (anak perusahaan: direktur induk); Admin UK → Direktur UK;
 *            Tim US → Admin US. Direktur & Admin US tidak mengajukan cuti.
 */
const LEAVE_TYPES = { cuti: 'Cuti', sakit: 'Sakit', khusus: 'Izin khusus' };
const LEAVE_APPLY = ['marketing', 'admin_uu', 'admin_uk', 'team_us', 'kreatif_us', 'marketing_uk', 'fin_uk', 'fin_pst', 'ga_uk', 'ga_uu'];
const LEAVE_APPROVE = ['dir_uu', 'dir_uk', 'admin_us', 'dir_pst'];

/** update-92: cuti yang tidak diputuskan sampai tanggalnya lewat = Terlewat (dihitung saat dibaca; tidak memotong saldo). */
function lvPend_(l) { return l.status === 'pending' && Number(l.day) >= todayNum_(); }
function lvSt_(l) { return l.status === 'pending' && !lvPend_(l) ? 'expired' : l.status; }

function leaveQuota_() { return Number(getSettings_().leaveQuota) || 12; }
function dayNum_(d) { return Number(Utilities.formatDate(d, tz_(), 'yyyyMMdd')); }
function todayNum_() { return dayNum_(new Date()); }
function dayDate_(n) { n = Number(n); return new Date(Date.UTC(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100, 12)); }
function addDays_(n, k) { const d = dayDate_(n); d.setUTCDate(d.getUTCDate() + k); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
function isWeekday_(n) { const w = dayDate_(n).getUTCDay(); return w >= 1 && w <= 5; }
function validDay_(n) { n = Number(n); const d = dayDate_(n); return n > 20000101 && n < 21000101 && d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate() === n; }
const BULAN_ = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
function dayLabel_(n) { n = Number(n); return (n % 100) + ' ' + BULAN_[Math.floor(n / 100) % 100 - 1] + ' ' + Math.floor(n / 10000); }
function daysLabel_(days) {
  days = days.slice().sort();
  if (days.length <= 3) return days.map(dayLabel_).join(', ');
  return dayLabel_(days[0]) + ' – ' + dayLabel_(days[days.length - 1]) + ' (' + days.length + ' hari)';
}

/** Penyetuju untuk akun pengaju (daftar user id aktif). */
function leaveApprovers_(a) {
  return usersWhere_(function (u) {
    if (a.role === 'marketing' || a.role === 'admin_uu' || a.role === 'ga_uu') return u.role === 'dir_uu' && u.companyId === approverCompanyId_(a.companyId);
    if (a.role === 'fin_pst') return u.role === 'dir_pst' && u.companyId === a.companyId;
    if (a.role === 'admin_uk' || a.role === 'marketing_uk' || a.role === 'fin_uk' || a.role === 'ga_uk') return u.role === 'dir_uk' && u.companyId === a.companyId;
    if (a.role === 'team_us' || a.role === 'kreatif_us') return u.role === 'admin_us' && u.companyId === a.companyId;
    return false;
  });
}
function isLeaveApproverOf_(u, a) {
  if (!a || LEAVE_APPLY.indexOf(a.role) < 0) return false;
  if (u.role === 'dir_uu') return (a.role === 'marketing' || a.role === 'admin_uu' || a.role === 'ga_uu') && approverCompanyId_(a.companyId) === u.companyId;
  if (u.role === 'dir_uk') return (a.role === 'admin_uk' || a.role === 'marketing_uk' || a.role === 'fin_uk' || a.role === 'ga_uk') && a.companyId === u.companyId;
  if (u.role === 'dir_pst') return a.role === 'fin_pst' && a.companyId === u.companyId;
  if (u.role === 'admin_us') return (a.role === 'team_us' || a.role === 'kreatif_us') && a.companyId === u.companyId;
  return false;
}
/** Akun yang kalendernya terlihat oleh u: rekan satu unit (sesama pengaju) + yang ia setujui. */
function leaveScopeUsers_(u) {
  return readAll_('Users').filter(function (a) {
    if (LEAVE_APPLY.indexOf(a.role) < 0) return false;
    if (u.role === 'superadmin') return true;
    if (isLeaveApproverOf_(u, a)) return true;
    return LEAVE_APPLY.indexOf(u.role) >= 0 && a.companyId === u.companyId;
  });
}

function leaveOut_(l, u, users) {
  const own = l.userId === u.id, appr = u.role === 'superadmin' || isLeaveApproverOf_(u, users[l.userId]);
  return { id: l.id, batchId: l.batchId, userId: l.userId, userName: l.userName, type: l.type, day: Number(l.day), status: lvSt_(l),
    note: own || appr ? l.note : '', decisionNote: own || appr ? l.decisionNote : '', decidedByName: l.decidedByName || '', decidedAt: l.decidedAt || '',
    createdAt: l.createdAt, mine: own, canDecide: appr && u.role !== 'superadmin' && lvPend_(l),
    canRevoke: appr && u.role !== 'superadmin' && l.type === 'cuti' && l.status === 'approved' && Number(l.day) >= todayNum_() };
}

function leaveSaldo_(userId, year) {
  const lo = year * 10000, hi = lo + 9999;
  let used = 0, held = 0;
  readAll_('Leaves').forEach(function (l) {
    if (l.userId !== userId || l.type !== 'cuti' || Number(l.day) < lo || Number(l.day) > hi) return;
    if (l.status === 'approved') used++; else if (lvPend_(l)) held++;
  });
  const q = leaveQuota_();
  return { quota: q, used: used, held: held, left: q - used - held };
}

function hLeaveList_(p, ctx) {
  const u = ctx.user;
  const year = Number(p.year) || Math.floor(todayNum_() / 10000);
  const scope = leaveScopeUsers_(u);
  const users = {}; readAll_('Users').forEach(function (x) { users[x.id] = x; });
  const ids = {}; scope.forEach(function (a) { ids[a.id] = 1; });
  const lo = (year - 1) * 10000 + 1200, hi = (year + 1) * 10000 + 199;   // tahun + tepi bulan sebelah
  const items = readAll_('Leaves').filter(function (l) { return ids[l.userId] && Number(l.day) >= lo && Number(l.day) <= hi && l.status !== 'cancelled'; })
    .map(function (l) { return leaveOut_(l, u, users); });
  // antrean persetujuan (semua tahun)
  const pending = u.role === 'superadmin' ? [] : readAll_('Leaves').filter(function (l) { return lvPend_(l) && isLeaveApproverOf_(u, users[l.userId]); })
    .map(function (l) { return leaveOut_(l, u, users); });
  return {
    year: year, today: todayNum_(), canApply: LEAVE_APPLY.indexOf(u.role) >= 0,
    canApprove: LEAVE_APPROVE.indexOf(u.role) >= 0 || u.role === 'superadmin', canExport: LEAVE_APPROVE.indexOf(u.role) >= 0 || u.role === 'superadmin',
    saldo: LEAVE_APPLY.indexOf(u.role) >= 0 ? leaveSaldo_(u.id, year) : null,
    people: scope.filter(function (a) { return a.status === 'active'; }).map(function (a) { return { id: a.id, name: a.name, company: (company_(a.companyId) || {}).name || '' }; }),
    items: items, pending: pending
  };
}

function hLeaveCreate_(p, ctx) {
  const u = ctx.user;
  if (LEAVE_APPLY.indexOf(u.role) < 0) throw err_('Akun Anda tidak mengajukan cuti lewat aplikasi', 'FORBIDDEN');
  return once_(p.opId, function () {
    const type = String(p.type || '');
    if (!LEAVE_TYPES[type]) throw err_('Pilih jenis: cuti, sakit, atau izin khusus', 'VALIDATION');
    const days = (Array.isArray(p.days) ? p.days : []).map(Number).filter(function (n, i, a) { return validDay_(n) && a.indexOf(n) === i; }).sort();
    if (!days.length) throw err_('Pilih tanggal', 'VALIDATION');
    if (days.length > 31) throw err_('Maksimal 31 tanggal sekali ajuan', 'VALIDATION');
    const note = str_(p.note, 500);
    const today = todayNum_();
    days.forEach(function (d) {
      if (!isWeekday_(d)) throw err_(dayLabel_(d) + ' bukan hari kerja (Senin–Jumat)', 'VALIDATION');
      const hol = holMap_(u.companyId)[d];
      if (hol) throw err_(dayLabel_(d) + ' adalah hari libur (' + hol + ')', 'VALIDATION');
      if (type === 'cuti' && d < addDays_(today, 3)) throw err_('Cuti diajukan paling lambat 3 hari sebelumnya (paling cepat ' + dayLabel_(addDays_(today, 3)) + ')', 'VALIDATION');
      if (type === 'khusus' && d < today) throw err_('Izin khusus diajukan untuk hari ini atau ke depan', 'VALIDATION');
      if (type === 'sakit' && d > today) throw err_('Izin sakit dicatat untuk hari ini atau hari yang sudah lewat', 'VALIDATION');
    });
    return withLock_(function () {
      const mine = readAll_('Leaves').filter(function (l) { return l.userId === u.id && (lvPend_(l) || l.status === 'approved' || l.status === 'recorded'); });
      days.forEach(function (d) {
        const ex = mine.find(function (l) { return Number(l.day) === d; });
        if (ex) throw err_(dayLabel_(d) + ' sudah tercatat sebagai ' + LEAVE_TYPES[ex.type], 'VALIDATION');
      });
      if (type === 'cuti') {
        const byYear = {};
        days.forEach(function (d) { const y = Math.floor(d / 10000); byYear[y] = (byYear[y] || 0) + 1; });
        Object.keys(byYear).forEach(function (y) {
          const s = leaveSaldo_(u.id, Number(y));
          if (s.left <= 0) throw err_('Saldo cuti ' + y + ' sudah habis. Saldo kembali menjadi ' + s.quota + ' hari pada 1 Januari.', 'VALIDATION');
          if (byYear[y] > s.left) throw err_('Saldo cuti ' + y + ' tidak cukup: sisa ' + s.left + ' hari, diajukan ' + byYear[y] + ' hari', 'VALIDATION');
        });
      }
      const batch = uid_('lb'), now = Date.now();
      const rows = days.map(function (d) {
        return { id: uid_('lv'), batchId: batch, userId: u.id, userName: u.name, companyId: u.companyId, type: type, day: d,
          status: type === 'cuti' ? 'pending' : 'recorded', note: note, createdAt: now };
      });
      insertMany_('Leaves', rows);
      // pengingat: sudah ada cuti di bulan yang sama
      let warn = '';
      if (type === 'cuti') {
        const months = {};
        mine.filter(function (l) { return l.type === 'cuti'; }).forEach(function (l) { months[Math.floor(Number(l.day) / 100)] = (months[Math.floor(Number(l.day) / 100)] || 0) + 1; });
        const hit = days.filter(function (d) { return months[Math.floor(d / 100)]; });
        const multi = {}; days.forEach(function (d) { multi[Math.floor(d / 100)] = (multi[Math.floor(d / 100)] || 0) + 1; });
        if (hit.length || Object.keys(multi).some(function (m) { return multi[m] > 1; })) warn = ' · lebih dari 1 hari cuti dalam sebulan';
      }
      const apprs = leaveApprovers_(u);
      const t = type === 'cuti' ? 'Pengajuan cuti: ' + u.name : (type === 'sakit' ? 'Izin sakit: ' : 'Izin khusus: ') + u.name;
      notifyUsers_(apprs, t, daysLabel_(days) + warn + (note ? ' — ' + note.slice(0, 100) : ''), 'leave');
      log_(u.id, 'leave_create', type + ' ' + days.join(','));
      return { batchId: batch, days: days, status: rows[0].status, saldo: leaveSaldo_(u.id, Math.floor(days[0] / 10000)), approvers: apprs.length };
    });
  });
}

function hLeaveDecide_(p, ctx) {
  const u = ctx.user;
  if (LEAVE_APPROVE.indexOf(u.role) < 0) throw err_('Hanya penyetuju yang bisa memutuskan', 'FORBIDDEN');
  return once_(p.opId, function () {
    const approve = !!p.approve, note = str_(p.note, 500);
    if (!approve && !note) throw err_('Tuliskan alasan penolakan', 'VALIDATION');
    return withLock_(function () {
      const users = {}; readAll_('Users').forEach(function (x) { users[x.id] = x; });
      const ids = (Array.isArray(p.ids) ? p.ids : []).map(String);
      const list = readAll_('Leaves').filter(function (l) {
        return lvPend_(l) && (ids.length ? ids.indexOf(l.id) >= 0 : l.batchId === String(p.batchId || '')) && isLeaveApproverOf_(u, users[l.userId]);
      });
      if (!list.length) throw err_('Pengajuan tidak ditemukan atau sudah diputuskan', 'NOT_FOUND');
      const now = Date.now();
      list.forEach(function (l) {
        l.status = approve ? 'approved' : 'rejected'; l.decidedBy = u.id; l.decidedByName = u.name + ' (' + ((ROLE_INFO[u.role] || {}).label || u.role) + ')';
        l.decidedAt = now; l.decisionNote = note; update_('Leaves', l);
      });
      const byUser = {};
      list.forEach(function (l) { (byUser[l.userId] = byUser[l.userId] || []).push(Number(l.day)); });
      Object.keys(byUser).forEach(function (uid) {
        notifyUsers_([uid], approve ? 'Cuti disetujui' : 'Cuti ditolak', daysLabel_(byUser[uid]) + ' · oleh ' + u.name + (note ? ' — ' + note.slice(0, 100) : ''), 'leave');
      });
      log_(u.id, approve ? 'leave_approve' : 'leave_reject', list.map(function (l) { return l.id; }).join(','));
      return { count: list.length };
    });
  });
}

function hLeaveCancel_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    const ids = (Array.isArray(p.ids) ? p.ids : [p.id]).map(String);
    const today = todayNum_();
    const list = readAll_('Leaves').filter(function (l) { return ids.indexOf(l.id) >= 0 && l.userId === u.id; });
    if (!list.length) throw err_('Data tidak ditemukan', 'NOT_FOUND');
    list.forEach(function (l) {
      if (['rejected', 'cancelled', 'expired'].indexOf(lvSt_(l)) >= 0) throw err_('Sudah tidak aktif', 'VALIDATION');
      if (l.type === 'cuti' && l.status === 'approved' && Number(l.day) <= today) throw err_('Cuti yang sudah berjalan tidak bisa dibatalkan', 'VALIDATION');
    });
    const wasApproved = list.filter(function (l) { return l.status === 'approved'; }).map(function (l) { return Number(l.day); });
    list.forEach(function (l) { l.status = 'cancelled'; l.cancelledAt = Date.now(); update_('Leaves', l); });
    const apprs = leaveApprovers_(u);
    notifyUsers_(apprs, LEAVE_TYPES[list[0].type] + ' dibatalkan: ' + u.name, daysLabel_(list.map(function (l) { return Number(l.day); })), 'leave');
    log_(u.id, 'leave_cancel', ids.join(','));
    return { count: list.length, refunded: wasApproved.length };
  });
}

/** update-92: penyetuju membatalkan persetujuan cuti untuk hari yang belum lewat. Saldo kembali. payload: {opId, ids, note} */
function hLeaveRevoke_(p, ctx) {
  const u = ctx.user;
  if (LEAVE_APPROVE.indexOf(u.role) < 0) throw err_('Hanya penyetuju yang bisa membatalkan persetujuan', 'FORBIDDEN');
  return once_(p.opId, function () {
    const note = str_(p.note, 500);
    if (!note) throw err_('Alasan wajib diisi', 'VALIDATION');
    return withLock_(function () {
      const ids = (Array.isArray(p.ids) ? p.ids : []).map(String), today = todayNum_(), now = Date.now(), by = {};
      const list = readAll_('Leaves').filter(function (l) {
        return ids.indexOf(l.id) >= 0 && l.type === 'cuti' && l.status === 'approved' && isLeaveApproverOf_(u, getUser_(l.userId));
      });
      if (!list.length) throw err_('Cuti tidak ditemukan atau sudah berubah', 'NOT_FOUND');
      if (list.some(function (l) { return Number(l.day) < today; })) throw err_('Cuti yang sudah lewat tidak bisa dibatalkan', 'VALIDATION');
      list.forEach(function (l) {
        l.status = 'rejected'; l.decidedBy = u.id; l.decidedByName = u.name + ' (' + ((ROLE_INFO[u.role] || {}).label || u.role) + ')';
        l.decidedAt = now; l.decisionNote = 'Persetujuan dibatalkan: ' + note; update_('Leaves', l);
        (by[l.userId] = by[l.userId] || []).push(Number(l.day));
      });
      Object.keys(by).forEach(function (id) { notifyUsers_([id], 'Persetujuan cuti dibatalkan', daysLabel_(by[id]) + ' · oleh ' + u.name + ' — ' + note.slice(0, 100), 'leave'); });
      log_(u.id, 'leave_revoke', list.map(function (l) { return l.id; }).join(','));
      return { count: list.length };
    });
  });
}

/** Rekap Excel: Direktur (unitnya), Admin US (Tim US), Superadmin (semua). */
function hLeaveExport_(p, ctx) {
  const u = ctx.user;
  if (LEAVE_APPROVE.indexOf(u.role) < 0 && u.role !== 'superadmin') throw err_('Akses ditolak', 'FORBIDDEN');
  const year = Number(p.year) || Math.floor(todayNum_() / 10000);
  const people = leaveScopeUsers_(u).filter(function (a) { return u.role === 'superadmin' || isLeaveApproverOf_(u, a); });
  const ids = {}; people.forEach(function (a) { ids[a.id] = a; });
  const lo = year * 10000, hi = lo + 9999;
  const ls = readAll_('Leaves').filter(function (l) { return ids[l.userId] && Number(l.day) >= lo && Number(l.day) <= hi && l.status !== 'cancelled'; });
  const sum = [['Nama', 'Unit', 'Cuti disetujui', 'Cuti menunggu', 'Sisa saldo', 'Sakit (hari)', 'Izin khusus (hari)'].concat(BULAN_.map(function (b) { return 'Cuti ' + b; }))];
  people.forEach(function (a) {
    const mine = ls.filter(function (l) { return l.userId === a.id; });
    const s = leaveSaldo_(a.id, year);
    const perM = BULAN_.map(function (b, i) { return mine.filter(function (l) { return l.type === 'cuti' && l.status === 'approved' && Math.floor(Number(l.day) / 100) % 100 === i + 1; }).length; });
    sum.push([a.name, (company_(a.companyId) || {}).name || '', s.used, s.held, s.left,
      mine.filter(function (l) { return l.type === 'sakit'; }).length, mine.filter(function (l) { return l.type === 'khusus'; }).length].concat(perM));
  });
  const det = [['Tanggal', 'Nama', 'Unit', 'Jenis', 'Status', 'Catatan', 'Diputuskan oleh', 'Catatan keputusan']];
  const ST_ = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', recorded: 'Tercatat', expired: 'Terlewat' };
  ls.sort(function (a, b) { return Number(a.day) - Number(b.day); }).forEach(function (l) {
    const a = ids[l.userId];
    det.push([dayLabel_(l.day), l.userName, (company_(a.companyId) || {}).name || '', LEAVE_TYPES[l.type] || l.type, ST_[lvSt_(l)] || l.status, l.note || '', l.decidedByName || '', l.decisionNote || '']);
  });
  return xlsx_('Rekap-Cuti-' + year + '.xlsx', [{ name: 'Ringkasan ' + year, rows: sum }, { name: 'Rincian', rows: det }]);
}

/** Buat file .xlsx dari beberapa tabel (lewat Google Sheets sementara). */
function xlsx_(fileName, tabs) {
  const tmp = SpreadsheetApp.create('Rekap PSCorp ' + Date.now());
  try {
    tabs.forEach(function (t, i) {
      const sh = i === 0 ? tmp.getSheets()[0] : tmp.insertSheet();
      sh.setName(t.name);
      const w = t.rows[0].length;
      const rows = t.rows.map(function (r) { return r.concat(Array(Math.max(0, w - r.length)).fill('')).slice(0, w); });
      sh.getRange(1, 1, rows.length, w).setValues(rows);
      sh.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#e8eef6');
      sh.setFrozenRows(1);
      sh.autoResizeColumns(1, w);
    });
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw err_('Ekspor gagal (' + res.getResponseCode() + ')');
    return { name: fileName, data: Utilities.base64Encode(res.getContent()), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  } finally {
    DriveApp.getFileById(tmp.getId()).setTrashed(true);
  }
}

/** Untuk MyTask: cuti yang menunggu keputusan u. */
function leaveTasks_(u) {
  if (LEAVE_APPROVE.indexOf(u.role) < 0 || !moduleReady_()) return [];
  const users = {}; readAll_('Users').forEach(function (x) { users[x.id] = x; });
  const by = {};
  readAll_('Leaves').filter(function (l) { return lvPend_(l) && isLeaveApproverOf_(u, users[l.userId]); }).forEach(function (l) {
    const b = by[l.batchId] = by[l.batchId] || { name: l.userName, days: [], at: l.createdAt };
    b.days.push(Number(l.day));
  });
  return Object.keys(by).map(function (k) { return { type: 'cuti', title: 'Setujui cuti: ' + by[k].name, sub: daysLabel_(by[k].days), link: 'leave', at: by[k].at }; });
}
