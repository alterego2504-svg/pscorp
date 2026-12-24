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
  deleteRows_('Actions', readAll_('Actions').filter(function (a) { return a.requestId === id; }));
  deleteRows_('Notifications', readAll_('Notifications').filter(function (n) { return String(n.link) === 'req/' + id; }));
  deleteRows_('Requests', [r]);
  return out;
}

function hRequestPurge_(p, ctx) {
  const u = ctx.user;
  if (u.role !== 'superadmin' || ctx.session.actorId) throw err_('Hanya Superadmin yang bisa menghapus permanen', 'FORBIDDEN');
  const r = findBy_('Requests', 'id', str_(p.id, 40));
  if (!r) throw err_('Pengajuan tidak ditemukan', 'NOT_FOUND');
  if (r.status === 'Selesai') throw err_('Pengajuan berstatus Selesai tidak bisa dihapus permanen, karena sudah menjadi catatan pekerjaan yang tuntas.', 'VALIDATION');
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

/* =====================================================================
 * Koreksi Superadmin — membetulkan salah input (human error), BUKAN mencatat.
 * Tidak ada riwayat baru & tidak ada alasan; hanya notifikasi penanda ke
 * pemilik pengajuan + Admin Unit Kerja (Superadmin tidak diberi notifikasi).
 *   answers  : ubah isian (layanan sama). Checklist: item tercentang tetap, item baru masuk.
 *   restore  : Dibatalkan → status sebelum dibatalkan; entri "Dibatalkan…" dihapus.
 *   unfinish : Selesai → status sebelum Selesai; entri "Selesai" & siklusnya dihapus.
 * ===================================================================== */
function fixEditable_() { return [ST.BERKAS, ST.PROSES, ST.HOLD, ST.KEMBALI]; }

function fixHistory_(r) {
  try { return uRead_(r.ownerId, 'Riwayat').filter(function (h) { return h.requestId === r.id; }).sort(function (a, b) { return (b.at - a.at) || (b._row - a._row); }); }
  catch (e) { return []; }
}
function fixDelHistory_(r, ids) {
  if (!ids.length) return;
  uDeleteWhere_(r.ownerId, 'Riwayat', function (h) { return h.requestId === r.id && ids.indexOf(h.id) >= 0; });
}
/** Status sebelum dibatalkan (dibaca dari entri riwayat pembatalan). */
function fixCancelFrom_(r) {
  const h = fixHistory_(r).find(function (x) { return /^(Dibatalkan|Ditolak)/.test(String(x.action)); });
  const m = h && /saat (.+)$/.exec(String(h.action));
  const st = m ? m[1].trim() : ST.BERKAS;
  return { entry: h || null, status: fixEditable_().indexOf(st) >= 0 ? st : ST.BERKAS };
}
/** Status sebelum Selesai: entri riwayat terakhir sebelum "Selesai" yang berstatus Proses / Kembali Proses. */
function fixFinishFrom_(r) {
  const list = fixHistory_(r);
  const i = list.findIndex(function (x) { return x.action === 'Selesai'; });
  const before = i >= 0 ? list.slice(i + 1) : list;
  const prev = before.find(function (x) { return x.status === ST.PROSES || x.status === ST.KEMBALI; });
  return { entries: list.filter(function (x) { return x.action === 'Selesai' || /^Siklus berikutnya dicatat/.test(String(x.action)); }), status: prev ? prev.status : ST.PROSES };
}
/** Checklist setelah isian berubah: item tercentang tetap, item persyaratan baru masuk sebagai belum diterima. */
function fixChecklist_(oldList, reqs) {
  const got = function (i) { return i.received === undefined ? !!i.status : !!i.received; };
  const want = {};
  reqs.forEach(function (q) { want[q.id] = q; });
  const kept = oldList.filter(function (i) { return got(i) || want[i.id]; });
  const has = {};
  kept.forEach(function (i) { has[i.id] = 1; });
  return kept.concat(reqs.filter(function (q) { return !has[q.id]; }).map(function (q) { return { id: q.id, label: q.label, status: '', note: '' }; }));
}

function fixInfo_(r) {
  const out = { status: r.status, can: {} };
  out.can.answers = fixEditable_().indexOf(r.status) >= 0;
  if (r.status === ST.BATAL || r.status === ST.TOLAK) { out.can.restore = true; out.restoreTo = fixCancelFrom_(r).status; }
  if (r.status === ST.SELESAI) {
    const ys = readAll_('Cycles').filter(function (y) { return y.requestId === r.id; });
    const next = ys.find(function (y) { return y.nextRequestId; });
    out.can.unfinish = !r.archiveState && !next;
    out.unfinishTo = fixFinishFrom_(r).status;
    if (r.archiveState) out.unfinishWhy = 'Sudah masuk proses arsip harddisk.';
    else if (next) { const n = findBy_('Requests', 'id', next.nextRequestId); out.unfinishWhy = 'Siklusnya sudah diajukan lanjut' + (n ? ' (' + n.code + ')' : '') + '.'; }
  }
  return out;
}

function hRequestFix_(p, ctx) {
  const u = ctx.user;
  if (u.role !== 'superadmin' || ctx.session.actorId) throw err_('Hanya Superadmin yang bisa mengoreksi', 'FORBIDDEN');
  const r0 = findBy_('Requests', 'id', str_(p.id, 40));
  if (!r0) throw err_('Pengajuan tidak ditemukan', 'NOT_FOUND');
  if (p.act === 'info') return fixInfo_(r0);
  return once_(p.opId, function () {
    let notice = null;
    const out = withLock_(function () {
      const r = findBy_('Requests', 'id', r0.id);
      const patch = {};
      switch (p.act) {
        case 'answers': {
          if (fixEditable_().indexOf(r.status) < 0) throw err_('Isian hanya bisa dikoreksi saat Pemberkasan, Proses, Hold, atau Kembali Proses', 'FORBIDDEN');
          const s = findBy_('Services', 'id', r.serviceId);
          if (!s) throw err_('Layanan pengajuan ini sudah tidak ada');
          const fields = svcFields_(s), d = detailOf_(r);
          const ans = Object.assign({}, p.answers || {});
          // isian file tidak diubah lewat koreksi → pakai nilai lama
          parseJson_(d.answers, []).forEach(function (a) { if (a.type === 'file') ans[a.id] = a.value; });
          const v = lgValidate_(fields, ans);
          if (!v.ok) { const e = err_('Periksa isian layanan ' + s.name, 'VALIDATION'); e.data = { errors: v.errors }; throw e; }
          const reqs = lgRequirements_(parseJson_(s.requirements, []), fields, v.values);
          patch.answers = JSON.stringify(answersOut_(fields, v));
          patch.summary = r.summary = summaryOf_(fields, v.values);
          patch.checklist = JSON.stringify(fixChecklist_(parseJson_(d.checklist, []), reqs));
          // Pemberkasan yang menunggu Persetujuan Direktur: Direktur mengonfirmasi ulang (tanpa kirim ulang dari Unit Kerja)
          notice = [to_(r, u, needsApproval_(r) && r.status === ST.BERKAS ? ['sender', 'owner', 'senderDir'] : ['sender', 'owner'], 'Pengajuan dikoreksi Superadmin', r.code + ' · ' + r.serviceName + ' · ' + r.clientName + ' — isian layanan diperbarui')];
          break;
        }
        case 'restore': {
          if (r.status !== ST.BATAL && r.status !== ST.TOLAK) throw err_('Pengajuan ini tidak berstatus Dibatalkan', 'FORBIDDEN');
          const f = fixCancelFrom_(r);
          r.status = f.status; r.cancelSide = ''; r.cancelUnit = ''; r.cancelByName = ''; r.cancelNote = ''; r.cancelledAt = '';
          if (r.status === ST.HOLD) r.holdAt = Date.now();
          unlogAct_(r, 'cancel');
          if (f.entry) fixDelHistory_(r, [f.entry.id]);
          notice = [to_(r, u, ['sender', 'owner'], 'Pengajuan dikoreksi Superadmin', r.code + ' · ' + r.serviceName + ' · ' + r.clientName + ' — kembali ke status ' + r.status)];
          break;
        }
        case 'unfinish': {
          if (r.status !== ST.SELESAI) throw err_('Pengajuan ini tidak berstatus Selesai', 'FORBIDDEN');
          const info = fixInfo_(r);
          if (!info.can.unfinish) throw err_('Status Selesai tidak bisa dikoreksi: ' + info.unfinishWhy, 'FORBIDDEN');
          const f = fixFinishFrom_(r);
          const ys = readAll_('Cycles').filter(function (y) { return y.requestId === r.id; });
          deleteRows_('Cycles', ys);
          uDeleteWhere_(r.ownerId, 'Siklus', function (y) { return y.requestId === r.id; });
          fixDelHistory_(r, f.entries.map(function (x) { return x.id; }));
          r.status = f.status; r.cycleState = ''; r.finishedAt = ''; r.finishedByName = '';
          unlogAct_(r, 'finish');
          notice = [to_(r, u, ['sender', 'owner'], 'Pengajuan dikoreksi Superadmin', r.code + ' · ' + r.serviceName + ' · ' + r.clientName + ' — kembali ke status ' + r.status)];
          break;
        }
        default: throw err_('Koreksi tidak dikenal');
      }
      r.updatedAt = Date.now();
      saveRequest_(r, patch);
      return requestOut_(r);
    });
    if (notice) sendNotices_(notice);
    log_(u.id, 'req_fix_' + p.act, r0.code);
    return out;
  });
}
