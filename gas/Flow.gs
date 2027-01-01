/**
 * Flow.gs — alur notifikasi, email korporat, pengingat, penanda waktu tunggu, backup mingguan,
 * dan pemindahan pekerjaan saat karyawan keluar.
 *
 * Alur notifikasi native (aktivitas penting saja):
 *   pengirim + direkturnya (Unit Usaha)  → konfirmasi
 *   penerima + direkturnya (Unit Kerja)  → informasi
 *   (orang yang melakukan aksi tidak diberi notifikasi atas aksinya sendiri, kecuali konfirmasi checkout)
 */

function idDateTime_(ms) { return idDate_(ms) + ', ' + Utilities.formatDate(new Date(Number(ms)), tz_(), 'HH.mm') + ' WIB'; }

/* =================== pihak terkait satu pengajuan =================== */
function parties_(r) {
  const users = readAll_('Users').filter(function (u) { return u.status === 'active'; });
  const ids = function (fn) { return users.filter(fn).map(function (u) { return u.id; }); };
  return {
    sender: r.createdBy ? [r.createdBy] : [],
    // sisi pengaju: Unit Usaha (Admin UU, Direktur UU) atau Unit Kerja pengaju (Admin UK, Direktur UK) untuk Marketing Unit Kerja
    senderAdmins: ids(function (u) { return (u.role === 'admin_uu' || (u.role === 'admin_uk' && r.ownerId !== r.companyId)) && u.companyId === r.companyId; }),
    senderDir: ids(function (u) { return (u.role === 'dir_uu' || (u.role === 'dir_uk' && r.ownerId !== u.companyId)) && u.companyId === r.approverId; }),
    owner: ids(function (u) { return u.role === 'admin_uk' && u.companyId === r.ownerId; }),
    ownerDir: ids(function (u) { return u.role === 'dir_uk' && u.companyId === r.ownerId; })
  };
}
const SIDE_SENDER = ['sender', 'senderAdmins', 'senderDir'];
const SIDE_ALL = ['sender', 'senderAdmins', 'senderDir', 'owner', 'ownerDir'];

/** Satu paket notifikasi: [userIds, judul, isi, link] tanpa pelaku aksinya. */
function to_(r, actor, keys, title, body) {
  const p = parties_(r), out = [];
  keys.forEach(function (k) { (p[k] || []).forEach(function (id) { if (out.indexOf(id) < 0 && (!actor || id !== actor.id)) out.push(id); }); });
  return [out, title, body || (r.serviceName + ' · ' + r.clientName), 'req/' + r.id];
}
function sendNotices_(list) {
  (list || []).forEach(function (n) { if (n && n[0] && n[0].length) notifyUsers_(n[0], n[1], n[2], n[3]); });
}

/* =================== email korporat (antrean, dikirim tiap menit) =================== */
function companyEmail_(id) { const c = id ? findBy_('Companies', 'id', id) : null; return c && /@/.test(c.email || '') ? String(c.email).trim() : ''; }

function ensureMailer_() {
  const c = CacheService.getScriptCache();
  if (c.get('mailer_ok')) return;
  try {
    // tiap 5 menit: hemat jatah waktu trigger (akun Gmail biasa: 90 menit/hari)
    if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'mailer'; }))
      ScriptApp.newTrigger('mailer').timeBased().everyMinutes(5).create();
    c.put('mailer_ok', '1', 21600);
  } catch (e) { console.warn('trigger mailer: ' + e.message); }
}

/** Masukkan email ke antrean agar checkout/aksi tetap cepat. */
function queueMail_(to, subject, html, logoCompanyId) {
  const list = (Array.isArray(to) ? to : [to]).filter(function (x, i, a) { return x && /@/.test(x) && a.indexOf(x) === i; });
  if (!list.length) return;
  insert_('MailQueue', { id: uid_('m'), to: list.join(','), subject: str_(subject, 200), html: String(html).slice(0, 45000), logoId: logoCompanyId || '', createdAt: Date.now(), sentAt: '', error: '' });
  PropertiesService.getScriptProperties().setProperty('MAIL_PENDING', '1');
  ensureMailer_();
}

