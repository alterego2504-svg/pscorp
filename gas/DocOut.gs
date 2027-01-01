/**
 * DocOut.gs — Dokumen Keluar (update-59): pengiriman dokumen fisik hasil pengajuan yang sudah Selesai.
 *
 * - Saat Selesai, Admin Unit Kerja memilih "Ada dokumen fisik" (daftar dokumen wajib) / "Tidak ada dokumen fisik".
 * - Pengaju menekan "Minta kirim dokumen" (Nama PIC, Nomor kontak, Alamat wajib; Catatan opsional).
 * - Admin Unit Kerja mengirim: centang dokumen (Sebagian) atau Lengkap (semua sisa otomatis ikut), lewat:
 *     Unit Support → pesanan Messenger dari katalog, tertaut ke pengajuan (status ikut pesanan; Dibatalkan = dokumen kembali);
 *     Kirim mandiri → langsung Selesai.
 * - Tujuan (PIC, kontak, alamat, catatan) selalu dari pengaju; admin tidak mengubahnya.
 * - Status dokumen di pengajuan: Diminta kirimkan → Sebagian → Lengkap.
 * - Data lengkap di spreadsheet Unit Kerja (tab "DokumenKeluar"); pusat hanya menyimpan docPhys & docOut di Requests.
 */
const DK_TAB = 'DokumenKeluar';
const DK_COLS = ['id', 'code', 'serviceName', 'clientName', 'companyId', 'items', 'pic', 'phone', 'loc', 'note', 'askedAt', 'askedBy', 'askedByName',
  'ships', 'state', 'doneAt', 'createdAt', 'updatedAt'];
const DK_LABEL = { diminta: 'Diminta kirimkan', sebagian: 'Sebagian', lengkap: 'Lengkap' };
const DK_ACTIVE = ['Menunggu', 'Diterima', 'Terjadwal', 'Berjalan'];   // = SO.WAIT, SO.ACC, SO.SCHED, SO.RUN
const _dk = {};

/* ---------- penyimpanan (spreadsheet Unit Kerja) ---------- */
function dkSheet_(ownerId) {
  const ss = unitSs_(ownerId);
  let sh = ss.getSheetByName(DK_TAB);
  if (!sh) {
    sh = ss.insertSheet(DK_TAB);
    sh.getRange(1, 1, 1, DK_COLS.length).setValues([DK_COLS]).setFontWeight('bold').setBackground('#e8eef6');
    sh.setFrozenRows(1);
  }
  return sh;
}
function dkRead_(ownerId) {
  if (_dk[ownerId]) return _dk[ownerId];
  const sh = dkSheet_(ownerId), last = sh.getLastRow();
  let rows = [];
  if (last >= 2) rows = sh.getRange(2, 1, last - 1, DK_COLS.length).getValues().map(function (r, i) {
    const o = { _row: i + 2 };
    DK_COLS.forEach(function (c, j) { o[c] = r[j]; });
    o.items = parseJson_(o.items, []); o.ships = parseJson_(o.ships, []); o.loc = locClean_(o.loc);
    return o;
  }).filter(function (o) { return o.id; });
  return (_dk[ownerId] = rows);
}
function dkGet_(ownerId, id) { try { return dkRead_(ownerId).find(function (x) { return x.id === id; }) || null; } catch (e) { return null; } }
function dkPut_(ownerId, row) {
  const vals = DK_COLS.map(function (c) {
    const v = row[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'object') return JSON.stringify(v);
    if (typeof v === 'string' && /^[=+\-@]/.test(v) && v.length > 1 && isNaN(Number(v))) return "'" + v;
    return v;
  });
  const sh = dkSheet_(ownerId);
  if (row._row) sh.getRange(row._row, 1, 1, DK_COLS.length).setValues([vals]);
  else { const at = sh.getLastRow() + 1; sheetRoom_(sh, at); sh.getRange(at, 1, 1, DK_COLS.length).setValues([vals]); }
  delete _dk[ownerId];
}
function dkDelete_(ownerId, id) {
  const row = dkGet_(ownerId, id);
  if (row) { dkSheet_(ownerId).deleteRow(row._row); delete _dk[ownerId]; }
}

