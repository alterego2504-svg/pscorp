/**
 * Requests.gs — keranjang, checkout, alur status pengajuan Unit Kerja, checklist, dokumen susulan, siklus/monitoring.
 *
 * Status: Pemberkasan → Proses ⇄ Hold → Kembali Proses → Selesai → (Tidak Aktif)
 *         Pemberkasan → Dibatalkan (oleh Unit Kerja atau Unit Usaha, tercatat pihaknya)
 * Satu persetujuan: Persetujuan Direktur Unit Usaha (Direktur induk untuk anak perusahaan).
 * Proses darurat: Admin Unit Kerja boleh memproses tanpa persetujuan, tetapi Selesai menunggu Persetujuan Direktur.
 */
const ST = { BERKAS: 'Pemberkasan', PROSES: 'Proses', HOLD: 'Hold', KEMBALI: 'Kembali Proses', SELESAI: 'Selesai', NONAKTIF: 'Tidak Aktif', TOLAK: 'Ditolak', BATAL: 'Dibatalkan' };
const RUNNING = [ST.PROSES, ST.HOLD, ST.KEMBALI];

/* ---------- Hak akses ---------- */
function canSeeRequest_(u, r) {
  switch (u.role) {
    case 'superadmin': return true;
    case 'marketing': case 'marketing_uk': return r.createdBy === u.id;
    case 'admin_uu': return r.companyId === u.companyId;
    case 'dir_uu': return r.companyId === u.companyId || r.approverId === u.companyId;
    case 'dir_uk': case 'admin_uk': case 'fin_uk': return r.ownerId === u.companyId || r.companyId === u.companyId;   // penerima kerja + sisi pengaju (Marketing UK)
    default: return false;
  }
}
function isOwnerAdmin_(u, r) { return (u.role === 'admin_uk' || u.role === 'dir_uk') && r.ownerId === u.companyId; }
/** Penyetuju: Direktur Unit Usaha (pengaju Unit Usaha) atau Direktur Unit Kerja (pengaju Marketing Unit Kerja). */
function isApprover_(u, r) { return (u.role === 'dir_uu' || (u.role === 'dir_uk' && r.companyId === u.companyId)) && r.approverId === u.companyId; }
function isRequesterSide_(u, r) {
  return ((u.role === 'marketing' || u.role === 'marketing_uk') && r.createdBy === u.id) || (u.role === 'admin_uu' && r.companyId === u.companyId) ||
    ((u.role === 'admin_uk' || u.role === 'dir_uk') && r.companyId === u.companyId && r.ownerId !== u.companyId);
}

function needsApproval_(r) {
  if (isTrue_(r.dirApproved)) return false;
  if (r.status === ST.BERKAS) return isTrue_(r.checkDone) && normResult_(r.checkResult) === 'lengkap';
  return isTrue_(r.emergency) && RUNNING.indexOf(r.status) >= 0;
}

function requestOut_(r) {
  const out = {
    id: r.id, code: r.code, serviceId: r.serviceId, serviceName: r.serviceName, ownerId: r.ownerId, companyId: r.companyId, approverId: r.approverId,
    clientName: r.clientName, createdBy: r.createdBy, createdByName: r.createdByName, jenis: r.jenis,
    summary: r.summary, status: r.status, checkDone: isTrue_(r.checkDone), checkResult: normResult_(r.checkResult), dirApproved: isTrue_(r.dirApproved),
    emergency: isTrue_(r.emergency), needsApproval: needsApproval_(r), cycleOf: r.cycleOf, cycleState: r.cycleState,
    createdAt: r.createdAt, updatedAt: r.updatedAt, archiveState: r.archiveState || '', archiveLabel: r.archiveLabel || '', archivedAt: r.archivedAt || '',
    cancel: cancelInfo_(r),
    checkedAt: Number(r.checkedAt) || 0, lengkapAt: Number(r.lengkapAt) || 0, finishedAt: Number(r.finishedAt) || 0,
    docPhys: r.docPhys || '', docOut: r.docOut || ''
  };
  if (out.status === ST.TOLAK) out.status = ST.BATAL;   // istilah tunggal: "Dibatalkan"
  return out;
}

/** Siapa yang membatalkan (pihak Unit Kerja = penerima kerja, Unit Usaha = pengaju kerja). */
function cancelInfo_(r) {
  if (r.status !== ST.BATAL && r.status !== ST.TOLAK) return null;
  if (r.cancelSide) return { side: r.cancelSide, unit: r.cancelUnit || '', by: r.cancelByName || '', note: r.cancelNote || '' };
  if (r.status === ST.TOLAK) return { side: 'Unit Kerja', unit: (company_(r.ownerId) || {}).name || '', by: '', note: '' };
  return { side: '', unit: '', by: '', note: '' };
}
function cancelSideOf_(u, r) { return isOwnerAdmin_(u, r) ? 'Unit Kerja' : ((company_(r.companyId) || {}).type === 'kerja' ? 'Pengaju (Unit Kerja)' : 'Unit Usaha'); }
/** Pembatalan (final): Pemberkasan → kedua pihak; Proses / Hold / Kembali Proses → hanya Unit Kerja. */
function canCancel_(u, r) {
  if (r.status === ST.BERKAS) return isOwnerAdmin_(u, r) || isApprover_(u, r) || isRequesterSide_(u, r);
  if ([ST.PROSES, ST.HOLD, ST.KEMBALI].indexOf(r.status) >= 0) return isOwnerAdmin_(u, r);
  return false;
}

