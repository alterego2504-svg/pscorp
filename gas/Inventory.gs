/**
 * Inventory.gs — Inventaris per unit.
 * Aset tetap (+ jadwal perawatan, label QR, stok opname) dan barang habis pakai (masuk/keluar, stok opname).
 * Pengelola: Admin unit + Direktur unit (cadangan). Direktur UU juga mengelola anak perusahaannya.
 * Pemindai QR: semua akun boleh membuka tampilan baca-saja (nama, kode, unit, kondisi, riwayat perawatan).
 */
const INV_ROLES = ['admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'admin_us', 'superadmin'];
const ASSET_COND = ['Baik', 'Rusak ringan', 'Rusak berat', 'Tidak terpakai'];

/** Teks bebas: cegah Sheets mengubah "00123" / "1-2" menjadi angka/tanggal. */
function del_(x) { return !!x.deleted && String(x.deleted) !== 'false'; }
function clean_(v) { return String(v === null || v === undefined ? '' : v).replace(/^'/, ''); }
function txt_(v, n) { const s = str_(v, n); return s && /^[0-9+\-.,/ ]+$/.test(s) ? "'" + s : s; }

function invUnits_(u) {
  if (u.role === 'superadmin') return readAll_('Companies').filter(function (c) { return c.status !== 'disabled'; }).map(function (c) { return c.id; });
  if (INV_ROLES.indexOf(u.role) < 0) return [];
  return [u.companyId];   // update-50: tiap unit hanya inventarisnya sendiri (unit lain: baca saja lewat pindai QR)
}
/** Unit yang inventarisnya boleh DILIHAT: Unit Pusat melihat semua unit (termasuk anak perusahaan), tanpa mengubah. */
function invView_(u) {
  if (R_PST.indexOf(u.role) < 0) return invUnits_(u);
  const order = ['usaha', 'kerja', 'support'], all = readAll_('Companies').filter(function (c) { return c.status !== 'disabled' && order.indexOf(c.type) >= 0; });
  const out = [];
  order.forEach(function (t) {
    all.filter(function (c) { return c.type === t && !c.parentId; }).forEach(function (c) {
      out.push(c.id); all.filter(function (x) { return x.parentId === c.id; }).forEach(function (x) { out.push(x.id); });
    });
  });
  all.forEach(function (c) { if (out.indexOf(c.id) < 0) out.push(c.id); });   // anak dari induk yang nonaktif
  return out;
}
function invCan_(u, companyId) { return invUnits_(u).indexOf(companyId) >= 0; }
function invManagers_(companyId) {
  return usersWhere_(function (u) {
    if (['admin_uu', 'admin_uk', 'admin_us', 'dir_uk'].indexOf(u.role) >= 0) return u.companyId === companyId;
    if (u.role === 'dir_uu') return u.companyId === companyId;
    return false;
  });
}
function invUnit_(p, u) {
  const cid = str_(p.companyId, 40) || u.companyId;
  if (!invCan_(u, cid)) throw err_('Anda tidak mengelola inventaris unit ini', 'FORBIDDEN');
  return cid;
}

function assetOut_(a, photos) {
  return { id: a.id, companyId: a.companyId, code: clean_(a.code), name: clean_(a.name), category: clean_(a.category), brand: clean_(a.brand),
    serial: clean_(a.serial), condition: a.condition || 'Baik', note: clean_(a.note), hasPhoto: !!(photos && photos[a.id]), updatedAt: a.updatedAt };
}
function maintOut_(m) {
  return { id: m.id, assetId: m.assetId, kind: clean_(m.kind), planDay: Number(m.planDay), doneDay: Number(m.doneDay) || 0, note: String(m.note || ''),
    status: m.status, createdByName: m.createdByName, doneByName: m.doneByName || '' };
}

/** Semua data inventaris satu unit (pengelola). */
function hInvList_(p, ctx) {
  const u = ctx.user;
  const units = invView_(u);
  if (!units.length) throw err_('Akses ditolak', 'FORBIDDEN');
  const want = str_(p.companyId, 40);   // pilihan unit lama yang tidak berlaku lagi → kembali ke unit sendiri
  const cid = want && units.indexOf(want) >= 0 ? want : (units.indexOf(u.companyId) >= 0 ? u.companyId : units[0]);
  const photos = {}; readAll_('AssetPhotos').forEach(function (x) { if (x.data) photos[x.assetId] = 1; });
  const assets = readAll_('Assets').filter(function (a) { return a.companyId === cid && !del_(a); });
  const aid = {}; assets.forEach(function (a) { aid[a.id] = 1; });
  const since = addDays_(todayNum_(), -400);
  return {
    companyId: cid, canEdit: invCan_(u, cid), today: todayNum_(), conditions: ASSET_COND,
    units: units.map(function (id) { const c = company_(id) || {}; return { id: id, name: (c.name || id) + (c.parentId && company_(c.parentId) ? ' (anak ' + company_(c.parentId).name + ')' : '') }; }),
    assets: assets.map(function (a) { return assetOut_(a, photos); }),
    maint: readAll_('AssetMaint').filter(function (m) { return aid[m.assetId] && m.status !== 'deleted'; }).map(maintOut_),
    items: readAll_('Items').filter(function (i) { return i.companyId === cid && !del_(i); })
      .map(function (i) { return { id: i.id, name: clean_(i.name), unit: clean_(i.unit), stock: Number(i.stock) || 0 }; }),
    moves: readAll_('StockMoves').filter(function (m) { return m.companyId === cid && Number(m.day) >= since; })
      .map(function (m) { return { id: m.id, itemId: m.itemId, type: m.type, qty: Number(m.qty), before: Number(m.before), after: Number(m.after), day: Number(m.day), byName: m.byName, at: m.at }; }),
    opnames: readAll_('AssetOpname').filter(function (o) { return o.companyId === cid; }).slice(-30)
      .map(function (o) { return { id: o.id, day: Number(o.day), byName: o.byName, total: Number(o.total), found: Number(o.found), missing: Number(o.missing) }; })
  };
}

function nextAssetCode_(cid) {
  const c = company_(cid) || {};
  const pre = String(c.code || c.name || 'AST').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 6) + '-AST-';
  let max = 0;
  readAll_('Assets').forEach(function (a) { const s = clean_(a.code); if (s.indexOf(pre) === 0) max = Math.max(max, Number(s.slice(pre.length)) || 0); });
  return pre + ('000' + (max + 1)).slice(-4);
}

function hAssetSave_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    return withLock_(function () {
      const now = Date.now();
      let a = p.id ? findBy_('Assets', 'id', str_(p.id, 40)) : null;
      if (p.id && (!a || del_(a))) throw err_('Aset tidak ditemukan', 'NOT_FOUND');
      const cid = a ? a.companyId : invUnit_(p, u);
      if (!invCan_(u, cid)) throw err_('Akses ditolak', 'FORBIDDEN');
      const name = str_(p.name, 120);
      if (!name) throw err_('Nama aset wajib diisi', 'VALIDATION');
      const cond = ASSET_COND.indexOf(p.condition) >= 0 ? p.condition : 'Baik';
      const f = { name: txt_(name, 120), category: txt_(p.category, 60), brand: txt_(p.brand, 80), serial: txt_(p.serial, 80), condition: cond, note: str_(p.note, 500), updatedAt: now };
      if (a) { Object.assign(a, f); update_('Assets', a); }
      else { a = Object.assign({ id: uid_('as'), companyId: cid, code: nextAssetCode_(cid), createdBy: u.id, createdAt: now, deleted: '' }, f); insert_('Assets', a); }
      if (p.photo !== undefined) {
        const data = String(p.photo || '');
        if (data && (data.indexOf('data:image/') !== 0 || data.length > 48000)) throw err_('Foto terlalu besar', 'VALIDATION');
        const ex = findBy_('AssetPhotos', 'assetId', a.id);
        if (ex) { ex.data = data; ex.updatedAt = now; update_('AssetPhotos', ex); } else if (data) insert_('AssetPhotos', { assetId: a.id, data: data, updatedAt: now });
      }
      log_(u.id, 'asset_save', a.id + ' ' + a.code);
      return assetOut_(a, findBy_('AssetPhotos', 'assetId', a.id) && findBy_('AssetPhotos', 'assetId', a.id).data ? (function () { const o = {}; o[a.id] = 1; return o; })() : {});
    });
  });
}

