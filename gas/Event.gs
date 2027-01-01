/**
 * Event.gs — Informasi Kegiatan: jadwal acara + kehadiran lewat scan QR.
 * Pembuat: Admin Finance Unit Usaha & Admin Unit Kerja. Sasaran: semua akun · Unit Usaha · personal.
 * Kalender hanya terlihat oleh yang diundang (+ pembuat & Superadmin).
 * QR: token rahasia, hanya pembuat yang bisa melihat/mencetak; berlaku untuk semua hari kegiatan
 * sampai dibuat ulang. Mengubah tanggal/jam → token baru otomatis (tanpa riwayat/catatan).
 * Scan: akun mana pun (diundang atau tidak), satu kali per hari, HANYA pada hari H (sepanjang hari, tanpa batas jam).
 * Scan di luar tanggal kegiatan ditolak; bila jadwal diubah, scan lama di luar jadwal baru tidak dihitung di rekap.
 * Rekap & unduh Excel: pembuat + Superadmin.
 * Tanggal disimpan sebagai angka yyyymmdd, jam sebagai angka HHmm (aman dari konversi otomatis Sheets).
 */
const EVENT_CREATORS = ['admin_uu', 'admin_uk', 'dir_pst', 'fin_pst'];
const EVENT_TARGETS = { all: 'Semua akun', company: 'Unit Usaha', users: 'Personal' };

function evOn_(e) { return !(e.deleted && String(e.deleted) !== 'false'); }
function evIds_(e) { return String(e.targetIds || '').split(',').filter(String); }
function evManager_(u, e) { return u.role === 'superadmin' || e.createdBy === u.id; }
function evInvited_(u, e) {
  const ids = evIds_(e);
  if (e.target === 'all') return true;
  if (e.target === 'company') return ids.indexOf(u.companyId) >= 0;
  if (e.target === 'users') return ids.indexOf(u.id) >= 0;
  return false;
}
function canSeeEvent_(u, e) { return evOn_(e) && (evManager_(u, e) || evInvited_(u, e)); }
function evInvitees_(e) {
  return readAll_('Users').filter(function (u) { return u.status === 'active' && u.role !== 'superadmin' && evInvited_(u, e); });
}
function evDays_(e) {
  const out = [];
  for (let d = Number(e.startDay); d <= Number(e.endDay) && out.length < 31; d = addDays_(d, 1)) out.push(d);
  return out;
}
function evTime_(n) { n = Number(n); return ('0' + Math.floor(n / 100)).slice(-2) + '.' + ('0' + (n % 100)).slice(-2); }
function evToken_() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let t = 'K';
  for (let i = 0; i < 7; i++) t += A.charAt(Math.floor(Math.random() * A.length));
  return t;
}
function evTargetLabel_(e) {
  const ids = evIds_(e);
  if (e.target === 'company') return ids.map(function (x) { return (company_(x) || {}).name || '?'; }).join(', ');
  if (e.target === 'users') return ids.length + ' akun';
  return EVENT_TARGETS.all;
}

function evOut_(e, u, att) {
  const mine = att.filter(function (a) { return a.eventId === e.id && a.userId === u.id; }).map(function (a) { return Number(a.day); });
  const o = {
    id: e.id, title: e.title, location: e.location, startDay: Number(e.startDay), endDay: Number(e.endDay),
    startTime: Number(e.startTime), endTime: Number(e.endTime), target: e.target, targetLabel: evTargetLabel_(e),
    ownerName: (company_(e.ownerId) || {}).name || '', createdByName: e.createdByName, createdAt: e.createdAt,
    mine: e.createdBy === u.id, manage: evManager_(u, e), invited: evInvited_(u, e), myDays: mine
  };
  if (o.manage) {
    const inv = {};
    evInvitees_(e).forEach(function (x) { inv[x.id] = 1; });
    const days = evDays_(e), rows = att.filter(function (a) { return a.eventId === e.id && days.indexOf(Number(a.day)) >= 0; });
    o.invitedCount = Object.keys(inv).length;
    o.perDay = days.map(function (d) { return rows.filter(function (a) { return Number(a.day) === d; }).length; });
    o.guests = rows.filter(function (a) { return !inv[a.userId]; }).map(function (a) { return a.userId; }).filter(function (x, i, l) { return l.indexOf(x) === i; }).length;
    if (o.mine) o.targetIds = evIds_(e);
  }
  return o;
}

