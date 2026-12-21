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
    uploadedByName: d.uploadedByName, createdAt: d.createdAt, requestIds: String(d.requestIds || '').split(',').filter(String) };
}

function canSeeDoc_(u, d) {
  if (d.cartUserId) return d.cartUserId === u.id;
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
  let used = 0, folderId = '';
  if (t.type === 'request') {
    const r = getVisibleRequest_(u, t.requestId);
    if (!isRequesterSide_(u, r) && !isOwnerAdmin_(u, r)) throw err_('Anda tidak bisa mengunggah ke pengajuan ini', 'FORBIDDEN');
    used = readAll_('Documents').filter(function (d) { return d.kind !== 'checklist' && String(d.requestIds).split(',').indexOf(r.id) >= 0; })
      .reduce(function (a, d) { return a + Number(d.size || 0); }, 0);
    folderId = unitInfo_(r.ownerId).driveFolderId;
    t.ownerId = r.ownerId;
  } else {
    if (u.role !== 'marketing' && u.role !== 'admin_uu') throw err_('Unggah keranjang hanya untuk pengaju', 'FORBIDDEN');
    used = readAll_('Documents').filter(function (d) { return d.cartUserId === u.id; }).reduce(function (a, d) { return a + Number(d.size || 0); }, 0);
    folderId = stagingFolder_();
    t.type = 'cart';
  }
  t.folderId = folderId;
  if (used + size > max) throw err_('Melebihi batas ' + getSettings_().uploadMaxMB + ' MB per pengajuan (terpakai ' + Math.round(used / 1048576) + ' MB)', 'VALIDATION');
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,name', {
    method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size) },
    payload: JSON.stringify({ name: Utilities.formatDate(new Date(), tz_(), 'yyyyMMdd-HHmm') + '_' + u.username + '_' + name, parents: [folderId] })
  });
  const session = headerOf_(res, 'Location');
  if (res.getResponseCode() !== 200 || !session) throw err_('Gagal menyiapkan unggahan: ' + res.getContentText().slice(0, 200));
  const id = uid_('up');
  CacheService.getScriptCache().put('up_' + id, JSON.stringify({ uid: u.id, name: name, mime: mime, size: size, session: session, target: t }), 21600);
  return { uploadId: id, session: p.native ? session : '', chunk: CHUNK };
}

function ticket_(u, id) {
  const raw = CacheService.getScriptCache().get('up_' + id);
  const t = raw ? JSON.parse(raw) : null;
  if (!t || t.uid !== u.id) throw err_('Tiket unggah kedaluwarsa, ulangi unggah');
  return t;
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
  throw err_('Unggah potongan gagal (' + code + ')');
}

/** Jalur native: file sudah sampai di Drive, catat ke database. */
function hUploadCommit_(p, ctx) {
  const t = ticket_(ctx.user, p.uploadId);
  return { done: true, doc: commitUpload_(ctx, p.uploadId, t, str_(p.fileId, 100)) };
}

function commitUpload_(ctx, uploadId, t, fileId) {
  const u = ctx.user;
  const f = DriveApp.getFileById(fileId);
  const folder = (t.target || {}).folderId;
  let inFolder = false;
  const it = f.getParents();
  while (it.hasNext()) { if (it.next().getId() === folder) inFolder = true; }
  if (!inFolder || Number(f.getSize()) !== Number(t.size)) throw err_('Verifikasi file gagal');
  CacheService.getScriptCache().remove('up_' + uploadId);
  const target = t.target || {};
  let notice = null;
  const doc = withLock_(function () {
    const d = { id: uid_('d'), ownerId: target.ownerId || '', requestIds: target.type === 'request' ? target.requestId : '', cartUserId: target.type === 'request' ? '' : u.id,
      name: t.name, mime: t.mime, size: t.size, fileId: fileId, kind: target.type === 'request' ? 'susulan' : 'awal',
      docRequestId: str_(target.docRequestId, 40), uploadedBy: u.id, uploadedByName: u.name, createdAt: Date.now() };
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
      if (isRequesterSide_(u, r)) notice = [ownerAdmins_(r), 'Dokumen susulan masuk', t.name + ' · ' + r.clientName, 'req/' + r.id];
    }
    return docOut_(d);
  });
  if (notice) notifyUsers_(notice[0], notice[1], notice[2], notice[3]);
  return doc;
}

