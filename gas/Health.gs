/**
 * Health.gs — pencatat galat otomatis & log cadangan (update-95). Dilihat Superadmin di Pengaturan → Galat / Cadangan.
 *
 * Galat: kerusakan teknis dari aplikasi (HP/laptop) dan dari server. Galat yang sama digabung dalam satu baris.
 *   Pesan biasa untuk pengguna (password salah, isian wajib, dll.) punya kode, jadi tidak dicatat.
 *   Yang disimpan hanya pesan teknis & letaknya di kode. Kutipan isi, angka panjang, email, dan alamat web disamarkan.
 * Cadangan: tiap kali backup berjalan (Minggu atau tombol), hasil per spreadsheet dicatat. Gagal → notifikasi Superadmin.
 */
const ERR_KEEP_DAYS = 90, ERR_MAX = 500;
function supers_() { return usersWhere_(function (u) { return u.role === 'superadmin'; }); }

/* ---------- galat ---------- */
function errClean_(s, n) {
  return String(s === undefined || s === null ? '' : s).replace(/data:[^\s)'"]+/g, 'data:…').replace(/"[^"\n]{1,2000}"/g, '"…"').replace(/“[^”\n]{1,2000}”/g, '“…”')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '(email)').replace(/https?:\/\/[^\s/)]+(\/[^\s):?#]*)?[^\s):]*/g, function (m, p) { return String(p || '').split('/').pop() || '(alamat)'; })
    .replace(/\d[\d.,]{4,}/g, '#').slice(0, n || 300).trim();
}
/** x: {src, m: pesan, s: letak kode, p: halaman/aksi, v: versi, d: perangkat, t: waktu, n: kali}. Tidak pernah melempar galat. */
function errLog_(x, u) {
  try {
    const msg = errClean_(x.m, 300), at = errClean_(x.s, 600), page = errClean_(x.p, 60);
    if (!msg) return;
    const key = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, x.src + '|' + msg + '|' + at.split('\n')[0])).slice(0, 20);
    const c = CacheService.getScriptCache(), n = Math.min(1000, Math.max(1, Math.round(Number(x.n) || 1)));
    // galat yang berulang cepat: dihitung di cache, ditulis paling sering tiap 20 detik
    const hold = c.get('err_' + key);
    if (hold !== null && hold !== undefined) { c.put('err_' + key, String(Number(hold) + n), 20); return; }
    c.put('err_' + key, '0', 20);
    const now = Date.now(), t = Number(x.t) > now - 30 * 864e5 && Number(x.t) <= now ? Number(x.t) : now;
    withLock_(function () {
      const r = findBy_('Errors', 'id', key), who = u ? String(u.id) : '';
      const row = r || { id: key, src: x.src, msg: msg, at: at, n: 0, users: '[]', firstAt: t };
      const ids = parseJson_(row.users, []); if (who && ids.indexOf(who) < 0 && ids.length < 200) ids.push(who);
      Object.assign(row, { n: (Number(row.n) || 0) + n, users: JSON.stringify(ids), page: page, lastAt: Math.max(Number(row.lastAt) || 0, t), lastBy: u ? u.name : '', lastRole: u ? u.role : '', ver: str_(x.v, 30), device: errClean_(x.d, 80) });
      if (r) update_('Errors', row);
      else {
        insert_('Errors', row);
        const all = readAll_('Errors'); if (all.length > ERR_MAX) deleteRows_('Errors', all.slice().sort(function (a, b) { return Number(a.lastAt) - Number(b.lastAt); }).slice(0, all.length - ERR_MAX));
      }
    });
  } catch (e) { console.warn('catat galat: ' + e.message); }
}
/** Galat di server. Yang punya kode = pesan biasa untuk pengguna, dilewati. */
function errSrv_(page, e, u) {
  if (!e || e.code) return;
  errLog_({ src: 'server', m: (e.name && e.name !== 'Error' ? e.name + ': ' : '') + e.message, s: String(e.stack || '').split('\n').slice(1, 5).join('\n'), p: page }, u);
}
function hErrReport_(p, ctx) {
  (Array.isArray(p.list) ? p.list : []).slice(0, 10).forEach(function (x) { if (x) errLog_({ src: 'app', m: x.m, s: x.s, p: x.p, v: x.v, d: x.d, t: x.t, n: x.n }, ctx.user); });
  return true;
}
function hErrList_() {
  return readAll_('Errors').map(function (r) {
    return { id: r.id, src: r.src, msg: r.msg, at: r.at, page: r.page || '', n: Number(r.n) || 1, users: parseJson_(r.users, []).length, names: parseJson_(r.users, []).slice(0, 8).map(function (id) { const u = getUser_(id); return u ? u.name + ((company_(u.companyId) || {}).code ? ' (' + company_(u.companyId).code + ')' : '') : ''; }).filter(String), by: r.lastBy || '', role: r.lastRole || '', ver: r.ver || '', device: r.device || '', firstAt: Number(r.firstAt) || 0, lastAt: Number(r.lastAt) || 0 };
  }).sort(function (a, b) { return b.lastAt - a.lastAt; }).slice(0, 200);
}
function hErrDelete_(p) {
  const ids = (Array.isArray(p.ids) ? p.ids : []).map(String);
  return withLock_(function () { const l = readAll_('Errors').filter(function (r) { return ids.indexOf(String(r.id)) >= 0; }); if (l.length) deleteRows_('Errors', l); return l.length; });
}

