/**
 * Code.gs — GAS sebagai API JSON untuk UI lokal (APK/EXE) dan PWA.
 *
 * POST  body (text/plain JSON): {action, token, payload, meta}  atau  {token, meta, batch:[{action, payload}]}
 * GET   ?api=v                       → versi data (cek perubahan ringan, tanpa membuka Spreadsheet)
 * GET   ?api=poll&device=..&since=.. → notifikasi baru untuk tray Windows
 */
const R_ALL = '*';
const R_SUPER = ['superadmin'];
const R_REQ = ['marketing', 'admin_uu', 'marketing_uk'];
const R_OWNER = ['superadmin', 'dir_uk', 'admin_uk'];
const R_BUILDER = ['superadmin', 'dir_uk'];

function routes_() {
  return {
    'auth.login': { roles: 'public', fn: hLogin_ },
    'app.config': { roles: 'public', fn: function () { return publicSettings_(); } },
    'auth.logout': { roles: R_ALL, fn: hLogout_ },
    'auth.changePassword': { roles: R_ALL, fn: hChangePassword_ },
    'sync': { roles: R_ALL, fn: hSync_ },

    'fav.toggle': { roles: R_ALL, fn: hFavoriteToggle_ },
    'cart.save': { roles: R_REQ, fn: hCartSave_ },
    'cart.docs': { roles: R_REQ, fn: hCartDocs_ },
    'checkout': { roles: R_REQ, fn: hCheckout_ },
    'req.get': { roles: R_ALL, fn: hRequestGet_ },
    'req.act': { roles: R_ALL, fn: hRequestAct_ },

    'upload.start': { roles: R_ALL, fn: hUploadStart_ },
    'upload.chunk': { roles: R_ALL, fn: hUploadChunk_ },
    'upload.commit': { roles: R_ALL, fn: hUploadCommit_ },
    'upload.status': { roles: R_ALL, fn: hUploadStatus_ },
    'doc.delete': { roles: R_REQ, fn: hDocDelete_ },
    'file.read': { roles: R_ALL, fn: hFileRead_ },

    'so.create': { roles: R_ALL, fn: hSupportCreate_ },
    'so.get': { roles: R_ALL, fn: hSupportGet_ },
    'chat.list': { roles: R_ALL, fn: hChatList_ },
    'chat.send': { roles: R_ALL, fn: hChatSend_ },
    'chat.del': { roles: R_ALL, fn: hChatDelete_ },
    'so.people': { roles: R_ALL, fn: hSupportPeople_ },
    'trip.create': { roles: ['admin_us'], fn: hTripCreate_ },
    'trip.get': { roles: R_ALL, fn: hTripGet_ },
    'trip.act': { roles: R_ALL, fn: hTripAct_ },
    'so.act': { roles: R_ALL, fn: hSupportAct_ },
    'vehicle.save': { roles: ['superadmin', 'admin_us'], fn: hVehicleSave_ },

    'dash.get': { roles: R_ALL, fn: hDashboard_ },
    'dash.export': { roles: R_ALL, fn: hExport_ },
    'dash.rekap': { roles: R_ALL, fn: hRekap_ },
    'notif.read': { roles: R_ALL, fn: hNotifRead_ },
    'notif.test': { roles: R_ALL, fn: hNotifTest_ },

    'service.save': { roles: R_BUILDER, fn: hServiceSave_ },
    'service.delete': { roles: R_BUILDER, fn: hServiceDelete_ },
    'category.save': { roles: R_SUPER, fn: hCategorySave_ },
    'category.delete': { roles: R_SUPER, fn: hCategoryDelete_ },
    'company.list': { roles: R_SUPER, fn: hCompanyList_ },
    'company.save': { roles: R_SUPER, fn: hCompanySave_ },
    'user.list': { roles: R_SUPER, fn: hUserList_ },
    'user.save': { roles: R_SUPER, fn: hUserSave_ },
    'user.sign': { roles: R_SUPER, fn: hSignSave_ },
    'user.sign.get': { roles: R_SUPER, fn: hSignGet_ },
    'user.resetPassword': { roles: R_SUPER, fn: hUserResetPassword_ },
    'session.list': { roles: R_SUPER, fn: hSessionList_ },
    'session.revoke': { roles: R_SUPER, fn: hSessionRevoke_ },
    'settings.get': { roles: R_SUPER, fn: hSettingsGet_ },
    'settings.save': { roles: R_SUPER, fn: hSettingsSave_ },
    'theme.list': { roles: R_SUPER, fn: hThemeList_ },
    'theme.save': { roles: R_SUPER, fn: hThemeSave_ },
    'theme.delete': { roles: R_SUPER, fn: hThemeDelete_ },
    'err.report': { roles: R_ALL, fn: hErrReport_ },
    'err.list': { roles: R_SUPER, fn: hErrList_ },
    'err.delete': { roles: R_SUPER, fn: hErrDelete_ },
    'backup.list': { roles: R_SUPER, fn: hBackupList_ },
    'backup.run': { roles: R_SUPER, fn: hBackupRun_ },
    'logs.list': { roles: R_SUPER, fn: hLogs_ },
    'archive.list': { roles: R_SUPER, fn: hArchiveList_ },
    'archive.prepare': { roles: R_SUPER, fn: hArchivePrepare_ },
    'archive.done': { roles: R_SUPER, fn: hArchiveDone_ },
    'archive.undo': { roles: R_SUPER, fn: hArchiveUndo_ },
    'profile.photo': { roles: R_ALL, fn: hProfilePhoto_ },
    'user.transfer': { roles: R_SUPER, fn: hUserTransfer_ },
    'info.list': { roles: R_ALL, fn: hInfoList_ },
    'info.targets': { roles: R_ALL, fn: hInfoTargets_ },
    'info.create': { roles: R_ALL, fn: hInfoCreate_ },
    'info.delete': { roles: R_ALL, fn: hInfoDelete_ },
    'service.video': { roles: R_BUILDER, fn: hServiceVideo_ },
    'req.purge': { roles: R_SUPER, fn: hRequestPurge_ },
    'req.fix': { roles: R_SUPER, fn: hRequestFix_ },
    'so.purge': { roles: R_SUPER, fn: hOrderPurge_ },
    'pindah.info': { roles: R_SUPER, fn: hMoveInfo_ },
    'pindah.start': { roles: R_SUPER, fn: hMoveStart_ },
    'pindah.step': { roles: R_SUPER, fn: hMoveStep_ },
    'pindah.retry': { roles: R_SUPER, fn: hMoveRetry_ },
    'pindah.skip': { roles: R_SUPER, fn: hMoveSkip_ },
    'reset.info': { roles: R_SUPER, fn: hResetInfo_ },
    'reset.start': { roles: R_SUPER, fn: hResetStart_ },
    'reset.step': { roles: R_SUPER, fn: hResetStep_ },
    'wipe.list': { roles: R_SUPER, fn: hWipeList_ },
    'wipe.export': { roles: R_SUPER, fn: hWipeExport_ },
    'wipe.run': { roles: R_SUPER, fn: hWipeRun_ },
    'so.fix': { roles: R_SUPER, fn: hOrderFix_ },
    'service.videoGet': { roles: R_ALL, fn: hServiceVideoGet_ },
    'event.list': { roles: R_ALL, fn: hEventList_ },
    'holiday.list': { roles: R_ALL, fn: hHolidayList_ },
    'geo.search': { roles: R_ALL, fn: hGeoSearch_ },
    'geo.link': { roles: R_ALL, fn: hGeoLink_ },
    'geo.reverse': { roles: R_ALL, fn: hGeoReverse_ },
    'geo.estimate': { roles: R_ALL, fn: hGeoEstimate_ },
    'geo.area': { roles: R_ALL, fn: function (p) { return { label: areaLabel_(locClean_(p.loc)) }; } },
    'holiday.save': { roles: R_SUPER, fn: hHolidaySave_ },
    'holiday.delete': { roles: R_SUPER, fn: hHolidayDelete_ },
    'event.targets': { roles: R_ALL, fn: hEventTargets_ },
    'event.save': { roles: R_ALL, fn: hEventSave_ },
    'event.delete': { roles: R_ALL, fn: hEventDelete_ },
    'event.qr': { roles: R_ALL, fn: hEventQr_ },
    'event.scan': { roles: R_ALL, fn: hEventScan_ },
    'event.rekap': { roles: R_ALL, fn: hEventRekap_ },
    'event.export': { roles: R_ALL, fn: hEventExport_ },
    'leave.list': { roles: R_ALL, fn: hLeaveList_ },
    'leave.create': { roles: R_ALL, fn: hLeaveCreate_ },
    'leave.decide': { roles: R_ALL, fn: hLeaveDecide_ },
    'leave.cancel': { roles: R_ALL, fn: hLeaveCancel_ },
    'leave.revoke': { roles: R_ALL, fn: hLeaveRevoke_ },
    'leave.export': { roles: R_ALL, fn: hLeaveExport_ },
    'inv.list': { roles: R_ALL, fn: hInvList_ },
    'inv.export': { roles: R_ALL, fn: hInvExport_ },
    'asset.get': { roles: R_ALL, fn: hAssetGet_ },
    'asset.save': { roles: R_ALL, fn: hAssetSave_ },
    'asset.delete': { roles: R_ALL, fn: hAssetDelete_ },
    'asset.opname': { roles: R_ALL, fn: hAssetOpname_ },
    'maint.save': { roles: R_ALL, fn: hMaintSave_ },
    'item.save': { roles: R_ALL, fn: hItemSave_ },
    'stock.move': { roles: R_ALL, fn: hStockMove_ },
    'fin.get': { roles: FIN_ROLES, fn: hFinGet_ },
    'fin.save': { roles: FIN_ROLES, fn: hFinSave_ },
    'fin.list': { roles: FIN_ROLES, fn: hFinList_ },
    'fin.export': { roles: FIN_ROLES, fn: hFinExport_ },
    'dk.ask': { roles: R_ALL, fn: hDkAsk_ },
    'dk.ship': { roles: ['admin_uk', 'dir_uk'], fn: hDkShip_ },
    'dk.items': { roles: ['admin_uk', 'dir_uk'], fn: hDkItems_ },
    'dk.proof': { roles: ['admin_uk', 'dir_uk'], fn: hDkProof_ },
    'dk.list': { roles: ['admin_uk', 'dir_uk'], fn: hDkList_ },
    'dk.export': { roles: ['admin_uk', 'dir_uk'], fn: hDkExport_ },
    'clean.list': { roles: R_CLEAN, fn: hCleanList_ },
    'clean.get': { roles: R_CLEAN, fn: hCleanGet_ },
    'clean.photo': { roles: R_CLEAN, fn: hCleanPhoto_ },
    'clean.send': { roles: R_GA, fn: hCleanSend_ },
    'clean.redo': { roles: R_CLEAN_ADM, fn: hCleanRedo_ },
    'clean.assign': { roles: R_CLEAN_ADM, fn: hCleanAssign_ },
    'clean.area.save': { roles: R_CLEAN_ADM, fn: hCleanAreaSave_ },
    'clean.area.delete': { roles: R_CLEAN_ADM, fn: hCleanAreaDelete_ },
    'clean.recap': { roles: ['admin_uk', 'admin_uu', 'dir_uk', 'dir_uu'], fn: hCleanRecap_ },
    'clean.export': { roles: ['admin_uk', 'admin_uu', 'dir_uk', 'dir_uu'], fn: hCleanExport_ },
    'damage.create': { roles: R_GA, fn: hDamageCreate_ },
    'damage.act': { roles: R_CLEAN_ADM.concat(R_GA), fn: hDamageAct_ },
    'dana.create': { roles: R_DANA, fn: danaFn_(['admin'], hDanaCreate_) },
    'dana.revise': { roles: R_DANA, fn: danaFn_(['admin', 'direktur'], hDanaRevise_) },
    'dana.kinds': { roles: R_DANA, fn: danaFn_(['finpst'], hDanaKinds_) },
    'dana.act': { roles: R_DANA, fn: danaFn_(null, hDanaAct_) },
    'dana.file': { roles: R_DANA, fn: danaFn_(null, hDanaFile_) },
    'dana.export': { roles: R_DANA, fn: danaFn_(null, hDanaExport_) },
    'bill.create': { roles: R_FINANCE, fn: billFn_(['admin'], hBillCreate_) },
    'bill.revise': { roles: R_FINANCE, fn: billFn_(['admin'], hBillRevise_) },
    'bill.settle': { roles: R_FINANCE, fn: billFn_(['admin'], hBillSettle_) },
    'bill.verify': { roles: R_FINANCE, fn: billFn_(['pusat'], hBillVerify_) },
    'bill.act': { roles: R_FINANCE, fn: billFn_(null, hBillAct_) },
    'bill.proof': { roles: R_FINANCE, fn: billFn_(['admin'], hBillProof_) },
    'bill.file': { roles: R_FINANCE, fn: billFn_(null, hBillFile_) },
    'bill.unlock': { roles: R_FINANCE, fn: billFn_(['direktur'], hUnlock_) },
    'bill.account': { roles: R_FINANCE, fn: billFn_(['pusat'], hAccountSave_) },
    'bill.report': { roles: R_FINANCE, fn: billFn_(null, hBillReport_) },
    'bill.export': { roles: R_FINANCE, fn: billFn_(null, hBillExport_) },
    'bill.settings': { roles: R_FINANCE, fn: billFn_(['pusat'], hBillSettings_) },
    'bill.settings.save': { roles: R_FINANCE, fn: billFn_(['pusat'], hBillSettingsSave_) },
    'remote.targets': { roles: ['superadmin', 'dir_uu', 'dir_uk'], fn: hRemoteTargets_ },
    'remote.start': { roles: ['superadmin', 'dir_uu', 'dir_uk'], fn: hRemoteStart_ },
    'remote.stop': { roles: R_ALL, fn: hRemoteStop_ },
    'cron.run': { roles: R_SUPER, fn: function () { return { expired: expireCycles_(true) }; } }
  };
}