/** Dijalankan trigger tiap 5 menit. Bila antrean kosong langsung selesai (tanpa membuka Spreadsheet).
 *  Bila kuota email harian habis, sisa email menunggu dan dikirim esok hari (tidak hilang). */
function mailer() {
  if (resetTick_()) return 0;   // update-94
  try { storeSettle_(); } catch (e) { console.warn('titipan dokumen: ' + e.message); }   // update-83
  try { krRemind_(); } catch (e) { console.warn('pengingat Tim Kreatif: ' + e.message); }   // update-86
  try { soPoolRemind_(); } catch (e) { console.warn('pengingat Messenger: ' + e.message); }   // update-68
  try { billDueTick_(); } catch (e) { console.warn('jatuh tempo tagihan: ' + e.message); }
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('MAIL_PENDING')) return 0;
  let quota = 0;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) { quota = 0; }
  const pending = readAll_('MailQueue').filter(function (m) { return !m.sentAt && !m.error; });
  if (!pending.length) { props.deleteProperty('MAIL_PENDING'); return 0; }
  const appName = getSettings_().appName || 'PSCorp';
  let sent = 0;
  pending.slice(0, 20).forEach(function (m) {
    const n = String(m.to).split(',').length;
    if (quota < n) return;                       // kuota habis → coba lagi besok
    const opt = { to: m.to, subject: m.subject, htmlBody: m.html, name: appName };
    const c = m.logoId ? findBy_('Companies', 'id', m.logoId) : null;
    if (c && /^data:image\/(png|jpeg);base64,/.test(c.logoDoc || '')) {
      const parts = c.logoDoc.split(',');
      opt.inlineImages = { unitlogo: Utilities.newBlob(Utilities.base64Decode(parts[1]), parts[0].indexOf('png') > 0 ? 'image/png' : 'image/jpeg', 'logo') };
    } else opt.htmlBody = opt.htmlBody.replace(/<img[^>]+cid:unitlogo[^>]*>/, '');
    if (c && c.email) opt.replyTo = c.email;
    try { MailApp.sendEmail(opt); m.sentAt = Date.now(); quota -= n; sent++; }
    catch (e) {
      const msg = String(e.message || e);
      if (/quota|kuota|limit|too many/i.test(msg)) { quota = 0; return; }   // tunggu besok
      m.error = msg.slice(0, 300);
    }
    withLock_(function () { update_('MailQueue', m); });
  });
  return sent;
}