function hAssetDelete_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    const a = findBy_('Assets', 'id', str_(p.id, 40));
    if (!a || !invCan_(u, a.companyId)) throw err_('Aset tidak ditemukan', 'NOT_FOUND');
    a.deleted = Date.now(); update_('Assets', a);
    log_(u.id, 'asset_delete', a.id + ' ' + a.code);
    return true;
  });
}

/** Dibuka dari QR / daftar: siapa pun boleh melihat (baca-saja); pengelola mendapat canEdit. */
function hAssetGet_(p, ctx) {
  const u = ctx.user;
  const key = str_(p.id, 60);
  const a = readAll_('Assets').find(function (x) { return (x.id === key || clean_(x.code) === key) && !del_(x); });
  if (!a) throw err_('Aset tidak ditemukan atau sudah dihapus', 'NOT_FOUND');
  // Unit lain hanya lewat label QR (berisi id acak), bukan kode aset yang diketik
  const canView = invView_(u).indexOf(a.companyId) >= 0;
  if (a.id !== key && !canView) throw err_('Aset unit lain hanya bisa dilihat dengan memindai label QR-nya', 'FORBIDDEN');
  const ph = findBy_('AssetPhotos', 'assetId', a.id);
  const out = assetOut_(a, ph && ph.data ? (function () { const o = {}; o[a.id] = 1; return o; })() : {});
  const canEdit = invCan_(u, a.companyId);
  if (!canEdit && !canView) { out.note = ''; out.serial = ''; }
  out.photo = ph && ph.data ? ph.data : '';
  out.unitName = (company_(a.companyId) || {}).name || '';
  out.canEdit = canEdit;
  out.maint = readAll_('AssetMaint').filter(function (m) { return m.assetId === a.id && m.status !== 'deleted'; }).map(maintOut_)
    .sort(function (x, y) { return (y.doneDay || y.planDay) - (x.doneDay || x.planDay); });
  return out;
}