function getVisibleRequest_(u, id) {
  const r = findBy_('Requests', 'id', id);
  if (!r || !canSeeRequest_(u, r)) throw err_('Pengajuan tidak ditemukan');
  return r;
}

function addHistory_(r, user, action, note) {
  uInsert_(r.ownerId, 'Riwayat', { id: uid_('h'), requestId: r.id, at: Date.now(), by: user ? user.id : '', byName: user ? user.name : 'Sistem', action: action, status: r.status, note: str_(note, 500) });
}

/** Detail lengkap pengajuan di Spreadsheet unit. */
function detailOf_(r) {
  const d = uRead_(r.ownerId, 'Pengajuan').find(function (x) { return x.id === r.id; });
  if (!d) throw err_('Detail pengajuan tidak ditemukan di Spreadsheet unit');
  return d;
}

/** Simpan perubahan: indeks pusat + baris lengkap di Spreadsheet unit. */
function saveRequest_(r, detailPatch) {
  unitSs_(r.ownerId);   // tidak bisa dibuka → batal sebelum indeks server berubah
  update_('Requests', r);
  const common = {};
  ['status', 'checkDone', 'checkResult', 'dirApproved', 'emergency', 'cycleState', 'updatedAt'].forEach(function (k) { common[k] = r[k]; });
  uPatch_(r.ownerId, 'Pengajuan', r.id, Object.assign(common, detailPatch || {}));
}

function usersWhere_(fn) { return readAll_('Users').filter(function (u) { return u.status === 'active' && fn(u); }).map(function (u) { return u.id; }); }
function ownerAdmins_(r) { return usersWhere_(function (u) { return (u.role === 'admin_uk' || u.role === 'dir_uk') && u.companyId === r.ownerId; }); }
function approvers_(r) { return usersWhere_(function (u) { return (u.role === 'dir_uu' || u.role === 'dir_uk') && u.companyId === r.approverId; }); }
function requesterSide_(r) { return usersWhere_(function (u) { return u.id === r.createdBy || (u.role === 'admin_uu' && u.companyId === r.companyId); }); }

/* ---------- Idempotensi (antrean offline bisa mengirim ulang, bahkan berhari-hari kemudian) ---------- */
/** Hasil perintah ber-opId disimpan di cache (cepat) dan di sheet Ops (tahan lama, 30 hari). */
function opDone_(opId) {
  const k = 'op_' + String(opId).slice(0, 80);
  const c = CacheService.getScriptCache().get(k);
  if (c) return { hit: true, res: JSON.parse(c) };
  // opId dari antrean berformat "op" + waktu(base36) + acak: perintah yang baru (< 5 jam) cukup dicek di cache
  const ts = /^op[0-9a-z]{8}/.test(opId) ? parseInt(String(opId).slice(2, 10), 36) : 0;
  if (ts > 1.6e12 && Date.now() - ts < 5 * 3600 * 1000) return null;
  const row = readAll_('Ops').find(function (r) { return r.opId === String(opId).slice(0, 80); });
  if (row) return { hit: true, res: parseJson_(row.result, null) };
  return null;
}
function once_(opId, fn) {
  if (!opId) return fn();
  // update-81: perintah yang sama masih dikerjakan (sinyal putus lalu dikirim ulang) → aplikasi mencoba lagi sebentar dan menerima hasilnya
  const c = CacheService.getScriptCache(), run = 'oprun_' + String(opId).slice(0, 80);
  if (c.get(run)) throw err_('Perintah ini masih diproses server', 'BUSY');
  const prev = opDone_(opId);
  if (prev) return prev.res;
  c.put(run, '1', 360);
  try { return onceRun_(opId, fn); } finally { c.remove(run); }
}
function onceRun_(opId, fn) {
  const res = fn();
  const json = JSON.stringify(res === undefined ? null : res);
  const k = 'op_' + String(opId).slice(0, 80);
  try { CacheService.getScriptCache().put(k, json, 21600); } catch (e) { /* hasil terlalu besar untuk cache */ }
  try { insert_('Ops', { opId: String(opId).slice(0, 80), userId: '', result: json.length < 45000 ? json : 'null', createdAt: Date.now() }); } catch (e) { /* abaikan */ }
  return res;
}

/* ---------- Keranjang ---------- */
function cartOf_(uid) {
  const row = findBy_('Carts', 'userId', uid);
  return row ? parseJson_(row.data, null) : null;
}

function hCartSave_(p, ctx) {
  const data = p.cart || { client: {}, items: [], docs: [] };
  const json = JSON.stringify(data);
  if (json.length > 49000) throw err_('Keranjang terlalu besar');
  withLock_(function () {
    const row = findBy_('Carts', 'userId', ctx.user.id);
    if (row) { row.data = json; row.updatedAt = Date.now(); update_('Carts', row); } else insert_('Carts', { userId: ctx.user.id, data: json, updatedAt: Date.now() });
  });
  return true;
}