/** Kalender: kegiatan yang terlihat dan bersinggungan dengan tahun yang diminta. */
function hEventList_(p, ctx) {
  const u = ctx.user;
  const year = Number(p.year) || Math.floor(todayNum_() / 10000);
  const lo = year * 10000, hi = lo + 9999;
  const att = readAll_('Attendance');
  return {
    year: year, today: todayNum_(), canCreate: EVENT_CREATORS.indexOf(u.role) >= 0,
    items: readAll_('Events').filter(function (e) { return canSeeEvent_(u, e) && Number(e.endDay) >= lo && Number(e.startDay) <= hi; })
      .sort(function (a, b) { return (Number(a.startDay) - Number(b.startDay)) || (Number(a.startTime) - Number(b.startTime)); })
      .map(function (e) { return evOut_(e, u, att); })
  };
}

/** Pilihan sasaran untuk pembuat kegiatan (tanpa "terkait pengajuan"). */
function hEventTargets_(p, ctx) {
  const u = ctx.user;
  if (EVENT_CREATORS.indexOf(u.role) < 0) throw err_('Akses ditolak', 'FORBIDDEN');
  const comps = readAll_('Companies');
  const cname = function (id) { const c = comps.find(function (x) { return x.id === id; }); return c ? c.name : ''; };
  return {
    companies: infoUnits_(u, comps),
    users: readAll_('Users').filter(function (x) { return x.status === 'active' && x.id !== u.id && x.role !== 'superadmin'; })
      .map(function (x) { return { id: x.id, name: x.name, role: (ROLE_INFO[x.role] || {}).label || x.role, company: cname(x.companyId) }; })
  };
}

function evClean_(p) {
  const title = str_(p.title, 150), location = str_(p.location, 200), target = String(p.target || '');
  const sd = Number(p.startDay), ed = Number(p.endDay || p.startDay), st = Number(p.startTime), et = Number(p.endTime);
  if (!title) throw err_('Nama acara / kegiatan wajib diisi', 'VALIDATION');
  if (!location) throw err_('Lokasi wajib diisi', 'VALIDATION');
  if (!validDay_(sd) || !validDay_(ed) || ed < sd) throw err_('Periksa tanggal kegiatan', 'VALIDATION');
  if (addDays_(sd, 29) < ed) throw err_('Kegiatan paling lama 30 hari', 'VALIDATION');
  const okT = function (t) { return t >= 0 && t <= 2359 && t % 100 < 60; };
  if (!okT(st) || !okT(et) || et <= st) throw err_('Periksa jam pelaksanaan (jam selesai setelah jam mulai)', 'VALIDATION');
  if (!EVENT_TARGETS[target]) throw err_('Pilih sasaran undangan', 'VALIDATION');
  let ids = (Array.isArray(p.targetIds) ? p.targetIds : []).map(function (x) { return str_(x, 40); }).filter(String);
  if (target === 'all') ids = [];
  if (target !== 'all' && !ids.length) throw err_('Pilih penerima undangan', 'VALIDATION');
  return { title: title, location: location, startDay: sd, endDay: ed, startTime: st, endTime: et, target: target, targetIds: ids.join(',') };
}
function evWhen_(e) {
  return (Number(e.startDay) === Number(e.endDay) ? dayLabel_(e.startDay) : dayLabel_(e.startDay) + ' – ' + dayLabel_(e.endDay)) +
    ' · ' + evTime_(e.startTime) + '–' + evTime_(e.endTime);
}

