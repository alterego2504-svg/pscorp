/**
 * Files.gs — dokumen di Google Drive (privat).
 *
 * Unggah besar memakai "resumable upload" Google Drive:
 *  - APK/EXE: GAS hanya membuat tiket (sesi unggah), lalu aplikasi native mengirim file LANGSUNG ke Drive per potongan.
 *  - Browser: potongan dikirim lewat GAS (upload.chunk), lebih lambat tapi tetap jalan.
 * Unduh: GAS membaca file per potongan (Range) sehingga file tetap privat.
 */
const CHUNK = 4 * 1024 * 1024; // kelipatan 256 KiB sesuai aturan Drive

/** Folder pusat sementara untuk dokumen keranjang (dipindah ke folder unit saat checkout). */
function stagingFolder_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('STAGING_FOLDER_ID');
  if (!id) { id = DriveApp.createFolder('PSCorp - Keranjang (sementara)').getId(); props.setProperty('STAGING_FOLDER_ID', id); }
  return id;
}

function docOut_(d) {
  return { id: d.id, name: d.name, mime: d.mime, size: Number(d.size) || 0, kind: d.kind, docRequestId: d.docRequestId || '',
    uploadedByName: d.uploadedByName, createdAt: d.createdAt, archived: d.archived || '', requestIds: String(d.requestIds || '').split(',').filter(String) };
}

function canSeeDoc_(u, d) {
  if (d.cartUserId) return d.cartUserId === u.id;
  if (String(d.requestIds).indexOf('info:') === 0) { const i = findBy_('Infos', 'id', String(d.requestIds).slice(5)); return !!i && canSeeInfo_(u, i); }
  const ids = String(d.requestIds || '').split(',').filter(String);
  if (!ids.length) return u.role === 'superadmin';
  if (ids[0].indexOf('so:') === 0) { const o = findBy_('SupportOrders', 'id', ids[0].slice(3)); return !!o && canSeeOrder_(u, o); }
  const reqs = readAll_('Requests');
  return ids.some(function (id) { const r = reqs.find(function (x) { return x.id === id; }); return r && canSeeRequest_(u, r); });
}

function headerOf_(res, name) {
  const h = res.getHeaders();
  const k = Object.keys(h).find(function (x) { return x.toLowerCase() === name.toLowerCase(); });
  return k ? h[k] : '';
}