/** Hapus dokumen keranjang (belum terkirim). */
function hDocDelete_(p, ctx) {
  return withLock_(function () {
    const d = findBy_('Documents', 'id', p.id);
    if (!d || d.cartUserId !== ctx.user.id) throw err_('Dokumen tidak ditemukan');
    try { DriveApp.getFileById(d.fileId).setTrashed(true); } catch (e) { /* sudah tidak ada */ }
    deleteRows_('Documents', [d]);
    return true;
  });
}

function hCartDocs_(p, ctx) {
  return readAll_('Documents').filter(function (d) { return d.cartUserId === ctx.user.id; }).map(docOut_);
}

/** Unduh per potongan (base64). */
function hFileRead_(p, ctx) {
  const d = findBy_('Documents', 'id', p.docId);
  if (!d || !canSeeDoc_(ctx.user, d)) throw err_('Dokumen tidak ditemukan');
  const size = Number(d.size) || 0, start = Number(p.offset) || 0;
  const end = Math.min(size, start + 3 * 1024 * 1024) - 1;
  const res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(d.fileId) + '?alt=media', {
    muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + start + '-' + end }
  });
  const code = res.getResponseCode();
  if (code !== 200 && code !== 206) throw err_('Gagal membaca file (' + code + ')');
  return { name: d.name, mime: d.mime, size: size, data: Utilities.base64Encode(res.getContent()), next: end + 1 < size ? end + 1 : null };
}

/** Foto bukti kecil (≤ 2 MB) dari tim support. */
function savePhoto_(b64, name, orderId, supportId) {
  if (!b64) return '';
  const bytes = Utilities.base64Decode(String(b64));
  if (bytes.length > 2 * 1048576) throw err_('Foto maksimal 2 MB');
  const f = unitFolder_(supportId).createFile(Utilities.newBlob(bytes, 'image/jpeg', name || ('bukti_' + Date.now() + '.jpg')));
  const d = { id: uid_('d'), ownerId: supportId, requestIds: 'so:' + orderId, cartUserId: '', name: f.getName(), mime: 'image/jpeg', size: bytes.length, fileId: f.getId(), kind: 'bukti', docRequestId: '', uploadedBy: '', uploadedByName: '', createdAt: Date.now() };
  insert_('Documents', d);
  uInsert_(supportId, 'Dokumen', d);
  return d.id;
}