function mailLayout_(o) {
  const ac = '#' + hex_((o.unit || {}).color, '934541');
  const rows = (o.rows || []).map(function (r) {
    return '<tr><td style="padding:7px 0;color:#5b6472;font-size:13px;width:38%;vertical-align:top">' + esc_(r[0]) + '</td><td style="padding:7px 0;color:#1f2937;font-size:13.5px;font-weight:600">' + esc_(r[1]) + '</td></tr>';
  }).join('');
  const items = (o.items || []).length ? '<table role="presentation" width="100%" style="border-collapse:collapse;margin:14px 0 4px">' +
    '<tr><td style="background:' + ac + ';color:#fff;font-size:12px;font-weight:700;padding:8px 10px">Layanan</td><td style="background:' + ac + ';color:#fff;font-size:12px;font-weight:700;padding:8px 10px">Kode</td><td style="background:' + ac + ';color:#fff;font-size:12px;font-weight:700;padding:8px 10px">Status</td></tr>' +
    o.items.map(function (it, i) { const bg = i % 2 ? '#f6f7f9' : '#ffffff'; return '<tr><td style="padding:8px 10px;font-size:13px;background:' + bg + '">' + esc_(it[0]) + '</td><td style="padding:8px 10px;font-size:13px;background:' + bg + '">' + esc_(it[1]) + '</td><td style="padding:8px 10px;font-size:13px;background:' + bg + '">' + esc_(it[2]) + '</td></tr>'; }).join('') + '</table>' : '';
  const appName = getSettings_().appName || 'PSCorp';
  return '<!DOCTYPE html><html><body style="margin:0;background:#eef1f5;font-family:Arial,Helvetica,sans-serif">' +
    '<table role="presentation" width="100%" style="background:#eef1f5;padding:24px 0"><tr><td align="center">' +
    '<table role="presentation" width="600" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e3e7ec">' +
    '<tr><td style="padding:18px 24px;border-bottom:4px solid ' + ac + '"><table role="presentation" width="100%"><tr>' +
    '<td style="font-size:18px;font-weight:800;color:#14233a">' + esc_((o.unit || {}).name || appName) + '<div style="font-size:12px;font-weight:400;color:#5b6472;margin-top:2px">' + esc_((o.unit || {}).address || ('Notifikasi ' + appName)) + '</div></td>' +
    '<td align="right" style="width:90px"><img src="cid:unitlogo" alt="" style="max-height:48px;max-width:90px"></td></tr></table></td></tr>' +
    '<tr><td style="padding:24px">' +
    '<div style="display:inline-block;background:#' + tint_(hex_((o.unit || {}).color, '934541'), 0.88) + ';color:' + ac + ';font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;padding:5px 10px;border-radius:999px">' + esc_(o.badge || 'Informasi') + '</div>' +
    '<h1 style="font-size:20px;color:#14233a;margin:12px 0 6px">' + esc_(o.title) + '</h1>' +
    '<p style="font-size:14px;line-height:1.6;color:#374151;margin:0 0 12px">' + esc_(o.intro) + '</p>' +
    (rows ? '<table role="presentation" width="100%" style="border-collapse:collapse;border-top:1px solid #eceff3;border-bottom:1px solid #eceff3;margin:8px 0">' + rows + '</table>' : '') + items +
    (o.note ? '<p style="font-size:13px;line-height:1.6;color:#374151;background:#f6f7f9;border-left:3px solid ' + ac + ';padding:10px 12px;margin:14px 0 0">' + esc_(o.note) + '</p>' : '') +
    '<p style="font-size:12.5px;color:#5b6472;margin:18px 0 0">Detail lengkap dapat dilihat di aplikasi ' + esc_(appName) + ' (menu Tracking / Monitoring).</p>' +
    '</td></tr><tr><td style="background:#f6f7f9;padding:14px 24px;font-size:11.5px;color:#8a93a0;text-align:center">' +
    'Email ini dikirim otomatis oleh ' + esc_(appName) + ' · #KolaborasiMajuBersama<br>Mohon tidak membalas bila tidak diperlukan.</td></tr></table></td></tr></table></body></html>';
}

/** Email checkout: satu untuk Unit Usaha pengaju, satu per Unit Kerja penerima. */
function mailCheckout_(created, u) {
  try {
    if (!created.length) return;
    const r0 = created[0], uu = findBy_('Companies', 'id', r0.companyId) || {};
    const when = idDateTime_(Date.now());
    queueMail_(companyEmail_(r0.companyId), 'Pengajuan terkirim — ' + r0.clientName, mailLayout_({ unit: uu, badge: 'Pengajuan terkirim', title: 'Pengajuan untuk ' + r0.clientName + ' berhasil dikirim',
      intro: 'Pengajuan layanan berikut telah dikirim dan akan diperiksa oleh unit kerja terkait.',
      rows: [['Klien', r0.clientName], ['Diajukan oleh', u.name], ['Waktu', when]], items: created.map(function (r) { return [r.serviceName, r.code, r.status]; }) }), r0.companyId);
    const byOwner = {};
    created.forEach(function (r) { (byOwner[r.ownerId] = byOwner[r.ownerId] || []).push(r); });
    Object.keys(byOwner).forEach(function (oid) {
      const uk = findBy_('Companies', 'id', oid) || {}, list = byOwner[oid];
      queueMail_(companyEmail_(oid), 'Pengajuan masuk — ' + r0.clientName, mailLayout_({ unit: uk, badge: 'Pengajuan masuk', title: list.length + ' pengajuan baru dari ' + (uu.name || '-'),
        intro: 'Ada pengajuan layanan baru yang perlu diperiksa (pemberkasan).',
        rows: [['Klien', r0.clientName], ['Perusahaan pengaju', uu.name || '-'], ['Diajukan oleh', u.name], ['Waktu', when]], items: list.map(function (r) { return [r.serviceName, r.code, r.status]; }) }), oid);
    });
  } catch (e) { console.warn('mail checkout: ' + e.message); }
}