function err_(msg, code) { const e = new Error(msg); e.code = code || 'ERR'; return e; }

function runOne_(routes, action, payload, base) {
  try {
    const route = routes[action];
    if (!route) throw err_('Aksi tidak dikenal: ' + action);
    if (String(action).indexOf('reset.') !== 0) resetCheck_();   // update-94: aplikasi dikunci selama reset
    const ctx = Object.assign({}, base);
    if (route.roles !== 'public') {
      if (!base.auth) base.auth = authenticate_(base.token);
      if (route.roles !== R_ALL && route.roles.indexOf(base.auth.user.role) < 0) throw err_('Akses ditolak', 'FORBIDDEN');
      ctx.user = base.auth.user; ctx.session = base.auth.session;
      if (ctx.session.actorId && REMOTE_BLOCKED.indexOf(action) >= 0) throw err_('Tidak tersedia saat remote workspace', 'FORBIDDEN');
    }
    const data = route.fn(payload || {}, ctx);
    return { ok: true, data: data === undefined ? null : data };
  } catch (e) {
    if (!e.code) { console.error(e && e.stack ? e.stack : e); errSrv_(action, e, base.auth && base.auth.user); }   // update-95
    return { ok: false, error: (e && e.message) || String(e), code: (e && e.code) || 'ERR', data: (e && e.data) || null };
  }
}