function hMaintSave_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    const now = Date.now();
    if (p.id) {
      const m = findBy_('AssetMaint', 'id', str_(p.id, 40));
      if (!m || m.status === 'deleted') throw err_('Jadwal tidak ditemukan', 'NOT_FOUND');
      const a = findBy_('Assets', 'id', m.assetId);
      if (!a || !invCan_(u, a.companyId)) throw err_('Akses ditolak', 'FORBIDDEN');
      if (p.remove) { m.status = 'deleted'; update_('AssetMaint', m); return true; }
      if (p.done) {
        const dd = Number(p.doneDay) || todayNum_();
        if (!validDay_(dd)) throw err_('Tanggal tidak valid', 'VALIDATION');
        m.status = 'done'; m.doneDay = dd; m.note = str_(p.note, 500); m.doneBy = u.id; m.doneByName = u.name;
      } else {
        if (p.kind !== undefined) m.kind = txt_(p.kind, 100);
        if (p.planDay !== undefined) { if (!validDay_(p.planDay)) throw err_('Tanggal tidak valid', 'VALIDATION'); m.planDay = Number(p.planDay); m.notified = ''; }
      }
      update_('AssetMaint', m);
      return maintOut_(m);
    }
    const a = findBy_('Assets', 'id', str_(p.assetId, 40));
    if (!a || del_(a) || !invCan_(u, a.companyId)) throw err_('Aset tidak ditemukan', 'NOT_FOUND');
    const kind = str_(p.kind, 100);
    if (!kind) throw err_('Jenis perawatan wajib diisi', 'VALIDATION');
    if (!validDay_(p.planDay)) throw err_('Tanggal rencana wajib diisi', 'VALIDATION');
    const m = { id: uid_('mt'), assetId: a.id, companyId: a.companyId, kind: txt_(kind, 100), planDay: Number(p.planDay), doneDay: '', note: '', status: 'plan',
      createdBy: u.id, createdByName: u.name, createdAt: now, doneBy: '', doneByName: '', notified: '' };
    insert_('AssetMaint', m);
    log_(u.id, 'maint_plan', a.code + ' ' + kind + ' ' + p.planDay);
    return maintOut_(m);
  });
}