/* ---------- status ---------- */
function dkShipStatus_(s) {
  if (s.mode !== 'support') return SO.DONE;
  const o = s.orderId ? findBy_('SupportOrders', 'id', s.orderId) : null;
  return o ? o.status : SO.CANCEL;
}
/** Per dokumen: 'sent' (pengiriman Selesai), 'onway' (pesanan Messenger berjalan) atau '' (belum dikirim). */
function dkItemStates_(row) {
  const st = {};
  (row.ships || []).forEach(function (s) {
    const ss = dkShipStatus_(s);
    (s.itemIds || []).forEach(function (id) {
      if (ss === SO.DONE) st[id] = 'sent';
      else if (DK_ACTIVE.indexOf(ss) >= 0 && st[id] !== 'sent') st[id] = 'onway';
    });
  });
  return st;
}
function dkOnway_(row) { return (row.ships || []).some(function (s) { return s.mode === 'support' && DK_ACTIVE.indexOf(dkShipStatus_(s)) >= 0; }); }
function dkState_(row) {
  if (!row || !row.askedAt) return '';
  const st = dkItemStates_(row), items = row.items || [];
  const sent = items.filter(function (i) { return st[i.id] === 'sent'; }).length;
  if (items.length && sent === items.length) return 'lengkap';
  return sent ? 'sebagian' : 'diminta';
}
/** Simpan status terbaru ke unit & pusat (Requests.docOut) bila berubah. */
function dkRefresh_(r, row) {
  const state = dkState_(row), now = Date.now();
  if (row.state !== state) { row.state = state; row.doneAt = state === 'lengkap' ? now : ''; }
  row.updatedAt = now;
  dkPut_(r.ownerId, row);
  if ((r.docOut || '') !== state) { r.docOut = state; r.updatedAt = now; update_('Requests', r); }
  return state;
}
function dkDest_(row) { return { pic: row.pic || '', phone: row.phone || '', addr: row.loc ? row.loc.text : '', note: row.note || '' }; }

/** Tampilan untuk detail pengajuan. */
function dkView_(r, row) {
  const st = row ? dkItemStates_(row) : {};
  return {
    phys: r.docPhys || '', state: row ? dkState_(row) : '', onway: row ? dkOnway_(row) : false,
    items: (row ? row.items : []).map(function (i) { return { id: i.id, name: i.name, st: st[i.id] || '' }; }),
    dest: row && row.askedAt ? { pic: row.pic, phone: row.phone, loc: row.loc, note: row.note || '', askedAt: Number(row.askedAt) || 0, askedByName: row.askedByName || '' } : null,
    ships: (row ? row.ships : []).map(function (s) {
      const names = (row.items || []).filter(function (i) { return (s.itemIds || []).indexOf(i.id) >= 0; }).map(function (i) { return i.name; });
      return { id: s.id, mode: s.mode, status: dkShipStatus_(s), orderId: s.orderId || '', orderCode: s.orderCode || '', at: s.at, byName: s.byName || '', docs: names, note: s.note || '', proof: s.proof || [] };
    }).sort(function (a, b) { return b.at - a.at; }),
    doneAt: row && row.doneAt ? Number(row.doneAt) : 0
  };
}

/* ---------- daftar dokumen ---------- */
function dkNames_(list) {
  const out = [];
  (Array.isArray(list) ? list : []).forEach(function (x) {
    const n = str_(typeof x === 'object' && x ? x.name : x, 150);
    if (n && out.indexOf(n) < 0 && out.length < 40) out.push(n);
  });
  return out;
}
function dkItems_(names) { return names.map(function (n, i) { return { id: 'd' + Date.now().toString(36) + i, name: n }; }); }

/** Dipanggil saat Selesai / catat dokumen fisik (Requests.gs, di dalam kunci). */
function dkSetPhys_(r, u, phys, docs) {
  const row = dkGet_(r.ownerId, r.id);
  if (row && row.askedAt) throw err_('Pengaju sudah meminta kirim dokumen. Ubah daftar lewat menu Dokumen Keluar.', 'VALIDATION');
  r.docPhys = phys;
  if (phys !== 'ada') { if (row) dkDelete_(r.ownerId, r.id); r.docOut = ''; return; }
  const d = detailOf_(r), now = Date.now();
  const base = row || { id: r.id, createdAt: now, ships: [], askedAt: '', state: '' };
  Object.assign(base, { code: r.code, serviceName: r.serviceName, clientName: r.clientName, companyId: r.companyId, items: dkItems_(docs), updatedAt: now });
  if (!base.companyId && d) base.companyId = d.companyId;
  dkPut_(r.ownerId, base);
  r.docOut = '';
}
function dkAsked_(r) { const row = r.docPhys === 'ada' ? dkGet_(r.ownerId, r.id) : null; return !!(row && row.askedAt); }
function dkPhysInput_(p) {
  const phys = p.docPhys === 'ada' || p.docPhys === 'tidak' ? p.docPhys : '';
  if (!phys) throw err_('Pilih: ada atau tidak ada dokumen fisik', 'VALIDATION');
  const docs = phys === 'ada' ? dkNames_(p.docs) : [];
  if (phys === 'ada' && !docs.length) throw err_('Isi daftar dokumen fisik yang akan dikirim', 'VALIDATION');
  return { phys: phys, docs: docs };
}

