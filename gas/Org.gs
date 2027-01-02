/**
 * Org.gs — perusahaan (Unit Usaha induk/anak, Unit Kerja, Unit Support, Unit Pusat) dan akun. Dikelola Superadmin.
 */
const COMPANY_TYPES = { usaha: 'Unit Usaha', kerja: 'Unit Kerja', support: 'Unit Support', pusat: 'Unit Pusat' };

function companyOut_(c) {
  return { id: c.id, name: c.name, code: c.code, type: c.type, typeLabel: COMPANY_TYPES[c.type] || c.type, parentId: c.parentId || '', logo: c.logo || '', color: c.color || '', status: c.status || 'active',
    address: c.address || '', phone: c.phone || '', email: c.email || '', website: c.website || '', hasLogoDoc: !!c.logoDoc, location: locClean_(c.location) };
}

/** Daftar ringkas unit untuk filter katalog & label (semua pengguna). */
function publicCompanies_() {
  return readAll_('Companies').filter(function (c) { return c.status !== 'disabled'; }).map(companyOut_);
}

function hCompanyList_() {
  return readAll_('Companies').map(function (c) { return Object.assign(companyOut_(c), { driveFolderId: c.driveFolderId || '', sheetId: c.sheetId || '', storeUrl: c.storeUrl || '', storeMail: c.storeMail || '' }); });
}

function idFrom_(s) {
  // terima ID langsung atau URL Google Drive/Sheets
  const m = String(s || '').match(/[-\w]{25,}/);
  return m ? m[0] : '';
}