/** Email saat layanan Selesai. */
function mailFinished_(r, note) {
  try {
    const uu = findBy_('Companies', 'id', r.companyId) || {}, uk = findBy_('Companies', 'id', r.ownerId) || {};
    const rows = [['Klien', r.clientName], ['Layanan', r.serviceName], ['Kode', r.code], ['Unit kerja', uk.name || '-'], ['Selesai', idDateTime_(Date.now())]];
    const cy = readAll_('Cycles').filter(function (y) { return y.requestId === r.id && y.status === 'aktif'; })[0];
    if (cy) rows.push(['Siklus berikutnya', cy.name + ' · jatuh tempo ' + idDate_(dueMs_(cy.dueDate))]);
    const o = { badge: 'Layanan selesai', title: r.serviceName + ' untuk ' + r.clientName + ' telah selesai', intro: 'Layanan berikut telah dinyatakan selesai oleh unit kerja.', rows: rows, note: note || '' };
    queueMail_(companyEmail_(r.companyId), 'Layanan selesai — ' + r.serviceName + ' · ' + r.clientName, mailLayout_(Object.assign({ unit: uu }, o)), r.companyId);
    queueMail_(companyEmail_(r.ownerId), 'Layanan selesai — ' + r.serviceName + ' · ' + r.clientName, mailLayout_(Object.assign({ unit: uk }, o)), r.ownerId);
  } catch (e) { console.warn('mail selesai: ' + e.message); }
}

/* =================== pengingat monitoring H-30 (sekali per siklus) =================== */
function remindCycles_() {
  const now = Date.now(), days = Number(getSettings_().dueSoonDays) || 30;
  const list = readAll_('Cycles').filter(function (y) {
    if (y.status !== 'aktif' || y.remindedAt) return false;
    const left = dueMs_(y.dueDate) - now;
    return left > 0 && left <= days * 864e5;
  });
  list.forEach(function (y) {
    const r = findBy_('Requests', 'id', y.requestId);
    withLock_(function () { const x = findBy_('Cycles', 'id', y.id); if (x) { x.remindedAt = now; update_('Cycles', x); } });
    if (!r) return;
    const due = idDate_(dueMs_(y.dueDate));
    const left = Math.ceil((dueMs_(y.dueDate) - now) / 864e5);
    sendNotices_([to_(r, null, SIDE_SENDER, 'Pengingat siklus: ' + y.name, r.clientName + ' · ' + r.serviceName + ' jatuh tempo ' + due + ' (' + left + ' hari lagi). Ajukan dari menu Monitoring.')]);
    try {
      const uu = findBy_('Companies', 'id', r.companyId) || {}, uk = findBy_('Companies', 'id', r.ownerId) || {};
      const o = { badge: 'Pengingat monitoring', title: 'Siklus ' + y.name + ' untuk ' + r.clientName + ' jatuh tempo ' + left + ' hari lagi',
        intro: 'Mohon siklus berikutnya diajukan sebelum jatuh tempo. Bila tidak diajukan sampai 1 hari setelah jatuh tempo, status layanan otomatis menjadi Tidak Aktif.',
        rows: [['Klien', r.clientName], ['Layanan', r.serviceName], ['Siklus', y.name], ['Jatuh tempo', due], ['Berlaku hingga', y.validUntil ? idDate_(dueMs_(y.validUntil)) : '-']] };
      queueMail_(companyEmail_(r.companyId), 'Pengingat: ' + y.name + ' ' + r.clientName + ' jatuh tempo ' + due, mailLayout_(Object.assign({ unit: uu }, o)), r.companyId);
      queueMail_(companyEmail_(r.ownerId), 'Pengingat: ' + y.name + ' ' + r.clientName + ' jatuh tempo ' + due, mailLayout_(Object.assign({ unit: uk }, o)), r.ownerId);
    } catch (e) { console.warn('mail pengingat: ' + e.message); }
  });
  return list.length;
}

