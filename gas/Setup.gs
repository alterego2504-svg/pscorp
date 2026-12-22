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
  Object.keys(SHEETS).forEach(function (name) {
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
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Uji email PSCorp', 'Email PSCorp siap dipakai. Sisa kuota hari ini: ' + MailApp.getRemainingDailyQuota());
  Logger.log('OK — sisa kuota email hari ini: ' + MailApp.getRemainingDailyQuota());
}

/** Jalankan dari editor untuk membuat backup database sekarang juga (tanpa menunggu hari Minggu). */
function backupSekarang() { Logger.log('Backup dibuat: ' + backupDb_(true) + ' file'); }
