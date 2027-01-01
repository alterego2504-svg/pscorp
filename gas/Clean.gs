/**
 * Clean.gs — GA (OB & Cleaning Service), update-84.
 * Form checklist per area (CleanAreas) → tugas harian otomatis setiap hari kerja (CleanLogs) → laporan GA (centang + foto kamera).
 * Laporan kerusakan (Damages): baru → ditangani → selesai.
 * Status tugas: belum | selesai | ulang (diminta ulang) | terlewat (tidak dikirim sampai hari berakhir) | kosong (petugas tidak masuk & tidak dialihkan).
 * Foto hanya disimpan CLEAN_PHOTO_DAYS hari; catatannya tetap ada untuk rekap.
 * Pengelola: Admin Unit Kerja, Admin Finance Unit Usaha (termasuk anak perusahaan). Direktur hanya melihat.
 */
const R_GA = ['ga_uk', 'ga_uu'];
const R_CLEAN_ADM = ['admin_uk', 'admin_uu'];
const R_CLEAN = ['ga_uk', 'ga_uu', 'admin_uk', 'admin_uu', 'dir_uk', 'dir_uu'];
const CLEAN_PHOTO_DAYS = 7, CLEAN_PHOTO_MAX = 4;
const CLEAN_ST = { belum: 'Belum', selesai: 'Selesai', ulang: 'Diminta ulang', terlewat: 'Terlewat', kosong: 'Tanpa petugas' };
const DMG_ST = { baru: 'Baru', proses: 'Ditangani', selesai: 'Selesai', ditolak: 'Ditolak' };
function dmgClosed_(d) { return d.status === 'selesai' || d.status === 'ditolak'; }   // update-92

/* ---------- lingkup ---------- */
function cleanScope_(u) {
  if (u.role === 'admin_uu' || u.role === 'dir_uu') return readAll_('Companies').filter(function (c) { return c.status !== 'disabled' && (c.id === u.companyId || c.parentId === u.companyId); }).map(function (c) { return c.id; });
  return R_CLEAN.indexOf(u.role) >= 0 ? [u.companyId] : [];
}
function cleanCan_(u, companyId) { return R_CLEAN_ADM.indexOf(u.role) >= 0 && cleanScope_(u).indexOf(companyId) >= 0; }
function cleanManagers_(companyId) {
  const c = company_(companyId) || {};
  return usersWhere_(function (x) { return (x.role === 'admin_uk' && x.companyId === companyId) || (x.role === 'admin_uu' && (x.companyId === companyId || x.companyId === c.parentId)); });
}
/** GA yang bisa ditugaskan di satu unit: GA unit itu + GA induknya. */
function cleanStaff_(companyId) {
  const c = company_(companyId) || {};
  return readAll_('Users').filter(function (x) { return x.status === 'active' && R_GA.indexOf(x.role) >= 0 && (x.companyId === companyId || (c.parentId && x.companyId === c.parentId)); });
}
function cleanAway_(day) {
  const m = {};
  readAll_('Leaves').forEach(function (l) { if (Number(l.day) === day && (l.status === 'approved' || l.status === 'recorded')) m[l.userId] = LEAVE_TYPES[l.type] || 'Cuti'; });
  return m;
}
function cleanWeekday_(day) { return dayDate_(day).getUTCDay(); }
function cleanNow_() { return Utilities.formatDate(new Date(), tz_(), 'HH:mm'); }

/* ---------- ringkasan hari ini di cache, supaya sinkron tidak membaca seluruh catatan ---------- */
function cleanBust_() { CacheService.getScriptCache().removeAll(['clean_day', 'clean_dmg2']); }
function cleanDay_() {
  const c = CacheService.getScriptCache(), today = todayNum_();
  try { const v = JSON.parse(c.get('clean_day') || 'null'); if (v && v.day === today) return v.logs; } catch (e) { /* baca ulang */ }
  const logs = readAll_('CleanLogs').filter(function (l) { return Number(l.day) === today; })
    .map(function (l) { return { id: l.id, c: l.companyId, s: l.staffId, n: l.areaName, st: l.status, due: l.dueTime || '', k: parseJson_(l.items, []).length, note: String(l.redoNote || '').slice(0, 100) }; });
  try { c.put('clean_day', JSON.stringify({ day: today, logs: logs }), 1800); } catch (e) { /* terlalu besar */ }
  return logs;
}
function cleanDmg_() {
  const c = CacheService.getScriptCache();
  try { const v = JSON.parse(c.get('clean_dmg2') || 'null'); if (v) return v; } catch (e) { /* baca ulang */ }
  const list = readAll_('Damages').filter(function (d) { return d.status === 'baru' || d.status === 'proses'; }).map(function (d) { return { id: d.id, st: d.status, c: d.companyId, t: d.title, p: d.place, b: d.byName, at: d.createdAt }; });
  try { c.put('clean_dmg2', JSON.stringify(list), 1800); } catch (e) { /* terlalu besar */ }
  return list;
}

