/**
 * Store.gs — Penyimpan Unit (update-83).
 * Dokumen unit disimpan oleh akun Google unit sendiri lewat web app kecil (unit/Penyimpan-Unit.gs),
 * sehingga unit menjadi pemilik berkas dan bisa menghapusnya permanen.
 * Unit yang belum memasangnya tetap memakai cara lama (berkas dimiliki akun server).
 * Bila Penyimpan tidak menjawab, berkas dititipkan dulu di folder sementara (Documents.held = 1) lalu diserahkan
 * oleh storeSettle_ (tiap 5 menit). Berkas titipan dihapus permanen setelah diserahkan.
 */
function storeOf_(companyId) {
  const c = companyId ? findBy_('Companies', 'id', companyId) : null;
  return c && c.storeUrl && c.driveFolderId ? c : null;
}
function storeUrl_(raw) {
  const u = String(raw || '').trim().split(/[?#]/)[0];
  if (!u) return '';
  if (!/^https:\/\/script\.google\.com\/(macros|a\/macros\/[\w.-]+|a\/[\w.-]+\/macros)\/s\/[\w-]{20,}\/exec$/.test(u)) throw err_('Tautan Penyimpan Unit harus berupa tautan Web app yang berakhiran /exec', 'VALIDATION');
  return u;
}
function storeKeyName_(url) { return 'STK_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, url)).replace(/=+$/, ''); }

function storeCall_(url, key, op, data) {
  let res;
  try {
    res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, payload: JSON.stringify(Object.assign({ op: op, key: key }, data)) });
  } catch (e) { throw err_('Penyimpan Unit tidak bisa dihubungi', 'STORE'); }
  let j = null;
  try { j = JSON.parse(res.getContentText()); } catch (e) { j = null; }
  if (!j) throw err_('Penyimpan Unit tidak menjawab dengan benar. Pastikan deploy sebagai Web app, "Execute as: Me", dan "Who has access: Anyone".', 'STORE');
  if (!j.ok) {
    const m = String(j.error || '');
    if (m === 'TERKUNCI') throw err_('Penyimpan Unit ini sudah tersambung ke server lain. Jalankan fungsi lepasKunci di script unit, lalu simpan lagi.', 'STORE');
    if (m === 'KUNCI') throw err_('Kunci Penyimpan Unit tidak cocok. Superadmin: simpan ulang unit di Organisasi.', 'STORE');
    throw err_('Penyimpan Unit: ' + m.slice(0, 200), 'STORE');
  }
  return j.data;
}
function store_(c, op, data) { return storeCall_(c.storeUrl, PropertiesService.getScriptProperties().getProperty(storeKeyName_(c.storeUrl)) || '', op, data); }

/** Sambungkan & uji: berkas percobaan disimpan unit, dibaca server, lalu dibuang lagi. Mengembalikan email pemilik berkas. */
function storePair_(url, folderId) {
  const props = PropertiesService.getScriptProperties(), k = storeKeyName_(url);
  let key = props.getProperty(k);
  if (!key) { key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); props.setProperty(k, key); }
  const me = storeCall_(url, key, 'pair', { folderId: folderId });
  const owner = scriptOwnerEmail_();
  if (me.email && String(me.email).toLowerCase() === String(owner).toLowerCase()) throw err_('Penyimpan Unit terpasang di akun server (' + owner + '). Pasang di akun Google milik unit.', 'VALIDATION');
  const text = 'uji simpan PSCorp', s = storeCall_(url, key, 'start', { name: 'PSCorp - uji simpan.txt', mime: 'text/plain', size: text.length });
  const up = UrlFetchApp.fetch(s.session, { method: 'put', muteHttpExceptions: true, contentType: 'text/plain', payload: Utilities.newBlob(text).getBytes(), headers: { 'Content-Range': 'bytes 0-' + (text.length - 1) + '/' + text.length } });
  if (up.getResponseCode() !== 200 && up.getResponseCode() !== 201) throw err_('Uji simpan gagal (' + up.getResponseCode() + '). Periksa sisa ruang Drive unit.', 'STORE');
  const id = JSON.parse(up.getContentText()).id;
  try { waitFile_(id); }
  catch (e) { throw err_('Berkas tersimpan di unit, tetapi server tidak bisa membacanya. Bagikan folder unit sebagai Editor ke ' + owner, 'VALIDATION'); }
  finally { try { storeCall_(url, key, 'trash', { fileId: id }); } catch (e) { console.warn('uji simpan: ' + e.message); } }
  return me.email || '';
}

