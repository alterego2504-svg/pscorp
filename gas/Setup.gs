/**
 * Setup.gs — jalankan setup() SEKALI dari editor Apps Script.
 *  - membuat Spreadsheet database PUSAT & folder sementara keranjang
 *  - akun superadmin (password di Execution log)
 * Selanjutnya Superadmin menambah unit (dengan ID folder Drive & Spreadsheet unit), akun, kategori, dan layanan lewat aplikasi.
 * Opsional: installTriggers() (pemicu harian).
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let ss = null;
  const id = props.getProperty('DB_ID');
  if (id) ss = SpreadsheetApp.openById(id);
  if (!ss) { try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { ss = null; } }
  if (!ss) ss = SpreadsheetApp.create('DB - PSCorp');
  props.setProperty('DB_ID', ss.getId());
  _ss = ss;
  Object.keys(SHEETS).filter(function (n) { return MODULE_TABLES.indexOf(n) < 0 && PST_TABLES.indexOf(n) < 0; }).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const cols = SHEETS[name];
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#e8eef6');
    sh.setFrozenRows(1);
  });
  ['Sheet1', 'Lembar1'].forEach(function (n) { const sh = ss.getSheetByName(n); if (sh && sh.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sh); });
  stagingFolder_();
  if (!readAll_('Settings').length) saveSettings_(DEFAULT_SETTINGS);

  let pwInfo = '(superadmin sudah ada, password tidak diubah)';
  if (!readAll_('Users').some(function (u) { return u.role === 'superadmin'; })) {
    const pw = tempPassword_(), salt = newSalt_(), now = Date.now();
    insert_('Users', { id: uid_('u'), username: 'superadmin', name: 'Super Admin', email: '', role: 'superadmin', subRole: '', companyId: '', status: 'active', passHash: hashPw_(pw, salt), salt: salt, createdAt: now, updatedAt: now });
    pwInfo = 'username: superadmin   password: ' + pw + '   (segera ganti di menu Akun)';
  }
  Object.keys(SHEETS).forEach(bust_);
  Logger.log('✅ Setup selesai.\nDatabase: ' + ss.getUrl() + '\nLogin awal → ' + pwInfo);
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'daily') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('daily').timeBased().everyDays(1).atHour(1).create();
  Logger.log('Pemicu harian terpasang (01.00).');
}

function resetSuperadminPassword() {
  const u = readAll_('Users').find(function (x) { return x.username === 'superadmin'; });
  if (!u) throw new Error('Akun superadmin tidak ada');
  const pw = tempPassword_();
  u.salt = newSalt_(); u.passHash = hashPw_(pw, u.salt); u.status = 'active'; u.role = 'superadmin';
  update_('Users', u);
  Logger.log('Password baru superadmin: ' + pw);
}


/**
 * Jalankan SEKALI dari editor setelah update email: memberi izin kirim email & memasang pengirim antrean.
 * Lalu kirim email uji ke alamat akun Google ini.
 */
function izinkanEmail() {
  ensureMailer_();
  const quota = MailApp.getRemainingDailyQuota();   // memicu permintaan izin kirim email
  // penerima uji: pemilik file database, atau email perusahaan pertama yang terisi
  let to = '';
  try { const o = DriveApp.getFileById(ss_().getId()).getOwner(); to = o ? o.getEmail() : ''; } catch (e) { to = ''; }
  if (!to) { const c = readAll_('Companies').find(function (x) { return /@/.test(x.email || ''); }); to = c ? c.email : ''; }
  if (to) {
    MailApp.sendEmail(to, 'Uji email PSCorp', 'Email PSCorp siap dipakai. Sisa kuota hari ini: ' + quota);
    Logger.log('OK — email uji dikirim ke ' + to + '. Sisa kuota hari ini: ' + quota);
  } else {
    Logger.log('OK — izin email aktif (sisa kuota ' + quota + '). Email uji tidak dikirim karena belum ada email perusahaan; isi dulu di menu Organisasi.');
  }
}

/** Jalankan dari editor untuk membuat backup database sekarang juga (tanpa menunggu hari Minggu). */
function backupSekarang() { Logger.log('Backup dibuat: ' + backupDb_(true) + ' file'); }

/** Cek pemasangan Firebase (FCM) tanpa menampilkan rahasia. Jalankan sekali dari editor. */
function cekFirebase() {
  const sa = fcmConfig_();
  if (!sa) { Logger.log('GAGAL — Script Property FCM_SERVICE_ACCOUNT kosong atau bukan JSON yang utuh (pastikan disalin dari { sampai }).'); return; }
  if (!sa.client_email || !sa.private_key || !sa.project_id) { Logger.log('GAGAL — JSON tidak lengkap (client_email / private_key / project_id tidak ada). Pastikan yang ditempel file service account, bukan google-services.json.'); return; }
  try { CacheService.getScriptCache().remove('fcm_at'); fcmAccessToken_(sa); }
  catch (e) { Logger.log('GAGAL — ' + String(e.message).slice(0, 300)); return; }
  Logger.log('OK — Firebase siap. Project: ' + sa.project_id + ' · akun layanan: ' + sa.client_email.split('@')[0] + '@…');
}