/** Untuk MyTask. */
function cleanTasks_(u) {
  if (R_CLEAN.indexOf(u.role) < 0 || !moduleReady_()) return [];
  if (R_GA.indexOf(u.role) >= 0) {
    const off = !!cleanAway_(todayNum_())[u.id];   // update-92: petugas yang cuti tidak ditagih tugas harian
    return cleanDay_().filter(function (l) { return !off && l.s === u.id && (l.st === 'belum' || l.st === 'ulang'); }).map(function (l) {
      return { type: 'bersih', title: (l.st === 'ulang' ? 'Ulangi: ' : '') + l.n, sub: l.st === 'ulang' ? l.note : l.k + ' pekerjaan' + (l.due ? ' · sebelum ' + l.due.replace(':', '.') : ''), link: 'clean/' + l.id, at: 0 };
    }).concat(cleanDmg_().filter(function (d) { return d.st === 'proses' && dmgTeam_(u, d.c); }).map(function (d) { return { type: 'rusak', title: 'Tangani: ' + d.t, sub: d.p, link: 'damage/' + d.id, at: Number(d.at) || 0 }; }));
  }
  if (R_CLEAN_ADM.indexOf(u.role) < 0) return [];
  const ids = cleanScope_(u), out = [], away = cleanAway_(todayNum_()), by = {};
  cleanDay_().forEach(function (l) { if (ids.indexOf(l.c) >= 0 && l.st === 'belum' && away[l.s]) by[l.s] = (by[l.s] || 0) + 1; });
  Object.keys(by).forEach(function (id) { out.push({ type: 'bersih', title: 'Alihkan ' + by[id] + ' area kebersihan', sub: (getUser_(id) || {}).name + ' · ' + away[id], link: 'clean', at: 0 }); });
  cleanDmg_().filter(function (d) { return d.st === 'baru' && ids.indexOf(d.c) >= 0; }).forEach(function (d) { out.push({ type: 'rusak', title: 'Kerusakan: ' + d.t, sub: d.p + ' · ' + d.b, link: 'damage/' + d.id, at: Number(d.at) || 0 }); });
  return out;
}

/* ---------- tugas harian otomatis ---------- */
function cleanLogOf_(a, day) {
  const s = getUser_(a.staffId) || {};
  return { id: a.id + '_' + day, areaId: a.id, companyId: a.companyId, day: day, areaName: a.name, staffId: a.staffId, staffName: s.name || '', status: 'belum',
    items: JSON.stringify(parseJson_(a.items, []).map(function (t) { return { t: t }; })), photos: '[]', photoN: 0, minPhoto: Number(a.minPhoto) || 1, dueTime: a.dueTime || '', redoN: 0, createdAt: Date.now() };
}
function cleanDue_(a, day) { return !isTrue_(a.deleted) && parseJson_(a.days, []).indexOf(cleanWeekday_(day)) >= 0 && isWorkDay_(day, a.companyId) && (company_(a.companyId) || {}).status !== 'disabled'; }
/** Tutup hari yang sudah lewat lalu buat tugas hari ini. Aman dipanggil berkali-kali. */
function cleanEnsure_(force) {
  const c = CacheService.getScriptCache(), today = todayNum_();
  if (!force && c.get('clean_gen') === String(today)) return;
  withLock_(function () {
    const logs = readAll_('CleanLogs'), have = {}, away = {};
    logs.filter(function (l) { return Number(l.day) < today && (l.status === 'belum' || l.status === 'ulang'); }).forEach(function (l) {
      const d = Number(l.day), s = getUser_(l.staffId);
      if (!away[d]) away[d] = cleanAway_(d);
      l.status = l.status === 'belum' && (away[d][l.staffId] || !s || s.status !== 'active') ? 'kosong' : 'terlewat';
      update_('CleanLogs', l);
    });
    readAll_('CleanLogs').forEach(function (l) { if (Number(l.day) === today) have[l.areaId] = 1; });
    insertMany_('CleanLogs', readAll_('CleanAreas').filter(function (a) { return !have[a.id] && cleanDue_(a, today); }).map(function (a) { return cleanLogOf_(a, today); }));
    cleanBust_();
  });
  c.put('clean_gen', String(today), 21600);
}
/** Form berubah → tugas hari ini yang belum dikirim ikut menyesuaikan. */
function cleanSyncArea_(a) {
  const today = todayNum_(), l = findBy_('CleanLogs', 'id', a.id + '_' + today), due = cleanDue_(a, today);
  if (!l) { if (due) insert_('CleanLogs', cleanLogOf_(a, today)); }
  else if (l.status === 'belum') {
    if (!due) deleteRows_('CleanLogs', [l]);
    else update_('CleanLogs', Object.assign(l, cleanLogOf_(a, today)));
  }
}
function cleanDaily_() {
  if (!moduleReady_()) return;
  cleanEnsure_(true);
  cleanPurgePhotos_();
}

