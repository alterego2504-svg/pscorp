/**
 * PindahUnit.gs — Pindah Penyimpanan (update-99, khusus Superadmin): memindahkan Spreadsheet, folder Drive, dan Penyimpan satu unit ke akun Google lain
 * walaupun datanya sudah ada.
 *
 *  1. Tautan baru diuji. Ada yang salah = tidak ada yang berubah.
 *  2. Aplikasi dikunci sebentar, isi Spreadsheet lama disalin ke yang baru, lalu dicocokkan sel demi sel. Tidak sama = batal, unit tetap memakai yang lama.
 *  3. Unit beralih ke penyimpanan baru.
 *  4. Dokumen lama disalin bertahap di belakang layar. Yang belum tersalin tetap dibuka dari tempat lama.
 * Akun lama hilang / diretas: Spreadsheet bisa diambil dari cadangan mingguan atau data server, lalu dilengkapi dari indeks server (umRestore_).
 * Spreadsheet, folder, dan dokumen lama tidak pernah dihapus dari sini.
 * Antrean dokumen ada di tabel Moves (st: antre | ok | gagal | hilang); posisinya di Script Property UNIT_MOVE.
 */
const UM_TYPES = ['kerja', 'support', 'pusat'];

function umGuard_(ctx) { if (ctx.user.role !== 'superadmin' || ctx.session.actorId) throw err_('Hanya Superadmin yang bisa memindahkan penyimpanan', 'FORBIDDEN'); }
function umJob_() { return parseJson_(PropertiesService.getScriptProperties().getProperty('UNIT_MOVE') || '', null); }
function umSave_(j) { PropertiesService.getScriptProperties().setProperty('UNIT_MOVE', JSON.stringify(j)); }
/** Dokumennya masih disalin? */
function umBusy_() { const j = umJob_(); return j && j.phase === 'berkas' ? j : null; }

function umView_() {
  const j = umJob_();
  if (!j) return { phase: '' };
  const rows = readAll_('Moves').filter(function (r) { return r.unitId === j.unit; }), n = { antre: 0, ok: 0, gagal: 0, hilang: 0 };
  rows.forEach(function (r) { n[r.st] = (n[r.st] || 0) + 1; });
  const c = company_(j.unit) || {}, fin = c.type === 'pusat';   // nama berkas keuangan tidak ditampilkan ke Superadmin
  return { phase: j.phase, unit: j.unit, name: c.name || '', at: j.at, doneAt: j.doneAt || 0, warn: j.warn || '', mail: j.from.mail || '', newMail: c.storeMail || '', rows: j.rows, src: j.src || '', total: rows.length, n: n,
    bad: rows.filter(function (r) { return r.st === 'gagal' || r.st === 'hilang'; }).slice(0, 50).map(function (r) { return { name: fin ? r.sub || 'Dokumen' : r.name, st: r.st, err: r.err }; }) };
}
/** payload: {id} → keadaan unit & pemindahan terakhir. */
function hMoveInfo_(p, ctx) {
  umGuard_(ctx);
  const c = company_(str_(p.id, 60));
  if (!c || UM_TYPES.indexOf(c.type) < 0) throw err_('Unit tidak ditemukan');
  const ready = !!(c.sheetId && c.driveFolderId), old = ready && umOpens_(c.sheetId);
  return { old: old, backups: ready ? umBackups_(c).map(function (b) { return { id: b.id, day: b.day }; }) : [], id: c.id, name: c.name, type: c.type, ready: !!(c.sheetId && c.driveFolderId), store: !!c.storeUrl, mail: c.storeMail || '', owner: scriptOwnerEmail_(), job: umView_() };
}