/** Stok opname aset: tandai ditemukan/tidak + perbarui kondisi. */
function hAssetOpname_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    return withLock_(function () {
      const cid = invUnit_(p, u);
      const checks = Array.isArray(p.checks) ? p.checks : [];
      const assets = readAll_('Assets').filter(function (a) { return a.companyId === cid && !del_(a); });
      let found = 0;
      const detail = [];
      assets.forEach(function (a) {
        const c = checks.find(function (x) { return x.assetId === a.id; }) || {};
        const ok = !!c.found;
        if (ok) found++;
        if (c.condition && ASSET_COND.indexOf(c.condition) >= 0 && c.condition !== a.condition) { a.condition = c.condition; a.updatedAt = Date.now(); update_('Assets', a); }
        detail.push({ assetId: a.id, code: String(a.code), found: ok, condition: a.condition });
      });
      const o = { id: uid_('op'), companyId: cid, day: todayNum_(), byName: u.name, at: Date.now(), total: assets.length, found: found, missing: assets.length - found, detail: detail };
      insert_('AssetOpname', o);
      log_(u.id, 'asset_opname', cid + ' ' + found + '/' + assets.length);
      return { id: o.id, day: o.day, byName: o.byName, total: o.total, found: o.found, missing: o.missing, detail: detail };
    });
  });
}

function hItemSave_(p, ctx) {
  const u = ctx.user;
  return withLock_(function () {
    if (p.id) {
      const i = findBy_('Items', 'id', str_(p.id, 40));
      if (!i || del_(i) || !invCan_(u, i.companyId)) throw err_('Barang tidak ditemukan', 'NOT_FOUND');
      if (p.remove) { i.deleted = Date.now(); update_('Items', i); return true; }
      if (str_(p.name, 120)) i.name = txt_(p.name, 120);
      if (str_(p.unit, 30)) i.unit = txt_(p.unit, 30);
      i.updatedAt = Date.now(); update_('Items', i);
      return { id: i.id, name: clean_(i.name), unit: clean_(i.unit), stock: Number(i.stock) || 0 };
    }
    const cid = invUnit_(p, u);
    const name = str_(p.name, 120), unit = str_(p.unit, 30);
    if (!name || !unit) throw err_('Nama dan satuan wajib diisi', 'VALIDATION');
    if (readAll_('Items').some(function (x) { return x.companyId === cid && !del_(x) && clean_(x.name).toLowerCase() === name.toLowerCase(); })) throw err_('Barang "' + name + '" sudah ada', 'VALIDATION');
    const i = { id: uid_('it'), companyId: cid, name: txt_(name, 120), unit: txt_(unit, 30), stock: 0, createdAt: Date.now(), updatedAt: Date.now(), deleted: '' };
    insert_('Items', i);
    return { id: i.id, name: name, unit: unit, stock: 0 };
  });
}

