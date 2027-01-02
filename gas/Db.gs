/**
 * Db.gs — Google Sheets sebagai database (gratis).
 * Waktu disimpan sebagai angka epoch (ms); objek/array disimpan sebagai JSON.
 */
/** Database PUSAT: master data + indeks ringkas lintas unit (cepat untuk daftar, dashboard, sinkron). */
const SHEETS = {
  // modul Keuangan (spreadsheet Unit Pusat): Paket = pekerjaan yang ditagih bersama; Tagihan = satu penagihan (DP / Pelunasan)
  Paket: ['id', 'ownerId', 'companyId', 'approverId', 'jobs', 'total', 'dpOn', 'dpAmount', 'dpNote', 'status', 'createdBy', 'createdByName', 'createdAt', 'updatedAt'],
  Tagihan: ['id', 'code', 'no', 'packId', 'kind', 'ownerId', 'companyId', 'approverId', 'amount', 'taxes', 'taxTotal', 'total', 'status', 'rev', 'note', 'noteBy',
    'createdByName', 'createdAt', 'updatedAt', 'verifiedAt', 'verifiedByName', 'dueDay', 'approvedAt', 'approvedByName', 'proofs', 'proofAt', 'proofByName', 'proofNote',
    'returnNote', 'account', 'paidAt', 'paidByName', 'remindDay', 'history', 'files', 'signs'],
  Rekening: ['companyId', 'bank', 'number', 'holder', 'updatedAt', 'updatedByName'],
  BukaTagihan: ['requestId', 'ownerId', 'byId', 'byName', 'at'],
  FinSettings: ['key', 'value'],
  FinCounters: ['key', 'n'],
  FinSigns: ['id', 'data'],
  Dana: ['id', 'no', 'companyId', 'approverId', 'kind', 'purpose', 'amount', 'status', 'rev', 'files', 'note', 'noteBy', 'createdBy', 'createdByName', 'createdAt', 'updatedAt', 'steps', 'signs', 'doc', 'history'],
  Companies: ['id', 'name', 'code', 'type', 'parentId', 'logo', 'color', 'status', 'driveFolderId', 'sheetId', 'createdAt', 'address', 'phone', 'email', 'website', 'logoDoc', 'location', 'storeUrl', 'storeMail'],
  Users: ['id', 'username', 'name', 'email', 'role', 'subRole', 'companyId', 'status', 'passHash', 'salt', 'createdAt', 'updatedAt', 'remoteBy', 'remoteName', 'remoteUntil', 'remoteToken'],
  Sessions: ['token', 'userId', 'createdAt', 'expiresAt', 'lastSeen', 'platform', 'device', 'ua', 'revoked', 'actorId', 'actorName'],
  Devices: ['deviceId', 'userId', 'platform', 'fcmToken', 'updatedAt'],
  Categories: ['id', 'name', 'sort'],
  Services: ['id', 'ownerId', 'categoryId', 'name', 'subtitle', 'description', 'icon', 'color', 'jenisDefault', 'fields', 'requirements', 'active', 'sort', 'createdAt', 'updatedAt', 'fields2', 'fields3', 'fields4', 'photoUrl', 'videoId', 'videoSize', 'videoVer'],
  Favorites: ['userId', 'serviceId'],
  Clients: ['id', 'companyId', 'name', 'address', 'createdAt', 'loc'],
  Carts: ['userId', 'data', 'updatedAt'],
  Requests: ['id', 'code', 'serviceId', 'serviceName', 'ownerId', 'companyId', 'approverId', 'clientId', 'clientName',
    'createdBy', 'createdByName', 'jenis', 'summary', 'status', 'checkDone', 'checkResult', 'dirApproved', 'emergency', 'cycleOf', 'cycleState', 'createdAt', 'updatedAt',
    'archiveState', 'archiveLabel', 'archivedAt', 'cancelSide', 'cancelUnit', 'cancelByName', 'cancelNote',
    'checkedAt', 'checkedByName', 'lengkapAt', 'approvedAt', 'approvedByName', 'startedAt', 'holdAt', 'holdMs', 'finishedAt', 'finishedByName', 'cancelledAt', 'docPhys', 'docOut'],
  Documents: ['id', 'ownerId', 'requestIds', 'cartUserId', 'name', 'mime', 'size', 'fileId', 'kind', 'docRequestId', 'uploadedBy', 'uploadedByName', 'createdAt', 'archived', 'held'],
  DocRequests: ['id', 'requestId', 'ownerId', 'name', 'note', 'status', 'createdBy', 'createdAt', 'updatedAt'],
  Cycles: ['id', 'requestId', 'ownerId', 'name', 'dueDate', 'validUntil', 'status', 'nextRequestId', 'createdBy', 'createdAt', 'remindedAt'],
  SupportOrders: ['id', 'code', 'serviceId', 'serviceName', 'supportId', 'requesterId', 'requesterName', 'requesterCompanyId',
    'clientName', 'fromArea', 'toArea', 'needDate', 'needTime', 'status', 'assigneeId', 'assigneeName', 'vehicleId', 'schedDate', 'schedTime', 'stage', 'createdAt', 'updatedAt',
    'fromLoc', 'toLoc', 'distA', 'durA', 'distB', 'durB', 'stops', 'estLegs', 'optEst', 'reqId', 'acceptedAt', 'poolRemind'],
  Vehicles: ['id', 'companyId', 'name', 'plate', 'status', 'createdAt'],
  Notifications: ['id', 'userId', 'title', 'body', 'link', 'read', 'createdAt'],
  Settings: ['key', 'value'],
  Logs: ['ts', 'userId', 'action', 'detail'],
  Errors: ['id', 'src', 'msg', 'at', 'page', 'n', 'users', 'firstAt', 'lastAt', 'lastBy', 'lastRole', 'ver', 'device'],
  Backups: ['id', 'at', 'doneAt', 'by', 'total', 'ok', 'items'],
  Holidays: ['id', 'day', 'name', 'type', 'unitIds', 'createdBy', 'createdAt', 'deleted'],
  Themes: ['id', 'name', 'image', 'start', 'end', 'scope', 'text', 'createdBy', 'createdAt', 'updatedAt', 'deleted', 'color'],
  Actions: ['id', 'requestId', 'act', 'userId', 'userName', 'role', 'companyId', 'at'],
  Ops: ['opId', 'userId', 'result', 'createdAt'],
  Uploads: ['id', 'userId', 'data', 'createdAt'],
  Avatars: ['userId', 'data', 'updatedAt'],
  Signs: ['userId', 'data', 'updatedAt'],
  Moves: ['id', 'unitId', 'name', 'sub', 'old', 'new', 'st', 'err', 'at'],
  MailQueue: ['id', 'to', 'subject', 'html', 'logoId', 'createdAt', 'sentAt', 'error'],
  Infos: ['id', 'ownerId', 'title', 'body', 'target', 'targetIds', 'createdBy', 'createdByName', 'createdAt', 'deleted'],
  Chats: ['id', 'kind', 'refId', 'ownerId', 'userId', 'userName', 'userRole', 'text', 'docIds', 'mentions', 'createdAt', 'deleted'],
  Leaves: ['id', 'batchId', 'userId', 'userName', 'companyId', 'type', 'day', 'status', 'note', 'decidedBy', 'decidedByName', 'decidedAt', 'decisionNote', 'createdAt', 'cancelledAt'],
  Assets: ['id', 'companyId', 'code', 'name', 'category', 'brand', 'serial', 'condition', 'note', 'createdBy', 'createdAt', 'updatedAt', 'deleted'],
  AssetPhotos: ['assetId', 'data', 'updatedAt'],
  AssetMaint: ['id', 'assetId', 'companyId', 'kind', 'planDay', 'doneDay', 'note', 'status', 'createdBy', 'createdByName', 'createdAt', 'doneBy', 'doneByName', 'notified'],
  AssetOpname: ['id', 'companyId', 'day', 'byName', 'at', 'total', 'found', 'missing', 'detail'],
  Items: ['id', 'companyId', 'name', 'unit', 'stock', 'createdAt', 'updatedAt', 'deleted'],
  StockMoves: ['id', 'itemId', 'companyId', 'type', 'qty', 'before', 'after', 'day', 'byName', 'at', 'note'],
  Events: ['id', 'ownerId', 'title', 'location', 'startDay', 'endDay', 'startTime', 'endTime', 'target', 'targetIds', 'token', 'createdBy', 'createdByName', 'createdAt', 'updatedAt', 'deleted'],
  Attendance: ['id', 'eventId', 'userId', 'userName', 'companyId', 'day', 'at'],
  CleanAreas: ['id', 'companyId', 'name', 'staffId', 'days', 'dueTime', 'minPhoto', 'items', 'createdBy', 'createdAt', 'updatedAt', 'deleted'],
  CleanLogs: ['id', 'areaId', 'companyId', 'day', 'areaName', 'staffId', 'staffName', 'status', 'items', 'photos', 'photoN', 'minPhoto', 'dueTime', 'sentAt', 'late', 'redoNote', 'redoBy', 'redoAt', 'redoN', 'createdAt'],
  Damages: ['id', 'companyId', 'place', 'title', 'note', 'photos', 'byId', 'byName', 'status', 'createdAt', 'takenBy', 'takenAt', 'doneBy', 'doneAt', 'doneNote'],
  Trips: ['id', 'supportId', 'orderIds', 'assigneeId', 'assigneeName', 'vehicleId', 'schedDate', 'schedTime', 'stops', 'status', 'estLegs', 'createdBy', 'createdByName', 'createdAt', 'updatedAt']
};