function umOpens_(id) { try { SpreadsheetApp.openById(id).getSheets(); return true; } catch (e) { return false; } }
/** Cadangan mingguan Spreadsheet unit, terbaru dulu: [{id, day}]. Cadangan keuangan ada di folder Unit Pusat sendiri. */
function umBackups_(c) {
  const pst = c.type === 'pusat', pre = 'Backup ' + (pst ? 'Keuangan' : 'Unit ' + (c.code || c.name)) + ' — ', out = [];
  try {
    const it = (pst ? bFolder_('Backup') : backupFolder_()).getFiles();
    while (it.hasNext()) { const f = it.next(), nm = f.getName(); if (nm.indexOf(pre) === 0) out.push({ id: f.getId(), day: nm.slice(pre.length) }); }
  } catch (e) { /* folder ikut hilang */ }
  return out.sort(function (a, b) { return b.day < a.day ? -1 : 1; }).slice(0, 8);
}

/* ---------- 1–3: uji, salin Spreadsheet, beralih ---------- */
/** payload: {id, sheetId, driveFolderId, storeUrl, password, src}. src: '' Spreadsheet lama | ID cadangan | 'server' (susun dari indeks server; Unit Pusat: mulai kosong) */
function hMoveStart_(p, ctx) {
  umGuard_(ctx);
  const me = getUser_(ctx.user.id), c = company_(str_(p.id, 60));
  if (!c || UM_TYPES.indexOf(c.type) < 0 || !c.sheetId || !c.driveFolderId) throw err_('Unit ini belum punya penyimpanan', 'VALIDATION');
  if (hashPw_(p.password || '', me.salt) !== me.passHash) throw err_('Password salah', 'VALIDATION');
  const idle = function () {
    const b = umBusy_(); if (b) throw err_('Dokumen ' + ((company_(b.unit) || {}).name || 'unit lain') + ' masih disalin. Tunggu sampai selesai.', 'STATE');
    const f = umJob_(); if (f && f.phase === 'gagal') throw err_('Masih ada dokumen ' + ((company_(f.unit) || {}).name || 'unit lain') + ' yang gagal disalin. Ulangi atau lewati dulu.', 'STATE');   // daftar gagal jangan tertimpa
    if (resetJob_()) throw err_('Reset data sedang berjalan', 'STATE');
    if (readAll_('Requests').some(function (r) { return r.ownerId === c.id && r.archiveState === 'siap'; })) throw err_('Masih ada berkas unit ini di Siap Backup. Selesaikan dulu di menu Arsip.', 'STATE');
  };
  idle();
  const sheetId = idFrom_(p.sheetId), folderId = idFrom_(p.driveFolderId), url = storeUrl_(p.storeUrl), sp = PropertiesService.getScriptProperties();
  if (!sheetId || !folderId) throw err_('Isi tautan Spreadsheet dan folder Drive yang baru', 'VALIDATION');
  if (c.storeUrl && !url) throw err_('Isi tautan Penyimpan Unit yang baru', 'VALIDATION');
  if (sheetId === c.sheetId || folderId === c.driveFolderId || (url && url === c.storeUrl)) throw err_('Spreadsheet, folder, dan Penyimpan harus yang baru, bukan yang sedang dipakai', 'VALIDATION');
  if (sheetId === sp.getProperty('DB_ID') || sheetId === sp.getProperty('MODULE_DB_ID')) throw err_('Spreadsheet ini dipakai server PSCorp', 'VALIDATION');
  const dup = readAll_('Companies').find(function (x) { return x.id !== c.id && (x.sheetId === sheetId || x.driveFolderId === folderId || (url && x.storeUrl === url)); });
  if (dup) throw err_('Tautan ini sudah dipakai unit ' + dup.name, 'VALIDATION');
  const dst = unitAccess_(sheetId, folderId).ss;
  if (dst.getSheets().some(function (s) { return s.getLastRow() > 0; })) throw err_('Spreadsheet baru harus kosong', 'VALIDATION');
  const mail = url ? storePair_(url, folderId) : '';
  ensureHeader_('Moves'); ensureMailer_();
  try {
    return withLock_(function () {
      idle();
      CacheService.getScriptCache().put('reset_on', '2', 360);   // perintah lain menunggu sampai Spreadsheet selesai disalin
      const row = findBy_('Companies', 'id', c.id);
      const want = str_(p.src, 100), bk = want && want !== 'server' ? umBackups_(row).find(function (b) { return b.id === want; }) : null;
      if (want && want !== 'server' && !bk) throw err_('Cadangan tidak ditemukan. Buka ulang halaman ini.', 'VALIDATION');
      if (want === 'server' && umOpens_(row.sheetId)) throw err_('Pilih Spreadsheet lama atau cadangan', 'VALIDATION');
      let src = null;
      if (want !== 'server') { try { src = SpreadsheetApp.openById(bk ? bk.id : row.sheetId); } catch (e) { throw err_(bk ? 'Cadangan tidak bisa dibuka. Pilih tanggal lain.' : 'Spreadsheet lama tidak bisa dibuka. Buka ulang halaman ini, lalu pilih cadangan.', 'VALIDATION'); } }
      let n = 0;
      try { if (src) n = umSheets_(src, dst); }
      catch (e) { console.error('pindah penyimpanan: ' + e.message); throw err_('Spreadsheet gagal disalin, jadi pemindahan dibatalkan. Unit tetap memakai penyimpanan lama. (' + String(e.message).slice(0, 160) + ')', 'BACKUP'); }
      const old = { sheet: row.sheetId, folder: row.driveFolderId, url: row.storeUrl || '', mail: row.storeMail || '' };
      const job = { unit: row.id, by: me.id, at: Date.now(), rows: n, phase: 'berkas', from: old, src: bk ? bk.day : want };
      const queue = function () {
        const refs = umRefs_(row), last = readAll_('Moves'); if (last.length) deleteRows_('Moves', last);
        bust_('Moves');
        insertMany_('Moves', refs.map(function (r) { return { id: uid_('mv'), unitId: row.id, name: r.name, sub: r.sub, old: r.id, 'new': '', st: 'antre', err: '', at: '' }; }));
        umSave_(job);
        return refs.length;
      };
      let docs = want ? 0 : queue();
      Object.assign(row, { sheetId: sheetId, driveFolderId: folderId, storeUrl: url, storeMail: mail });
      update_('Companies', row);
      _pss = null; Object.keys(_unit).forEach(function (k) { delete _unit[k]; }); Object.keys(_mem).forEach(function (k) { delete _mem[k]; });
      prepareUnitStorage_(row.type, sheetId, folderId);
      if (want) { if (row.type !== 'pusat') job.rows += umRestore_(row); docs = queue(); }   // daftar dokumen dibaca dari data yang sudah dipulihkan
      log_(me.id, 'unit_move', row.name + (want ? ' · dari ' + (bk ? 'cadangan ' + bk.day : 'data server') : '') + ' · ' + job.rows + ' baris · ' + docs + ' dokumen');
      return umView_();
    });
  } finally { CacheService.getScriptCache().remove('reset_on'); }
}