/** Buat / ubah kegiatan (hanya pembuat). Ubah tanggal/jam → QR baru, tanpa riwayat. */
function hEventSave_(p, ctx) {
  const u = ctx.user;
  if (EVENT_CREATORS.indexOf(u.role) < 0) throw err_('Hanya Admin Finance Unit Usaha, Admin Unit Kerja, dan Unit Pusat yang bisa membuat kegiatan', 'FORBIDDEN');
  return once_(p.opId, function () {
    const v = evClean_(p);
    let e, isNew = !p.id, reschedule = false, newPeople = [];
    withLock_(function () {
      const now = Date.now();
      if (isNew) {
        e = Object.assign({ id: uid_('ev'), ownerId: u.companyId || '', token: evToken_(), createdBy: u.id, createdByName: u.name, createdAt: now, updatedAt: now, deleted: '' }, v);
        insert_('Events', e);
      } else {
        e = findBy_('Events', 'id', str_(p.id, 40));
        if (!e || !evOn_(e) || e.createdBy !== u.id) throw err_('Kegiatan tidak ditemukan', 'NOT_FOUND');
        const before = {};
        evInvitees_(e).forEach(function (x) { before[x.id] = 1; });
        reschedule = ['startDay', 'endDay', 'startTime', 'endTime'].some(function (k) { return Number(e[k]) !== Number(v[k]); });
        Object.assign(e, v, { updatedAt: now });
        if (reschedule) e.token = evToken_();
        update_('Events', e);
        newPeople = evInvitees_(e).filter(function (x) { return !before[x.id]; }).map(function (x) { return x.id; });
      }
    });
    const all = evInvitees_(e).map(function (x) { return x.id; }).filter(function (id) { return id !== u.id; });
    if (isNew) notifyUsers_(all, 'Undangan kegiatan: ' + e.title, evWhen_(e) + ' · ' + e.location, 'events');
    else {
      if (reschedule) notifyUsers_(all.filter(function (id) { return newPeople.indexOf(id) < 0; }), 'Jadwal kegiatan berubah: ' + e.title, evWhen_(e) + ' · ' + e.location, 'events');
      if (newPeople.length) notifyUsers_(newPeople.filter(function (id) { return id !== u.id; }), 'Undangan kegiatan: ' + e.title, evWhen_(e) + ' · ' + e.location, 'events');
    }
    log_(u.id, isNew ? 'event_create' : 'event_update', e.id + ' · ' + e.title);
    return evOut_(e, u, readAll_('Attendance'));
  });
}

function hEventDelete_(p, ctx) {
  const u = ctx.user;
  let e, to = [];
  withLock_(function () {
    e = findBy_('Events', 'id', str_(p.id, 40));
    if (!e || !evOn_(e) || e.createdBy !== u.id) throw err_('Kegiatan tidak ditemukan', 'NOT_FOUND');
    if (Number(e.endDay) >= todayNum_()) to = evInvitees_(e).map(function (x) { return x.id; }).filter(function (id) { return id !== u.id; });   // update-92
    e.deleted = Date.now(); update_('Events', e);
  });
  if (to.length) notifyUsers_(to, 'Kegiatan dihapus: ' + e.title, evWhen_(e) + ' · ' + e.location + ' — dihapus oleh ' + u.name, 'events');
  log_(u.id, 'event_delete', p.id);
  return true;
}

/** QR kegiatan — hanya pembuat. regen: buat ulang (QR lama langsung tidak berlaku). */
function hEventQr_(p, ctx) {
  const u = ctx.user;
  let e;
  withLock_(function () {
    e = findBy_('Events', 'id', str_(p.id, 40));
    if (!e || !evOn_(e) || e.createdBy !== u.id) throw err_('QR hanya bisa dilihat oleh pembuat kegiatan', 'FORBIDDEN');
    if (p.regen || !e.token) { e.token = evToken_(); e.updatedAt = Date.now(); update_('Events', e); }
  });
  if (p.regen) log_(u.id, 'event_qr_regen', e.id);
  return { token: String(e.token), title: e.title, location: e.location, when: evWhen_(e), ownerName: (company_(e.ownerId) || {}).name || '' };
}

/** Scan kehadiran (akun mana pun). Antrean offline boleh mengirim jam scan asli (maks. 24 jam ke belakang). */
function hEventScan_(p, ctx) {
  const u = ctx.user;
  const code = String(p.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^K[A-Z0-9]{7}$/.test(code)) throw err_('Kode kegiatan tidak dikenal', 'VALIDATION');
  return once_(p.opId, function () {
    return withLock_(function () {
      const e = readAll_('Events').find(function (x) { return evOn_(x) && String(x.token) === code; });
      if (!e) throw err_('QR kegiatan tidak berlaku (sudah dibuat ulang atau kegiatan dihapus). Minta QR terbaru ke panitia.', 'VALIDATION');
      const now = Date.now(), at0 = Number(p.at);
      const at = at0 && at0 <= now + 60000 && at0 >= now - 86400000 ? Math.min(at0, now) : now;
      const day = dayNum_(new Date(at));
      if (day < Number(e.startDay) || day > Number(e.endDay))
        throw err_('QR "' + e.title + '" hanya berlaku pada hari kegiatan: ' + (Number(e.startDay) === Number(e.endDay) ? dayLabel_(e.startDay) : dayLabel_(e.startDay) + ' – ' + dayLabel_(e.endDay)) + '.', 'VALIDATION');
      const dup = readAll_('Attendance').find(function (a) { return a.eventId === e.id && a.userId === u.id && Number(a.day) === day; });
      const out = { title: e.title, location: e.location, day: day, at: dup ? Number(dup.at) : at, already: !!dup, invited: evInvited_(u, e) };
      if (!dup) insert_('Attendance', { id: uid_('at'), eventId: e.id, userId: u.id, userName: u.name, companyId: u.companyId || '', day: day, at: at });
      return out;
    });
  });
}