/* ---------- foto ---------- */
function cleanFolder_(companyId) {
  const c = company_(companyId) || {}, props = PropertiesService.getScriptProperties();
  if (c.driveFolderId) {
    const root = DriveApp.getFolderById(c.driveFolderId), it = root.getFoldersByName('Kebersihan');
    return it.hasNext() ? it.next() : root.createFolder('Kebersihan');
  }
  let id = props.getProperty('CLEAN_FOLDER_ID');
  if (!id) { id = DriveApp.createFolder('PSCorp - Kebersihan (7 hari)').getId(); props.setProperty('CLEAN_FOLDER_ID', id); }
  return DriveApp.getFolderById(id);
}
/** list: [{d: base64 jpeg, t: gambar kecil (data URL), at}] → [{f, t, at, s}] ; s = 1 bila berkas milik akun server. */
function cleanSavePhotos_(companyId, list, label) {
  const out = [];
  try {
    list.forEach(function (x, i) {
      const bytes = Utilities.base64Decode(String(x.d || ''));
      if (!bytes.length || bytes.length > 2 * 1048576) throw err_('Foto maksimal 2 MB', 'VALIDATION');
      const name = (label + '_' + (i + 1) + '_' + Date.now() + '.jpg').replace(/[\\/:*?"<>|]/g, '-'), blob = Utilities.newBlob(bytes, 'image/jpeg', name);
      const p = { at: Number(x.at) || Date.now(), t: /^data:image\/(jpeg|webp);base64,/.test(x.t || '') && x.t.length < 7000 ? x.t : '' };
      if (storeOf_(companyId)) { try { p.f = storePut_(companyId, blob, name, 'Kebersihan').id; } catch (e) { p.f = DriveApp.getFolderById(stagingFolder_()).createFile(blob).getId(); p.s = 1; } }
      else { p.f = cleanFolder_(companyId).createFile(blob).getId(); p.s = 1; }
      out.push(p);
    });
  } catch (e) { cleanDrop_(out); throw e; }
  return out;
}
function cleanDrop_(photos) { photos.forEach(function (p) { if (p.s) killFile_(p.f); else trashFile_(p.f); }); }
function cleanCheckPhotos_(list, min) {
  const l = Array.isArray(list) ? list : [];
  if (l.length < min) throw err_('Foto minimal ' + min, 'VALIDATION');
  if (l.length > CLEAN_PHOTO_MAX) throw err_('Foto maksimal ' + CLEAN_PHOTO_MAX, 'VALIDATION');
  return l;
}
/** Foto laporan dihapus setelah 7 hari; foto kerusakan 7 hari setelah selesai. Catatannya tetap ada. */
function cleanPurgePhotos_() {
  const lim = addDays_(todayNum_(), -CLEAN_PHOTO_DAYS), t0 = Date.now(), ms = Date.now() - CLEAN_PHOTO_DAYS * 864e5;
  const run = function (table, old) {
    readAll_(table).filter(function (r) { return String(r.photos || '').length > 2 && old(r); }).forEach(function (r) {
      if (Date.now() - t0 > 150000) return;   // sisanya malam berikutnya
      cleanDrop_(parseJson_(r.photos, []));
      withLock_(function () { const x = findBy_(table, 'id', r.id); if (x) { x.photos = '[]'; update_(table, x); } });
    });
  };
  run('CleanLogs', function (r) { return Number(r.day) <= lim; });
  run('Damages', function (r) { return dmgClosed_(r) && Number(r.doneAt) < ms; });
}

/* ---------- keluaran ---------- */
function cleanLogOut_(l, away) {
  const items = parseJson_(l.items, []);
  return { id: l.id, areaId: l.areaId, companyId: l.companyId, day: Number(l.day), area: l.areaName, staffId: l.staffId, staff: l.staffName || '', status: l.status, items: items,
    photos: parseJson_(l.photos, []).map(function (p) { return { t: p.t || '', at: p.at }; }), photoN: Number(l.photoN) || 0, min: Number(l.minPhoto) || 1, due: l.dueTime || '', sentAt: Number(l.sentAt) || 0, late: isTrue_(l.late),
    note: l.redoNote || '', redoBy: l.redoBy || '', redoAt: Number(l.redoAt) || 0, redoN: Number(l.redoN) || 0, away: away && l.status === 'belum' ? away[l.staffId] || '' : '' };
}
function cleanDmgOut_(d) {
  return { id: d.id, companyId: d.companyId, place: d.place, title: d.title, note: d.note, by: d.byName, byId: d.byId, status: d.status, createdAt: Number(d.createdAt) || 0,
    photos: parseJson_(d.photos, []).map(function (p) { return { t: p.t || '', at: p.at }; }), takenBy: d.takenBy || '', takenAt: Number(d.takenAt) || 0, doneBy: d.doneBy || '', doneAt: Number(d.doneAt) || 0, doneNote: d.doneNote || '' };
}
function cleanSort_(a, b) { return String(a.due || '99').localeCompare(String(b.due || '99')) || String(a.area).localeCompare(String(b.area)); }

function hCleanList_(p, ctx) {
  const u = ctx.user, today = todayNum_(), ga = R_GA.indexOf(u.role) >= 0;
  cleanEnsure_(false);
  const ids = cleanScope_(u), away = cleanAway_(today), old = Date.now() - 30 * 864e5;
  const out = { today: today, workday: isWorkDay_(today, u.companyId), edit: R_CLEAN_ADM.indexOf(u.role) >= 0,
    logs: readAll_('CleanLogs').filter(function (l) { return Number(l.day) === today && (ga ? l.staffId === u.id : ids.indexOf(l.companyId) >= 0); }).map(function (l) { return cleanLogOut_(l, away); }).sort(cleanSort_),
    damages: readAll_('Damages').filter(function (d) { return (ga ? d.byId === u.id || dmgTeam_(u, d.companyId) : ids.indexOf(d.companyId) >= 0) && (!dmgClosed_(d) || Number(d.doneAt) > old); }).map(cleanDmgOut_).sort(function (a, b) { return b.createdAt - a.createdAt; }) };
  if (ga) out.away = away[u.id] || '';   // update-92
  if (!ga) {
    out.units = ids.map(function (id) { return { id: id, name: (company_(id) || {}).name || '', staff: cleanStaff_(id).map(function (s) { return { id: s.id, name: s.name, away: away[s.id] || '' }; }) }; });
    out.areas = readAll_('CleanAreas').filter(function (a) { return !isTrue_(a.deleted) && ids.indexOf(a.companyId) >= 0; }).map(cleanAreaOut_).sort(function (a, b) { return a.name.localeCompare(b.name); });
  }
  return out;
}
function cleanAreaOut_(a) {
  const s = getUser_(a.staffId);
  return { id: a.id, companyId: a.companyId, name: a.name, staffId: a.staffId, staff: s && s.status === 'active' ? s.name : '', days: parseJson_(a.days, []), due: a.dueTime || '', min: Number(a.minPhoto) || 1, items: parseJson_(a.items, []) };
}
/** Satu laporan (dipakai saat membuka riwayat dari rekap). */
function hCleanGet_(p, ctx) {
  const l = findBy_('CleanLogs', 'id', str_(p.id, 60)), u = ctx.user;
  if (!l || !cleanSee_(u, l)) throw err_('Laporan tidak ditemukan');
  return Object.assign(cleanLogOut_(l, cleanAway_(Number(l.day))), { today: todayNum_(), edit: cleanCan_(u, l.companyId) });
}
function cleanSee_(u, l) { return R_GA.indexOf(u.role) >= 0 ? (l.staffId || l.byId) === u.id || (!!l.byId && dmgTeam_(u, l.companyId)) : cleanScope_(u).indexOf(l.companyId) >= 0; }
function hCleanPhoto_(p, ctx) {
  const r = findBy_(p.kind === 'dmg' ? 'Damages' : 'CleanLogs', 'id', str_(p.id, 60));
  if (!r || !cleanSee_(ctx.user, r)) throw err_('Foto tidak ditemukan');
  const x = parseJson_(r.photos, [])[Number(p.i) || 0];
  if (!x) throw err_('Foto sudah dihapus otomatis setelah ' + CLEAN_PHOTO_DAYS + ' hari', 'GONE');
  let f = null;
  try { f = DriveApp.getFileById(x.f); if (f.isTrashed()) f = null; } catch (e) { f = null; }
  if (!f) throw err_('Berkas foto sudah dihapus dari Drive', 'GONE');
  return { mime: 'image/jpeg', data: Utilities.base64Encode(f.getBlob().getBytes()) };
}

/* ---------- GA mengirim laporan ---------- */
function hCleanSend_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    const chk = function () {
      const l = findBy_('CleanLogs', 'id', str_(p.id, 60));
      if (!l || l.staffId !== u.id) throw err_('Tugas ini tidak ditugaskan kepada Anda. Muat ulang MyTask.', 'VALIDATION');
      if (Number(l.day) !== todayNum_()) throw err_('Tugas ini untuk ' + dayLabel_(l.day) + ' dan sudah ditutup', 'VALIDATION');
      if (l.status !== 'belum' && l.status !== 'ulang') throw err_('Laporan area ini sudah dikirim', 'VALIDATION');
      return l;
    };
    const l0 = chk(), got = Array.isArray(p.items) ? p.items : [];
    const items = parseJson_(l0.items, []).map(function (it, i) {
      const g = got[i] || {}, done = g.done === true, note = str_(g.note, 200);
      if (g.t !== it.t) throw err_('Daftar pekerjaan baru saja diubah Admin. Muat ulang lalu isi kembali.', 'VALIDATION');
      if (!done && !note) throw err_('Beri catatan untuk pekerjaan yang belum dikerjakan: ' + it.t, 'VALIDATION');
      return note ? { t: it.t, ok: done, note: note } : { t: it.t, ok: done };
    });
    const saved = cleanSavePhotos_(l0.companyId, cleanCheckPhotos_(p.photos, Number(l0.minPhoto) || 1), l0.areaName + '_' + l0.day);
    let out, old = [];
    try {
      out = withLock_(function () {
        const l = chk();
        old = parseJson_(l.photos, []);
        l.items = JSON.stringify(items); l.photos = JSON.stringify(saved); l.photoN = saved.length; l.status = 'selesai'; l.sentAt = Date.now(); l.staffName = u.name;
        if (!Number(l.redoN)) l.late = !!l.dueTime && cleanNow_() > l.dueTime;
        update_('CleanLogs', l); cleanBust_();
        return cleanLogOut_(l);
      });
    } catch (e) { cleanDrop_(saved); throw e; }
    cleanDrop_(old);
    if (out.redoN) notifyUsers_(cleanManagers_(out.companyId), 'Sudah diulang: ' + out.area, u.name, 'clean/' + out.id);
    return out;
  });
}