/** Salin semua tab lalu cocokkan isinya. Mengembalikan jumlah baris data. Gagal = tab yang terlanjur dibuat dihapus lagi. */
function umSheets_(src, dst) {
  const made = []; let n = 0;
  try {
    if (src.getSpreadsheetTimeZone) { dst.setSpreadsheetTimeZone(src.getSpreadsheetTimeZone()); dst.setSpreadsheetLocale(src.getSpreadsheetLocale()); }   // tanggal & jam terbaca sama
    const tabs = src.getSheets().filter(function (a) { return a.getLastRow() > 0; });
    tabs.forEach(function (a) {
      const nm = a.getName(), ex = dst.getSheetByName(nm), b = a.copyTo(dst);
      made.push(b);
      if (ex) dst.deleteSheet(ex);
      b.setName(nm);
    });
    SpreadsheetApp.flush();
    tabs.forEach(function (a) {
      const nm = a.getName(), b = dst.getSheetByName(nm), rows = a.getLastRow(), cols = a.getLastColumn();
      if (!b || b.getLastRow() !== rows || b.getLastColumn() !== cols) throw new Error('isi tab ' + nm + ' tidak sama');
      for (let r = 1; r <= rows; r += 2000) {
        const h = Math.min(2000, rows - r + 1);
        if (JSON.stringify(a.getRange(r, 1, h, cols).getValues()) !== JSON.stringify(b.getRange(r, 1, h, cols).getValues())) throw new Error('isi tab ' + nm + ' tidak sama');
      }
      n += rows - 1;
    });
    return n;
  } catch (e) {
    made.forEach(function (b) { try { if (dst.getSheets().length < 2) dst.insertSheet('Sheet1'); dst.deleteSheet(b); } catch (x) { /* dibiarkan */ } });
    throw e;
  }
}