/* =================== penanda waktu tunggu (pengingat ringan harian) =================== */
function slaDays_() { return Number(getSettings_().slaDays) || 3; }
/** Penanda SLA dalam HARI KERJA (Senin–Jumat, tanpa hari libur): belum diperiksa / menunggu Persetujuan Direktur. */
function slaLate_(r, now) {
  const lim = slaDays_();
  if (r.status === ST.BERKAS && !isTrue_(r.checkDone)) return workDays_(r.createdAt, now, r.ownerId) > lim ? 'check' : '';
  if (needsApproval_(r)) return workDays_(Number(r.lengkapAt) || Number(r.startedAt) || Number(r.updatedAt) || Number(r.createdAt), now, r.approverId) > lim ? 'approve' : '';
  return '';
}
function slaDigest_() {
  if (!isWorkDay_(todayNum_())) return;   // pengingat tidak dikirim di akhir pekan / hari libur nasional
  const now = Date.now(), days = slaDays_();
  const reqs = readAll_('Requests');
  const byUnit = {}, byApprover = {};
  reqs.forEach(function (r) {
    const k = slaLate_(r, now);
    if (k === 'check') byUnit[r.ownerId] = (byUnit[r.ownerId] || 0) + 1;
    if (k === 'approve') byApprover[r.approverId] = (byApprover[r.approverId] || 0) + 1;
  });
  Object.keys(byUnit).forEach(function (oid) {
    notifyUsers_(usersWhere_(function (u) { return (u.role === 'admin_uk' || u.role === 'dir_uk') && u.companyId === oid; }),
      'Pengingat pemeriksaan', byUnit[oid] + ' pengajuan sudah lebih dari ' + days + ' hari di Pemberkasan dan belum diperiksa.', 'tasks');
  });
  Object.keys(byApprover).forEach(function (cid) {
    notifyUsers_(usersWhere_(function (u) { return (u.role === 'dir_uu' || u.role === 'dir_uk') && u.companyId === cid; }),
      'Pengingat Persetujuan Direktur', byApprover[cid] + ' pengajuan menunggu persetujuan Anda lebih dari ' + days + ' hari.', 'tasks');
  });
}

/* =================== backup database mingguan =================== */
function backupDb_(force) {
  if (!force && Utilities.formatDate(new Date(), tz_(), 'u') !== '7') return 0;   // Minggu
  const props = PropertiesService.getScriptProperties();
  let folder = null;
  const fid = props.getProperty('DB_BACKUP_FOLDER_ID');
  if (fid) { try { folder = DriveApp.getFolderById(fid); } catch (e) { folder = null; } }
  if (!folder) {
    let parent = null;
    try { const it = DriveApp.getFileById(ss_().getId()).getParents(); if (it.hasNext()) parent = it.next(); } catch (e) { parent = null; }
    folder = parent ? parent.createFolder('PSCorp - Backup DB') : DriveApp.createFolder('PSCorp - Backup DB');
    props.setProperty('DB_BACKUP_FOLDER_ID', folder.getId());
  }
  const stamp = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd');
  const sources = [['DB Pusat', ss_().getId()]];
  if (props.getProperty('MODULE_DB_ID')) sources.push(['DB Modul', props.getProperty('MODULE_DB_ID')]);
  readAll_('Companies').forEach(function (c) { if (c.sheetId && c.type !== 'pusat') sources.push(['Unit ' + (c.code || c.name), c.sheetId]); });
  // data keuangan (tagihan & Catatan Unit milik Unit Usaha) dicadangkan ke folder keuangan Unit Pusat, bukan ke folder umum
  if (pstReady_()) {
    let fin = null;
    try { fin = bFolder_('Backup'); } catch (e) { console.warn('backup keuangan: ' + e.message); }
    if (fin) {
      sources.push(['Keuangan', pstUnit_().sheetId, fin]);
      readAll_('Companies').forEach(function (c) { const x = props.getProperty('FIN_SS_' + c.id); if (x) sources.push(['Catatan ' + (c.code || c.name), x, fin]); });
    }
  }
  const general = folder;
  let n = 0;
  sources.forEach(function (s) {
    try {
      const folder = s[2] || general;
      const nm = 'Backup ' + s[0] + ' — ' + stamp, pst = s[2] ? storeOf_(pstUnit_().id) : null;
      let own = false;
      if (pst) { try { storeCopy_(pst, s[1], nm, 'Backup'); own = true; } catch (e) { console.warn('backup lewat penyimpan: ' + e.message); } }
      if (!own) DriveApp.getFileById(s[1]).makeCopy(nm, folder);
      n++;
      // simpan 8 salinan terakhir per sumber
      const old = [], it = folder.getFiles();
      while (it.hasNext()) { const f = it.next(); if (f.getName().indexOf('Backup ' + s[0] + ' — ') === 0) old.push(f); }
      old.sort(function (a, b) { return b.getName() < a.getName() ? -1 : 1; }).slice(8).forEach(function (f) { trashFile_(f.getId()); });
    } catch (e) { console.warn('backup ' + s[0] + ': ' + e.message); }
  });
  log_('', 'backup_db', n + ' file');
  return n;
}

