/**
 * Reset.gs — Reset Data (update-94, khusus Superadmin): mengosongkan data pekerjaan di semua spreadsheet, memulai dari awal.
 *
 * Urutan: kunci aplikasi → salin SEMUA spreadsheet yang ditautkan & cocokkan isinya → baru menghapus.
 * Satu salinan saja gagal = reset batal, tidak ada yang terhapus, aplikasi dibuka kembali.
 * Hanya baris data yang dihapus. Dokumen & file di Drive tidak disentuh. Pengaturan (RESET_TABS tidak memuatnya) tetap.
 * Dikerjakan bertahap (batas 6 menit Apps Script); posisinya dicatat di Script Property RESET_JOB.
 * Bila aplikasi tertutup saat menghapus, pekerjaan berkala (mailer) menyelesaikannya sendiri karena salinannya sudah lengkap.
 */
const RESET_WORD = 'RESET';
/** Daftar yang dihapus. Tab yang tidak tertulis di sini tidak pernah disentuh. */
const RESET_TABS = {
  db: ['Requests', 'Documents', 'DocRequests', 'Cycles', 'SupportOrders', 'Trips', 'Actions', 'Infos', 'Clients', 'Carts', 'Uploads', 'Notifications', 'MailQueue', 'Ops', 'Logs', 'Errors', 'Backups', 'Moves'],
  modul: ['Chats', 'Leaves', 'Events', 'Attendance', 'CleanLogs', 'Damages'],
  kerja: ['Pengajuan', 'Riwayat', 'Dokumen', 'Checklist', 'PermintaanDokumen', 'Siklus', 'DokumenKeluar', 'Keuangan'],
  support: ['Pesanan', 'LogProgres', 'Dokumen', 'Keuangan'],
  pusat: ['Tagihan', 'Paket', 'BukaTagihan', 'FinCounters', 'FinSigns', 'Dana'],
  catatan: ['Keuangan'],
  arsip: []
};
const RESET_IDLE = 1200;   // detik: penyalinan yang ditinggalkan dianggap batal

let _resetRun = false;
/** Aplikasi sedang direset? Dibaca dari cache supaya tidak memperlambat permintaan biasa. */
function resetOn_() { return !_resetRun && !!CacheService.getScriptCache().get('reset_on'); }
function resetFreeze_(on) { const c = CacheService.getScriptCache(); if (on) c.put('reset_on', '1', on); else c.remove('reset_on'); }
function resetCheck_() { if (resetOn_()) throw err_(CacheService.getScriptCache().get('reset_on') === '2' ? 'Penyimpanan unit sedang dipindahkan. Coba lagi sebentar lagi.' : 'Data sedang direset. Coba lagi beberapa menit lagi.', 'BUSY'); }
function resetGuard_(ctx) { if (ctx.user.role !== 'superadmin' || ctx.session.actorId) throw err_('Hanya Superadmin yang bisa mereset data', 'FORBIDDEN'); }

function resetJob_() { return parseJson_(PropertiesService.getScriptProperties().getProperty('RESET_JOB') || '', null); }
function resetSave_(j) {
  const sp = PropertiesService.getScriptProperties();
  if (j) { j.at = Date.now(); sp.setProperty('RESET_JOB', JSON.stringify(j)); resetFreeze_(j.phase === 'hapus' ? 21600 : RESET_IDLE); }
  else { sp.deleteProperty('RESET_JOB'); resetFreeze_(0); }
}

/** Semua spreadsheet yang ditautkan ke aplikasi: {id, name, type, fin}. fin = salinannya masuk folder keuangan Unit Pusat. */
function resetSources_() {
  const sp = PropertiesService.getScriptProperties(), out = [], seen = {};
  const add = function (id, name, type, fin) { if (id && !seen[id]) { seen[id] = 1; out.push({ id: id, name: name, type: type, fin: !!fin }); } };
  add(ss_().getId(), 'Server', 'db');
  add(sp.getProperty('MODULE_DB_ID'), 'Modul', 'modul');
  const cs = readAll_('Companies');
  cs.forEach(function (c) { if (RESET_TABS[c.type] && (c.type === 'kerja' || c.type === 'support' || c.type === 'pusat')) add(c.sheetId, c.type === 'pusat' ? 'Keuangan ' + c.name : c.name, c.type, c.type === 'pusat'); });
  cs.forEach(function (c) { add(sp.getProperty('FIN_SS_' + c.id), 'Catatan ' + c.name, 'catatan', true); });
  add(sp.getProperty('LOG_ARCHIVE_ID'), 'Arsip log', 'arsip');
  return out;
}

function resetView_(j, n) { return j ? { phase: j.phase, i: j.i, n: n === undefined ? resetSources_().length : n } : { phase: '' }; }
function hResetInfo_(p, ctx) {
  resetGuard_(ctx);
  let j = resetJob_();
  if (j && j.phase === 'salin' && Date.now() - j.at > RESET_IDLE * 1000) { resetCancel_(j); j = null; }
  return Object.assign(resetView_(j), { word: RESET_WORD, sheets: resetSources_().length, last: parseJson_(PropertiesService.getScriptProperties().getProperty('RESET_LAST') || '', null) });
}