/** Izin folder kadang baru berlaku sesaat setelah berkas dibuat. */
function waitFile_(id) {
  for (let i = 0; ; i++) {
    try { return DriveApp.getFileById(id); } catch (e) { if (i >= 3) throw e; Utilities.sleep(700 * (i + 1)); }
  }
}

/** Simpan berkas kecil milik unit. Hasil: {id, held}. sub = nama subfolder (opsional). */
function storePut_(companyId, blob, name, sub) {
  const c = storeOf_(companyId);
  if (c) {
    try { return { id: store_(c, 'put', { name: name, mime: blob.getContentType ? blob.getContentType() : '', data: Utilities.base64Encode(blob.getBytes()), sub: sub || '' }).id, held: '' }; }
    catch (e) {
      console.warn('penyimpan ' + c.code + ': ' + e.message);
      if (sub) throw e;   // berkas keuangan tidak dititipkan
      return { id: DriveApp.getFolderById(stagingFolder_()).createFile(blob.setName(name)).getId(), held: storeHold_() };
    }
  }
  return { id: unitFolder_(companyId).createFile(blob.setName(name)).getId(), held: '' };
}
function storeHold_() { ensureHeader_('Documents'); PropertiesService.getScriptProperties().setProperty('STORE_HELD', '1'); ensureMailer_(); return '1'; }

/** Salin berkas yang dimiliki akun server menjadi berkas milik unit. Mengembalikan ID berkas baru. */
function storeCopy_(c, fileId, name, sub, size, mime) {
  let err = null;
  try {
    // izin baca sementara untuk akun unit, supaya Google menyalin langsung tanpa melewati server
    if (c.storeMail) UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '/permissions?sendNotificationEmail=false&supportsAllDrives=true', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      payload: JSON.stringify({ role: 'reader', type: 'user', emailAddress: c.storeMail }) });
    const r = store_(c, 'copy', { fileId: fileId, name: name, sub: sub || '' });
    if (size && Number(r.size) !== Number(size)) { try { store_(c, 'trash', { fileId: r.id }); } catch (e) { /* abaikan */ } throw new Error('ukuran salinan tidak sama'); }
    return r.id;
  } catch (e) { err = e; }
  if (!size) throw err;
  // organisasi melarang berbagi ke luar → kirim isinya per potongan
  console.warn('salin langsung ' + c.code + ': ' + err.message);
  const s = store_(c, 'start', { name: name, mime: mime || 'application/octet-stream', size: size, sub: sub || '' });
  for (let at = 0; at < size;) {
    const end = Math.min(size, at + CHUNK * 2) - 1;
    const part = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(fileId) + '?alt=media&supportsAllDrives=true', {
      muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), Range: 'bytes=' + at + '-' + end } });
    if (part.getResponseCode() !== 200 && part.getResponseCode() !== 206) throw err_('Berkas titipan tidak terbaca (' + part.getResponseCode() + ')', 'STORE');
    const res = UrlFetchApp.fetch(s.session, { method: 'put', muteHttpExceptions: true, contentType: mime || 'application/octet-stream', payload: part.getContent(), headers: { 'Content-Range': 'bytes ' + at + '-' + end + '/' + size } });
    if (res.getResponseCode() === 200 || res.getResponseCode() === 201) return JSON.parse(res.getContentText()).id;
    if (res.getResponseCode() !== 308) throw err_('Pengiriman ke Drive unit gagal (' + res.getResponseCode() + ')', 'STORE');
    at = end + 1;
  }
  throw err_('Pengiriman ke Drive unit tidak selesai', 'STORE');
}