/** Spreadsheet MILIK UNIT (ID diisi Superadmin): data lengkap & metadata unit tersebut. */
const UNIT_SHEETS = {
  kerja: {
    Pengajuan: ['id', 'code', 'serviceId', 'serviceName', 'companyId', 'companyName', 'clientName', 'clientAddress', 'createdBy', 'createdByName', 'jenis',
      'summary', 'answers', 'status', 'checklist', 'checkDone', 'checkResult', 'dirApproved', 'dirApprovedBy', 'dirApprovedAt', 'emergency', 'cycleOf', 'cycleState', 'createdAt', 'updatedAt', 'clientLoc'],
    Riwayat: ['id', 'requestId', 'at', 'by', 'byName', 'action', 'status', 'note'],
    Dokumen: ['id', 'requestIds', 'name', 'mime', 'size', 'fileId', 'kind', 'docRequestId', 'uploadedBy', 'uploadedByName', 'createdAt'],
    Checklist: ['id', 'requestId', 'version', 'items', 'result', 'checkerId', 'checkerName', 'letterNo', 'docId', 'createdAt', 'docxId'],
    PermintaanDokumen: ['id', 'requestId', 'name', 'note', 'status', 'createdBy', 'createdAt', 'updatedAt'],
    Siklus: ['id', 'requestId', 'name', 'dueDate', 'validUntil', 'status', 'nextRequestId', 'createdBy', 'createdAt']
  },
  support: {
    Pesanan: ['id', 'code', 'serviceId', 'serviceName', 'requesterId', 'requesterName', 'requesterCompanyId', 'clientName', 'fromArea', 'fromAddr', 'toArea', 'toAddr',
      'item', 'needDate', 'needTime', 'answers', 'status', 'assigneeId', 'assigneeName', 'vehicleId', 'schedDate', 'schedTime', 'stage', 'createdAt', 'updatedAt'],
    LogProgres: ['id', 'orderId', 'at', 'by', 'byName', 'action', 'stage', 'note', 'photoId'],
    Dokumen: ['id', 'requestIds', 'name', 'mime', 'size', 'fileId', 'kind', 'docRequestId', 'uploadedBy', 'uploadedByName', 'createdAt']
  }
};