/* ---------- Admin ---------- */
function hCleanRedo_(p, ctx) {
  const u = ctx.user, note = str_(p.note, 300);
  if (!note) throw err_('Catatan wajib diisi', 'VALIDATION');
  const out = once_(p.opId, function () {
    return withLock_(function () {
      const l = findBy_('CleanLogs', 'id', str_(p.id, 60));
      if (!l || !cleanCan_(u, l.companyId)) throw err_('Laporan tidak ditemukan', 'FORBIDDEN');
      if (Number(l.day) !== todayNum_()) throw err_('Hanya laporan hari ini yang bisa diminta ulang', 'VALIDATION');
      if (l.status !== 'selesai') throw err_('Laporan ini belum dikirim', 'VALIDATION');
      l.status = 'ulang'; l.redoNote = note; l.redoBy = u.name; l.redoAt = Date.now(); l.redoN = (Number(l.redoN) || 0) + 1;
      update_('CleanLogs', l); cleanBust_();
      return cleanLogOut_(l);
    });
  });
  notifyUsers_([out.staffId], 'Diminta ulang: ' + out.area, note, 'clean/' + out.id);
  return out;
}
function hCleanAssign_(p, ctx) {
  const u = ctx.user, to = getUser_(str_(p.staffId, 40)), today = todayNum_();
  const names = once_(p.opId, function () {
    return withLock_(function () {
      const ids = Array.isArray(p.ids) ? p.ids.map(String) : [], out = [];
      readAll_('CleanLogs').filter(function (l) { return ids.indexOf(l.id) >= 0; }).forEach(function (l) {
        if (!cleanCan_(u, l.companyId)) throw err_('Akses ditolak', 'FORBIDDEN');
        if (Number(l.day) !== today || (l.status !== 'belum' && l.status !== 'ulang')) return;
        if (!to || !cleanStaff_(l.companyId).some(function (s) { return s.id === to.id; })) throw err_('Petugas tidak valid', 'VALIDATION');
        l.staffId = to.id; l.staffName = to.name; update_('CleanLogs', l); out.push(l.areaName);
      });
      if (!out.length) throw err_('Tidak ada area yang bisa dialihkan', 'VALIDATION');
      cleanBust_();
      return out;
    });
  });
  notifyUsers_([to.id], 'Tugas tambahan hari ini', names.join(', '), 'tasks');
  log_(u.id, 'clean_assign', names.length + ' area');
  return { n: names.length };
}
function hCleanAreaSave_(p, ctx) {
  const u = ctx.user, name = str_(p.name, 80), due = str_(p.due, 5);
  const items = (Array.isArray(p.items) ? p.items : []).map(function (x) { return str_(x, 120); }).filter(function (x, i, a) { return x && a.indexOf(x) === i; }).slice(0, 25);
  const days = (Array.isArray(p.days) ? p.days : []).map(Number).filter(function (d, i, a) { return d >= 1 && d <= 5 && a.indexOf(d) === i; }).sort();
  if (!name) throw err_('Nama area wajib diisi', 'VALIDATION');
  if (!days.length) throw err_('Pilih minimal satu hari', 'VALIDATION');
  if (!items.length) throw err_('Isi minimal satu pekerjaan', 'VALIDATION');
  if (due && !/^([01]\d|2[0-3]):[0-5]\d$/.test(due)) throw err_('Batas jam tidak valid', 'VALIDATION');
  cleanEnsure_(false);
  return once_(p.opId, function () {
    return withLock_(function () {
      const ex = p.id ? findBy_('CleanAreas', 'id', str_(p.id, 40)) : null;
      if (p.id && (!ex || isTrue_(ex.deleted))) throw err_('Form tidak ditemukan');
      const cid = ex ? ex.companyId : str_(p.companyId, 40) || u.companyId;
      if (!cleanCan_(u, cid)) throw err_('Akses ditolak', 'FORBIDDEN');
      if (!cleanStaff_(cid).some(function (s) { return s.id === p.staffId; })) throw err_('Pilih petugas GA', 'VALIDATION');
      const a = { id: ex ? ex.id : uid_('ar'), companyId: cid, name: name, staffId: p.staffId, days: JSON.stringify(days), dueTime: due, minPhoto: Math.min(CLEAN_PHOTO_MAX, Math.max(1, Number(p.min) || 1)),
        items: JSON.stringify(items), createdBy: ex ? ex.createdBy : u.name, createdAt: ex ? ex.createdAt : Date.now(), updatedAt: Date.now(), deleted: '' };
      if (ex) { a._row = ex._row; update_('CleanAreas', a); } else insert_('CleanAreas', a);
      cleanSyncArea_(a); cleanBust_();
      log_(u.id, 'clean_area', name);
      return cleanAreaOut_(a);
    });
  });
}
function hCleanAreaDelete_(p, ctx) {
  return withLock_(function () {
    const a = findBy_('CleanAreas', 'id', str_(p.id, 40));
    if (!a || !cleanCan_(ctx.user, a.companyId)) throw err_('Form tidak ditemukan', 'FORBIDDEN');
    a.deleted = true; a.updatedAt = Date.now(); update_('CleanAreas', a);
    cleanSyncArea_(a); cleanBust_();
    log_(ctx.user.id, 'clean_area_delete', a.name);
    return true;
  });
}