/** Masuk / keluar / opname (hitung fisik) — stok berjalan otomatis + riwayat. */
function hStockMove_(p, ctx) {
  const u = ctx.user;
  return once_(p.opId, function () {
    return withLock_(function () {
      const type = String(p.type || '');
      if (['in', 'out', 'opname'].indexOf(type) < 0) throw err_('Jenis tidak valid', 'VALIDATION');
      const list = type === 'opname' ? (Array.isArray(p.counts) ? p.counts : []) : [{ itemId: p.itemId, qty: p.qty }];
      const day = validDay_(p.day) ? Number(p.day) : todayNum_();
      const out = [];
      list.forEach(function (row) {
        const i = findBy_('Items', 'id', String(row.itemId || ''));
        if (!i || del_(i) || !invCan_(u, i.companyId)) throw err_('Barang tidak ditemukan', 'NOT_FOUND');
        const qty = Number(row.qty);
        if (!(qty >= 0) || Math.round(qty * 1000) !== qty * 1000) throw err_('Jumlah tidak valid', 'VALIDATION');
        const before = Number(i.stock) || 0;
        let after = before;
        if (type === 'in') { if (!qty) throw err_('Jumlah harus lebih dari 0', 'VALIDATION'); after = before + qty; }
        if (type === 'out') { if (!qty) throw err_('Jumlah harus lebih dari 0', 'VALIDATION'); if (qty > before) throw err_('Stok ' + i.name + ' tidak cukup (sisa ' + before + ' ' + i.unit + ')', 'VALIDATION'); after = before - qty; }
        if (type === 'opname') after = qty;
        if (type === 'opname' && after === before) { out.push({ itemId: i.id, stock: after, diff: 0 }); return; }
        i.stock = after; i.updatedAt = Date.now(); update_('Items', i);
        const m = { id: uid_('sm'), itemId: i.id, companyId: i.companyId, type: type, qty: type === 'opname' ? after - before : qty, before: before, after: after, day: day, byName: u.name, at: Date.now(), note: '' };
        insert_('StockMoves', m);
        out.push({ itemId: i.id, stock: after, diff: after - before, move: { id: m.id, itemId: m.itemId, type: m.type, qty: m.qty, before: before, after: after, day: day, byName: m.byName, at: m.at } });
      });
      log_(u.id, 'stock_' + type, out.length + ' barang');
      return out;
    });
  });
}