/* ---------- pengaju: minta kirim dokumen ---------- */
function hDkAsk_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    let notice = null;
    const out = withLock_(function () {
      const r = getVisibleRequest_(u, p.id);
      if (!isRequesterSide_(u, r)) throw err_('Hanya pihak pengaju yang dapat meminta kirim dokumen', 'FORBIDDEN');
      if (r.status !== ST.SELESAI || r.docPhys !== 'ada') throw err_('Pengajuan ini tidak memiliki dokumen fisik untuk dikirim', 'FORBIDDEN');
      const row = dkGet_(r.ownerId, r.id);
      if (!row) throw err_('Daftar dokumen belum dicatat Unit Kerja');
      if (dkState_(row) === 'lengkap') throw err_('Semua dokumen sudah terkirim', 'FORBIDDEN');
      if (row.askedAt && dkOnway_(row)) throw err_('Dokumen sedang dikirim lewat Unit Support. Tujuan tidak bisa diubah sampai pengiriman Selesai atau Dibatalkan.', 'FORBIDDEN');
      const pic = str_(p.pic, 100), phone = str_(p.phone, 40), loc = locClean_(p.loc), errors = {};
      if (!pic) errors.pic = 'Wajib diisi';
      if (!phone) errors.phone = 'Wajib diisi';
      if (!loc || !loc.text) errors.loc = 'Wajib diisi';
      if (Object.keys(errors).length) { const e = err_('Lengkapi Nama PIC, Nomor kontak, dan Alamat', 'VALIDATION'); e.data = { errors: errors }; throw e; }
      const first = !row.askedAt, now = Date.now();
      Object.assign(row, { pic: pic, phone: phone, loc: loc, note: str_(p.note, 300) });
      if (first) { row.askedAt = now; row.askedBy = u.id; row.askedByName = u.name; }
      dkRefresh_(r, row);
      addHistory_(r, u, first ? 'Minta kirim dokumen' : 'Tujuan kirim dokumen diubah', pic + ' · ' + phone + ' · ' + loc.text);
      notice = to_(r, u, ['owner', 'ownerDir'], first ? 'Permintaan kirim dokumen' : 'Tujuan kirim dokumen diubah', r.serviceName + ' · ' + r.clientName + ' — ' + pic);
      return dkView_(r, row);
    });
    sendNotices_([notice]);
    log_(u.id, 'dk_ask', p.id);
    return out;
  });
}