/** Tabel kecil yang sering dibaca → di-cache 2 menit. */
const CACHED_TABLES = ['Users', 'Settings', 'Services', 'Categories', 'Companies', 'Vehicles', 'Devices', 'Leaves', 'AssetMaint', 'Holidays'];
let _ss = null;
const _mem = {};

function ss_() {
  if (_ss) return _ss;
  const id = PropertiesService.getScriptProperties().getProperty('DB_ID');
  if (id) return (_ss = SpreadsheetApp.openById(id));
  throw new Error('Database belum di-setup. Jalankan fungsi setup() dari editor Apps Script.');
}

/** Tabel modul tambahan (Cuti, Inventaris, dan modul berikutnya) disimpan di spreadsheet terpisah
 *  dari database proses kerja. ID diisi Superadmin di Pengaturan (Script Property MODULE_DB_ID). */
const MODULE_TABLES = ['Chats', 'Leaves', 'Assets', 'AssetPhotos', 'AssetMaint', 'AssetOpname', 'Items', 'StockMoves', 'Events', 'Attendance', 'CleanAreas', 'CleanLogs', 'Damages'];
let _mss = null;
function moduleSs_() {
  if (_mss) return _mss;
  const id = PropertiesService.getScriptProperties().getProperty('MODULE_DB_ID');
  if (!id) throw err_('Spreadsheet modul (Cuti & Inventaris) belum diatur. Superadmin: isi ID-nya di Pengaturan.', 'MODULE_DB');
  try { return (_mss = SpreadsheetApp.openById(id)); } catch (e) { throw err_('Spreadsheet modul tidak bisa dibuka. Periksa ID dan izin aksesnya di Pengaturan.', 'MODULE_DB'); }
}
function moduleReady_() { return !!PropertiesService.getScriptProperties().getProperty('MODULE_DB_ID'); }