/** Tiket unggah. target: {type:'cart'} atau {type:'request', requestId, docRequestId?} */
function hUploadStart_(p, ctx) {
  const u = ctx.user;
  const size = Number(p.size) || 0;
  const name = str_(p.name, 150).replace(/[\\/:*?"<>|]/g, '_') || 'dokumen';
  const mime = str_(p.mime, 100) || 'application/octet-stream';
  const max = Number(getSettings_().uploadMaxMB || 200) * 1048576;
  if (size <= 0) throw err_('File kosong');
  const t = p.target || {};
  let used = 0, folderId = '', storeId = '', sub = '';
  if (t.type === 'request') {
    const r = getVisibleRequest_(u, t.requestId);
    if (!isRequesterSide_(u, r) && !isOwnerAdmin_(u, r)) throw err_('Anda tidak bisa mengunggah ke pengajuan ini', 'FORBIDDEN');
    used = readAll_('Documents').filter(function (d) { return d.kind !== 'checklist' && String(d.requestIds).split(',').indexOf(r.id) >= 0; })
      .reduce(function (a, d) { return a + Number(d.size || 0); }, 0);
    folderId = unitInfo_(r.ownerId).driveFolderId; storeId = r.ownerId;
    t.ownerId = r.ownerId;
  } else if (t.type === 'chat') {
    chatReady_();
    const ref = chatRef_(u, t.kind, t.refId);
    if (ref.closed) throw err_('Chat sudah ditutup', 'VALIDATION');
    if (size > 25 * 1048576) throw err_('Lampiran chat maksimal 25 MB', 'VALIDATION');
    t.kind = ref.kind; t.refId = ref.id;
    folderId = unitInfo_(ref.ownerId).driveFolderId; storeId = ref.ownerId;
    t.ownerId = ref.ownerId;
  } else if (t.type === 'so') {   // update-86: referensi & hasil Tim Kreatif → Drive Unit Support
    storeId = t.ownerId = krUploadTo_(u, t.supportId);
    folderId = unitInfo_(storeId).driveFolderId;
    used = readAll_('Documents').filter(function (d) { return d.kind === 'sofile' && d.cartUserId === u.id; }).reduce(function (a, d) { return a + Number(d.size || 0); }, 0);
  } else if (t.type === 'info') {
    if (INFO_POSTERS.indexOf(u.role) < 0) throw err_('Anda tidak bisa mengunggah informasi', 'FORBIDDEN');
    if (storeOf_(u.companyId)) { storeId = u.companyId; if (company_(u.companyId).type === 'pusat') sub = 'Informasi'; }
    folderId = infoFolderId_(u);
    t.ownerId = u.role === 'superadmin' ? '' : (u.companyId || '');
  } else {
    if (R_REQ.indexOf(u.role) < 0) throw err_('Unggah keranjang hanya untuk pengaju', 'FORBIDDEN');
    used = readAll_('Documents').filter(function (d) { return d.cartUserId === u.id && d.kind !== 'sofile'; }).reduce(function (a, d) { return a + Number(d.size || 0); }, 0);
    folderId = stagingFolder_();
    t.type = 'cart';
  }
  if (used + size > max) throw err_('Melebihi batas ' + getSettings_().uploadMaxMB + ' MB per pengajuan (terpakai ' + Math.round(used / 1048576) + ' MB)', 'VALIDATION');
  const fileName = Utilities.formatDate(new Date(), tz_(), 'yyyyMMdd-HHmm') + '_' + u.username + '_' + name, unit = storeOf_(storeId);
  let session = '';
  if (unit) {   // sesi unggah dibuat akun unit, jadi berkasnya milik unit sejak awal
    try { const s = store_(unit, 'start', { name: fileName, mime: mime, size: size, sub: sub }); session = s.session; folderId = s.folderId; }
    catch (e) { console.warn('penyimpan ' + unit.code + ': ' + e.message); folderId = stagingFolder_(); t.held = '1'; }
  }
  t.folderId = folderId;
  const res = session ? null : UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,size,name', {
    method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) },
    payload: JSON.stringify({ name: fileName, parents: [folderId] })
  });
  if (res) session = headerOf_(res, 'Location');
  if (!session) throw err_('Gagal menyiapkan unggahan: ' + res.getContentText().slice(0, 200));
  const id = uid_('up');
  const data = JSON.stringify({ uid: u.id, name: name, mime: mime, size: size, session: session, target: t });
  CacheService.getScriptCache().put('up_' + id, data, 21600);
  insert_('Uploads', { id: id, userId: u.id, data: data, createdAt: Date.now() });   // tiket tahan lama (sesi Drive berlaku ±1 minggu)
  return { uploadId: id, session: p.native ? session : '', chunk: CHUNK };
}

function ticket_(u, id) {
  let raw = CacheService.getScriptCache().get('up_' + id);
  if (!raw) { const row = findBy_('Uploads', 'id', String(id)); raw = row ? row.data : null; }
  const t = raw ? JSON.parse(raw) : null;
  if (!t || t.uid !== u.id) throw err_('Tiket unggah kedaluwarsa, ulangi unggah', 'UPLOAD_EXPIRED');
  return t;
}

/** Status sesi unggah Drive → lanjutkan dari byte terakhir (resume) bila koneksi sempat putus. */
function sessionStatus_(t) {
  const res = UrlFetchApp.fetch(t.session, { method: 'put', muteHttpExceptions: true, payload: '', headers: { 'Content-Range': 'bytes */' + t.size } });
  const code = res.getResponseCode();
  if (code === 200 || code === 201) return { done: true, fileId: JSON.parse(res.getContentText()).id };
  if (code === 308) { const r = headerOf_(res, 'Range'); return { next: r ? Number(String(r).split('-')[1]) + 1 : 0 }; }
  return { expired: true, code: code };
}

function hUploadStatus_(p, ctx) {
  const done = opDone_('commit_' + p.uploadId);
  if (done) return { done: true, doc: done.res };
  let t;
  try { t = ticket_(ctx.user, p.uploadId); } catch (e) { return { expired: true }; }
  const st = sessionStatus_(t);
  if (st.done) return { done: true, doc: commitUpload_(ctx, p.uploadId, t, st.fileId) };
  return st;
}