/**
 * Setelah memakai cadangan: samakan tab unit dengan indeks server yang selalu terbaru.
 * Baris yang belum ada ditambah, status disamakan, baris yang sudah dihapus dari aplikasi dibuang. Mengembalikan jumlah baris yang ditambah.
 */
function umRestore_(c) {
  const kerja = c.type === 'kerja', key = kerja ? 'ownerId' : 'supportId', jobs = {}, has = function (l) { return String(l || '').split(',').some(function (i) { return jobs[i.replace(/^so:/, '')]; }); };
  const main = readAll_(kerja ? 'Requests' : 'SupportOrders').filter(function (r) { return r[key] === c.id; });
  main.forEach(function (r) { jobs[r.id] = 1; });
  const all = readAll_('Documents').filter(function (d) { return d.ownerId === c.id; }), docs = {};
  all.forEach(function (d) { docs[d.id] = 1; });
  let n = 0;
  const put = function (tab, list, keys) {
    const have = {}, add = [];
    uRead_(c.id, tab).forEach(function (x) { have[x.id] = x; });
    list.forEach(function (r) {
      const x = have[r.id]; if (!x) return add.push(r);
      const ch = {}; keys.forEach(function (k) { if (r[k] !== undefined && String(x[k] == null ? '' : x[k]) !== String(r[k] == null ? '' : r[k])) ch[k] = r[k]; });
      if (Object.keys(ch).length) uPatch_(c.id, tab, r.id, ch);
    });
    uInsert_(c.id, tab, add); n += add.length;
    return add;
  };
  const drop = function (tab, gone) { uDeleteWhere_(c.id, tab, gone); }, now = Date.now();
  if (kerja) {
    drop('Pengajuan', function (x) { return !jobs[x.id]; });
    ['Riwayat', 'Checklist', 'PermintaanDokumen', 'Siklus'].forEach(function (t) { drop(t, function (x) { return !jobs[x.requestId]; }); });
    const add = put('Pengajuan', main.map(function (r) { return Object.assign({}, r, { companyName: (company_(r.companyId) || {}).name || '' }, r.approvedAt ? { dirApprovedBy: r.approvedByName, dirApprovedAt: r.approvedAt } : {}); }), ['status', 'checkDone', 'checkResult', 'dirApproved', 'dirApprovedBy', 'dirApprovedAt', 'emergency', 'cycleState', 'updatedAt']);
    uInsert_(c.id, 'Riwayat', add.map(function (r) { return { id: uid_('h'), requestId: r.id, at: now, by: '', byName: 'Sistem', action: 'Dipulihkan dari data server', status: r.status, note: '' }; }));
    put('PermintaanDokumen', readAll_('DocRequests').filter(function (q) { return q.ownerId === c.id; }), ['status', 'updatedAt']);
    put('Siklus', readAll_('Cycles').filter(function (y) { return y.ownerId === c.id; }), ['dueDate', 'validUntil', 'status', 'nextRequestId']);
  } else {
    drop('Pesanan', function (x) { return !jobs[x.id]; }); drop('LogProgres', function (x) { return !jobs[x.orderId]; });
    const add = put('Pesanan', main, ['needDate', 'needTime', 'status', 'assigneeId', 'assigneeName', 'vehicleId', 'schedDate', 'schedTime', 'stage', 'updatedAt']);
    uInsert_(c.id, 'LogProgres', add.map(function (o) { return { id: uid_('l'), orderId: o.id, at: now, by: '', byName: 'Sistem', action: 'Dipulihkan dari data server', stage: o.stage, note: '', photoId: '' }; }));
  }
  drop('Dokumen', function (x) { return !docs[x.id]; });
  put('Dokumen', all.filter(function (d) { return d.kind !== 'chat' && has(d.requestIds); }), ['requestIds', 'fileId']);
  return n;
}