/* ---------- Unit Kerja: kirim ---------- */
/** Dokumen yang dipilih & masih bisa dikirim (bukan terkirim / dalam pengiriman). */
function dkPick_(u, reqId, itemIds, all) {
  const r = getVisibleRequest_(u, reqId);
  if (!isOwnerAdmin_(u, r)) throw err_('Hanya Admin & Direktur Unit Kerja pemilik layanan', 'FORBIDDEN');
  const row = dkGet_(r.ownerId, r.id);
  if (!row || !row.askedAt || r.docPhys !== 'ada') throw err_('Belum ada permintaan kirim dokumen dari pengaju', 'FORBIDDEN');
  const st = dkItemStates_(row), free = row.items.filter(function (i) { return !st[i.id]; });
  if (!free.length) throw err_('Tidak ada dokumen tersisa untuk dikirim', 'VALIDATION');
  const ids = all ? free.map(function (i) { return i.id; }) : free.filter(function (i) { return (itemIds || []).indexOf(i.id) >= 0; }).map(function (i) { return i.id; });
  if (!ids.length) throw err_('Pilih dokumen yang dikirim', 'VALIDATION');
  return { r: r, row: row, ids: ids, names: row.items.filter(function (i) { return ids.indexOf(i.id) >= 0; }).map(function (i) { return i.name; }), rest: free.length - ids.length };
}
function dkAddShip_(k, u, mode, order, note) {
  const now = Date.now();
  k.row.ships = (k.row.ships || []).concat([{ id: uid_('k'), mode: mode, itemIds: k.ids, orderId: order ? order.id : '', orderCode: order ? order.code : '', at: now, byName: u.name, by: u.id,
    dest: dkDest_(k.row), note: str_(note, 500), notified: mode === 'mandiri' }]);
  const state = dkRefresh_(k.r, k.row);
  const how = mode === 'mandiri' ? 'Kirim mandiri' : 'Lewat Unit Support (' + (order ? order.code : '') + ')';
  addHistory_(k.r, u, 'Dokumen dikirim: ' + how, k.names.join(', ') + (state === 'lengkap' ? ' · Lengkap' : state === 'sebagian' ? ' · Sebagian' : '') + (note ? ' — ' + str_(note, 500) : ''));
  return to_(k.r, u, SIDE_SENDER, mode === 'mandiri' ? 'Dokumen terkirim' : 'Dokumen dikirim lewat Messenger',
    k.names.join(', ') + ' · ' + k.r.clientName + (mode === 'mandiri' ? (state === 'lengkap' ? ' — Lengkap' : ' — Sebagian') : ' — ' + (order ? order.code : '')));
}
function hDkShip_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    let notice = null;
    const out = withLock_(function () {
      const k = dkPick_(u, p.id, p.itemIds, !!p.all);
      notice = dkAddShip_(k, u, 'mandiri', null, p.note);
      return dkView_(k.r, k.row);
    });
    sendNotices_([notice]);
    log_(u.id, 'dk_ship', p.id);
    return out;
  });
}

/** Pesanan Messenger dari Dokumen Keluar: titik & barang ditetapkan server (Support.gs memanggil ini). */
function dkOrderPrep_(u, dk, svc) {
  if (soTypeOf_(svc.id) !== 'messenger') throw err_('Pilih layanan Messenger untuk mengirim dokumen', 'VALIDATION');
  const k = dkPick_(u, dk.reqId, dk.itemIds, !!dk.all);
  const uk = company_(k.r.ownerId) || {}, ul = locClean_(uk.location);
  const pick = ul && (ul.text || locHasPt_(ul)) ? Object.assign({}, ul, { text: ul.text || uk.name, src: 'unit', unitId: uk.id }) : { text: uk.address || uk.name };
  k.stops = [{ kind: 'jemput', loc: pick }, { kind: 'antar', loc: k.row.loc, name: k.row.pic, phone: k.row.phone, note: k.row.note || '' }];
  k.item = ('Dokumen ' + k.r.code + ': ' + k.names.join(', ')).slice(0, 200);
  return k;
}

/** Dipanggil Db.update_ setiap pesanan bertaut berubah (status Messenger → status dokumen). */
function dkOrderChanged_(o) {
  const r = findBy_('Requests', 'id', o.reqId);
  if (!r) return;
  const row = dkGet_(r.ownerId, r.id);
  if (!row) return;
  const s = (row.ships || []).find(function (x) { return x.orderId === o.id; });
  if (!s) return;
  let note = null;
  if (o.status === SO.DONE && !s.notified) {
    s.notified = true;
    const names = row.items.filter(function (i) { return (s.itemIds || []).indexOf(i.id) >= 0; }).map(function (i) { return i.name; });
    note = names;
  }
  const before = row.state || '', state = dkRefresh_(r, row);
  if (note) {
    addHistory_(r, null, 'Dokumen terkirim lewat Unit Support (' + o.code + ')', note.join(', ') + (state === 'lengkap' ? ' · Lengkap' : ' · Sebagian'));
    sendNotices_([to_(r, null, SIDE_SENDER.concat(['owner', 'ownerDir']), 'Dokumen terkirim', note.join(', ') + ' · ' + r.clientName + (state === 'lengkap' ? ' — Lengkap' : ' — Sebagian'))]);
  } else if ((o.status === SO.CANCEL || o.status === SO.FAIL) && !s.cancelNotified) {
    const how = o.status === SO.FAIL ? 'gagal' : 'dibatalkan';
    s.cancelNotified = true; dkPut_(r.ownerId, row);
    addHistory_(r, null, 'Pengiriman lewat Unit Support ' + how + ' (' + o.code + ')', 'Dokumen kembali ke daftar belum dikirim');
    sendNotices_([to_(r, null, SIDE_SENDER, 'Pengiriman dokumen ' + how, o.code + ' · ' + r.clientName + ' — dokumen menunggu dikirim ulang')]);
  }
}
function dkOrderGone_(o) { try { o.status = SO.CANCEL; dkOrderChanged_(o); } catch (e) { console.warn('dk: ' + e.message); } }