/* ---------- Surat Formulir Checklist (PDF) ---------- */
function esc_(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

function createChecklistLetter_(r, det, items, result, note, u) {
  const owner = company_(r.ownerId) || {};
  const prev = uRead_(r.ownerId, 'Checklist').filter(function (c) { return c.requestId === r.id; });
  const version = prev.length + 1;
  const month = Utilities.formatDate(new Date(), tz_(), 'yyyy/MM');
  const seq = uRead_(r.ownerId, 'Checklist').filter(function (c) { return String(c.letterNo).indexOf('CL/' + owner.code + '/' + month + '/') === 0; }).length + 1;
  const letterNo = 'CL/' + owner.code + '/' + month + '/' + ('000' + seq).slice(-4);
  const st = { lengkap: 'Lengkap', kurang: 'Tidak lengkap', na: 'Tidak berlaku', '': '-' };
  const rows = items.map(function (i, n) {
    return '<tr><td style="text-align:center">' + (n + 1) + '</td><td>' + esc_(i.label) + '</td><td>' + st[i.status || ''] + '</td><td>' + esc_(i.note) + '</td></tr>';
  }).join('');
  const html = '<html><body style="font-family:Arial,sans-serif;font-size:11pt;color:#111">' +
    '<table style="width:100%;border-bottom:3px solid ' + esc_(owner.color || '#8b2e2e') + ';padding-bottom:8px"><tr>' +
    (owner.logo && /^data:image/.test(owner.logo) ? '<td style="width:70px"><img src="' + owner.logo + '" style="height:56px"></td>' : '') +
    '<td><div style="font-size:16pt;font-weight:bold">' + esc_(owner.name) + '</div><div style="color:#555">Formulir Checklist Pemeriksaan Berkas</div></td>' +
    '<td style="text-align:right;color:#555">No: <b>' + letterNo + '</b><br>Versi ' + version + '</td></tr></table>' +
    '<table style="width:100%;margin:14px 0;font-size:10.5pt"><tr><td style="width:28%">Klien</td><td>: <b>' + esc_(r.clientName) + '</b></td></tr>' +
    '<tr><td>Alamat</td><td>: ' + esc_(det.clientAddress) + '</td></tr><tr><td>Layanan</td><td>: ' + esc_(r.serviceName) + ' (' + esc_(r.jenis) + ')</td></tr>' +
    '<tr><td>Rincian</td><td>: ' + esc_(r.summary) + '</td></tr><tr><td>Kode pengajuan</td><td>: ' + esc_(r.code) + '</td></tr>' +
    '<tr><td>Pengaju</td><td>: ' + esc_(r.createdByName) + '</td></tr><tr><td>Tanggal pengajuan</td><td>: ' + fmtDate_(r.createdAt, 'dd MMMM yyyy') + '</td></tr></table>' +
    '<table style="width:100%;border-collapse:collapse;font-size:10.5pt" border="1" cellpadding="6"><tr style="background:#eee"><th style="width:6%">No</th><th>Persyaratan</th><th style="width:18%">Status</th><th style="width:30%">Catatan</th></tr>' +
    (rows || '<tr><td colspan="4" style="text-align:center">Tidak ada persyaratan</td></tr>') + '</table>' +
    '<p style="margin-top:14px">Kesimpulan: <b>' + (result === 'layak' ? 'LAYAK DIPROSES' : 'PERLU DILENGKAPI') + '</b>' + (note ? '<br>Catatan: ' + esc_(note) : '') + '</p>' +
    '<table style="width:100%;margin-top:30px"><tr><td></td><td style="width:40%;text-align:center">' + esc_(owner.name) + ', ' + fmtDate_(Date.now(), 'dd MMMM yyyy') +
    '<br>Pemeriksa,<br><br><br><b>' + esc_(u.name) + '</b><br><span style="color:#555">' + esc_(u.username) + '</span></td></tr></table></body></html>';
  const blob = HtmlService.createHtmlOutput(html).getAs('application/pdf').setName(letterNo.replace(/\//g, '-') + '_' + r.code + '.pdf');
  const f = unitFolder_(r.ownerId).createFile(blob);
  const d = { id: uid_('d'), ownerId: r.ownerId, requestIds: r.id, cartUserId: '', name: 'Formulir Checklist ' + letterNo.replace(/\//g, '-') + '.pdf', mime: 'application/pdf',
    size: f.getSize(), fileId: f.getId(), kind: 'checklist', docRequestId: '', uploadedBy: u.id, uploadedByName: u.name, createdAt: Date.now() };
  insert_('Documents', d);
  uInsert_(r.ownerId, 'Dokumen', d);
  uInsert_(r.ownerId, 'Checklist', { id: uid_('c'), requestId: r.id, version: version, items: JSON.stringify(items), result: result, checkerId: u.id, checkerName: u.name, letterNo: letterNo, docId: d.id, createdAt: Date.now() });
  return { letterNo: letterNo, docId: d.id };
}