/** Satu pintu untuk semua permintaan (juga bisa dipanggil google.script.run.api untuk pengujian). */
function api(req) {
  req = req || {};
  const routes = routes_();
  const base = { token: req.token || '', meta: req.meta || {} };
  if (Array.isArray(req.batch)) {
    return { ok: true, results: req.batch.slice(0, 20).map(function (b) { return runOne_(routes, b.action, b.payload, base); }) };
  }
  return runOne_(routes, req.action, req.payload, base);
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Format permintaan salah' }); }
  // update-44: apa pun yang gagal tetap dibalas sebagai JSON (bukan halaman error Google) dan tercatat di log Eksekusi
  try {
    const out = api(req);
    if (out && out.ok === false) console.warn('gagal: ' + req.action + ' — ' + out.error);
    const res = json_(out);
    return res;
  } catch (err) {
    console.error('doPost gagal (' + req.action + '): ' + (err && err.stack ? err.stack : err));
    errSrv_('doPost ' + req.action, err);
    try { return json_({ ok: false, error: 'Server gagal memproses: ' + String((err && err.message) || err).slice(0, 300), code: 'SERVER' }); } catch (e2) { return ContentService.createTextOutput('{"ok":false,"error":"Server gagal memproses"}').setMimeType(ContentService.MimeType.JSON); }
  }
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.api === 'v') return json_({ ok: true, v: dataVersion_() });
    if (p.api === 'poll') return json_(pollDevice_(String(p.device || '').slice(0, 80), Number(p.since) || 0));
  } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
  return HtmlService.createHtmlOutput('<h3>PSCorp API aktif</h3><p>Buka aplikasi PSCorp (APK/EXE) atau versi web (PWA).</p>').setTitle('PSCorp API');
}