/** Jalur browser: satu potongan base64 diteruskan GAS ke sesi Drive. */
function hUploadChunk_(p, ctx) {
  const t = ticket_(ctx.user, p.uploadId);
  const bytes = Utilities.base64Decode(String(p.data || ''));
  const start = Number(p.offset) || 0, end = start + bytes.length - 1;
  const res = UrlFetchApp.fetch(t.session, {
    method: 'put', muteHttpExceptions: true, contentType: t.mime, payload: bytes,
    headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + t.size }
  });
  const code = res.getResponseCode();
  if (code === 308) return { next: end + 1 };
  if (code === 200 || code === 201) {
    const j = JSON.parse(res.getContentText());
    return { done: true, doc: commitUpload_(ctx, p.uploadId, t, j.id) };
  }
  if (code >= 500 || code === 400) { const st = sessionStatus_(t); if (st.next !== undefined) return { next: st.next }; }
  throw err_('Unggah potongan gagal (' + code + ')', code === 404 || code === 410 ? 'UPLOAD_EXPIRED' : 'SERVER');
}

/** Jalur native: file sudah sampai di Drive, catat ke database. */
function hUploadCommit_(p, ctx) {
  const done = opDone_('commit_' + p.uploadId);
  if (done) return { done: true, doc: done.res };
  const t = ticket_(ctx.user, p.uploadId);
  return { done: true, doc: commitUpload_(ctx, p.uploadId, t, str_(p.fileId, 100)) };
}

function commitUpload_(ctx, uploadId, t, fileId) {
  return once_('commit_' + uploadId, function () { return commitUploadOnce_(ctx, uploadId, t, fileId); });
}
function commitUploadOnce_(ctx, uploadId, t, fileId) {
  const u = ctx.user;
  const f = waitFile_(fileId);
  const folder = (t.target || {}).folderId;
  let inFolder = false;
  const it = f.getParents();
  while (it.hasNext()) { if (it.next().getId() === folder) inFolder = true; }
  if (!inFolder || Number(f.getSize()) !== Number(t.size)) throw err_('Verifikasi file gagal');
  CacheService.getScriptCache().remove('up_' + uploadId);
  try { deleteRows_('Uploads', readAll_('Uploads').filter(function (r) { return r.id === uploadId; })); } catch (e) { /* abaikan */ }
  const target = t.target || {};
  let notice = null;
  const held = target.held ? storeHold_() : '';
  const doc = withLock_(function () {
    const isChat = target.type === 'chat';
    const d = { id: uid_('d'), ownerId: target.ownerId || '', requestIds: target.type === 'request' ? target.requestId : isChat ? (target.kind === 'so' ? 'so:' : '') + target.refId : '',
      cartUserId: target.type === 'request' || isChat ? '' : u.id,
      name: t.name, mime: t.mime, size: t.size, fileId: fileId, kind: target.type === 'request' ? 'susulan' : target.type === 'info' ? 'info' : target.type === 'so' ? 'sofile' : isChat ? 'chat' : 'awal',
      docRequestId: str_(target.docRequestId, 40), uploadedBy: u.id, uploadedByName: u.name, createdAt: Date.now(), held: held };
    insert_('Documents', d);
    if (target.type === 'request') {
      uInsert_(target.ownerId, 'Dokumen', d);
      const r = findBy_('Requests', 'id', target.requestId);
      let label = 'Dokumen susulan diunggah: ' + t.name;
      if (d.docRequestId) {
        const q = findBy_('DocRequests', 'id', d.docRequestId);
        if (q && q.requestId === r.id) { q.status = 'diunggah'; q.updatedAt = Date.now(); update_('DocRequests', q); uPatch_(r.ownerId, 'PermintaanDokumen', q.id, { status: q.status, updatedAt: q.updatedAt }); label = 'Dokumen susulan untuk "' + q.name + '" diunggah: ' + t.name; }
      }
      addHistory_(r, u, label, '');
      r.updatedAt = Date.now(); saveRequest_(r, {});
      if (isRequesterSide_(u, r)) notice = to_(r, u, ['owner', 'ownerDir'], 'Dokumen susulan masuk', t.name + ' · ' + r.clientName);
    }
    return docOut_(d);
  });
  if (notice) notifyUsers_(notice[0], notice[1], notice[2], notice[3]);
  return doc;
}