/* =================== pindah tangan pekerjaan (karyawan keluar) =================== */
function hUserTransfer_(p, ctx) {
  const from = getUser_(str_(p.fromId, 40)), to = getUser_(str_(p.toId, 40));
  if (!from || !to || from.id === to.id) throw err_('Pilih akun asal dan akun tujuan yang berbeda', 'VALIDATION');
  const REQ = ['marketing', 'admin_uu', 'marketing_uk'];
  if (REQ.indexOf(from.role) < 0 || REQ.indexOf(to.role) < 0) throw err_('Pemindahan hanya untuk akun Marketing / Admin Finance Unit Usaha', 'VALIDATION');
  if (to.status !== 'active') throw err_('Akun tujuan tidak aktif', 'VALIDATION');
  const fc = company_(from.companyId) || {}, tc = company_(to.companyId) || {};
  const group = function (c) { return c.parentId || c.id; };
  if (group(fc) !== group(tc)) throw err_('Akun tujuan harus berada di perusahaan yang sama (atau satu induk)', 'VALIDATION');
  const now = Date.now();
  const res = withLock_(function () {
    let nReq = 0, nOrd = 0;
    readAll_('Requests').filter(function (r) { return r.createdBy === from.id; }).forEach(function (r) {
      r.createdBy = to.id; r.createdByName = to.name; r.updatedAt = Math.max(Number(r.updatedAt) || 0, now);
      update_('Requests', r);
      try { uPatch_(r.ownerId, 'Pengajuan', r.id, { createdBy: to.id, createdByName: to.name }); } catch (e) { /* abaikan */ }
      addHistory_(r, ctx.user, 'Penanggung jawab dialihkan', 'Dari ' + from.name + ' ke ' + to.name);
      nReq++;
    });
    readAll_('SupportOrders').filter(function (o) { return o.requesterId === from.id; }).forEach(function (o) {
      o.requesterId = to.id; o.requesterName = to.name; update_('SupportOrders', o); nOrd++;
    });
    if (p.deactivate) { const f = getUser_(from.id); f.status = 'disabled'; f.updatedAt = now; update_('Users', f); }
    log_(ctx.user.id, 'user_transfer', from.username + ' → ' + to.username + ' (' + nReq + ' pengajuan, ' + nOrd + ' pesanan)');
    return { requests: nReq, orders: nOrd };
  });
  if (p.deactivate) activeSessions_().filter(function (s) { return s.userId === from.id; }).forEach(function (s) { try { revokeSession_(s); } catch (e) { /* */ } });
  notifyUsers_([to.id], 'Pekerjaan dialihkan ke Anda', res.requests + ' pengajuan dan ' + res.orders + ' pesanan support dari ' + from.name + ' kini menjadi tanggung jawab Anda.', 'track');
  return res;
}