/** Pihak pengaju boleh melihat pesanan Messenger pengiriman dokumennya (hanya lihat). */
function dkOrderSeen_(u, o) {
  if (!o.reqId) return false;
  const r = findBy_('Requests', 'id', o.reqId);
  if (!r) return false;
  if (isRequesterSide_(u, r)) return true;
  if (u.role === 'dir_uu') { const c = company_(r.companyId); return r.companyId === u.companyId || !!(c && c.parentId === u.companyId); }
  return u.role === 'dir_uk' && r.companyId === u.companyId;
}

/** Info pengajuan pada detail pesanan Messenger (link hanya bila pengguna boleh membuka pengajuannya). */
function dkReqInfo_(u, reqId) {
  const r = findBy_('Requests', 'id', reqId);
  if (!r) return null;
  return { id: canSeeRequest_(u, r) ? r.id : '', code: r.code, client: r.clientName, svc: r.serviceName };
}

/* ---------- ubah daftar dokumen ---------- */
function hDkItems_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    return withLock_(function () {
      const r = getVisibleRequest_(u, p.id);
      if (!isOwnerAdmin_(u, r) || r.docPhys !== 'ada') throw err_('Aksi tidak diizinkan', 'FORBIDDEN');
      const row = dkGet_(r.ownerId, r.id);
      if (!row) throw err_('Daftar dokumen tidak ditemukan');
      const st = dkItemStates_(row), list = Array.isArray(p.items) ? p.items : [];
      const keep = [], seen = {};
      list.forEach(function (x, i) {
        const name = str_(x && x.name, 150), old = x && x.id ? row.items.find(function (it) { return it.id === x.id; }) : null;
        if (!name || seen[name] || keep.length >= 40) return;
        seen[name] = 1;
        keep.push(old ? { id: old.id, name: st[old.id] ? old.name : name } : { id: 'd' + Date.now().toString(36) + 'n' + i, name: name });
      });
      const lost = row.items.filter(function (it) { return st[it.id] && !keep.some(function (k) { return k.id === it.id; }); });
      if (lost.length) throw err_('"' + lost[0].name + '" sudah dikirim / sedang dikirim, tidak bisa dihapus', 'VALIDATION');
      if (!keep.length) throw err_('Daftar dokumen minimal 1', 'VALIDATION');
      row.items = keep;
      dkRefresh_(r, row);
      addHistory_(r, u, 'Daftar dokumen fisik diubah', keep.map(function (k) { return k.name; }).join(', '));
      return dkView_(r, row);
    });
  });
}