/** Rekap Excel inventaris satu unit. */
function hInvExport_(p, ctx) {
  const u = ctx.user;
  const d = hInvList_(p, ctx);
  const unit = (company_(d.companyId) || {}).name || '';
  const lastMaint = {}, nextMaint = {};
  d.maint.forEach(function (m) {
    if (m.status === 'done' && (!lastMaint[m.assetId] || m.doneDay > lastMaint[m.assetId].doneDay)) lastMaint[m.assetId] = m;
    if (m.status === 'plan' && (!nextMaint[m.assetId] || m.planDay < nextMaint[m.assetId].planDay)) nextMaint[m.assetId] = m;
  });
  const aset = [['Kode', 'Nama', 'Kategori', 'Merek/Tipe', 'No. seri', 'Kondisi', 'Perawatan terakhir', 'Jadwal berikutnya', 'Catatan']];
  d.assets.forEach(function (a) {
    const l = lastMaint[a.id], n = nextMaint[a.id];
    aset.push([a.code, a.name, a.category, a.brand, a.serial, a.condition, l ? dayLabel_(l.doneDay) + ' · ' + l.kind : '', n ? dayLabel_(n.planDay) + ' · ' + n.kind : '', a.note]);
  });
  const rawat = [['Aset', 'Jenis perawatan', 'Rencana', 'Status', 'Selesai', 'Catatan', 'Oleh']];
  const an = {}; d.assets.forEach(function (a) { an[a.id] = a.code + ' · ' + a.name; });
  d.maint.sort(function (a, b) { return a.planDay - b.planDay; }).forEach(function (m) {
    rawat.push([an[m.assetId] || '', m.kind, dayLabel_(m.planDay), m.status === 'done' ? 'Selesai' : 'Terjadwal', m.doneDay ? dayLabel_(m.doneDay) : '', m.note, m.doneByName || m.createdByName]);
  });
  // habis pakai: stok + pemakaian per bulan (12 bulan terakhir)
  const months = [];
  let ym = Math.floor(d.today / 100);
  for (let k = 0; k < 12; k++) { months.unshift(ym); ym = ym % 100 === 1 ? ym - 89 : ym - 1; }
  const bhp = [['Barang', 'Satuan', 'Stok aktual'].concat(months.map(function (m) { return 'Pakai ' + BULAN_[m % 100 - 1] + ' ' + Math.floor(m / 100); }))];
  d.items.forEach(function (i) {
    bhp.push([i.name, i.unit, i.stock].concat(months.map(function (m) {
      return d.moves.filter(function (x) { return x.itemId === i.id && x.type === 'out' && Math.floor(x.day / 100) === m; }).reduce(function (s, x) { return s + x.qty; }, 0);
    })));
  });
  const iname = {}; d.items.forEach(function (i) { iname[i.id] = i.name + ' (' + i.unit + ')'; });
  const TY = { in: 'Masuk', out: 'Keluar', opname: 'Stok opname' };
  const mut = [['Tanggal', 'Barang', 'Jenis', 'Jumlah', 'Stok sebelum', 'Stok sesudah', 'Oleh']];
  d.moves.sort(function (a, b) { return a.at - b.at; }).forEach(function (m) { mut.push([dayLabel_(m.day), iname[m.itemId] || '', TY[m.type], m.qty, m.before, m.after, m.byName]); });
  return xlsx_('Inventaris-' + unit.replace(/[^A-Za-z0-9]+/g, '-') + '-' + d.today + '.xlsx',
    [{ name: 'Aset', rows: aset }, { name: 'Perawatan', rows: rawat }, { name: 'Habis pakai', rows: bhp }, { name: 'Mutasi stok', rows: mut }]);
}

/** Harian: jadwal perawatan yang jatuh pada hari ini (atau terlewat) → lonceng pengelola, sekali. */
function remindMaint_() {
  if (!moduleReady_()) return 0;
  const today = todayNum_();
  const find = function () { return readAll_('AssetMaint').filter(function (m) { return m.status === 'plan' && Number(m.planDay) <= today && !m.notified; }); };
  let due = find();
  if (!due.length) return 0;
  withLock_(function () {
    due = find();
    const assets = {}; readAll_('Assets').forEach(function (a) { assets[a.id] = a; });
    due.forEach(function (m) {
      const a = assets[m.assetId];
      if (a && !del_(a)) notifyUsers_(invManagers_(a.companyId), 'Jadwal perawatan: ' + a.name, m.kind + ' · ' + dayLabel_(m.planDay) + ' · ' + a.code, 'asset/' + a.id);
      m.notified = Date.now(); update_('AssetMaint', m);
    });
  });
  return due.length;
}

/** Untuk MyTask pengelola: perawatan yang sudah jatuh tempo tapi belum ditandai selesai. */
function maintTasks_(u) {
  const units = invUnits_(u);
  if (!units.length || u.role === 'superadmin' || !moduleReady_()) return [];
  const today = todayNum_();
  const assets = {}; readAll_('Assets').forEach(function (a) { assets[a.id] = a; });
  return readAll_('AssetMaint').filter(function (m) {
    const a = assets[m.assetId];
    return m.status === 'plan' && Number(m.planDay) <= today && a && !del_(a) && units.indexOf(a.companyId) >= 0;
  }).map(function (m) { const a = assets[m.assetId]; return { type: 'rawat', title: 'Perawatan: ' + a.name, sub: m.kind + ' · ' + dayLabel_(m.planDay), link: 'asset/' + a.id, at: dayDate_(m.planDay).getTime() }; });
}