/* ---------- laporan kerusakan ---------- */
function hDamageCreate_(p, ctx) {
  const u = ctx.user, title = str_(p.title, 100), place = str_(p.place, 100);
  if (!title || !place) throw err_('Lokasi dan yang rusak wajib diisi', 'VALIDATION');
  const out = once_(p.opId, function () {
    const photos = cleanSavePhotos_(u.companyId, cleanCheckPhotos_(p.photos, 1), 'Kerusakan_' + title);
    try {
      return withLock_(function () {
        const d = { id: uid_('dm'), companyId: u.companyId, place: place, title: title, note: str_(p.note, 500), photos: JSON.stringify(photos), byId: u.id, byName: u.name, status: 'baru', createdAt: Date.now() };
        insert_('Damages', d); cleanBust_();
        return cleanDmgOut_(d);
      });
    } catch (e) { cleanDrop_(photos); throw e; }
  });
  notifyUsers_(cleanManagers_(out.companyId), 'Laporan kerusakan: ' + title, place + ' · ' + u.name, 'damage/' + out.id);
  return out;
}
/** update-87: Admin menekan Tangani = perintah ke tim GA unit itu; GA yang menulis catatan perbaikan dan menyelesaikan. */
function dmgTeam_(u, companyId) { return R_GA.indexOf(u.role) >= 0 && (u.companyId === companyId || u.companyId === (company_(companyId) || {}).parentId); }
function hDamageAct_(p, ctx) {
  const u = ctx.user, note = str_(p.note, 500);
  let fresh = false;
  const out = once_(p.opId, function () {
    return withLock_(function () {
      const d = findBy_('Damages', 'id', str_(p.id, 40)), adm = !!d && cleanCan_(u, d.companyId), team = !!d && dmgTeam_(u, d.companyId);
      if (!adm && !team) throw err_('Laporan tidak ditemukan', 'FORBIDDEN');
      if (p.act === 'take') {
        if (!adm) throw err_('Hanya Admin yang bisa menugaskan', 'FORBIDDEN');
        if (d.status !== 'baru') throw err_('Status laporan sudah berubah. Muat ulang halaman ini.', 'VALIDATION');
        Object.assign(d, { status: 'proses', takenBy: u.name, takenAt: Date.now() });
      } else if (p.act === 'reject') {   // update-92: laporan ganda / keliru
        if (!adm) throw err_('Hanya Admin yang bisa menolak laporan', 'FORBIDDEN');
        if (d.status !== 'baru') throw err_('Status laporan sudah berubah. Muat ulang halaman ini.', 'VALIDATION');
        if (!note) throw err_('Catatan wajib diisi', 'VALIDATION');
        Object.assign(d, { status: 'ditolak', doneBy: u.name, doneAt: Date.now(), doneNote: note });
      } else if (p.act === 'done') {
        if (!team) throw err_('Perbaikan diselesaikan oleh tim GA', 'FORBIDDEN');
        if (d.status !== 'proses') throw err_(d.status === 'baru' ? 'Tunggu perintah Tangani dari Admin' : 'Sudah diselesaikan ' + d.doneBy, 'VALIDATION');
        if (!note) throw err_('Catatan perbaikan wajib diisi', 'VALIDATION');
        Object.assign(d, { status: 'selesai', doneBy: u.name, doneAt: Date.now(), doneNote: note });
      } else throw err_('Aksi tidak dikenal');
      update_('Damages', d); cleanBust_();
      fresh = true;
      return cleanDmgOut_(d);
    });
  });
  if (!fresh) return out;   // perintah yang sama terkirim ulang: jangan memberi tahu dua kali
  if (out.status === 'ditolak') notifyUsers_([out.byId].filter(function (id) { return id !== u.id; }), 'Laporan kerusakan ditolak: ' + out.title, u.name + ' — ' + out.doneNote, 'damage/' + out.id);
  else if (out.status === 'proses') notifyUsers_(cleanStaff_(out.companyId).map(function (x) { return x.id; }), 'Tangani kerusakan: ' + out.title, out.place, 'damage/' + out.id);
  else notifyUsers_(cleanManagers_(out.companyId).concat(out.byId === u.id ? [] : [out.byId]), 'Sudah diperbaiki: ' + out.title, u.name + ' — ' + out.doneNote, 'damage/' + out.id);
  return out;
}