/* ---------- Sinkron delta ---------- */
function publicSettings_() {
  const s = getSettings_();
  return { appName: s.appName, appLogo: s.appLogo, appColor: appColor_(s.appColor), pollSeconds: Number(s.pollSeconds) || 60, uploadMaxMB: Number(s.uploadMaxMB) || 200, dueSoonDays: Number(s.dueSoonDays) || 30, slaDays: Number(s.slaDays) || 3 };
}

/**
 * payload: {since} — waktu server dari sinkron sebelumnya (0 = penuh).
 * Mengembalikan hanya data yang berubah + MyTask & badge terbaru.
 */
function hSync_(p, ctx) {
  const u = ctx.user;
  let since = Number(p.since) || 0;
  // perbaikan data massal di server (mis. pengisian waktu lama) → perangkat yang sinkron sebelum itu diminta sinkron penuh sekali
  const sp = PropertiesService.getScriptProperties(), spv = sp.getProperties();
  // update-39: tanggal siklus/pesanan kini dibaca sebagai teks → perangkat ambil ulang data sekali
  if (!spv.RESYNC_V2) { spv.RESYNC_AFTER = String(Date.now() + 1000); sp.setProperties({ RESYNC_V2: '1', RESYNC_AFTER: spv.RESYNC_AFTER }); }
  if (since && since < (Number(spv.RESYNC_AFTER) || 0)) since = 0;
  const now = Date.now();
  const v = dataVersion_();
  const meta = ctx.meta || {};
  if (meta.device && !ctx.session.actorId && (meta.fcm || since === 0)) withLock_(function () { bindDevice_(meta.device, u.id, meta.platform, meta.fcm); });
  try { expireCycles_(false); } catch (e) { console.warn(e); }
  const changed = function (t) { return !since || tableVersion_(t) >= since; };
  const out = { now: now, v: v, full: !since, me: Object.assign(pubUser_(u), u.actorId ? { name: u.realName, remote: { actorName: u.actorName, until: Number(u.remoteUntil) } } : {}), cfg: publicSettings_() };
  if (spv.RESET_LAST) out.rst = (parseJson_(spv.RESET_LAST, {}) || {}).at || 0;   // update-94: perangkat membuang simpanan sebelum reset
  out.me.dana = danaOn_(u);
  out.me.keu = billOn_(u);   // modul Keuangan tampil untuk akun ini?
  if (changed('Avatars')) out.photo = avatarOf_(u.id);
  if (changed('Infos')) out.infos = infosFor_(u);
  if (changed('Holidays')) out.holidays = holidaysFor_(u);
  if (changed('Themes')) out.themes = themesFor_(u);
  if (changed('Companies')) out.companies = publicCompanies_();
  if (changed('Categories')) out.categories = categories_();
  if (changed('Services')) out.services = servicesFor_(u);
  out.favorites = favoritesOf_(u.id);
  if (R_REQ.indexOf(u.role) >= 0) {
    out.cart = cartOf_(u.id);
    if (changed('Documents')) out.cartDocs = hCartDocs_({}, ctx);
    if (changed('Clients')) out.clients = clientsOf_(u.companyId);
  }
  if (u.role === 'admin_us' || (u.role === 'superadmin' && changed('Users'))) {
    const sup = u.role === 'admin_us' ? [u.companyId] : readAll_('Companies').filter(function (c) { return c.type === 'support'; }).map(function (c) { return c.id; });
    out.staff = [].concat.apply([], sup.map(staffOf_).concat(sup.map(krStaff_)));
    out.vehicles = [].concat.apply([], sup.map(vehiclesOf_));
  }
  if (u.role === 'team_us') out.staff = staffOf_(u.companyId);
  if (u.role === 'kreatif_us') out.staff = krStaff_(u.companyId);
  if (changed('Requests') || changed('History')) {
    out.requests = readAll_('Requests').filter(function (r) { return Number(r.updatedAt) >= since && canSeeRequest_(u, r); }).map(requestOut_);
  }
  if (['superadmin', 'admin_us', 'team_us'].indexOf(u.role) >= 0 && (changed('Trips') || changed('SupportOrders'))) out.trips = tripsFor_(u);
  if (changed('SupportOrders')) {
    out.orders = readAll_('SupportOrders').filter(function (o) { return Number(o.updatedAt) >= since && canSeeOrder_(u, o); }).map(orderOut_);
  }
  // update-86: permintaan yang sudah diambil rekan langsung hilang dari daftar Tersedia
  if (u.role === 'kreatif_us' && !p.ids && changed('SupportOrders')) out.orderIds = readAll_('SupportOrders').filter(function (o) { return canSeeOrder_(u, o); }).map(function (o) { return o.id; });
  // pencocokan berkala: daftar ID yang masih ada, agar data yang dihapus (mis. langsung di spreadsheet) ikut hilang di perangkat
  if (p.ids) {
    out.reqIds = readAll_('Requests').filter(function (r) { return canSeeRequest_(u, r); }).map(function (r) { return r.id; });
    out.orderIds = readAll_('SupportOrders').filter(function (o) { return canSeeOrder_(u, o); }).map(function (o) { return o.id; });
    out.cycles = monitoringFor_(u);
  }
  if (!p.ids && (changed('Cycles') || changed('Requests'))) out.cycles = monitoringFor_(u);
  out.notifs = notifsOf_(u.id, since ? since - 60000 : 0);
  out.unread = readAll_('Notifications').filter(function (n) { return n.userId === u.id && !isTrue_(n.read); }).length;
  out.tasks = myTasks_(u);
  if (R_FINANCE.indexOf(u.role) >= 0 && (changed('Requests') || changed('Companies') || changed('Users') || B_TABLES.some(changed))) {
    try { out.keu = billSync_(u); } catch (e) { console.warn('keuangan: ' + e.message); }
  }
  if (R_DANA.indexOf(u.role) >= 0 && (changed('Dana') || changed('Companies') || changed('Users'))) {
    try { out.dana = danaSync_(u); if (out.dana) out.danaKinds = danaKinds_(); } catch (e) { console.warn('pengajuan keuangan: ' + e.message); }
  }
  return out;
}