/** Harian (update-82): dokumen yang mengendap di keranjang lebih dari 7 hari dihapus; pemiliknya diingatkan 2 hari sebelumnya. */
const CART_KEEP_DAYS = 7;
function cleanCart_() {
  const age = function (d) { return Math.floor((Date.now() - Number(d.createdAt)) / 864e5); };
  const by = function (list) { const m = {}; list.forEach(function (d) { if (d.kind !== 'info' && d.kind !== 'sofile') (m[d.cartUserId] = m[d.cartUserId] || []).push(d.name); }); return m; };
  const say = function (l) { return l.slice(0, 3).join(', ') + (l.length > 3 ? ', dan ' + (l.length - 3) + ' lainnya' : ''); };
  let gone = [];
  withLock_(function () {
    gone = readAll_('Documents').filter(function (d) { return d.cartUserId && Number(d.createdAt) && age(d) >= CART_KEEP_DAYS; });
    gone.forEach(function (d) { if (d.kind === 'info' || d.kind === 'sofile') trashFile_(d.fileId); else killFile_(d.fileId); });
    if (gone.length) deleteRows_('Documents', gone);
  });
  const g = by(gone), w = by(readAll_('Documents').filter(function (d) { return d.cartUserId && age(d) === CART_KEEP_DAYS - 2; }));
  Object.keys(g).forEach(function (uid) { notifyUsers_([uid], 'Dokumen keranjang dihapus', g[uid].length + ' dokumen sudah lebih dari ' + CART_KEEP_DAYS + ' hari di keranjang: ' + say(g[uid]) + '. Unggah lagi bila masih diperlukan.', 'cart'); });
  Object.keys(w).forEach(function (uid) { notifyUsers_([uid], 'Dokumen keranjang akan dihapus', w[uid].length + ' dokumen dihapus otomatis 2 hari lagi: ' + say(w[uid]) + '. Kirim pengajuannya sebelum itu.', 'cart'); });
  return gone.length;
}

/** Hapus dokumen keranjang (belum terkirim). */
function hDocDelete_(p, ctx) {
  return withLock_(function () {
    const d = findBy_('Documents', 'id', p.id);
    if (!d || d.cartUserId !== ctx.user.id) throw err_('Dokumen tidak ditemukan');
    if (d.kind === 'info' || d.kind === 'sofile') trashFile_(d.fileId); else killFile_(d.fileId);
    deleteRows_('Documents', [d]);
    return true;
  });
}

function hCartDocs_(p, ctx) {
  return readAll_('Documents').filter(function (d) { return d.cartUserId === ctx.user.id && d.kind !== 'info' && d.kind !== 'sofile'; }).map(docOut_);
}

/** Unduh per potongan (base64). */
function hFileRead_(p, ctx) {
  const d = findBy_('Documents', 'id', p.docId);
  if (!d || !canSeeDoc_(ctx.user, d)) throw err_('Dokumen tidak ditemukan');
  if (d.archived) throw err_('Dokumen ini sudah dipindah ke harddisk backup (label: ' + d.archived + '). Hubungi Superadmin bila diperlukan.', 'ARCHIVED');
  const size = Number(d.size) || 0, start = Number(p.offset) || 0;
  const end = Math.min(size, start + 3 * 1024 * 1024) - 1;
  const res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(d.fileId) + '?alt=media&supportsAllDrives=true', {
    muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + start + '-' + end }
  });
  const code = res.getResponseCode(), GONE = 'Berkas sudah dihapus oleh unit pemiliknya';
  if (code === 404) throw err_(GONE, 'GONE');
  if (!start && storeOf_(d.ownerId)) {   // unit membuangnya ke Sampah → anggap sudah dihapus
    try { if (DriveApp.getFileById(d.fileId).isTrashed()) throw err_(GONE, 'GONE'); } catch (e) { if (e.code === 'GONE') throw e; }
  }
  if (code !== 200 && code !== 206) throw err_('Gagal membaca file (' + code + ')');
  return { name: d.name, mime: d.mime, size: size, data: Utilities.base64Encode(res.getContent()), next: end + 1 < size ? end + 1 : null };
}

/** Foto bukti kecil (≤ 2 MB) dari tim support. */
function savePhoto_(b64, name, orderId, supportId) {
  if (!b64) return '';
  const bytes = Utilities.base64Decode(String(b64));
  if (bytes.length > 2 * 1048576) throw err_('Foto maksimal 2 MB');
  const nm = name || ('bukti_' + Date.now() + '.jpg'), f = storePut_(supportId, Utilities.newBlob(bytes, 'image/jpeg', nm), nm);
  const d = { id: uid_('d'), ownerId: supportId, requestIds: 'so:' + orderId, cartUserId: '', name: nm, mime: 'image/jpeg', size: bytes.length, fileId: f.id, held: f.held, kind: 'bukti', docRequestId: '', uploadedBy: '', uploadedByName: '', createdAt: Date.now() };
  insert_('Documents', d);
  uInsert_(supportId, 'Dokumen', d);
  return d.id;
}

/* ---------- Surat Formulir Checklist (PDF) ---------- */
function esc_(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