/* ---------- rekap ---------- */
function cleanRange_(p) {
  const today = todayNum_(), f = validDay_(p.from) ? Number(p.from) : 0, t = validDay_(p.to) ? Number(p.to) : 99999999;
  return { from: f, to: Math.min(t, today) };
}
function cleanRecap_(p, u) {
  cleanEnsure_(false);
  const all = cleanScope_(u), ids = p.companyId && all.indexOf(p.companyId) >= 0 ? [p.companyId] : all, r = cleanRange_(p);
  const logs = readAll_('CleanLogs').filter(function (l) { return ids.indexOf(l.companyId) >= 0 && Number(l.day) >= r.from && Number(l.day) <= r.to; });
  const dms = function (n) { return Number(fmtDate_(n, 'yyyyMMdd')); };
  const dmg = readAll_('Damages').filter(function (d) { return ids.indexOf(d.companyId) >= 0 && dms(d.createdAt) >= r.from && dms(d.createdAt) <= r.to; });
  const nu = function (id, name, sub) { return { id: id, name: name, sub: sub || '', total: 0, done: 0, late: 0, redo: 0, miss: 0, empty: 0, open: 0, jobs: 0, jobsOk: 0 }; };
  const add = function (o, l) {
    if (l.status === 'kosong') { o.empty++; return; }
    if (l.status === 'belum' || l.status === 'ulang') { o.open++; if (l.status === 'ulang') o.redo += Number(l.redoN) || 0; return; }
    o.total++; o.redo += Number(l.redoN) || 0;
    if (l.status === 'terlewat') { o.miss++; return; }
    o.done++; if (isTrue_(l.late)) o.late++;
    parseJson_(l.items, []).forEach(function (i) { o.jobs++; if (i.ok) o.jobsOk++; });
  };
  const sum = nu('', ''), S = {}, A = {}, D = {};
  logs.forEach(function (l) {
    const cn = (company_(l.companyId) || {}).name || '';
    [sum, S[l.staffId] = S[l.staffId] || nu(l.staffId, (getUser_(l.staffId) || {}).name || l.staffName, cn), A[l.areaId] = A[l.areaId] || nu(l.areaId, l.areaName, cn), D[l.day] = D[l.day] || nu(Number(l.day), '')].forEach(function (o) { add(o, l); });
  });
  const list = function (o) { return Object.keys(o).map(function (k) { return o[k]; }); }, pct = function (x) { return x.total ? x.done / x.total : 1; };
  const valid = dmg.filter(function (d) { return d.status !== 'ditolak'; }), fixed = valid.filter(function (d) { return d.status === 'selesai'; });
  return { ids: ids, logs: logs, dmg: dmg, sum: sum, multi: all.length > 1,
    staff: list(S).sort(function (a, b) { return pct(b) - pct(a) || b.total - a.total; }), areas: list(A).sort(function (a, b) { return b.miss - a.miss || b.redo - a.redo || a.name.localeCompare(b.name); }),
    days: list(D).sort(function (a, b) { return b.id - a.id; }),
    damage: { total: valid.length, open: valid.length - fixed.length, done: fixed.length, avg: fixed.length ? fixed.reduce(function (s, d) { return s + (Number(d.doneAt) - Number(d.createdAt)); }, 0) / fixed.length / 864e5 : 0 } };
}
function hCleanRecap_(p, ctx) {
  const r = cleanRecap_(p, ctx.user);
  if (validDay_(p.day)) return { logs: r.logs.filter(function (l) { return Number(l.day) === Number(p.day); }).map(function (l) { const o = cleanLogOut_(l); o.photos = []; return o; }).sort(cleanSort_) };
  return { sum: r.sum, staff: r.staff, areas: r.areas, days: r.days, damage: r.damage, multi: r.multi };
}
function hCleanExport_(p, ctx) {
  const r = cleanRecap_(p, ctx.user), g = cleanRange_(p), pc = function (x) { return x.total ? Math.round(x.done * 100 / x.total) + '%' : '-'; };
  const hm = function (ms) { return Number(ms) ? fmtDate_(ms, 'HH.mm') : ''; }, dt = function (ms) { return Number(ms) ? dayLabel_(Number(fmtDate_(ms, 'yyyyMMdd'))) + ' ' + hm(ms) : ''; };
  const H = ['Tugas', 'Selesai', 'Persentase', 'Terlambat', 'Diminta ulang', 'Terlewat', 'Tanpa petugas'], V = function (x) { return [x.total, x.done, pc(x), x.late, x.redo, x.miss, x.empty]; };
  const un = function (id) { return (company_(id) || {}).name || ''; };
  const logs = r.logs.slice().sort(function (a, b) { return Number(a.day) - Number(b.day) || String(a.staffName).localeCompare(String(b.staffName)) || String(a.areaName).localeCompare(String(b.areaName)); });
  const det = [['Tanggal', 'Unit', 'Petugas', 'Area', 'Status', 'Batas jam', 'Dikirim', 'Terlambat', 'Dikerjakan', 'Jumlah pekerjaan', 'Jumlah foto', 'Diminta ulang', 'Catatan Admin']];
  const job = [['Tanggal', 'Unit', 'Petugas', 'Area', 'Pekerjaan', 'Dikerjakan', 'Catatan petugas']];
  logs.forEach(function (l) {
    const it = parseJson_(l.items, []), sent = l.status === 'selesai' || l.status === 'ulang';
    det.push([dayLabel_(l.day), un(l.companyId), l.staffName, l.areaName, CLEAN_ST[l.status] || l.status, String(l.dueTime || '').replace(':', '.'), hm(l.sentAt), isTrue_(l.late) ? 'Ya' : '', sent ? it.filter(function (i) { return i.ok; }).length : 0, it.length, Number(l.photoN) || 0, Number(l.redoN) || '', l.redoNote || '']);
    if (sent) it.forEach(function (i) { job.push([dayLabel_(l.day), un(l.companyId), l.staffName, l.areaName, i.t, i.ok ? 'Ya' : 'Tidak', i.note || '']); });
  });
  log_(ctx.user.id, 'clean_export', g.from + '-' + g.to);
  return xlsx_('Rekap-Kebersihan-' + (g.from || 'semua') + '-' + g.to + '.xlsx', [
    { name: 'Per petugas', rows: [['Petugas', 'Unit'].concat(H)].concat(r.staff.map(function (x) { return [x.name, x.sub].concat(V(x)); })).concat([['Jumlah', ''].concat(V(r.sum))]) },
    { name: 'Per area', rows: [['Area', 'Unit'].concat(H)].concat(r.areas.map(function (x) { return [x.name, x.sub].concat(V(x)); })) },
    { name: 'Per hari', rows: [['Tanggal'].concat(H)].concat(r.days.slice().reverse().map(function (x) { return [dayLabel_(x.id)].concat(V(x)); })) },
    { name: 'Rincian laporan', rows: det }, { name: 'Rincian pekerjaan', rows: job },
    { name: 'Kerusakan', rows: [['Dilaporkan', 'Unit', 'Lokasi', 'Yang rusak', 'Keterangan', 'Pelapor', 'Status', 'Ditangani oleh', 'Selesai', 'Catatan perbaikan']].concat(r.dmg.map(function (d) {
      return [dt(d.createdAt), un(d.companyId), d.place, d.title, d.note || '', d.byName, DMG_ST[d.status] || d.status, d.takenBy || d.doneBy || '', dt(d.doneAt), d.doneNote || '']; })) }
  ]);
}