/* ---------- Pengaturan (Superadmin) ---------- */
/** ID spreadsheet modul: boleh tempel URL lengkap; wajib bisa dibuka dan bukan database proses kerja. */
function setModuleDb_(raw) {
  const props = PropertiesService.getScriptProperties();
  const m = /\/d\/([a-zA-Z0-9_-]{20,})/.exec(raw);
  const id = m ? m[1] : raw;
  if (id === (props.getProperty('MODULE_DB_ID') || '')) return;
  if (!id) throw err_('ID spreadsheet modul tidak boleh dikosongkan setelah diisi', 'VALIDATION');
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) throw err_('ID spreadsheet modul tidak valid', 'VALIDATION');
  if (id === props.getProperty('DB_ID')) throw err_('Gunakan spreadsheet yang berbeda dari database proses kerja', 'VALIDATION');
  try { SpreadsheetApp.openById(id).getName(); } catch (e) { throw err_('Spreadsheet modul tidak bisa dibuka. Pastikan akun Apps Script punya akses edit.', 'VALIDATION'); }
  // ganti spreadsheet hanya selama modul belum berisi data (supaya data tidak tertinggal di file lama)
  if (props.getProperty('MODULE_DB_ID')) {
    let filled = false;
    try { const old = moduleSs_(); filled = MODULE_TABLES.some(function (t) { const sh = old.getSheetByName(t); return sh && sh.getLastRow() > 1; }); } catch (e) { filled = false; }
    if (filled) throw err_('Spreadsheet modul lama sudah berisi data. Pindahkan isinya dulu sebelum mengganti ID.', 'VALIDATION');
  }
  props.setProperty('MODULE_DB_ID', id);
  _mss = null;
  MODULE_TABLES.forEach(function (t) { sheet_(t); });   // buat semua tab sekaligus
}

