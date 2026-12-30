/**
 * PSCorp — Penyimpan Unit (v1)
 *
 * Dipasang SATU KALI di akun Google milik unit (pemilik folder Drive unit), bukan di akun server PSCorp.
 * Server PSCorp menitipkan dokumen ke script ini, lalu akun unit sendiri yang menyimpannya.
 * Hasilnya: pemilik berkas adalah unit, dan unit bisa menghapusnya kapan saja lewat Google Drive.
 *
 * Script ini hanya bekerja di dalam folder yang didaftarkan unit di PSCorp, dan hanya menerima perintah
 * dari server yang memegang kunci. Kunci dibuat otomatis saat tautannya disimpan di Organisasi.
 *
 * Cara pasang ada di Panduan-Pasang-Penyimpan-Unit.
 */

/** Jalankan sekali dari editor untuk memberi izin. */
function pasang() {
  DriveApp.getRootFolder().getName();
  UrlFetchApp.getRequest('https://www.googleapis.com/');
  Logger.log('Izin sudah diberikan. Dokumen akan disimpan atas nama: ' + Session.getEffectiveUser().getEmail());
  Logger.log('Lanjutkan dengan Deploy > New deployment > Web app.');
}

/** Jalankan bila server PSCorp berganti, supaya server yang baru bisa didaftarkan. */
function lepasKunci() {
  PropertiesService.getScriptProperties().deleteAllProperties();
  Logger.log('Kunci dilepas. Simpan ulang unit di Organisasi PSCorp untuk menyambungkan lagi.');
}

function doGet() { return HtmlService.createHtmlOutput('Penyimpan Unit PSCorp aktif.'); }

function doPost(e) {
  var out;
  try { out = { ok: true, data: kerjakan_(JSON.parse(e.postData.contents)) }; }
  catch (x) { out = { ok: false, error: String((x && x.message) || x) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function kerjakan_(p) {
  var props = PropertiesService.getScriptProperties(), key = props.getProperty('KEY');
  if (!p.key || String(p.key).length < 32) throw new Error('KUNCI');
  if (p.op === 'pair') {
    if (key && key !== p.key) throw new Error('TERKUNCI');
    var folder = DriveApp.getFolderById(p.folderId);   // gagal bila akun ini tidak punya akses
    var nama = folder.getName();
    props.setProperties({ KEY: p.key, FOLDER: p.folderId });
    return { email: Session.getEffectiveUser().getEmail(), folder: nama, v: 1 };
  }
  if (!key || key !== p.key) throw new Error('KUNCI');
  if (p.op === 'start') return mulai_(p);
  if (p.op === 'put') {
    var f = tujuan_(p.sub).createFile(Utilities.newBlob(Utilities.base64Decode(p.data), p.mime, p.name));
    return { id: f.getId(), size: f.getSize() };
  }
  if (p.op === 'copy') {
    var c = DriveApp.getFileById(p.fileId).makeCopy(p.name, tujuan_(p.sub));
    return { id: c.getId(), size: c.getSize() };
  }
  if (p.op === 'trash') {
    var t = DriveApp.getFileById(p.fileId);
    if (!diDalam_(t)) throw new Error('DI_LUAR_FOLDER');
    t.setTrashed(true);
    return true;
  }
  throw new Error('PERINTAH');
}

function akar_() { return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOLDER')); }

function tujuan_(sub) {
  var root = akar_();
  if (!sub) return root;
  var it = root.getFoldersByName(sub);
  if (it.hasNext()) return it.next();
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { it = root.getFoldersByName(sub); return it.hasNext() ? it.next() : root.createFolder(sub); }
  finally { lock.releaseLock(); }
}

/** Berkas harus berada di folder unit atau subfoldernya. */
function diDalam_(file) {
  var root = PropertiesService.getScriptProperties().getProperty('FOLDER'), it = file.getParents();
  for (var i = 0; i < 6 && it.hasNext(); i++) {
    var d = it.next();
    if (d.getId() === root) return true;
    it = d.getParents();
  }
  return false;
}

/** Sesi unggah untuk satu berkas. Server / aplikasi mengirim isinya langsung ke Google memakai alamat sesi ini. */
function mulai_(p) {
  var dir = tujuan_(p.sub).getId();
  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,size,name', {
    method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': p.mime, 'X-Upload-Content-Length': String(p.size) },
    payload: JSON.stringify({ name: p.name, parents: [dir] })
  });
  var h = res.getHeaders(), session = h.Location || h.location;
  if (res.getResponseCode() !== 200 || !session) throw new Error('Google menolak unggahan (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 200));
  return { session: session, folderId: dir };
}