/** Hapus permanen berkas milik akun server (tidak singgah di Sampah). */
function killFile_(id) {
  if (!id) return;
  try {
    const r = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(id) + '?supportsAllDrives=true', { method: 'delete', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } });
    if (r.getResponseCode() === 204 || r.getResponseCode() === 200 || r.getResponseCode() === 404) return;
  } catch (e) { /* lanjut ke Sampah */ }
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* sudah tidak ada */ }
}

/** Buang ke Sampah. Berkas milik unit dibuang oleh akun unit lewat Penyimpan Unit. */
function trashFile_(id) {
  if (!id) return;
  let f;
  try { f = DriveApp.getFileById(id); } catch (e) { return; }   // sudah tidak ada
  try { f.setTrashed(true); return; } catch (e) { /* bukan milik akun server */ }
  try {
    const units = readAll_('Companies').filter(function (c) { return c.storeUrl && c.driveFolderId; });
    let it = f.getParents(), c = null;
    for (let i = 0; i < 4 && !c && it.hasNext(); i++) {
      const d = it.next();
      c = units.find(function (x) { return x.driveFolderId === d.getId(); }) || null;
      if (!c) it = d.getParents();
    }
    if (c) store_(c, 'trash', { fileId: id });
  } catch (e) { console.warn('buang berkas unit: ' + e.message); }
}

/** Serahkan berkas titipan ke unit. Dipanggil tiap 5 menit oleh mailer; langsung selesai bila tidak ada titipan. */
function storeSettle_() {
  const props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
  if (!props.getProperty('STORE_HELD') || cache.get('store_run')) return 0;
  cache.put('store_run', '1', 330);
  props.deleteProperty('STORE_HELD');
  const t0 = Date.now(), fail = {};
  let n = 0, left = 0;
  try {
    readAll_('Documents').filter(function (d) { return String(d.held) === '1'; }).forEach(function (d) {
      const c = storeOf_(d.ownerId);
      if (!c || fail[c.id] || Date.now() - t0 > 200000) { left++; return; }
      const old = d.fileId;
      let id = '';
      try { id = storeCopy_(c, old, d.name, '', Number(d.size), d.mime); }
      catch (e) { fail[c.id] = e.message; left++; return; }
      const kept = withLock_(function () {
        const x = findBy_('Documents', 'id', d.id);
        if (!x) return false;   // dihapus selama disalin
        x.fileId = id; x.held = ''; update_('Documents', x);
        try { uPatch_(x.ownerId, 'Dokumen', x.id, { fileId: id }); } catch (e) { /* chat & informasi tidak dicatat di Spreadsheet unit */ }
        return true;
      });
      if (kept) n++; else trashFile_(id);
      if (!readAll_('Documents').some(function (x) { return x.fileId === old; })) killFile_(old);
    });
  } finally {
    if (left) props.setProperty('STORE_HELD', '1');
    cache.remove('store_run');
  }
  Object.keys(fail).forEach(function (cid) {
    const k = 'store_warn_' + cid;
    if (cache.get(k)) return;
    cache.put(k, '1', 21600);
    const c = company_(cid);
    [['superadmin', 'org'], ['unit', 'home']].forEach(function (x) {
      notifyUsers_(usersWhere_(function (u) { return x[0] === 'superadmin' ? u.role === 'superadmin' : u.companyId === cid && (u.role === 'admin_uk' || u.role === 'admin_us'); }),
        'Penyimpan ' + c.name + ' bermasalah', 'Dokumen dititipkan sementara di server sampai tersambung lagi. ' + fail[cid], x[1]);
    });
  });
  return n;
}