function hSettingsGet_() {
  const out = Object.assign(getSettings_(), { fcmConfigured: !!fcmConfig_(), dbUrl: ss_().getUrl(), moduleDbId: PropertiesService.getScriptProperties().getProperty('MODULE_DB_ID') || '', moduleDbUrl: '' });
  if (out.moduleDbId) { try { out.moduleDbUrl = moduleSs_().getUrl(); } catch (e) { out.moduleDbUrl = ''; } }
  return out;
}

function hSettingsSave_(p, ctx) {
  if (p.moduleDbId !== undefined) setModuleDb_(String(p.moduleDbId || '').trim());
  const obj = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) { if (p[k] !== undefined && k !== 'appLogo') obj[k] = String(p[k]).slice(0, 1000); });
  ['sessionDays', 'maxSessions', 'pollSeconds', 'uploadMaxMB', 'dueSoonDays', 'archiveYears', 'slaDays'].forEach(function (k) { if (obj[k] !== undefined) obj[k] = Math.max(0, Number(obj[k]) || 0); });
  if (obj.pollSeconds !== undefined) obj.pollSeconds = Math.max(20, obj.pollSeconds);
  if (obj.uploadMaxMB !== undefined) obj.uploadMaxMB = Math.min(Math.max(obj.uploadMaxMB, 1), 500);
  if (obj.sessionDays !== undefined) obj.sessionDays = Math.min(Math.max(obj.sessionDays, 1), 365);
  if (p.appLogo !== undefined) {
    const logo = String(p.appLogo || '');
    if (logo && !/^data:image\/(png|jpeg|webp);base64,/.test(logo)) throw err_('Format logo tidak valid', 'VALIDATION');
    if (logo.length > 45000) throw err_('Logo terlalu besar. Gunakan gambar yang lebih kecil.', 'VALIDATION');
    obj.appLogo = logo; // kosong = kembali ke logo bawaan aplikasi
  }
  if (obj.appColor !== undefined) obj.appColor = appColor_(obj.appColor);
  withLock_(function () { saveSettings_(obj); });
  log_(ctx.user.id, 'settings_save', Object.keys(obj).join(','));
  return publicSettings_();
}

