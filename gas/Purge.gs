/**
 * Purge.gs — Hapus permanen pengajuan (khusus Superadmin), untuk data uji coba / salah input.
 * Pengaman: hanya Superadmin, wajib alasan, wajib mengetik kode pengajuan, status "Selesai" tidak bisa dihapus.
 * Ikut terhapus: riwayat, dokumen (file Drive → Sampah, bisa dipulihkan 30 hari), checklist & surat,
 * permintaan dokumen, siklus, notifikasi terkait, informasi yang menempel ke pengajuan ini.
 */

/** Hapus baris di Spreadsheet unit yang memenuhi syarat (dari bawah ke atas). Mengembalikan jumlah. */
function uDeleteWhere_(companyId, name, pred, dry) {
  let rows;
  try { rows = uRead_(companyId, name).filter(pred); } catch (e) { return 0; }
  if (dry || !rows.length) return rows.length;
  const sh = uSheet_(companyId, name);
  rows.map(function (r) { return r._row; }).sort(function (a, b) { return b - a; }).forEach(function (n) { sh.deleteRow(n); });
  delete _unit[companyId + ':' + name];
  return rows.length;
}
function trashFile_(id) { if (!id) return; try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* sudah tidak ada */ } }

function purgeRequest_(r, dry) {
  const id = r.id, own = r.ownerId;
  const hasId = function (list) { return String(list || '').split(',').indexOf(id) >= 0; };
  const out = {};
  // dokumen pusat: file milik pengajuan ini saja → Sampah; dokumen bersama → lepas tautannya
  const docs = readAll_('Documents').filter(function (d) { return hasId(d.requestIds); });
  out.documents = docs.length;
  const infos = readAll_('Infos').filter(function (i) { return i.target === 'request' && String(i.targetIds) === id && !i.deleted; });
  out.infos = infos.length;
  out.history = (function () { try { return uRead_(own, 'Riwayat').filter(function (h) { return h.requestId === id; }).length; } catch (e) { return 0; } })();
  out.checklist = (function () { try { return uRead_(own, 'Checklist').filter(function (c) { return c.requestId === id; }).length; } catch (e) { return 0; } })();
  out.cycles = readAll_('Cycles').filter(function (y) { return y.requestId === id; }).length;
  out.notifications = readAll_('Notifications').filter(function (n) { return String(n.link) === 'req/' + id; }).length;
  out.docRequests = readAll_('DocRequests').filter(function (x) { return x.requestId === id; }).length;
  if (dry) return out;

  docs.forEach(function (d) {
    const ids = String(d.requestIds).split(',').filter(function (x) { return x && x !== id; });
    if (ids.length) { d.requestIds = ids.join(','); update_('Documents', d); }
    else { trashFile_(d.fileId); }
  });
  deleteRows_('Documents', docs.filter(function (d) { return !String(d.requestIds).split(',').filter(function (x) { return x && x !== id; }).length; }));
  infos.forEach(function (i) {
    i.deleted = Date.now(); update_('Infos', i);
    readAll_('Documents').filter(function (d) { return d.requestIds === 'info:' + i.id; }).forEach(function (d) { trashFile_(d.fileId); });
  });
  // checklist: berkas surat (PDF/Word) ikut ke Sampah
  try { uRead_(own, 'Checklist').filter(function (c) { return c.requestId === id; }).forEach(function (c) { trashFile_(c.docxId); }); } catch (e) { /* tab tidak ada */ }
  ['Pengajuan', 'Riwayat', 'Checklist', 'PermintaanDokumen', 'Siklus'].forEach(function (t) {
    uDeleteWhere_(own, t, function (x) { return (t === 'Pengajuan' ? x.id : x.requestId) === id; });
  });
  uDeleteWhere_(own, 'Dokumen', function (x) { return hasId(x.requestIds) && String(x.requestIds).split(',').filter(String).length === 1; });
  try {
    uRead_(own, 'Dokumen').filter(function (x) { return hasId(x.requestIds); }).forEach(function (x) {
      uPatch_(own, 'Dokumen', x.id, { requestIds: String(x.requestIds).split(',').filter(function (k) { return k && k !== id; }).join(',') });
    });
  } catch (e) { /* tab tidak ada */ }
  deleteRows_('Cycles', readAll_('Cycles').filter(function (y) { return y.requestId === id; }));
  // siklus lain yang sudah diajukan lanjut lewat pengajuan ini → kembali aktif
  readAll_('Cycles').filter(function (y) { return y.nextRequestId === id; }).forEach(function (y) {
    y.nextRequestId = ''; if (y.status === 'terjadwal') y.status = 'aktif'; update_('Cycles', y);
    try { uPatch_(y.ownerId, 'Siklus', y.id, { status: y.status, nextRequestId: '' }); } catch (e) { /* abaikan */ }
  });
  deleteRows_('DocRequests', readAll_('DocRequests').filter(function (x) { return x.requestId === id; }));
  deleteRows_('Notifications', readAll_('Notifications').filter(function (n) { return String(n.link) === 'req/' + id; }));
  deleteRows_('Requests', [r]);
  return out;
}

function hRequestPurge_(p, ctx) {
  const u = ctx.user;
  if (u.role !== 'superadmin' || ctx.session.actorId) throw err_('Hanya Superadmin yang bisa menghapus permanen', 'FORBIDDEN');
  const r = findBy_('Requests', 'id', str_(p.id, 40));
  if (!r) throw err_('Pengajuan tidak ditemukan', 'NOT_FOUND');
  if (r.status === 'Selesai') throw err_('Pengajuan berstatus Selesai tidak bisa dihapus permanen. Ubah menjadi Tidak Aktif bila perlu.', 'VALIDATION');
  if (p.dry) {
    return Object.assign({ code: r.code, clientName: r.clientName, serviceName: r.serviceName, status: r.status, createdByName: r.createdByName, createdAt: r.createdAt }, purgeRequest_(r, true));
  }
  const reason = str_(p.reason, 300);
  if (!reason) throw err_('Alasan wajib diisi', 'VALIDATION');
  if (String(p.code || '').trim() !== String(r.code)) throw err_('Kode pengajuan tidak cocok', 'VALIDATION');
  return withLock_(function () {
    const res = purgeRequest_(r, false);
    log_(u.id, 'request_purge', r.code + ' · ' + r.clientName + ' · ' + r.serviceName + ' · alasan: ' + reason + ' · ' + JSON.stringify(res));
    return Object.assign({ ok: true, code: r.code }, res);
  });
}