function sheet_(name) {
  const book = MODULE_TABLES.indexOf(name) >= 0 ? moduleSs_() : PST_TABLES.indexOf(name) >= 0 ? pstSs_() : ss_();
  let sh = book.getSheetByName(name);
  if (!sh && SHEETS[name]) {
    // tabel baru dari pembaruan aplikasi: dibuat otomatis tanpa perlu menjalankan setup() lagi
    sh = book.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  if (!sh) throw new Error('Sheet ' + name + ' tidak ditemukan. Jalankan setup() lagi.');
  return sh;
}

/*
 * Google Sheets mengubah teks "2027-12-10" / "08:00" menjadi tanggal/jam otomatis.
 * Kolom yang menyimpan tanggal ISO atau jam dikembalikan ke teks aslinya saat dibaca; kolom waktu lain tetap milidetik.
 */
const ISO_DATE_COLS = ['dueDate', 'validUntil', 'needDate', 'schedDate'];
const TIME_COLS = ['schedTime', 'startTime', 'endTime', 'dueTime'];
function sheetTz_(sh) { try { return sh.getParent().getSpreadsheetTimeZone() || tz_(); } catch (e) { return tz_(); } }
function cellVal_(col, v, tz) {
  if (!(v instanceof Date)) return v;
  if (ISO_DATE_COLS.indexOf(col) >= 0) return Utilities.formatDate(v, tz || tz_(), 'yyyy-MM-dd');
  if (TIME_COLS.indexOf(col) >= 0) return Utilities.formatDate(v, tz || tz_(), 'HH:mm');
  return v.getTime();
}

function readAll_(name) {
  if (_mem[name]) return _mem[name];
  const cached = CACHED_TABLES.indexOf(name) >= 0;
  if (cached) {
    const c = CacheService.getScriptCache().get('tbl_' + name);
    if (c) { try { return (_mem[name] = JSON.parse(c)); } catch (e) { /* baca ulang */ } }
  }
  const sh = sheet_(name);
  const cols = SHEETS[name];
  const last = sh.getLastRow();
  const tz = sheetTz_(sh);
  let rows = [];
  if (last >= 2) {
    rows = sh.getRange(2, 1, last - 1, cols.length).getValues().map(function (r, i) {
      const o = { _row: i + 2 };
      cols.forEach(function (c, j) { o[c] = cellVal_(c, r[j], tz); });
      return o;
    });
  }
  if (cached) { try { CacheService.getScriptCache().put('tbl_' + name, JSON.stringify(rows), 120); } catch (e) { /* >100KB */ } }
  return (_mem[name] = rows);
}

const VERSIONED_TABLES = ['Companies', 'Users', 'Categories', 'Services', 'Requests', 'Documents', 'DocRequests',
  'Cycles', 'SupportOrders', 'Trips', 'Vehicles', 'Notifications', 'Settings', 'Clients', 'Avatars', 'Infos', 'Leaves', 'AssetMaint', 'Holidays', 'Themes', 'CleanLogs', 'Damages', 'Tagihan', 'Paket', 'Rekening', 'BukaTagihan', 'Dana'];

function bust_(name) {
  if (_lockOn) _lockTables[name] = 1;
  delete _mem[name];
  const c = CacheService.getScriptCache();
  if (CACHED_TABLES.indexOf(name) >= 0) c.remove('tbl_' + name);
  if (VERSIONED_TABLES.indexOf(name) >= 0) {
    const now = String(Date.now());
    c.putAll({ ['tv_' + name]: now, ver: now }, 21600);
  }
}

/** Versi data global (untuk cek perubahan ringan tanpa membuka Spreadsheet). */
function dataVersion_() {
  const c = CacheService.getScriptCache();
  let v = c.get('ver');
  if (!v) { v = String(Date.now()); c.put('ver', v, 21600); }
  return Number(v);
}

/** Versi per tabel; bila hilang dari cache dianggap baru berubah (klien akan mengambil ulang). */
function tableVersion_(name) {
  const v = CacheService.getScriptCache().get('tv_' + name);
  return v ? Number(v) : Date.now();
}

function rowValues_(name, obj) {
  return SHEETS[name].map(function (c) {
    const v = obj[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    if (typeof v === 'string' && /^[=+\-@]/.test(v) && v.length > 1 && isNaN(Number(v))) return "'" + v; // cegah formula injection
    return v;
  });
}

/** Kolom baru ditambahkan di akhir; tulis ulang judul kolom bila sheet lama belum memilikinya (dicek sekali per 6 jam). */
function ensureHeader_(name) {
  const c = CacheService.getScriptCache(), k = 'hdr_' + name + '_' + SHEETS[name].length;
  if (c.get(k)) return;
  const sh = sheet_(name), cols = SHEETS[name];
  if (sh.getMaxColumns() < cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), cols.length - sh.getMaxColumns());
  const cur = sh.getRange(1, 1, 1, cols.length).getValues()[0];
  if (cols.some(function (h, i) { return cur[i] !== h; })) sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
  c.put(k, '1', 21600);
}
function uEnsureHeader_(companyId, name) {
  const cols = unitCols_(companyId, name), sh = uSheet_(companyId, name);
  if (sh.getMaxColumns() < cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), cols.length - sh.getMaxColumns());
  const cur = sh.getRange(1, 1, 1, cols.length).getValues()[0];
  if (cols.some(function (h, i) { return cur[i] !== h; })) sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
}