/* ---------- bukti terima kirim mandiri (foto tanda terima / resi), maks. 3 per pengiriman ---------- */
const DK_PROOF_MAX = 3;
function hDkProof_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    return withLock_(function () {
      const r = getVisibleRequest_(u, p.id);
      if (!isOwnerAdmin_(u, r)) throw err_('Hanya Admin & Direktur Unit Kerja pemilik layanan', 'FORBIDDEN');
      const row = dkGet_(r.ownerId, r.id), s = row ? (row.ships || []).find(function (x) { return x.id === p.shipId; }) : null;
      if (!s || s.mode !== 'mandiri') throw err_('Pengiriman tidak ditemukan');
      s.proof = s.proof || [];
      if (p.delId) {
        const d = s.proof.find(function (x) { return x.id === p.delId; });
        if (!d) throw err_('Foto tidak ditemukan');
        s.proof = s.proof.filter(function (x) { return x.id !== p.delId; });
        const doc = findBy_('Documents', 'id', d.id);
        if (doc) { trashFile_(doc.fileId); deleteRows_('Documents', [doc]); }
        try { uDeleteWhere_(r.ownerId, 'Dokumen', function (x) { return x.id === d.id; }); } catch (e) { /* abaikan */ }
        dkPut_(r.ownerId, row);
        addHistory_(r, u, 'Bukti terima dihapus', 'Kirim mandiri · ' + dayLabelIso_(fmtDate_(s.at, 'yyyy-MM-dd')));
        return dkView_(r, row);
      }
      if (!p.photo) throw err_('Pilih foto bukti terima', 'VALIDATION');
      if (s.proof.length >= DK_PROOF_MAX) throw err_('Maksimal ' + DK_PROOF_MAX + ' foto per pengiriman', 'VALIDATION');
      const bytes = Utilities.base64Decode(String(p.photo));
      if (bytes.length > 2 * 1048576) throw err_('Foto maksimal 2 MB');
      const name = 'bukti_terima_' + r.code + '_' + (s.proof.length + 1) + '_' + Date.now() + '.jpg';
      const f = storePut_(r.ownerId, Utilities.newBlob(bytes, 'image/jpeg', name), name);
      const d = { id: uid_('d'), ownerId: r.ownerId, requestIds: r.id, cartUserId: '', name: name, mime: 'image/jpeg', size: bytes.length, fileId: f.id, held: f.held, kind: 'dkbukti', docRequestId: '',
        uploadedBy: u.id, uploadedByName: u.name, createdAt: Date.now() };
      insert_('Documents', d);
      uInsert_(r.ownerId, 'Dokumen', d);
      s.proof.push({ id: d.id, name: name, at: d.createdAt, size: bytes.length, byName: u.name });
      dkPut_(r.ownerId, row);
      addHistory_(r, u, 'Bukti terima diunggah', 'Kirim mandiri · ' + dayLabelIso_(fmtDate_(s.at, 'yyyy-MM-dd')));
      return dkView_(r, row);
    });
  });
}