function summaryOf_(fields, answers) {
  const r = lgResolve_(fields, answers);
  let pick = fields.filter(function (f) { return f.summary && r.visible[f.id]; });
  if (!pick.length) pick = fields.filter(function (f) { return f.options && f.type !== 'checkbox' && r.visible[f.id]; }).slice(0, 2);
  return pick.map(function (f) { return displayValue_(f, r.values[f.id]); }).filter(String).join(' · ');
}

function displayValue_(f, v) {
  if (lgEmpty_(v)) return '';
  if (f.options) {
    const m = {};
    f.options.forEach(function (o) { m[o.value] = o.label; });
    return Array.isArray(v) ? v.map(function (x) { return m[x] || x; }).join(', ') : (m[v] || String(v));
  }
  if (f.type === 'location') return typeof v === 'object' ? String(v.text || '') + (v.mark ? ' (patokan: ' + v.mark + ')' : '') : String(v);
  if (typeof v === 'object') return v.name || '';
  return String(v);
}

function answersOut_(fields, v) {
  const out = [];
  fields.forEach(function (f) {
    if (f.type === 'section') { if (v.visible[f.id]) out.push({ id: f.id, type: 'section', label: f.label }); return; }
    if (!v.visible[f.id] || f.type === 'info') return;
    const val = v.values[f.id];
    if (lgEmpty_(val)) return;
    out.push({ id: f.id, label: f.label, type: f.type, value: val, display: displayValue_(f, val) });
  });
  return out;
}

