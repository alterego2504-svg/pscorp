/**
 * Pindah.gs — memindahkan server ke akun Google lain. Dijalankan dari editor di proyek BARU (akun baru), satu kali.
 * Sebelumnya jalankan siapkanPindah() dari berkas Pindah-Lama.gs di proyek LAMA: memberi akses ke akun baru & mencatat pengaturan.
 *
 *  1. Tempel URL database lama di DB_LAMA, simpan.
 *  2. cekPindah()   → hanya memeriksa, tidak mengubah apa pun.
 *  3. pindahKeSini() → menyalin database ke akun ini, memasang pengaturan & pekerjaan berkala.
 *
 * Folder & Spreadsheet unit tidak disalin: alamatnya tetap, cukup dibagikan sebagai Editor ke akun baru.
 */
const DB_LAMA = '';
const PINDAH_TAB = 'Pindah';

function pindahRead_() {
  const id = (/[-\w]{25,}/.exec(DB_LAMA) || [])[0];
  if (!id) throw new Error('Tempel dulu URL database lama pada baris  const DB_LAMA = \'...\';  lalu simpan.');
  let ss;
  try { ss = SpreadsheetApp.openById(id); } catch (e) { throw new Error('Database lama tidak bisa dibuka. Jalankan siapkanPindah() di proyek lama untuk memberi akses ke akun ini.'); }
  const sh = ss.getSheetByName(PINDAH_TAB);
  if (!sh) throw new Error('Catatan pindah belum ada. Jalankan siapkanPindah() di proyek lama dulu.');
  const v = {};
  sh.getRange(1, 1, sh.getLastRow(), 2).getValues().forEach(function (r) { if (r[0]) v[String(r[0])] = String(r[1]).replace(/^'/, ''); });
  const cs = ss.getSheetByName('Companies'), cols = cs.getRange(1, 1, 1, SHEETS.Companies.length).getValues()[0], units = [];
  if (cs.getLastRow() > 1) cs.getRange(2, 1, cs.getLastRow() - 1, cols.length).getValues().forEach(function (r) {
    const o = {}; cols.forEach(function (c, i) { o[c] = r[i]; });
    if (o.sheetId || o.driveFolderId) units.push(o);
  });
  return { id: id, ss: ss, v: v, units: units };
}

/** Periksa semua akses. Mengembalikan daftar masalah (kosong = siap dipindahkan). */
function cekPindah() {
  const p = pindahRead_(), bad = [], me = scriptOwnerEmail_();
  const need = function (id, name, edit) {
    if (!id) return;
    const a = driveAccess_(id);
    if (a.ok === false) bad.push(name + ': belum dibagikan ke ' + me);
    else if (a.ok && edit && !a.canEdit) bad.push(name + ': baru bisa dilihat, jadikan Editor');
  };
  need(p.v.MODULE_DB_ID, 'Spreadsheet modul');
  Object.keys(p.v).forEach(function (k) { if (k.indexOf('FIN_SS_') === 0) need(p.v[k], 'Catatan Unit Usaha (' + k.slice(7) + ')'); });
  need(p.v.INFO_FOLDER_ID, 'Folder Informasi', true);
  p.units.forEach(function (c) { need(c.sheetId, 'Spreadsheet ' + c.name, true); need(c.driveFolderId, 'Folder Drive ' + c.name, true); });
  Logger.log(bad.length ? 'BELUM SIAP. Bereskan dulu:\n- ' + bad.join('\n- ') : 'SIAP. Semua berkas bisa diakses oleh ' + me + '. Lanjutkan dengan pindahKeSini().');
  return bad;
}

function pindahKeSini() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('DB_ID')) throw new Error('Proyek ini sudah punya database. pindahKeSini() hanya untuk proyek baru yang masih kosong.');
  if (cekPindah().length) throw new Error('Masih ada akses yang belum siap. Lihat daftar di Execution log.');
  const p = pindahRead_(), folder = DriveApp.createFolder('PSCorp - Server');
  const copy = function (id, name) { return DriveApp.getFileById(id).makeCopy(name, folder).getId(); };
  const set = {};
  // semua salinan selesai dulu, baru pengaturan dipasang: bila gagal di tengah, proyek tetap kosong dan bisa diulang
  set.DB_ID = copy(p.id, 'DB - PSCorp');
  if (p.v.MODULE_DB_ID) set.MODULE_DB_ID = copy(p.v.MODULE_DB_ID, 'DB Modul - PSCorp');
  Object.keys(p.v).forEach(function (k) {
    if (k.indexOf('FIN_SS_') !== 0) return;
    const c = p.units.concat([]).find(function (x) { return x.id === k.slice(7); });
    set[k] = copy(p.v[k], 'PSCorp Keuangan – ' + (c ? c.name : p.v['NAMA_' + k.slice(7)] || k.slice(7)));
  });
  if (p.v.LOG_ARCHIVE_ID) { try { set.LOG_ARCHIVE_ID = copy(p.v.LOG_ARCHIVE_ID, 'PSCorp - Arsip Log'); } catch (e) { /* dibuat baru saat diperlukan */ } }
  if (p.v.INFO_FOLDER_ID) set.INFO_FOLDER_ID = p.v.INFO_FOLDER_ID;
  const nb = SpreadsheetApp.openById(set.DB_ID), t = nb.getSheetByName(PINDAH_TAB);
  if (t) nb.deleteSheet(t);
  // hitung ulang jumlah baris: pastikan salinan lengkap
  ['Users', 'Companies', 'Requests', 'Documents', 'Services'].forEach(function (n) {
    const a = p.ss.getSheetByName(n), b = nb.getSheetByName(n);
    if (a && (!b || b.getLastRow() < a.getLastRow())) throw new Error('Salinan tab ' + n + ' tidak lengkap. Jalankan ulang.');
  });
  props.setProperties(set);
  setup();
  installTriggers();
  ensureMailer_();
  Logger.log('SELESAI. Data tersalin ke folder "PSCorp - Server" di akun ' + scriptOwnerEmail_() + '.\nLangkah berikut:\n' +
    '1. Isi Script Property FCM_SERVICE_ACCOUNT (salin sendiri dari proyek lama).\n2. Deploy → Web app (Execute as: Me, Who has access: Anyone).\n3. Ganti Secret GAS_URL di GitHub dengan URL /exec yang baru.');
}