function hCompanySave_(p, ctx) {
  const name = str_(p.name, 120);
  if (!name) throw err_('Nama perusahaan wajib diisi');
  if (!COMPANY_TYPES[p.type]) throw err_('Jenis perusahaan tidak valid');
  const code = str_(p.code || name, 12).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) throw err_('Kode singkat wajib diisi');
  let parentId = '';
  if (p.type === 'usaha' && p.parentId) {
    const par = company_(p.parentId);
    if (!par || par.type !== 'usaha' || par.parentId) throw err_('Induk harus Unit Usaha yang bukan anak perusahaan');
    if (par.id === p.id) throw err_('Perusahaan tidak bisa menjadi induk dirinya sendiri');
    parentId = par.id;
  }
  let storage = null, driveFolderId = '', sheetId = '';
  if (p.type === 'kerja' || p.type === 'support') {
    driveFolderId = idFrom_(p.driveFolderId); sheetId = idFrom_(p.sheetId);
    if (!driveFolderId || !sheetId) throw err_('ID folder Google Drive dan ID Spreadsheet unit wajib diisi', 'VALIDATION');
    if (sheetId === PropertiesService.getScriptProperties().getProperty('DB_ID')) throw err_('Spreadsheet unit tidak boleh sama dengan database pusat', 'VALIDATION');
    const dup = readAll_('Companies').find(function (c) { return c.id !== p.id && (c.sheetId === sheetId || c.driveFolderId === driveFolderId); });
    if (dup) throw err_('Spreadsheet/folder ini sudah dipakai unit ' + dup.name, 'VALIDATION');
    storage = prepareUnitStorage_(p.type, sheetId, driveFolderId);
  }
  if (p.type === 'pusat') {
    if (readAll_('Companies').some(function (c) { return c.type === 'pusat' && c.id !== p.id; })) throw err_('Unit Pusat hanya boleh satu', 'VALIDATION');
    // penyimpanan keuangan: boleh dikosongkan dulu, tetapi harus sepasang dan terpisah dari database lain
    driveFolderId = idFrom_(p.driveFolderId); sheetId = idFrom_(p.sheetId);
    if (!!driveFolderId !== !!sheetId) throw err_('Isi Spreadsheet dan folder Drive keuangan bersama-sama', 'VALIDATION');
    if (sheetId) {
      const sp = PropertiesService.getScriptProperties();
      if (sheetId === sp.getProperty('DB_ID') || sheetId === sp.getProperty('MODULE_DB_ID')) throw err_('Spreadsheet keuangan harus terpisah dari database lain', 'VALIDATION');
      const used = readAll_('Companies').find(function (c) { return c.id !== p.id && (c.sheetId === sheetId || c.driveFolderId === driveFolderId); });
      if (used) throw err_('Spreadsheet/folder ini sudah dipakai unit ' + used.name, 'VALIDATION');
      storage = prepareUnitStorage_(p.type, sheetId, driveFolderId);
    }
  }
  const exs = p.id ? company_(p.id) : null;
  let sUrl = p.type === 'usaha' || !driveFolderId ? '' : p.storeUrl === undefined ? (exs && exs.storeUrl) || '' : storeUrl_(p.storeUrl), sMail = (exs && exs.storeMail) || '';
  if (!sUrl) sMail = '';
  else {
    if (readAll_('Companies').some(function (c) { return c.id !== p.id && c.storeUrl === sUrl; })) throw err_('Penyimpan Unit ini sudah dipakai unit lain', 'VALIDATION');
    if (p.storeUrl !== undefined || exs.driveFolderId !== driveFolderId) sMail = storePair_(sUrl, driveFolderId);
  }
  if (p.logo && (String(p.logo).length > 45000 || !/^data:image\/(png|jpeg|webp);base64,|^https:\/\//.test(p.logo))) throw err_('Logo tidak valid atau terlalu besar');
  if (p.logoDoc && (String(p.logoDoc).length > 45000 || !/^data:image\/(png|jpeg);base64,/.test(p.logoDoc))) throw err_('Logo untuk surat tidak valid atau terlalu besar');
  ensureHeader_('Companies');
  return withLock_(function () {
    const all = readAll_('Companies');
    if (all.some(function (c) { return c.code === code && c.id !== p.id; })) throw err_('Kode singkat sudah dipakai');
    const ex = p.id ? all.find(function (c) { return c.id === p.id; }) : null;
    if (ex && (umBusy_() || {}).unit === ex.id && (ex.sheetId !== sheetId || ex.driveFolderId !== driveFolderId || (ex.storeUrl || '') !== sUrl)) throw err_('Dokumen unit ini masih disalin. Tunggu sampai selesai.', 'STATE');
    if (ex && parentId && all.some(function (c) { return c.parentId === ex.id; })) throw err_('Perusahaan ini punya anak, tidak bisa dijadikan anak');
    if (ex && ex.type !== p.type && readAll_('Users').some(function (u) { return u.companyId === ex.id; })) throw err_('Jenis tidak bisa diubah karena sudah ada akun di perusahaan ini');
    const obj = { id: ex ? ex.id : uid_('c'), name: name, code: code, type: p.type, parentId: parentId, logo: p.logo === undefined && ex ? ex.logo : str_(p.logo, 45000),
      color: str_(p.color, 20), status: p.status === 'disabled' ? 'disabled' : 'active', driveFolderId: driveFolderId, sheetId: sheetId, storeUrl: sUrl, storeMail: sMail, createdAt: ex ? ex.createdAt : Date.now(),
      address: str_(p.address, 300), location: p.location === undefined && ex ? ex.location : JSON.stringify(locClean_(p.location) || ''), phone: str_(p.phone, 60), email: str_(p.email, 120), website: str_(p.website, 120),
      logoDoc: p.logoDoc === undefined && ex ? ex.logoDoc : (p.logo === '' ? '' : str_(p.logoDoc, 45000)) };
    if (ex && ex.sheetId && (ex.sheetId !== sheetId || ex.driveFolderId !== driveFolderId) &&
      (readAll_('Requests').some(function (r) { return r.ownerId === ex.id; }) || readAll_('SupportOrders').some(function (o) { return o.supportId === ex.id; }))) {
      throw err_('Unit ini sudah punya data. Gunakan Pindah penyimpanan supaya datanya ikut.', 'VALIDATION');
    }
    if (ex && ex.type === 'pusat' && ex.sheetId && (ex.sheetId !== sheetId || ex.driveFolderId !== driveFolderId)) {
      let used = false; try { used = readAll_('Tagihan').length + readAll_('Dana').length > 0; } catch (e) { used = false; }   // lembar lama sudah hilang → boleh diganti
      if (used) throw err_('Penyimpanan keuangan sudah berisi data. Gunakan Pindah penyimpanan supaya datanya ikut.', 'VALIDATION');
    }
    if (ex && ex.type !== p.type && (ex.sheetId || readAll_('Services').some(function (x) { return x.ownerId === ex.id; }))) throw err_('Jenis unit tidak bisa diubah setelah dipakai');
    if (parentId && readAll_('Users').some(function (u) { return u.companyId === obj.id && u.role === 'dir_uu' && u.status === 'active'; })) {
      throw err_('Anak perusahaan tidak boleh punya Direktur. Nonaktifkan/pindahkan akun Direktur terlebih dahulu.');
    }
    if (ex) { Object.assign(ex, obj); update_('Companies', ex); } else insert_('Companies', obj);
    log_(ctx.user.id, 'company_save', obj.name);
    return Object.assign(companyOut_(obj), { driveFolderId: driveFolderId, sheetId: sheetId, storeUrl: sUrl, storeMail: sMail, storage: storage });
  });
}

/* ---------- Akun ---------- */
function hUserList_() {
  const counts = {};
  activeSessions_().forEach(function (s) { counts[s.userId] = (counts[s.userId] || 0) + 1; });
  return readAll_('Users').map(function (u) { return Object.assign(pubUser_(u), { createdAt: u.createdAt, sessions: counts[u.id] || 0 }); });
}

function validateRoleCompany_(role, companyId) {
  const info = ROLE_INFO[role];
  if (!info) throw err_('Peran tidak valid');
  if (role === 'superadmin') return '';
  const c = company_(companyId);
  if (!c) throw err_('Pilih perusahaan');
  if (c.type !== info.type) throw err_(info.label + ' harus berada di ' + COMPANY_TYPES[info.type]);
  if (role === 'dir_uu' && c.parentId) throw err_('Anak perusahaan tidak memiliki Direktur — Direktur induk yang menyetujui');
  return c.id;
}

/** Beri tahu akun Unit Pusat (selain `except`) tentang perubahan akun yang memegang data keuangan. */
function pstAlert_(except, title, body) {
  try { notifyUsers_(usersWhere_(function (x) { return R_PST.indexOf(x.role) >= 0 && x.id !== except; }), title, body, ''); } catch (e) { console.warn(e); }
}

function hUserSave_(p, ctx) {
  const before = p.id ? (getUser_(p.id) || {}).role : '';
  const out = userSave_(p, ctx);
  // akun baru / yang diangkat ke Unit Pusat melihat keuangan semua unit → akun Pusat lain ikut tahu
  if (R_PST.indexOf(out.user.role) >= 0 && before !== out.user.role) {
    pstAlert_(out.user.id, 'Akun Unit Pusat ditambahkan', out.user.name + ' · ' + out.user.roleLabel + ' — oleh ' + ctx.user.name);
  }
  return out;
}
function userSave_(p, ctx) {
  const username = str_(p.username, 30).toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) throw err_('Username 3–30 karakter: huruf kecil, angka, titik, minus, underscore');
  const companyId = validateRoleCompany_(p.role, p.companyId);
  const subRole = p.role === 'team_us' ? (SUB_ROLES.indexOf(p.subRole) >= 0 ? p.subRole : 'Messenger') : '';
  const status = p.status === 'disabled' ? 'disabled' : 'active';
  return withLock_(function () {
    const users = readAll_('Users');
    if (users.some(function (u) { return u.username === username && u.id !== p.id; })) throw err_('Username sudah dipakai');
    const now = Date.now();
    if (p.id) {
      const u = users.find(function (x) { return x.id === p.id; });
      if (!u) throw err_('Akun tidak ditemukan');
      if (u.id === ctx.user.id && (p.role !== 'superadmin' || status !== 'active')) throw err_('Tidak bisa menurunkan/menonaktifkan akun sendiri');
      Object.assign(u, { username: username, name: str_(p.name, 100), email: str_(p.email, 120), role: p.role, subRole: subRole, companyId: companyId, status: status, updatedAt: now });
      update_('Users', u);
      if (status !== 'active') activeSessions_().filter(function (s) { return s.userId === u.id; }).forEach(revokeSession_);
      log_(ctx.user.id, 'user_update', username);
      return { user: pubUser_(u) };
    }
    let temp = null;
    const pw = p.password && String(p.password).length >= 6 ? String(p.password) : (temp = tempPassword_());
    const salt = newSalt_();
    const u = { id: uid_('u'), username: username, name: str_(p.name || username, 100), email: str_(p.email, 120), role: p.role, subRole: subRole,
      companyId: companyId, status: status, passHash: hashPw_(pw, salt), salt: salt, createdAt: now, updatedAt: now };
    insert_('Users', u);
    log_(ctx.user.id, 'user_create', username);
    return { user: pubUser_(u), tempPassword: temp };
  });
}

function hUserResetPassword_(p, ctx) {
  let reset = null;
  const out = withLock_(function () {
    const u = getUser_(p.id);
    if (!u) throw err_('Akun tidak ditemukan');
    const pw = tempPassword_();
    u.salt = newSalt_(); u.passHash = hashPw_(pw, u.salt); u.updatedAt = Date.now();
    update_('Users', u);
    activeSessions_().filter(function (s) { return s.userId === u.id; }).forEach(revokeSession_);
    log_(ctx.user.id, 'user_reset_pw', u.username);
    reset = u;
    return { tempPassword: pw };
  });
  // akun pemegang keuangan direset → Unit Pusat diberi tahu
  if (reset && R_FINANCE.indexOf(reset.role) >= 0) {
    pstAlert_(reset.id, 'Password akun keuangan direset', reset.name + ' · ' + ROLE_INFO[reset.role].label + ' — oleh ' + ctx.user.name);
  }
  return out;
}