function nextCode_(prefix) {
  return prefix + '-' + Utilities.formatDate(new Date(), tz_(), 'yyMMdd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
}

/**
 * Checkout: satu klien, satu atau beberapa layanan Unit Kerja → satu pengajuan per layanan.
 * payload: {opId, client:{name,address}, items:[{key, serviceId, jenis, answers}], docs:[{docId, keys:[itemKey]}], cycleId?}
 */
function hCheckout_(p, ctx) {
  const u = ctx.user;
  if (R_REQ.indexOf(u.role) < 0) throw err_('Hanya Marketing dan Admin Finance Unit Usaha yang dapat mengajukan', 'FORBIDDEN');
  return once_(p.opId, function () {
    const clientName = str_(p.client && p.client.name, 150);
    if (!clientName) throw err_('Nama perusahaan klien wajib diisi', 'VALIDATION');
    const items = (p.items || []).slice(0, 20);
    if (!items.length) throw err_('Keranjang kosong');
    let cycle = null;
    if (p.cycleId) {
      cycle = findBy_('Cycles', 'id', p.cycleId);
      // siklus Tidak Aktif (lewat jatuh tempo) boleh diajukan kembali → riwayat berlanjut
      if (!cycle || (cycle.status !== 'aktif' && cycle.status !== 'tidak_aktif')) throw err_('Siklus tidak tersedia untuk diajukan');
      const prev = getVisibleRequest_(u, cycle.requestId);
      if (!isRequesterSide_(u, prev)) throw err_('Siklus ini bukan milik Anda', 'FORBIDDEN');
      if (items.length !== 1 || items[0].serviceId !== prev.serviceId) throw err_('Siklus hanya untuk layanan yang sama');
    }
    const prepared = items.map(function (it) {
      const s = findBy_('Services', 'id', it.serviceId);
      if (!s || !isTrue_(s.active)) throw err_('Layanan tidak tersedia');
      const owner = company_(s.ownerId);
      if (!owner || owner.type !== 'kerja') throw err_('Layanan ' + s.name + ' bukan layanan Unit Kerja');
      if (u.role === 'marketing_uk' && owner.id === u.companyId) throw err_('Marketing Unit Kerja tidak dapat mengajukan layanan unitnya sendiri (' + s.name + ')', 'FORBIDDEN');
      const fields = svcFields_(s);
      const v = lgValidate_(fields, it.answers || {});
      if (!v.ok) { const e = err_('Periksa isian layanan ' + s.name, 'VALIDATION'); e.data = { key: it.key, errors: v.errors }; throw e; }
      return { it: it, s: s, fields: fields, v: v };
    });
    const maxBytes = Number(getSettings_().uploadMaxMB || 200) * 1048576;
    return withLock_(function () {
      if (cycle) {
        cycle = findBy_('Cycles', 'id', p.cycleId);   // bisa sudah diajukan orang lain selama menunggu giliran
        if (!cycle || (cycle.status !== 'aktif' && cycle.status !== 'tidak_aktif')) throw err_('Siklus ini sudah diajukan');
      }
      const now = Date.now();
      const cLoc = locClean_(p.client.loc);
      const client = upsertClient_(u.companyId, clientName, (cLoc && cLoc.text) || str_(p.client.address, 300), cLoc);
      const created = prepared.map(function (x, idx) {
        const checklist = lgRequirements_(parseJson_(x.s.requirements, []), x.fields, x.v.values)
          .map(function (q) { return { id: q.id, label: q.label, status: '', note: '' }; });
        const r = {
          id: uid_('r'), code: nextCode_('PS'), serviceId: x.s.id, serviceName: x.s.name, ownerId: x.s.ownerId, companyId: u.companyId,
          approverId: approverCompanyId_(u.companyId), clientId: client.id, clientName: client.name, clientAddress: client.address, clientLoc: cLoc ? JSON.stringify(cLoc) : (client.loc || ''),
          createdBy: u.id, createdByName: u.name, jenis: cycle ? cycle.name : str_(x.it.jenis || x.s.jenisDefault || 'Pengajuan baru', 60),
          answers: JSON.stringify(answersOut_(x.fields, x.v)), summary: summaryOf_(x.fields, x.v.values), status: ST.BERKAS,
          checklist: JSON.stringify(checklist), checkDone: false, checkResult: '', dirApproved: false, dirApprovedBy: '', dirApprovedAt: '',
          emergency: false, cycleOf: cycle ? cycle.id : '', cycleState: '', createdAt: now, updatedAt: now, _key: x.it.key || ('i' + idx)
        };
        return r;
      });
      // validasi dokumen keranjang sebelum menulis apa pun
      const keys = created.map(function (r) { return r._key; });
      const myDocs = readAll_('Documents').filter(function (d) { return d.cartUserId === u.id; });
      const plan = [], totals = {};
      (p.docs || []).forEach(function (cd) {
        const d = myDocs.find(function (x) { return x.id === cd.docId; });
        if (!d) return;
        const ks = (cd.keys && cd.keys.length ? cd.keys : keys).filter(function (k) { return keys.indexOf(k) >= 0; });
        if (!ks.length) return;
        ks.forEach(function (k) { totals[k] = (totals[k] || 0) + Number(d.size || 0); });
        plan.push({ d: d, ks: ks });
      });
      Object.keys(totals).forEach(function (k) { if (totals[k] > maxBytes) throw err_('Total dokumen satu pengajuan melebihi ' + getSettings_().uploadMaxMB + ' MB', 'VALIDATION'); });
      created.forEach(function (r) { unitSs_(r.ownerId); });   // penyimpanan unit bermasalah → batal sebelum ada yang tercatat
      insertMany_('Requests', created);
      insertMany_('Actions', created.map(function (r) { return { id: uid_('ac'), requestId: r.id, act: 'submit', userId: u.id, userName: u.name, role: u.role, companyId: u.companyId || '', at: now }; }));
      const companyName = (company_(u.companyId) || {}).name || '';
      const byOwner = {};
      created.forEach(function (r) { (byOwner[r.ownerId] = byOwner[r.ownerId] || []).push(r); });
      Object.keys(byOwner).forEach(function (oid) {
        uInsert_(oid, 'Pengajuan', byOwner[oid].map(function (r) { return Object.assign({}, r, { companyName: companyName }); }));
        uInsert_(oid, 'Riwayat', byOwner[oid].map(function (r) {
          return { id: uid_('h'), requestId: r.id, at: now, by: u.id, byName: u.name, action: 'Pengajuan dikirim', status: r.status, note: '' };
        }));
      });
      // dokumen keranjang: salin (di server Google) dari folder pusat ke folder tiap unit tujuan
      const keyToReq = {};
      created.forEach(function (r) { keyToReq[r._key] = r; });
      plan.forEach(function (x) {
        const groups = {};
        x.ks.forEach(function (k) { const r = keyToReq[k]; (groups[r.ownerId] = groups[r.ownerId] || []).push(r.id); });
        const src = DriveApp.getFileById(x.d.fileId);
        let keep = false;   // masih dipakai sebagai titipan untuk unit yang memakai Penyimpan
        Object.keys(groups).forEach(function (oid) {
          const hold = !!storeOf_(oid), copy = hold ? src : src.makeCopy(x.d.name, unitFolder_(oid));
          if (hold) keep = true;
          const doc = { id: uid_('d'), ownerId: oid, requestIds: groups[oid].join(','), cartUserId: '', name: x.d.name, mime: x.d.mime, size: x.d.size,
            fileId: hold ? x.d.fileId : copy.getId(), held: hold ? storeHold_() : '', kind: 'awal', docRequestId: '', uploadedBy: x.d.uploadedBy, uploadedByName: x.d.uploadedByName, createdAt: x.d.createdAt };
          insert_('Documents', doc);
          uInsert_(oid, 'Dokumen', doc);
        });
        if (!keep) killFile_(x.d.fileId);
      });
      deleteRows_('Documents', plan.map(function (x) { return x.d; }));
      if (cycle) {
        const wasInactive = cycle.status === 'tidak_aktif';
        cycle.status = 'terjadwal'; cycle.nextRequestId = created[0].id; update_('Cycles', cycle);
        uPatch_(cycle.ownerId, 'Siklus', cycle.id, { status: cycle.status, nextRequestId: cycle.nextRequestId });
        if (wasInactive) {
          // pengajuan asal kembali "Selesai" (siklusnya dilanjutkan); riwayat mencatat pengajuan kembali
          const prevR = findBy_('Requests', 'id', cycle.requestId);
          if (prevR) {
            if (prevR.status === ST.NONAKTIF) { prevR.status = ST.SELESAI; prevR.updatedAt = now; saveRequest_(prevR, {}); }
            addHistory_(prevR, u, 'Siklus ' + cycle.name + ' diajukan kembali setelah lewat jatuh tempo', 'Pengajuan lanjutan: ' + created[0].code);
          }
          addHistory_(created[0], u, 'Pengajuan kembali siklus ' + cycle.name + ' (sebelumnya Tidak Aktif)', 'Jatuh tempo ' + cycle.dueDate);
        }
      }
      const cart = findBy_('Carts', 'userId', u.id);
      if (cart && !p.direct) { cart.data = JSON.stringify({ client: {}, items: [], docs: [] }); cart.updatedAt = now; update_('Carts', cart); }
      created.forEach(function (r) {
        sendNotices_([
          to_(r, null, ['sender'], 'Pengajuan terkirim: ' + r.serviceName, r.clientName + ' · ' + r.code + ' — menunggu pemeriksaan unit kerja'),
          to_(r, u, ['senderAdmins', 'senderDir'], 'Pengajuan baru dari ' + u.name, r.serviceName + ' · ' + r.clientName + ' · ' + r.code),
          to_(r, u, ['owner', 'ownerDir'], 'Pengajuan masuk: ' + r.serviceName, r.clientName + ' · ' + r.code + ' dari ' + u.name)]);
      });
      mailCheckout_(created, u);
      log_(u.id, 'checkout', created.map(function (r) { return r.code; }).join(','));
      return { requests: created.map(requestOut_) };
    });
  });
}

/* ---------- Detail tracking ---------- */
function hRequestGet_(p, ctx) {
  const u = ctx.user;
  const r = getVisibleRequest_(u, p.id);
  const d = detailOf_(r);
  const docs = readAll_('Documents').filter(function (x) { return x.kind !== 'chat' && x.kind !== 'dkbukti' && String(x.requestIds).split(',').indexOf(r.id) >= 0; })
    .map(docOut_).sort(function (a, b) { return a.createdAt - b.createdAt; });
  const cycle = readAll_('Cycles').find(function (c) { return c.requestId === r.id; });
  const prevCycle = r.cycleOf ? findBy_('Cycles', 'id', r.cycleOf) : null;
  const closed = [ST.TOLAK, ST.BATAL, ST.NONAKTIF].indexOf(r.status) >= 0;
  return Object.assign(requestOut_(r), {
    clientAddress: d.clientAddress, clientLoc: locClean_(d.clientLoc) || (d.clientAddress ? { text: d.clientAddress } : null), companyName: d.companyName, dirApprovedBy: d.dirApprovedBy, dirApprovedAt: d.dirApprovedAt,
    answers: parseJson_(d.answers, []), checklist: parseJson_(d.checklist, []),
    history: uRead_(r.ownerId, 'Riwayat').filter(function (h) { return h.requestId === r.id; }).sort(function (a, b) { return (b.at - a.at) || (b._row - a._row); })
      .map(function (h) { return { at: h.at, byName: h.byName, action: h.action, status: h.status, note: h.note }; }),
    documents: docs,
    usedBytes: docs.filter(function (x) { return x.kind !== 'checklist'; }).reduce(function (a, x) { return a + Number(x.size || 0); }, 0),
    docRequests: readAll_('DocRequests').filter(function (q) { return q.requestId === r.id; })
      .map(function (q) { return { id: q.id, name: q.name, note: q.note, status: q.status, createdAt: q.createdAt }; }),
    infos: infosFor_(u, r.id),
    chatN: chatCount_('req', r.id),
    checklists: uRead_(r.ownerId, 'Checklist').filter(function (c) { return c.requestId === r.id; }).sort(function (a, b) { return b.version - a.version; })
      .map(function (c) { return { version: c.version, result: normResult_(c.result), checkerName: c.checkerName, letterNo: c.letterNo, docId: c.docId, docxId: c.docxId || '', createdAt: c.createdAt }; }),
    cycle: cycle ? cycleOut_(cycle, r) : null,
    prevCycle: prevCycle ? { name: prevCycle.name, requestId: prevCycle.requestId } : null,
    dk: r.docPhys === 'ada' ? dkView_(r, dkGet_(r.ownerId, r.id)) : (r.docPhys ? { phys: r.docPhys } : null),
    dkOrders: readAll_('SupportOrders').filter(function (o) { return o.reqId === r.id && canSeeOrder_(u, o); }).map(orderOut_),
    can: {
      check: isOwnerAdmin_(u, r) && r.status === ST.BERKAS,
      approve: isApprover_(u, r) && needsApproval_(r),
      emergency: isOwnerAdmin_(u, r) && r.status === ST.BERKAS,
      cancel: canCancel_(u, r),
      hold: isOwnerAdmin_(u, r) && (r.status === ST.PROSES || r.status === ST.KEMBALI),
      resume: isOwnerAdmin_(u, r) && r.status === ST.HOLD,
      finish: isOwnerAdmin_(u, r) && (r.status === ST.PROSES || r.status === ST.KEMBALI),
      finishBlocked: !isTrue_(r.dirApproved),
      recordCycle: isOwnerAdmin_(u, r) && r.status === ST.SELESAI && !r.cycleState,
      requestDoc: isOwnerAdmin_(u, r) && !closed,
      upload: isRequesterSide_(u, r) && !closed,
      docPhys: isOwnerAdmin_(u, r) && r.status === ST.SELESAI && !(r.docOut || ''),
      dkAsk: isRequesterSide_(u, r) && r.status === ST.SELESAI && r.docPhys === 'ada' && r.docOut !== 'lengkap',
      dkShip: isOwnerAdmin_(u, r) && r.status === ST.SELESAI && r.docPhys === 'ada' && !!r.docOut && r.docOut !== 'lengkap',
      dkItems: isOwnerAdmin_(u, r) && r.status === ST.SELESAI && r.docPhys === 'ada'
    }
  });
}

/* ---------- Aksi status ---------- */
function hRequestAct_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    let notice = null, mailReq = null, mailNote = '';
    const out = withLock_(function () {
      const r = getVisibleRequest_(u, p.id);
      const note = str_(p.note, 500);
      const now = Date.now();
      const patch = {};
      const need = function (ok, msg) { if (!ok) throw err_(msg || 'Aksi tidak diizinkan pada status ini', 'FORBIDDEN'); };
      switch (p.act) {
        case 'check.save':
          need(isOwnerAdmin_(u, r) && r.status === ST.BERKAS);
          patch.checklist = JSON.stringify(cleanChecklist_(p.items, detailOf_(r)));
          break;
        case 'check.finish': {
          need(isOwnerAdmin_(u, r) && r.status === ST.BERKAS);
          const d = detailOf_(r);
          const items = cleanChecklist_(p.items, d);
          const result = normResult_(p.result);
          if (!result) throw err_('Pilih hasil pemeriksaan', 'VALIDATION');
          const noNote = items.filter(function (i) { return i.received && (i.status === 'perbaikan' || i.status === 'belum') && !String(i.note || '').trim(); });
          if (noNote.length) throw err_('Isi detail / alasan untuk item "' + noNote[0].label + '" (' + CHECK_STATUS[noNote[0].status] + ')', 'VALIDATION');
          patch.checklist = JSON.stringify(items);
          r.checkDone = true; r.checkResult = result;
          if (!r.checkedAt) { r.checkedAt = now; r.checkedByName = u.name; }   // pemeriksaan pertama (dasar SLA & rekap)
          if (result === 'lengkap') r.lengkapAt = now;
          logAct_(r, u, 'check', now);
          const letter = createChecklistLetter_(r, d, items, result, note, u);
          addHistory_(r, u, 'Pemeriksaan selesai: ' + CHECK_RESULT[result], (note ? note + ' · ' : '') + letter.letterNo);
          if (result === 'lengkap' && !isTrue_(r.dirApproved)) notice = [to_(r, u, ['senderDir'], 'Persetujuan Direktur diperlukan', r.serviceName + ' · ' + r.clientName + ' — berkas lengkap'),
            to_(r, u, ['sender', 'senderAdmins', 'ownerDir'], 'Pemeriksaan selesai: Lengkap', r.serviceName + ' · ' + r.clientName + ' — menunggu Persetujuan Direktur')];
          else if (result === 'lengkap') notice = [to_(r, u, ['sender', 'senderAdmins', 'senderDir', 'ownerDir'], 'Pemeriksaan selesai: Lengkap', r.serviceName + ' · ' + r.clientName)];
          else notice = [to_(r, u, ['sender', 'senderAdmins', 'senderDir', 'ownerDir'], 'Berkas ' + CHECK_RESULT[result].toLowerCase(), r.serviceName + ' · ' + r.clientName + (note ? ' — ' + note : ''))];
          break;
        }
        case 'approve':
          need(isApprover_(u, r) && needsApproval_(r), 'Pengajuan ini tidak menunggu persetujuan Anda');
          r.dirApproved = true; patch.dirApprovedBy = u.name; patch.dirApprovedAt = now;
          r.approvedAt = now; r.approvedByName = u.name;
          if (r.status === ST.BERKAS) { r.status = ST.PROSES; r.startedAt = now; }
          logAct_(r, u, 'approve', now);
          addHistory_(r, u, 'Persetujuan Direktur diberikan', note);
          notice = [to_(r, u, SIDE_ALL, 'Persetujuan Direktur diberikan', r.serviceName + ' · ' + r.clientName + ' — oleh ' + u.name)];
          break;
        case 'emergency':
          need(isOwnerAdmin_(u, r) && r.status === ST.BERKAS);
          if (!note) throw err_('Alasan proses darurat wajib diisi', 'VALIDATION');
          r.status = ST.PROSES; r.emergency = true; r.startedAt = now;
          logAct_(r, u, 'emergency', now);
          addHistory_(r, u, 'Diproses darurat tanpa Persetujuan Direktur', note);
          notice = [to_(r, u, ['senderDir'], 'Proses darurat menunggu persetujuan Anda', r.serviceName + ' · ' + r.clientName + ' — ' + note),
            to_(r, u, ['sender', 'senderAdmins', 'ownerDir'], 'Diproses (darurat)', r.serviceName + ' · ' + r.clientName + ' — ' + note)];
          break;
        case 'reject':   // tindakan lama (antrean offline versi sebelumnya) → diperlakukan sebagai pembatalan
        case 'cancel': {
          need(canCancel_(u, r));
          const fromStatus = r.status;
          reqBillGuard_(r);   // update-93
          if (!note) throw err_('Alasan pembatalan wajib diisi', 'VALIDATION');
          const side = cancelSideOf_(u, r), unitName = (company_(u.companyId) || {}).name || '';
          if (r.holdAt) { r.holdMs = Number(r.holdMs || 0) + workDays_(r.holdAt, now, r.ownerId) * 864e5; r.holdAt = ''; }
          r.cancelledAt = now;
          logAct_(r, u, 'cancel', now);
          r.status = ST.BATAL; r.cancelSide = side; r.cancelUnit = unitName; r.cancelByName = u.name; r.cancelNote = note;
          addHistory_(r, u, 'Dibatalkan oleh ' + side + ' (' + unitName + ')' + (fromStatus !== ST.BERKAS ? ' saat ' + fromStatus : ''), note);
          notice = [to_(r, u, SIDE_ALL, 'Pengajuan dibatalkan oleh ' + side, r.serviceName + ' · ' + r.clientName + ' — ' + note)];
          break;
        }
        case 'hold':
          need(isOwnerAdmin_(u, r) && (r.status === ST.PROSES || r.status === ST.KEMBALI));
          if (!note) throw err_('Jelaskan masalahnya', 'VALIDATION');
          r.status = ST.HOLD; r.holdAt = now;   // hitungan lama pengerjaan berhenti
          logAct_(r, u, 'hold', now);
          addHistory_(r, u, 'Hold', note);
          notice = [to_(r, u, SIDE_ALL, 'Pengajuan di-hold', r.serviceName + ' · ' + r.clientName + ' — ' + note)];
          break;
        case 'resume':
          need(isOwnerAdmin_(u, r) && r.status === ST.HOLD);
          r.status = ST.KEMBALI;
          if (r.holdAt) { r.holdMs = Number(r.holdMs || 0) + workDays_(r.holdAt, now, r.ownerId) * 864e5; r.holdAt = ''; }
          logAct_(r, u, 'resume', now);
          addHistory_(r, u, 'Kembali diproses', note);
          notice = [to_(r, u, SIDE_ALL, 'Pengajuan kembali diproses', r.serviceName + ' · ' + r.clientName)];
          break;
        case 'finish':
          need(isOwnerAdmin_(u, r) && (r.status === ST.PROSES || r.status === ST.KEMBALI));
          need(isTrue_(r.dirApproved), 'Belum bisa Selesai: belum ada Persetujuan Direktur pihak pengaju');
          // update-59: ada / tidak ada dokumen fisik (antrean offline lama tanpa pilihan → dicatat nanti)
          // diselesaikan ulang (Koreksi Superadmin) setelah pengaju meminta kirim → catatan Dokumen Keluar tetap dipakai
          const phys = p.docPhys && !dkAsked_(r) ? dkPhysInput_(p) : null;
          r.status = ST.SELESAI; r.finishedAt = now; r.finishedByName = u.name;
          logAct_(r, u, 'finish', now);
          addHistory_(r, u, 'Selesai', note);
          recordCycle_(r, p, u);
          if (phys) dkSetPhys_(r, u, phys.phys, phys.docs);
          notice = [to_(r, u, SIDE_ALL, 'Pengajuan selesai', r.serviceName + ' · ' + r.clientName + (phys && phys.phys === 'ada' ? ' — ada dokumen fisik untuk dikirim' : ''))];
          mailNote = note || ''; mailReq = r;
          break;
        case 'docphys.set': {
          need(isOwnerAdmin_(u, r) && r.status === ST.SELESAI);
          const ph = dkPhysInput_(p);
          dkSetPhys_(r, u, ph.phys, ph.docs);
          addHistory_(r, u, ph.phys === 'ada' ? 'Dokumen fisik dicatat' : 'Tidak ada dokumen fisik', ph.docs.join(', '));
          if (ph.phys === 'ada') notice = [to_(r, u, SIDE_SENDER, 'Dokumen fisik siap dikirim', r.serviceName + ' · ' + r.clientName + ' — tekan "Minta kirim dokumen"')];
          break;
        }
        case 'cycle.record':
          need(isOwnerAdmin_(u, r) && r.status === ST.SELESAI && !r.cycleState);
          recordCycle_(r, p, u);
          break;
        case 'docreq.create': {
          need(isOwnerAdmin_(u, r) && [ST.TOLAK, ST.BATAL, ST.NONAKTIF].indexOf(r.status) < 0);
          const name = str_(p.name, 150);
          if (!name) throw err_('Nama dokumen wajib diisi', 'VALIDATION');
          const q = { id: uid_('q'), requestId: r.id, ownerId: r.ownerId, name: name, note: note, status: 'diminta', createdBy: u.id, createdAt: now, updatedAt: now };
          insert_('DocRequests', q);
          logAct_(r, u, 'docreq', now);
          uInsert_(r.ownerId, 'PermintaanDokumen', q);
          addHistory_(r, u, 'Meminta dokumen susulan: ' + name, note);
          notice = [to_(r, u, ['sender', 'senderAdmins'], 'Dokumen susulan diminta', name + ' · ' + r.clientName), to_(r, u, ['senderDir'], 'Dokumen susulan diminta (info)', name + ' · ' + r.clientName)];
          break;
        }
        case 'docreq.cancel': {   // update-92: permintaan ditarik Unit Kerja
          need(isOwnerAdmin_(u, r));
          const q = findBy_('DocRequests', 'id', p.docReqId);
          if (!q || q.requestId !== r.id) throw err_('Permintaan dokumen tidak ditemukan');
          if (q.status !== 'diminta') throw err_(q.status === 'ditarik' ? 'Permintaan ini sudah ditarik' : 'Dokumennya sudah diunggah, tidak bisa ditarik', 'VALIDATION');
          q.status = 'ditarik'; q.updatedAt = now; update_('DocRequests', q);
          uPatch_(r.ownerId, 'PermintaanDokumen', q.id, { status: q.status, updatedAt: now });
          addHistory_(r, u, 'Permintaan dokumen susulan ditarik: ' + q.name, note);
          notice = [to_(r, u, ['sender', 'senderAdmins'], 'Permintaan dokumen ditarik', q.name + ' · ' + r.clientName)];
          break;
        }
        case 'docreq.accept': {
          need(isOwnerAdmin_(u, r));
          const q = findBy_('DocRequests', 'id', p.docReqId);
          if (!q || q.requestId !== r.id) throw err_('Permintaan dokumen tidak ditemukan');
          q.status = 'diterima'; q.updatedAt = now; update_('DocRequests', q);
          uPatch_(r.ownerId, 'PermintaanDokumen', q.id, { status: q.status, updatedAt: now });
          addHistory_(r, u, 'Dokumen susulan diterima: ' + q.name, '');
          break;
        }
        default: throw err_('Aksi tidak dikenal');
      }
      r.updatedAt = now;
      saveRequest_(r, patch);
      return requestOut_(r);
    });
    if (notice) sendNotices_(notice);
    if (mailReq) mailFinished_(mailReq, mailNote);
    log_(u.id, 'req_' + p.act, p.id);
    return out;
  });
}