/* ---------- cadangan: bertahap, supaya tidak terputus batas waktu Apps Script ---------- */
function backupSources_() {
  const props = PropertiesService.getScriptProperties(), out = [], seen = {};
  const add = function (name, id, fin) { if (id && !seen[id]) { seen[id] = 1; out.push({ name: name, id: id, fin: !!fin }); } };
  add('DB Pusat', ss_().getId());
  add('DB Modul', props.getProperty('MODULE_DB_ID'));
  const cs = readAll_('Companies');
  cs.forEach(function (c) { if (c.type !== 'pusat') add('Unit ' + (c.code || c.name), c.sheetId); });
  // data keuangan dicadangkan ke folder keuangan Unit Pusat, bukan ke folder umum
  if (pstReady_()) { add('Keuangan', pstUnit_().sheetId, true); cs.forEach(function (c) { add('Catatan ' + (c.code || c.name), props.getProperty('FIN_SS_' + c.id), true); }); }
  return out;
}
function backupFolder_() {
  const props = PropertiesService.getScriptProperties(), fid = props.getProperty('DB_BACKUP_FOLDER_ID');
  if (fid) { try { const f = DriveApp.getFolderById(fid); if (!f.isTrashed || !f.isTrashed()) return f; } catch (e) { /* dibuat ulang */ } }
  let parent = null;
  try { const it = DriveApp.getFileById(ss_().getId()).getParents(); if (it.hasNext()) parent = it.next(); } catch (e) { parent = null; }
  const f = parent ? parent.createFolder('PSCorp - Backup DB') : DriveApp.createFolder('PSCorp - Backup DB');
  props.setProperty('DB_BACKUP_FOLDER_ID', f.getId());
  return f;
}
function backupOne_(s, stamp) {
  const folder = s.fin ? bFolder_('Backup') : backupFolder_(), nm = 'Backup ' + s.name + ' — ' + stamp, pst = s.fin ? storeOf_(pstUnit_().id) : null;
  let own = false;
  if (pst) { try { storeCopy_(pst, s.id, nm, 'Backup'); own = true; } catch (e) { console.warn('backup lewat penyimpan: ' + e.message); } }
  if (!own) DriveApp.getFileById(s.id).makeCopy(nm, folder);
  // simpan 8 salinan terakhir per sumber; kegagalan merapikan tidak membatalkan salinannya
  try {
    const old = [], it = folder.getFiles();
    while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf('Backup ' + s.name + ' — ') === 0) old.push(f); }
    old.sort(function (a, b) { return b.getName() < a.getName() ? -1 : 1; }).slice(8).forEach(function (f) { trashFile_(f.getId()); });
  } catch (e) { console.warn('rapikan backup ' + s.name + ': ' + e.message); }
}
function backupJob_() { return parseJson_(PropertiesService.getScriptProperties().getProperty('BACKUP_JOB') || '', null); }
function backupStart_(by) {
  const j = backupJob_();
  if (j && Date.now() - j.at < 36e5) return j;   // masih berjalan
  const n = { id: uid_('bk'), i: 0, by: by || '', at: Date.now(), start: Date.now(), items: [] };
  PropertiesService.getScriptProperties().setProperty('BACKUP_JOB', JSON.stringify(n));
  return n;
}
/** Kerjakan cadangan selama ± budget detik. Mengembalikan {i, n, done, row}. */
function backupStep_(budget) {
  const c = CacheService.getScriptCache(), sp = PropertiesService.getScriptProperties(), t0 = Date.now(), src = backupSources_(), n = src.length;
  let j = backupJob_();
  if (!j) return { i: n, n: n, done: true };
  if (c.get('backup_run')) return { i: j.i, n: n, done: false };   // sedang dikerjakan proses lain
  c.put('backup_run', '1', 330);
  try {
    const stamp = Utilities.formatDate(new Date(j.start), tz_(), 'yyyy-MM-dd');
    while (j.i < n && Date.now() - t0 < budget * 1000) {
      const s = src[j.i]; let why = '';
      try { backupOne_(s, stamp); } catch (e) { why = errClean_(e.message, 160) || 'Tidak diketahui'; }
      j.items.push(why ? [s.name, why] : [s.name]); j.i++; j.at = Date.now();
      sp.setProperty('BACKUP_JOB', JSON.stringify(j));
    }
    if (j.i < n) return { i: j.i, n: n, done: false };
    const bad = j.items.filter(function (x) { return x[1]; });
    withLock_(function () {
      insert_('Backups', { id: j.id, at: j.start, doneAt: Date.now(), by: j.by, total: j.items.length, ok: j.items.length - bad.length, items: JSON.stringify(j.items) });
      const all = readAll_('Backups'); if (all.length > 60) deleteRows_('Backups', all.slice().sort(function (a, b) { return Number(a.at) - Number(b.at); }).slice(0, all.length - 60));
    });
    sp.deleteProperty('BACKUP_JOB');
    log_('', 'backup_db', (j.items.length - bad.length) + ' dari ' + j.items.length + ' file');
    if (bad.length) notifyUsers_(supers_(), 'Cadangan gagal: ' + bad.length + ' spreadsheet', bad.map(function (x) { return x[0]; }).join(', ').slice(0, 300), 'settings');
    return { i: n, n: n, done: true };
  } finally { c.remove('backup_run'); }
}
/** Cadangan mingguan (Minggu). force = sekarang juga sampai selesai (dipakai dari editor). */
function backupDb_(force) {
  if (!force && Utilities.formatDate(new Date(), tz_(), 'u') !== '7') return 0;
  backupStart_('');
  const r = backupStep_(force ? 300 : 120);   // sisanya dilanjutkan pekerjaan berkala
  return r.i;
}
function backupTick_() { if (backupJob_()) backupStep_(200); }
/** Harian: sudah lebih dari 8 hari tanpa cadangan yang lengkap → ingatkan, sekali seminggu. */
function backupWatch_() {
  const sp = PropertiesService.getScriptProperties(), now = Date.now();
  let base = Number(sp.getProperty('BACKUP_WATCH')) || 0;
  if (!base) { sp.setProperty('BACKUP_WATCH', String(now)); return; }
  const last = readAll_('Backups').reduce(function (m, b) { return Number(b.ok) === Number(b.total) ? Math.max(m, Number(b.at)) : m; }, 0);
  if (now - Math.max(last, base) < 8 * 864e5) return;
  sp.setProperty('BACKUP_WATCH', String(now - 864e5));
  notifyUsers_(supers_(), 'Belum ada cadangan lengkap lebih dari 8 hari', last ? 'Terakhir lengkap ' + dayLabel_(dayNum_(new Date(last))) + '.' : 'Buka Pengaturan, tab Cadangan.', 'settings');
}
function hBackupList_() {
  const fid = PropertiesService.getScriptProperties().getProperty('DB_BACKUP_FOLDER_ID'), j = backupJob_();
  return { run: j ? { i: j.i, n: backupSources_().length } : null, url: fid ? 'https://drive.google.com/drive/folders/' + fid : '',
    rows: readAll_('Backups').map(function (b) { return { id: b.id, at: Number(b.at), doneAt: Number(b.doneAt), by: b.by || '', total: Number(b.total), ok: Number(b.ok), items: parseJson_(b.items, []) }; }).sort(function (a, b) { return b.at - a.at; }).slice(0, 20) };
}
function hBackupRun_(p, ctx) { if (p.start) backupStart_(ctx.user.name); return backupStep_(25); }