/* ---------- daftar dokumen ---------- */
/** Tabel keuangan; Spreadsheet Unit Pusat yang sudah hilang tidak menghalangi pemindahan unit lain. */
function umFin_(t) {
  if (!pstReady_()) return [];
  try { return readAll_(t); } catch (e) { if (umOpens_(pstUnit_().sheetId)) throw e; return []; }
}
/** Semua ID berkas milik unit yang tercatat di data: [{id, name, sub}]. */
function umRefs_(c) {
  const out = [], seen = {}, add = function (id, name, sub) { if (id && !seen[id]) { seen[id] = 1; out.push({ id: String(id), name: str_(name, 200), sub: sub || '' }); } };
  const pst = c.type === 'pusat';
  if (!pst || c.storeUrl) readAll_('Documents').forEach(function (d) {
    if (d.ownerId !== c.id || String(d.held) === '1' || d.archived || (d.cartUserId && !d.requestIds && d.kind !== 'sofile')) return;
    add(d.fileId, d.name, pst ? 'Informasi' : '');
  });
  readAll_('Services').forEach(function (s) { if (s.ownerId === c.id) add(s.videoId, 'Video ' + s.name, ''); });
  if (moduleReady_()) {
    readAll_('CleanLogs').forEach(function (x) { if (x.companyId === c.id) parseJson_(x.photos, []).forEach(function (f) { add(f.f, 'Foto ' + x.areaName, 'Kebersihan'); }); });
    readAll_('Damages').forEach(function (x) { if (x.companyId === c.id) parseJson_(x.photos, []).forEach(function (f) { add(f.f, 'Foto ' + x.title, 'Kebersihan'); }); });
  }
  umFin_('Tagihan').forEach(function (b) {
    const f = parseJson_(b.files, {});
    if (b.ownerId === c.id && f.kw) add(f.kw.id, 'Kuitansi ' + f.kw.no, 'Kuitansi');
    if (!pst) return;
    add(f.pdf, 'Invoice ' + b.no, 'Invoice'); add(f.docx, 'Invoice ' + b.no, 'Invoice');
    parseJson_(b.proofs, []).forEach(function (x) { add(x.id, x.name, 'Bukti Bayar'); });
  });
  if (pst) umFin_('Dana').forEach(function (d) { parseJson_(d.files, []).forEach(function (x) { add(x.id, x.name, 'Pengajuan Keuangan'); }); add(d.doc, d.no, 'Surat Persetujuan'); });
  return out;
}
/** Ganti ID lama → baru di semua data. map: {lama: baru}. Mengembalikan ID lama yang masih dipakai datanya. */
function umSwap_(c, map) {
  const used = {}, to = function (id) { const v = id && map[id]; if (v) used[id] = 1; return v; };
  readAll_('Documents').filter(function (d) { return map[d.fileId]; }).forEach(function (d) {
    d.fileId = to(d.fileId); update_('Documents', d);
    try { uPatch_(d.ownerId, 'Dokumen', d.id, { fileId: d.fileId }); } catch (e) { /* chat & informasi tidak dicatat di Spreadsheet unit */ }
  });
  readAll_('Services').filter(function (s) { return map[s.videoId]; }).forEach(function (s) { s.videoId = to(s.videoId); update_('Services', s); });
  if (moduleReady_()) ['CleanLogs', 'Damages'].forEach(function (t) {
    readAll_(t).forEach(function (x) {
      const l = parseJson_(x.photos, []);
      if (!l.some(function (f) { return map[f.f]; })) return;
      l.forEach(function (f) { if (map[f.f]) { f.f = to(f.f); if (c.storeUrl) delete f.s; else f.s = 1; } });
      x.photos = JSON.stringify(l); update_(t, x);
    });
  });
  umFin_('Tagihan').forEach(function (b) {
    const f = parseJson_(b.files, {}), l = parseJson_(b.proofs, []); let ch = false;
    ['pdf', 'docx'].forEach(function (k) { if (map[f[k]]) { f[k] = to(f[k]); ch = true; } });
    if (f.kw && map[f.kw.id]) { f.kw.id = to(f.kw.id); ch = true; }
    l.forEach(function (x) { if (map[x.id]) { x.id = to(x.id); ch = true; } });
    if (ch) { b.files = JSON.stringify(f); b.proofs = JSON.stringify(l); update_('Tagihan', b); }
  });
  if (c.type === 'pusat') umFin_('Dana').forEach(function (d) {
    const l = parseJson_(d.files, []); let ch = false;
    l.forEach(function (x) { if (map[x.id]) { x.id = to(x.id); ch = true; } });
    if (map[d.doc]) { d.doc = to(d.doc); ch = true; }
    if (ch) { d.files = JSON.stringify(l); update_('Dana', d); }
  });
  return used;
}