/** Item checklist: diterima (centang) → status Lengkap / Perlu Perbaikan / Belum Lengkap + alasan. */
function cleanChecklist_(items, d) {
  const base = parseJson_(d.checklist, []);
  const byId = {};
  (items || []).forEach(function (i) { byId[i.id] = i; });
  const extra = (items || []).filter(function (i) { return i.label && !base.some(function (b) { return b.id === i.id; }); }).slice(0, 30);
  return base.concat(extra.map(function (i) { return { id: String(i.id).replace(/[^\w]/g, '').slice(0, 40) || uid_('x'), label: str_(i.label, 200) }; }))
    .map(function (b) {
      const i = byId[b.id] || b;
      const received = i.received === undefined ? !!i.status : !!i.received;
      return { id: b.id, label: b.label, received: received, status: received ? normItemSt_(i.status) : '', note: str_(i.note, 300) };
    });
}

function recordCycle_(r, p, u) {
  if (p.noCycle || !p.cycle) { r.cycleState = 'none'; return; }
  const name = str_(p.cycle.name, 60), due = str_(p.cycle.dueDate, 10);
  if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw err_('Isi nama siklus dan tanggal jatuh tempo, atau pilih "Tidak ada siklus"', 'VALIDATION');
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(p.cycle.validUntil || '') ? p.cycle.validUntil : due;
  const y = { id: uid_('y'), requestId: r.id, ownerId: r.ownerId, name: name, dueDate: due, validUntil: valid, status: 'aktif', nextRequestId: '', createdBy: u.id, createdAt: Date.now() };
  insert_('Cycles', y);
  uInsert_(r.ownerId, 'Siklus', y);
  r.cycleState = 'recorded';
  addHistory_(r, u, 'Siklus berikutnya dicatat: ' + name, 'Jatuh tempo ' + due + ' · berlaku hingga ' + valid);
}