function hLogs_() {
  const users = {};
  readAll_('Users').forEach(function (u) { users[u.id] = u.username; });
  // update-96: cukup 300 baris terakhir, tidak membaca seluruh catatan
  const sh = sheet_('Logs'), last = sh.getLastRow(), from = Math.max(2, last - 299);
  const rows = last < 2 ? [] : sh.getRange(from, 1, last - from + 1, 4).getValues().map(function (r) { return { ts: r[0] instanceof Date ? r[0].getTime() : r[0], userId: r[1], action: r[2], detail: r[3] }; });
  return rows.reverse().map(function (l) { return { ts: l.ts, user: users[l.userId] || l.userId, action: l.action, detail: l.detail }; });
}

/** Pemicu harian: siklus kedaluwarsa → Tidak Aktif, bersihkan sesi lama & rapikan isi lonceng. */
/** Log lebih tua dari 6 bulan dipindah ke Spreadsheet arsip terpisah ("PSCorp - Arsip Log"). */
function archiveLogs_(before) {
  const sh = sheet_('Logs'), n = sh.getLastRow() - 1;
  if (n < 1) return 0;
  const vals = sh.getRange(2, 1, n, 4).getValues();
  let k = 0;
  while (k < vals.length && Number(vals[k][0]) < before) k++;   // log ditulis berurutan waktu
  if (!k) return 0;
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('LOG_ARCHIVE_ID'), arc = null;
  try { arc = id ? SpreadsheetApp.openById(id) : null; } catch (e) { arc = null; }
  if (!arc) {
    arc = SpreadsheetApp.create('PSCorp - Arsip Log');
    try { const db = DriveApp.getFileById(ss_().getId()).getParents(); if (db.hasNext()) DriveApp.getFileById(arc.getId()).moveTo(db.next()); } catch (e) { /* tetap di My Drive */ }
    const s0 = arc.getSheets()[0];
    s0.setName('Logs');
    s0.getRange(1, 1, 1, 4).setValues([SHEETS.Logs]);
    props.setProperty('LOG_ARCHIVE_ID', arc.getId());
  }
  const as = arc.getSheetByName('Logs') || arc.getSheets()[0];
  as.getRange(as.getLastRow() + 1, 1, k, 4).setValues(vals.slice(0, k));
  sh.deleteRows(2, k);
  return k;
}