/* ---------- 4: menyalin dokumen ---------- */
/** Gangguan di akun baru (bukan di berkasnya): berhenti dulu, dicoba lagi nanti. */
const UM_STOP = /tidak bisa dihubungi|tidak menjawab|Kunci Penyimpan|quota|kuota|limit exceeded|storage|sisa ruang/i;
function umCopy_(c, r) {
  let f;
  try { f = DriveApp.getFileById(r.old); if (f.isTrashed()) f = null; } catch (e) { f = null; }
  if (!f) return { st: 'hilang', err: 'Tidak ditemukan di Drive lama' };
  if (c.storeUrl) return { st: 'ok', id: storeCopy_(c, r.old, f.getName(), r.sub, f.getSize(), f.getMimeType()) };
  let dir = DriveApp.getFolderById(c.driveFolderId);
  if (r.sub) { const it = dir.getFoldersByName(r.sub); dir = it.hasNext() ? it.next() : dir.createFolder(r.sub); }
  return { st: 'ok', id: f.makeCopy(f.getName(), dir).getId() };
}
function umApply_(c, batch) {
  const drop = [];
  withLock_(function () {
    const map = {}; batch.forEach(function (x) { if (x.id) map[x.old] = x.id; });
    const used = umSwap_(c, map), now = Date.now();
    readAll_('Moves').forEach(function (r) {
      const x = batch.find(function (b) { return b.row === r.id; }); if (!x) return;
      if (x.id && !used[x.old]) drop.push(x.id);   // datanya dihapus pengguna selama disalin
      Object.assign(r, { st: x.st, 'new': x.id || '', err: str_(x.err, 200), at: now }); update_('Moves', r);
    });
  });
  drop.forEach(trashFile_);
}
/** Unggahan yang dimulai sebelum beralih tetapi baru selesai sesudahnya masih masuk ke folder lama. */
function umLate_(c, j) {
  const have = {}; readAll_('Moves').forEach(function (r) { have[r.old] = 1; if (r['new']) have[r['new']] = 1; });
  const l = readAll_('Documents').filter(function (d) { return d.ownerId === c.id && d.fileId && !have[d.fileId] && !d.archived && String(d.held) !== '1' && Number(d.createdAt) >= j.at - 60000; }).filter(function (d) {
    try { let it = DriveApp.getFileById(d.fileId).getParents(); for (let i = 0; i < 2 && it.hasNext(); i++) { const x = it.next(); if (x.getId() === j.from.folder) return true; it = x.getParents(); } } catch (e) { /* tidak terbaca */ }
    return false;
  });
  if (l.length) insertMany_('Moves', l.map(function (d) { return { id: uid_('mv'), unitId: c.id, name: d.name, sub: c.type === 'pusat' ? 'Informasi' : '', old: d.fileId, 'new': '', st: 'antre', err: '', at: '' }; }));
  return l.length;
}
function umStep_(budget) {
  const cache = CacheService.getScriptCache(), t0 = Date.now();
  if (!umBusy_() || cache.get('um_run')) return umView_();
  cache.put('um_run', '1', budget + 150);
  try {
    const j = umJob_(), c = company_(j.unit);
    let batch = [], stop = '';
    const flush = function () { if (batch.length) { umApply_(c, batch); batch = []; } };
    const q = readAll_('Moves').filter(function (r) { return r.unitId === j.unit && r.st === 'antre'; });
    for (let i = 0; i < q.length && !stop && Date.now() - t0 < budget * 1000; i++) {
      let x;
      try { x = umCopy_(c, q[i]); } catch (e) { const m = String(e.message || e); if (UM_STOP.test(m)) { stop = m; break; } x = { st: 'gagal', err: m }; }
      batch.push(Object.assign(x, { row: q[i].id, old: q[i].old }));
      if (batch.length >= 10) flush();
    }
    flush();
    if ((j.warn || '') !== stop) { j.warn = stop.slice(0, 300); umSave_(j); }
    if (stop && !cache.get('um_warn')) { cache.put('um_warn', '1', 21600); umTell_(j, 'Pemindahan ' + c.name + ' tertahan', stop); }
    if (!stop && !readAll_('Moves').some(function (r) { return r.unitId === j.unit && r.st === 'antre'; }) && !umLate_(c, j)) {
      const v = umView_();
      j.phase = v.n.gagal ? 'gagal' : 'selesai'; j.doneAt = Date.now(); umSave_(j);
      log_(j.by, 'unit_move_done', c.name + ' · ' + v.n.ok + ' tersalin, ' + v.n.gagal + ' gagal, ' + v.n.hilang + ' tidak ditemukan');
      umTell_(j, v.n.gagal ? 'Sebagian dokumen ' + c.name + ' gagal disalin' : 'Penyimpanan ' + c.name + ' selesai dipindah', v.n.ok + ' dokumen tersalin' + (v.n.gagal ? ', ' + v.n.gagal + ' gagal' : '') + (v.n.hilang ? ', ' + v.n.hilang + ' tidak ditemukan' : '') + '.');
    }
    return umView_();
  } finally { cache.remove('um_run'); }
}
function umTell_(j, title, body) { notifyUsers_(usersWhere_(function (u) { return u.role === 'superadmin'; }), title, body, 'pindah/' + j.unit); }
function hMoveStep_(p, ctx) { umGuard_(ctx); return umStep_(20); }
/** Lewati sisa dokumen yang tidak bisa disalin, supaya unit bisa dipindah lagi. Dokumennya tetap tercatat di tempat lama. */
function hMoveSkip_(p, ctx) {
  umGuard_(ctx);
  withLock_(function () {
    const j = umJob_(); if (!j || j.phase === 'selesai' || (j.phase === 'berkas' && !j.warn)) return;
    readAll_('Moves').filter(function (r) { return r.unitId === j.unit && (r.st === 'antre' || r.st === 'gagal'); }).forEach(function (r) { r.st = 'hilang'; r.err = 'Dilewati'; update_('Moves', r); });
    j.phase = 'selesai'; j.warn = ''; j.doneAt = Date.now(); umSave_(j);
    log_(ctx.user.id, 'unit_move_skip', (company_(j.unit) || {}).name || '');
  });
  return umView_();
}
/** Ulangi yang gagal / tidak ditemukan. */
function hMoveRetry_(p, ctx) {
  umGuard_(ctx);
  withLock_(function () {
    const j = umJob_(); if (!j || j.phase === 'berkas') return;
    const l = readAll_('Moves').filter(function (r) { return r.unitId === j.unit && (r.st === 'gagal' || r.st === 'hilang'); });
    if (!l.length) return;
    const c = company_(j.unit), used = {}; if (c) umRefs_(c).forEach(function (x) { used[x.id] = 1; });
    const gone = l.filter(function (r) { return !used[r.old]; });   // sudah dihapus dari aplikasi
    l.filter(function (r) { return used[r.old]; }).forEach(function (r) { r.st = 'antre'; r.err = ''; update_('Moves', r); });
    if (gone.length) deleteRows_('Moves', gone);
    j.phase = 'berkas'; umSave_(j);
  });
  return umView_();
}