/** payload: {password, word} → mulai. Penyalinan & penghapusan dikerjakan reset.step. */
function hResetStart_(p, ctx) {
  resetGuard_(ctx);
  const u = getUser_(ctx.user.id);
  if (String(p.word || '').trim().toUpperCase() !== RESET_WORD) throw err_('Ketik ' + RESET_WORD + ' untuk konfirmasi', 'VALIDATION');
  if (hashPw_(p.password || '', u.salt) !== u.passHash) throw err_('Password salah', 'VALIDATION');
  if (umBusy_()) throw err_('Dokumen unit masih disalin ke penyimpanan baru. Tunggu sampai selesai.', 'STATE');
  const old = resetJob_();
  if (old && (old.phase === 'hapus' || Date.now() - old.at < RESET_IDLE * 1000)) return resetView_(old);
  if (old) resetCancel_(old);
  return withLock_(function () {   // menunggu perintah pengguna lain yang sedang menulis selesai, lalu aplikasi dikunci
    const j = { phase: 'salin', i: 0, by: u.id, stamp: fmtDate_(Date.now(), 'yyyy-MM-dd HHmmss'), folder: '', fin: '' };
    resetSave_(j);
    return resetView_(j);
  });
}

function resetFolder_(j, fin) {
  if (j[fin ? 'fin' : 'folder']) return DriveApp.getFolderById(j[fin ? 'fin' : 'folder']);
  let root = null;
  const c = fin ? pstUnit_() : null;
  if (c && c.driveFolderId) root = DriveApp.getFolderById(c.driveFolderId);
  else if (fin) return resetFolder_(j, false);   // modul Keuangan belum diatur
  else { try { const it = DriveApp.getFileById(ss_().getId()).getParents(); if (it.hasNext()) root = it.next(); } catch (e) { root = null; } }
  const name = 'PSCorp - Cadangan Reset ' + j.stamp, f = root ? root.createFolder(name) : DriveApp.createFolder(name);
  j[fin ? 'fin' : 'folder'] = f.getId(); resetSave_(j);
  return f;
}
/** Salin satu spreadsheet lalu buka salinannya: semua tab & jumlah barisnya harus sama. */
function resetCopy_(j, s) {
  const id = DriveApp.getFileById(s.id).makeCopy('Cadangan ' + s.name + ' ' + j.stamp, resetFolder_(j, s.fin)).getId();
  const src = SpreadsheetApp.openById(s.id), cp = SpreadsheetApp.openById(id);
  src.getSheets().forEach(function (a) {
    const b = cp.getSheetByName(a.getName());
    if (!b || b.getLastRow() !== a.getLastRow()) throw new Error('isi tab ' + a.getName() + ' tidak sama');
  });
}
function resetCancel_(j) {
  [j.folder, j.fin].forEach(function (id) { if (id) { try { DriveApp.getFolderById(id).setTrashed(true); } catch (e) { /* biarkan */ } } });
  resetSave_(null);
}
function resetClear_(s) {
  const ss = SpreadsheetApp.openById(s.id);
  RESET_TABS[s.type].forEach(function (t) {
    const sh = ss.getSheetByName(t), last = sh ? sh.getLastRow() : 0;
    if (last < 2) return;
    sheetRoom_(sh, last + 5);
    sh.deleteRows(2, last - 1);
  });
}

/** Satu langkah (± budget detik). Mengembalikan posisi; phase 'selesai' bila tuntas. */
function resetStep_(budget) {
  const t0 = Date.now();
  _resetRun = true;
  try {
    return withLock_(function () {
      const j = resetJob_();
      if (!j) throw err_('Tidak ada reset yang sedang berjalan', 'STATE');
      const src = resetSources_(), n = src.length;
      if (j.phase === 'salin') {
        while (j.i < n && Date.now() - t0 < budget * 1000) {
          const s = src[j.i];
          try { resetCopy_(j, s); } catch (e) {
            console.error('reset: salinan ' + s.name + ' gagal: ' + e.message);
            resetCancel_(j);
            throw err_('Salinan "' + s.name + '" gagal dibuat, jadi reset dibatalkan. Tidak ada data yang terhapus.', 'BACKUP');
          }
          j.i++; resetSave_(j);
        }
        if (j.i >= n) { j.phase = 'hapus'; j.i = 0; resetSave_(j); }
        return resetView_(j, n);
      }
      // database server dihapus terakhir
      const order = src.slice(1).concat([src[0]]);
      while (j.i < n && Date.now() - t0 < budget * 1000) { resetClear_(order[j.i]); j.i++; resetSave_(j); }
      if (j.i < n) return resetView_(j, n);
      const folder = j.folder, done = Date.now(), sp = PropertiesService.getScriptProperties(), c = CacheService.getScriptCache();
      RESET_TABS.db.concat(RESET_TABS.modul, RESET_TABS.pusat).forEach(bust_);
      cleanBust_(); c.removeAll(['clean_gen', 'expire_checked']);
      readAll_('Users').forEach(function (x) { c.remove('nq_' + x.id); });
      bustTrips_();
      const last = { at: done, n: n, url: 'https://drive.google.com/drive/folders/' + folder };
      // semua perangkat mengambil ulang data dari awal dan membuang simpanan lamanya
      sp.setProperties({ RESET_LAST: JSON.stringify(last), RESYNC_AFTER: String(done + 1000) });
      resetSave_(null);
      log_(j.by, 'reset_data', n + ' spreadsheet · cadangan ' + j.stamp);
      return { phase: 'selesai', i: n, n: n, last: last };
    });
  } finally { _resetRun = false; }
}
function hResetStep_(p, ctx) { resetGuard_(ctx); return resetStep_(25); }
/** Dari pekerjaan berkala. true = aplikasi sedang direset, pekerjaan lain dilewati. */
function resetTick_() {
  const j = resetJob_();
  if (!j) return false;
  if (j.phase === 'hapus') { if (Date.now() - j.at > 120000) { try { resetStep_(200); } catch (e) { console.warn('reset: ' + e.message); } } return true; }
  if (Date.now() - j.at > RESET_IDLE * 1000) { resetCancel_(j); return false; }
  return true;
}