/** Data rekap (pembuat + Superadmin). */
function evRekap_(u, id) {
  const e = findBy_('Events', 'id', str_(id, 40));
  if (!e || !evOn_(e) || !evManager_(u, e)) throw err_('Rekap hanya untuk pembuat kegiatan dan Superadmin', 'FORBIDDEN');
  const days = evDays_(e);
  const rows = readAll_('Attendance').filter(function (a) { return a.eventId === e.id; });
  const users = {};
  readAll_('Users').forEach(function (x) { users[x.id] = x; });
  const people = [];
  const seen = {};
  const add = function (uid, name, companyId, guest) {
    if (seen[uid]) return;
    const x = users[uid] || {};
    seen[uid] = people.length;
    people.push({ userId: uid, name: x.name || name, unit: (company_(x.companyId || companyId) || {}).name || '', role: (ROLE_INFO[x.role] || {}).label || '', guest: guest, days: {} });
  };
  evInvitees_(e).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }).forEach(function (x) { add(x.id, x.name, x.companyId, false); });
  // hanya scan pada hari kegiatan (scan lama di luar jadwal baru tidak dihitung)
  rows.filter(function (a) { return days.indexOf(Number(a.day)) >= 0; }).sort(function (a, b) { return Number(a.at) - Number(b.at); }).forEach(function (a) {
    add(a.userId, a.userName, a.companyId, true);
    people[seen[a.userId]].days[Number(a.day)] = Number(a.at);
  });
  return { event: { id: e.id, title: e.title, location: e.location, when: evWhen_(e), startDay: Number(e.startDay), endDay: Number(e.endDay) }, days: days, people: people };
}
function hEventRekap_(p, ctx) { return evRekap_(ctx.user, p.id); }

function hEventExport_(p, ctx) {
  const r = evRekap_(ctx.user, p.id);
  const hm = function (ms) { return Utilities.formatDate(new Date(Number(ms)), tz_(), 'HH.mm'); };
  const head = ['No', 'Nama', 'Unit', 'Peran', 'Keterangan'].concat(r.days.map(dayLabel_)).concat(['Jumlah hadir']);
  const rows = [head];
  r.people.forEach(function (x, i) {
    const n = r.days.filter(function (d) { return x.days[d]; }).length;
    rows.push([i + 1, x.name, x.unit, x.role, x.guest ? 'Tidak diundang (tamu)' : 'Diundang']
      .concat(r.days.map(function (d) { return x.days[d] ? hm(x.days[d]) : ''; }))
      .concat([n]));
  });
  const total = ['', 'Total hadir', '', '', ''].concat(r.days.map(function (d) { return r.people.filter(function (x) { return x.days[d]; }).length; }));
  rows.push([]); rows.push(total);
  const info = [['Kegiatan', r.event.title], ['Lokasi', r.event.location], ['Waktu', r.event.when],
    ['Diundang', r.people.filter(function (x) { return !x.guest; }).length], ['Tamu (tidak diundang)', r.people.filter(function (x) { return x.guest; }).length],
    ['Diunduh', Utilities.formatDate(new Date(), tz_(), 'dd MMM yyyy HH.mm') + ' oleh ' + ctx.user.name]];
  const safe = String(r.event.title).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'Kegiatan';
  log_(ctx.user.id, 'event_export', r.event.id);
  return xlsx_('Rekap-Kehadiran-' + safe + '.xlsx', [{ name: 'Kehadiran', rows: rows }, { name: 'Info kegiatan', rows: info }]);
}