function insert_(name, obj) {
  sheet_(name).appendRow(rowValues_(name, obj));
  bust_(name);
  return obj;
}

function insertMany_(name, list) {
  if (!list.length) return;
  // di luar giliran, dua perintah bersamaan bisa menulis ke baris yang sama: minta giliran dulu; bila penuh, tambah per baris (aman)
  if (!_lockOn) {
    try { return withLock_(function () { return insertMany_(name, list); }); }
    catch (e) { if (e.code !== 'BUSY') throw e; list.forEach(function (o) { insert_(name, o); }); return; }
  }
  const sh = sheet_(name);
  const rows = list.map(function (o) { return rowValues_(name, o); });
  const at = sh.getLastRow() + 1;
  sheetRoom_(sh, at + rows.length);
  sh.getRange(at, 1, rows.length, rows[0].length).setValues(rows);
  bust_(name);
}

function update_(name, obj) {
  if (!obj || !obj._row) throw new Error('Baris tidak valid untuk ' + name);
  sheet_(name).getRange(obj._row, 1, 1, SHEETS[name].length).setValues([rowValues_(name, obj)]);
  bust_(name);
  // update-59: pesanan Messenger pengiriman dokumen → status Dokumen Keluar ikut berubah
  if (name === 'SupportOrders' && obj.reqId && typeof dkOrderChanged_ === 'function') { try { dkOrderChanged_(obj); } catch (e) { console.warn('dk: ' + e.message); } }
  return obj;
}