/* ---------- menu Dokumen Keluar ---------- */
function dkRange_(p) {
  const d = function (s, end) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? Date.parse(s + (end ? 'T23:59:59.999+07:00' : 'T00:00:00+07:00')) : null; };
  return { from: d(p.from, false), to: d(p.to, true) };
}
function dkRows_(u, p) {
  if (u.role !== 'admin_uk' && u.role !== 'dir_uk') throw err_('Menu Dokumen Keluar hanya untuk Unit Kerja', 'FORBIDDEN');
  const rg = dkRange_(p || {});
  const inRange = function (t) { t = Number(t) || 0; return (rg.from === null || t >= rg.from) && (rg.to === null || t <= rg.to); };
  const reqs = {};
  readAll_('Requests').forEach(function (r) { if (r.ownerId === u.companyId) reqs[r.id] = r; });
  // update-61: yang belum Lengkap selalu tampil (antrean kerja); periode menyaring yang Lengkap & rekap
  return dkRead_(u.companyId).filter(function (x) { return x.askedAt && reqs[x.id] && (inRange(x.askedAt) || (!p.recapOnly && dkState_(x) !== 'lengkap')); }).map(function (x) {
    const r = reqs[x.id], v = dkView_(r, x);
    return {
      id: r.id, code: r.code, svc: r.serviceName, client: r.clientName, unit: (company_(r.companyId) || {}).name || '', state: v.state,
      askedAt: Number(x.askedAt) || 0, doneAt: v.doneAt, total: v.items.length,
      sent: v.items.filter(function (i) { return i.st === 'sent'; }).length, onway: v.items.filter(function (i) { return i.st === 'onway'; }).length,
      dest: v.dest, ships: v.ships, items: v.items
    };
  }).sort(function (a, b) { return b.askedAt - a.askedAt; });
}
function dkRecap_(rows) {
  const grp = function (keyFn, nameFn) {
    const m = {};
    rows.forEach(function (x) {
      const k = keyFn(x), g = m[k] || (m[k] = { key: k, name: nameFn(x), n: 0, diminta: 0, sebagian: 0, lengkap: 0 });
      g.n++; g[x.state] = (g[x.state] || 0) + 1;
    });
    return Object.keys(m).map(function (k) { return m[k]; });
  };
  const month = grp(function (x) { return fmtDate_(x.askedAt, 'yyyy-MM-dd').slice(0, 7); }, function (x) {
    const k = fmtDate_(x.askedAt, 'yyyy-MM-dd'); return BULAN_[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4);
  }).sort(function (a, b) { return a.key < b.key ? -1 : 1; });
  const byN = function (a, b) { return b.n - a.n || (a.name < b.name ? -1 : 1); };
  const who = grp(function (x) { return x.unit || '-'; }, function (x) { return x.unit || '-'; }).sort(byN);
  const svc = grp(function (x) { return x.svc || '-'; }, function (x) { return x.svc || '-'; }).sort(byN);
  const how = [['support', 'Lewat Unit Support'], ['mandiri', 'Kirim mandiri']].map(function (h) {
    const o = { key: h[0], name: h[1], n: 0, docs: 0, done: 0, run: 0, cancel: 0 };
    rows.forEach(function (x) {
      x.ships.forEach(function (s) {
        if (s.mode !== h[0]) return;
        if (s.status === SO.CANCEL || s.status === SO.FAIL) { o.cancel++; return; }
        o.n++; o.docs += s.docs.length;
        if (s.status === SO.DONE) o.done++; else o.run++;
      });
    });
    return o;
  });
  const tot = { n: rows.length, diminta: 0, sebagian: 0, lengkap: 0 };
  rows.forEach(function (x) { tot[x.state] = (tot[x.state] || 0) + 1; });
  return { month: month, who: who, svc: svc, how: how, total: tot };
}
function hDkList_(p, ctx) {
  const rows = dkRows_(ctx.user, p), rg = dkRange_(p || {});
  const inRange = function (t) { t = Number(t) || 0; return (rg.from === null || t >= rg.from) && (rg.to === null || t <= rg.to); };
  return { rows: rows, recap: dkRecap_(rows.filter(function (x) { return inRange(x.askedAt); })) };
}
function hDkExport_(p, ctx) {
  const rows = dkRows_(ctx.user, Object.assign({}, p, { recapOnly: true })), rc = dkRecap_(rows);
  const day = function (ms) { return ms ? dayLabelIso_(fmtDate_(ms, 'yyyy-MM-dd')) : ''; };
  const main = [['Kode', 'Klien', 'Layanan', 'Unit pengaju', 'Diminta', 'Nama PIC', 'Nomor kontak', 'Alamat', 'Catatan', 'Status', 'Jumlah dokumen', 'Terkirim', 'Dalam pengiriman', 'Lengkap pada']]
    .concat(rows.map(function (x) {
      return [x.code, x.client, x.svc, x.unit, day(x.askedAt), x.dest ? x.dest.pic : '', x.dest ? x.dest.phone : '', x.dest && x.dest.loc ? x.dest.loc.text : '', x.dest ? x.dest.note : '',
        DK_LABEL[x.state] || '', x.total, x.sent, x.onway, day(x.doneAt)];
    }));
  const ships = [['Kode', 'Klien', 'Tanggal kirim', 'Cara kirim', 'Kode pesanan', 'Status', 'Dokumen', 'Catatan', 'Bukti terima', 'Dicatat oleh']];
  rows.forEach(function (x) {
    x.ships.slice().reverse().forEach(function (s) {
      ships.push([x.code, x.client, day(s.at), s.mode === 'support' ? 'Lewat Unit Support' : 'Kirim mandiri', s.orderCode || '', s.status, s.docs.join(', '), s.note || '', s.mode === 'mandiri' ? ((s.proof || []).length ? s.proof.length + ' foto' : 'Belum ada') : 'Foto Messenger', s.byName]);
    });
  });
  const grp = function (title, list) {
    return [[title, 'Jumlah', 'Diminta kirimkan', 'Sebagian', 'Lengkap']].concat(list.map(function (o) { return [o.name, o.n, o.diminta || 0, o.sebagian || 0, o.lengkap || 0]; }));
  };
  const label = (p.from || 'semua') + '_' + (p.to || '');
  return xlsx_('Dokumen-Keluar-' + label + '.xlsx', [
    { name: 'Dokumen Keluar', rows: main }, { name: 'Pengiriman', rows: ships },
    { name: 'Rekap per bulan', rows: grp('Bulan diminta', rc.month) }, { name: 'Per unit pengaju', rows: grp('Unit pengaju', rc.who) },
    { name: 'Per layanan', rows: grp('Layanan', rc.svc) },
    { name: 'Cara kirim', rows: [['Cara kirim', 'Pengiriman', 'Dokumen', 'Selesai', 'Dalam pengiriman', 'Batal / gagal']].concat(rc.how.map(function (h) { return [h.name, h.n, h.docs, h.done, h.run, h.cancel]; })) }
  ]);
}