/* ---------- Monitoring & siklus ---------- */
function dueMs_(isoDate) { return Date.parse(isoDate + 'T23:59:59+07:00'); }

function cycleOut_(c, r) {
  return { id: c.id, requestId: c.requestId, name: c.name, dueDate: c.dueDate, validUntil: c.validUntil, status: c.status, nextRequestId: c.nextRequestId,
    serviceId: r ? r.serviceId : '', serviceName: r ? r.serviceName : '', clientName: r ? r.clientName : '', ownerId: r ? r.ownerId : '',
    createdByName: r ? r.createdByName : '', createdBy: r ? r.createdBy : '', companyId: r ? r.companyId : '' };
}

/** Siklus lewat 1 hari dari jatuh tempo tanpa pengajuan → Tidak Aktif. Pemicu harian + saat sinkron (dibatasi 10 menit). */
function expireCycles_(force) {
  const c = CacheService.getScriptCache();
  if (!force && c.get('expire_checked')) return 0;
  c.put('expire_checked', '1', 600);
  const now = Date.now();
  const find = function () { return readAll_('Cycles').filter(function (y) { return y.status === 'aktif' && now > dueMs_(y.dueDate) + 86400000 && unitUp_(y.ownerId); }); };
  let late = find();
  if (!late.length) return 0;
  withLock_(function () {
    late = find();
    late.forEach(function (y) {
      y.status = 'tidak_aktif'; update_('Cycles', y);
      try { uPatch_(y.ownerId, 'Siklus', y.id, { status: y.status }); } catch (e) { console.warn(e); }
      const r = findBy_('Requests', 'id', y.requestId);
      if (r && r.status === ST.SELESAI) {
        r.status = ST.NONAKTIF; r.updatedAt = now;
        saveRequest_(r, {});
        addHistory_(r, null, 'Tidak Aktif: siklus ' + y.name + ' tidak diajukan', 'Jatuh tempo ' + y.dueDate);
      }
    });
  });
  return late.length;
}

function monitoringFor_(u) {
  const reqs = {};
  readAll_('Requests').forEach(function (r) { reqs[r.id] = r; });
  return readAll_('Cycles').filter(function (y) { const r = reqs[y.requestId]; return r && canSeeRequest_(u, r); })
    .map(function (y) { return cycleOut_(y, reqs[y.requestId]); });
}