/** update-93: pastikan lembar punya cukup baris (menghapus memperkecil lembar; Sheets menolak bila semua baris data dihapus). */
function sheetRoom_(sh, need) {
  const max = sh.getMaxRows();
  if (max < need) sh.insertRowsAfter(max, need - max + 50);
}

function deleteRows_(name, rows) {
  // hapus per blok baris berurutan (jauh lebih cepat daripada satu per satu)
  const nums = rows.map(function (r) { return r._row; }).sort(function (a, b) { return b - a; });
  const sh = sheet_(name);
  if (nums.length) sheetRoom_(sh, sh.getLastRow() + 5);
  let i = 0;
  while (i < nums.length) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] - 1) j++;
    sh.deleteRows(nums[j], j - i + 1);
    i = j + 1;
  }
  if (nums.length) bust_(name);
}

function findBy_(name, key, val) {
  const s = String(val);
  return readAll_(name).find(function (r) { return String(r[key]) === s; }) || null;
}

function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }

function parseJson_(s, def) {
  if (s === '' || s === null || s === undefined) return def;
  if (typeof s === 'object') return s;
  try { return JSON.parse(s); } catch (e) { return def; }
}

function str_(v, n) { return String(v === null || v === undefined ? '' : v).trim().slice(0, n || 500); }