function daily() {
  if (resetTick_()) return;
  try { expireCycles_(true); } catch (e) { console.warn(e); errSrv_('harian: expireCycles', e); }
  withLock_(function () {
    const now = Date.now();
    deleteRows_('Sessions', readAll_('Sessions').filter(function (s) { return isTrue_(s.revoked) || Number(s.expiresAt) < now - 864e5; }));
    notifTrim_();   // update-96
    deleteRows_('Ops', readAll_('Ops').filter(function (o) { return Number(o.createdAt) < now - 30 * 864e5; }));
    deleteRows_('Uploads', readAll_('Uploads').filter(function (o) { return Number(o.createdAt) < now - 8 * 864e5; }));
  });
  try { cleanCart_(); } catch (e) { console.warn(e); errSrv_('harian: cleanCart', e); }
  try { ensureMailer_(); } catch (e) { console.warn(e); errSrv_('harian: ensureMailer', e); }   // pengingat jatuh tempo memakai pekerjaan yang sama
  try { archiveLogs_(Date.now() - 180 * 864e5); } catch (e) { console.warn(e); errSrv_('harian: archiveLogs', e); }
  try { archiveReminder_(); } catch (e) { console.warn(e); errSrv_('harian: archiveReminder', e); }
  try { remindCycles_(); } catch (e) { console.warn(e); errSrv_('harian: remindCycles', e); }
  try { slaDigest_(); } catch (e) { console.warn(e); errSrv_('harian: slaDigest', e); }
  try { cleanDaily_(); } catch (e) { console.warn(e); errSrv_('harian: cleanDaily', e); }
  try { remindMaint_(); } catch (e) { console.warn(e); errSrv_('harian: remindMaint', e); }
  try { backupDb_(false); } catch (e) { console.warn(e); errSrv_('harian: backupDb', e); }
  try { backupWatch_(); withLock_(function () { deleteRows_('Errors', readAll_('Errors').filter(function (x) { return Number(x.lastAt) < Date.now() - ERR_KEEP_DAYS * 864e5; })); }); } catch (e) { console.warn(e); }
  try { withLock_(function () { deleteRows_('MailQueue', readAll_('MailQueue').filter(function (m) { return m.sentAt && Number(m.sentAt) < Date.now() - 30 * 864e5; })); }); } catch (e) { console.warn(e); errSrv_('harian: withLock', e); }
}