function uid_(prefix) {
  return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Satu per satu: perintah yang menulis data menunggu gilirannya (maks. 25 detik). update-81: sesudah mendapat giliran data dibaca ulang
 *  (bisa sudah diubah pengguna lain selama menunggu), dan semua tulisan dipastikan tersimpan sebelum giliran berikutnya. */
let _lockOn = false;
let _lockTables = {};
function withLock_(fn) {
  if (_lockOn) return fn();   // sudah memegang giliran
  const lock = LockService.getScriptLock();
  try { lock.waitLock(25000); } catch (e) { throw err_('Server sedang sibuk, coba lagi sebentar', 'BUSY'); }
  try { resetCheck_(); } catch (e) { lock.releaseLock(); throw e; }   // update-94: reset dimulai saat menunggu giliran
  _lockOn = true; _lockTables = {};
  Object.keys(_mem).forEach(function (k) { delete _mem[k]; });
  Object.keys(_unit).forEach(function (k) { delete _unit[k]; });
  try {
    const out = fn();
    SpreadsheetApp.flush();
    return out;
  } catch (e) {
    try { SpreadsheetApp.flush(); } catch (e2) { /* abaikan */ }
    throw e;
  } finally {
    _lockOn = false;
    // tandai berubah sekali lagi setelah benar-benar tersimpan, supaya cache/sinkron yang sempat membaca data lama ikut diperbarui
    try { Object.keys(_lockTables).forEach(bust_); } catch (e) { /* abaikan */ }
    lock.releaseLock();
  }
}

function log_(userId, action, detail) {
  try { sheet_('Logs').appendRow([Date.now(), userId || '', action, String(detail || '').slice(0, 500)]); } catch (e) { /* abaikan */ }
}

function tz_() { return Session.getScriptTimeZone() || 'Asia/Jakarta'; }
function fmtDate_(ms, pattern) { return Utilities.formatDate(new Date(Number(ms)), tz_(), pattern || 'dd MMM yyyy'); }

/* ---------- Pengaturan ---------- */
const DEFAULT_SETTINGS = {
  appName: 'PSCorp',
  leaveQuota: 12,
  appLogo: '',
  appColor: '',
  sessionDays: 60,
  maxSessions: 3,
  pollSeconds: 60,
  archiveYears: 3,
  slaDays: 3,
  uploadMaxMB: 200,
  dueSoonDays: 30
};

function getSettings_() {
  const out = Object.assign({}, DEFAULT_SETTINGS);
  try { readAll_('Settings').forEach(function (r) { if (r.key) out[r.key] = r.value; }); } catch (e) { /* belum setup */ }
  return out;
}

function saveSettings_(obj) {
  const rows = readAll_('Settings');
  Object.keys(obj).forEach(function (k) {
    const r = rows.find(function (x) { return x.key === k; });
    if (r) { r.value = obj[k]; update_('Settings', r); } else insert_('Settings', { key: k, value: obj[k] });
  });
  bust_('Settings');
}

/* ---------- Spreadsheet & folder milik unit ---------- */
const _unit = {};

function unitInfo_(companyId) {
  const c = findBy_('Companies', 'id', companyId);
  if (!c || (c.type !== 'kerja' && c.type !== 'support')) throw new Error('Unit pemilik tidak ditemukan');
  if (!c.sheetId || !c.driveFolderId) throw err_('Unit ' + c.name + ' belum memiliki ID Spreadsheet/folder Drive. Hubungi Superadmin.');
  return c;
}

function unitSs_(companyId) {
  if (_unit['ss_' + companyId]) return _unit['ss_' + companyId];
  const c = unitInfo_(companyId);
  let ss; try { ss = SpreadsheetApp.openById(c.sheetId); } catch (e) { console.warn('spreadsheet ' + c.code + ': ' + e.message); throw err_('Penyimpanan ' + c.name + ' sedang bermasalah. Hubungi Superadmin.', 'STORE'); }
  return (_unit['ss_' + companyId] = ss);
}

/** Spreadsheet unit bisa dibuka? Untuk pekerjaan yang menyentuh banyak unit: yang bermasalah dilewati, unit lain tetap jalan. */
function unitUp_(companyId) {
  const k = 'up_' + companyId;
  if (_unit[k] === undefined) { try { unitSs_(companyId); _unit[k] = true; } catch (e) { _unit[k] = false; } }
  return _unit[k];
}
function unitFolder_(companyId) { return DriveApp.getFolderById(unitInfo_(companyId).driveFolderId); }

function unitCols_(companyId, name) {
  const c = unitInfo_(companyId);
  const cols = (UNIT_SHEETS[c.type] || {})[name];
  if (!cols) throw new Error('Tab ' + name + ' tidak ada untuk unit ' + c.type);
  return cols;
}

function uSheet_(companyId, name) {
  const sh = unitSs_(companyId).getSheetByName(name);
  if (!sh) throw err_('Tab "' + name + '" hilang di Spreadsheet unit. Superadmin: simpan ulang unit untuk menyiapkan tab.');
  return sh;
}

function uRead_(companyId, name) {
  const k = companyId + ':' + name;
  if (_unit[k]) return _unit[k];
  const sh = uSheet_(companyId, name), cols = unitCols_(companyId, name), last = sh.getLastRow(), tz = sheetTz_(sh);
  let rows = [];
  if (last >= 2) {
    rows = sh.getRange(2, 1, last - 1, cols.length).getValues().map(function (r, i) {
      const o = { _row: i + 2 };
      cols.forEach(function (c, j) { o[c] = cellVal_(c, r[j], tz); });
      return o;
    });
  }
  return (_unit[k] = rows);
}

function uVals_(companyId, name, obj) {
  return unitCols_(companyId, name).map(function (c) {
    const v = obj[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    if (typeof v === 'string' && /^[=+\-@]/.test(v) && v.length > 1 && isNaN(Number(v))) return "'" + v;
    return v;
  });
}

function uInsert_(companyId, name, list) {
  list = Array.isArray(list) ? list : [list];
  if (!list.length) return;
  const sh = uSheet_(companyId, name);
  const rows = list.map(function (o) { return uVals_(companyId, name, o); });
  const at = sh.getLastRow() + 1;
  sheetRoom_(sh, at + rows.length);
  sh.getRange(at, 1, rows.length, rows[0].length).setValues(rows);
  delete _unit[companyId + ':' + name];
}

/** Perbarui baris unit berdasarkan id (menggabungkan field yang dikirim). */
function uPatch_(companyId, name, id, patch) {
  const row = uRead_(companyId, name).find(function (r) { return String(r.id) === String(id); });
  if (!row) throw new Error(name + ' ' + id + ' tidak ditemukan di Spreadsheet unit');
  Object.assign(row, patch);
  uSheet_(companyId, name).getRange(row._row, 1, 1, unitCols_(companyId, name).length).setValues([uVals_(companyId, name, row)]);
  return row;
}

/** Cek akses file lewat Drive API (tanpa memicu galat izin yang membuat Google membalas halaman error). */
function driveAccess_(id) {
  try {
    const res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?supportsAllDrives=true&fields=id,name,mimeType,trashed,capabilities(canEdit)', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { ok: false, code: res.getResponseCode() };
    const f = JSON.parse(res.getContentText());
    return { ok: !f.trashed, canEdit: !!(f.capabilities && f.capabilities.canEdit), mime: f.mimeType, name: f.name, trashed: !!f.trashed };
  } catch (e) { return { ok: null }; }   // pemeriksaan tidak tersedia → lanjut ke cara lama
}
function scriptOwnerEmail_() {
  try { const e = Session.getEffectiveUser().getEmail(); if (e) return e; } catch (x) { /* akses anonim */ }
  try {
    const res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) return JSON.parse(res.getContentText()).user.emailAddress;
  } catch (x) { /* abaikan */ }
  return 'akun Google pemilik Apps Script';
}

/** Spreadsheet & folder harus bisa dibuka dan diubah akun server. */
function unitAccess_(sheetId, folderId) {
  let ss, folder;
  const owner = scriptOwnerEmail_();
  const a = driveAccess_(sheetId), b = driveAccess_(folderId);
  if (a.ok === false) throw err_('Spreadsheet unit tidak bisa dibuka' + (a.trashed ? ' (ada di Sampah)' : '') + '. Pastikan ID benar dan bagikan sebagai Editor ke ' + owner, 'VALIDATION');
  if (a.ok && a.mime !== 'application/vnd.google-apps.spreadsheet') throw err_('ID Spreadsheet unit bukan Google Sheets (' + (a.name || 'file lain') + ')', 'VALIDATION');
  if (a.ok && !a.canEdit) throw err_('Spreadsheet unit hanya bisa dilihat. Bagikan sebagai Editor ke ' + owner, 'VALIDATION');
  if (b.ok === false) throw err_('Folder Drive unit tidak bisa dibuka' + (b.trashed ? ' (ada di Sampah)' : '') + '. Pastikan ID benar dan bagikan sebagai Editor ke ' + owner, 'VALIDATION');
  if (b.ok && b.mime !== 'application/vnd.google-apps.folder') throw err_('ID folder Drive unit bukan folder (' + (b.name || 'file lain') + ')', 'VALIDATION');
  if (b.ok && !b.canEdit) throw err_('Folder Drive unit hanya bisa dilihat. Bagikan sebagai Editor ke ' + owner, 'VALIDATION');
  try { ss = SpreadsheetApp.openById(sheetId); } catch (e) { throw err_('Spreadsheet tidak bisa dibuka. Pastikan ID benar dan dibagikan sebagai Editor ke ' + owner, 'VALIDATION'); }
  try { folder = DriveApp.getFolderById(folderId); folder.getName(); } catch (e) { throw err_('Folder Drive tidak bisa dibuka. Pastikan ID benar dan dibagikan sebagai Editor ke ' + owner, 'VALIDATION'); }
  return { ss: ss, folder: folder };
}
/** Cek akses & siapkan tab di Spreadsheet unit. Dipanggil saat Superadmin menyimpan unit. */
function prepareUnitStorage_(type, sheetId, folderId) {
  const x = unitAccess_(sheetId, folderId), ss = x.ss, folder = x.folder;
  const tabs = UNIT_SHEETS[type] || {};
  Object.keys(tabs).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, tabs[name].length).setValues([tabs[name]]).setFontWeight('bold').setBackground('#e8eef6');
    sh.setFrozenRows(1);
  });
  return { sheetUrl: ss.getUrl(), folderName: folder.getName() };
}
