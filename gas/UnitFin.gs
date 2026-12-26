/**
 * UnitFin.gs — Catatan keuangan internal unit (update-43). Bukan penagihan/invoice.
 *
 * - Hanya Admin & Direktur unit (Unit Usaha, Unit Kerja) dan Admin Unit Support. Marketing & Superadmin tidak terlibat.
 * - Pengaju mencatat harga ke klien eksternal; penerima (Unit Kerja pemilik layanan) mencatat harga layanannya.
 *   Unit Support mencatat biaya layanan pesanan + catatan rincian.
 * - Data disimpan di spreadsheet milik unit sendiri (tab "Keuangan"), BUKAN database pusat:
 *     Unit Kerja / Unit Support → spreadsheet unit yang sudah ada.
 *     Unit Usaha → spreadsheet khusus yang dibuat otomatis sekali ("PSCorp Keuangan – nama unit").
 * - Rekap per periode mengikuti tanggal pengajuan dibuat. Dibatalkan tetap dihitung bila sudah ada pembayaran.
 */
const FIN_TAB = 'Keuangan';
const FIN_COLS = ['id', 'kind', 'refId', 'code', 'fee', 'dp', 'dpAt', 't2', 't2At', 'lunas', 'lunasAt', 'note', 'createdAt', 'updatedAt', 'updatedBy', 'updatedByName'];
const FIN_ROLES = ['admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'admin_us'];
const FIN_PAYS = [['dp', 'DP'], ['t2', 'Termin 2'], ['lunas', 'Pelunasan']];
const _fin = {};

/** Catatan keuangan tidak dibuka saat Superadmin me-remote akun. */
function finUserOk_(u) {
  if (FIN_ROLES.indexOf(u.role) < 0) return false;
  if (u.actorId) { const a = getUser_(u.actorId); if (!a || a.role === 'superadmin') return false; }
  return true;
}

/** Unit tempat catatan disimpan untuk pengguna ini (atau '' bila tidak berhak). */
function finUnitFor_(u, kind, rec) {
  if (!finUserOk_(u) || !rec) return '';
  if (kind === 'so') return u.role === 'admin_us' && rec.supportId === u.companyId ? u.companyId : '';
  if (kind !== 'req') return '';
  if ((u.role === 'admin_uk' || u.role === 'dir_uk') && rec.ownerId === u.companyId) return u.companyId;            // penerima
  if (u.role === 'admin_us') return '';
  if (rec.companyId === u.companyId && rec.ownerId !== u.companyId) return u.companyId;                              // pengaju
  if (u.role === 'dir_uu') { const c = company_(rec.companyId); if (c && c.parentId === u.companyId) return c.id; }  // anak perusahaan
  return '';
}
function finSide_(companyId, kind, rec) { return kind === 'so' ? 'support' : (rec.ownerId === companyId ? 'penerima' : 'pengaju'); }

/* ---------- penyimpanan per unit ---------- */
function finSs_(companyId, create) {
  if (_fin['ss_' + companyId]) return _fin['ss_' + companyId];
  const c = company_(companyId);
  if (!c) throw err_('Unit tidak ditemukan');
  let ss;
  if (c.type === 'kerja' || c.type === 'support') ss = unitSs_(companyId);
  else {
    const sp = PropertiesService.getScriptProperties(), key = 'FIN_SS_' + companyId;
    const id = sp.getProperty(key);
    if (id) ss = SpreadsheetApp.openById(id);
    else if (!create) return null;
    else {
      ss = withLock_(function () {
        const again = sp.getProperty(key);
        if (again) return SpreadsheetApp.openById(again);
        const n = SpreadsheetApp.create('PSCorp Keuangan – ' + c.name);
        sp.setProperty(key, n.getId());
        return n;
      });
    }
  }
  return (_fin['ss_' + companyId] = ss);
}
function finSheet_(companyId, create) {
  const ss = finSs_(companyId, create);
  if (!ss) return null;
  let sh = ss.getSheetByName(FIN_TAB);
  if (!sh) {
    sh = ss.insertSheet(FIN_TAB);
    sh.getRange(1, 1, 1, FIN_COLS.length).setValues([FIN_COLS]).setFontWeight('bold').setBackground('#e8eef6');
    sh.setFrozenRows(1);
  }
  return sh;
}
function finRead_(companyId) {
  if (_fin['r_' + companyId]) return _fin['r_' + companyId];
  const sh = finSheet_(companyId, false), last = sh ? sh.getLastRow() : 0;
  let rows = [];
  if (last >= 2) rows = sh.getRange(2, 1, last - 1, FIN_COLS.length).getValues().map(function (r, i) {
    const o = { _row: i + 2 };
    FIN_COLS.forEach(function (c, j) { o[c] = r[j] instanceof Date ? Utilities.formatDate(r[j], tz_(), 'yyyy-MM-dd') : r[j]; });
    return o;
  }).filter(function (o) { return o.refId; });
  return (_fin['r_' + companyId] = rows);
}
function finOut_(f) {
  if (!f) return null;
  const n = function (x) { return Math.max(0, Math.round(Number(x) || 0)); };
  const o = { fee: n(f.fee), note: String(f.note || ''), updatedAt: Number(f.updatedAt) || 0, updatedByName: f.updatedByName || '' };
  FIN_PAYS.forEach(function (p) { o[p[0]] = n(f[p[0]]); o[p[0] + 'At'] = String(f[p[0] + 'At'] || ''); });
  o.paid = FIN_PAYS.reduce(function (s, p) { return s + (o[p[0] + 'At'] ? o[p[0]] : 0); }, 0);
  o.left = Math.max(0, o.fee - o.paid);
  return o;
}

/* ---------- data pengajuan / pesanan yang boleh dicatat ---------- */
function finRecord_(u, kind, id) {
  const rec = kind === 'so' ? findBy_('SupportOrders', 'id', id) : findBy_('Requests', 'id', id);
  if (!rec || (kind === 'so' ? !canSeeOrder_(u, rec) : !canSeeRequest_(u, rec))) throw err_('Data tidak ditemukan');
  const unit = finUnitFor_(u, kind, rec);
  if (!unit) throw err_('Catatan keuangan hanya untuk Admin & Direktur unit terkait', 'FORBIDDEN');
  return { rec: rec, unit: unit };
}

function hFinGet_(p, ctx) {
  const kind = p.kind === 'so' ? 'so' : 'req';
  const x = finRecord_(ctx.user, kind, p.id);
  const f = finRead_(x.unit).find(function (r) { return r.kind === kind && String(r.refId) === String(p.id); });
  return { kind: kind, id: p.id, side: finSide_(x.unit, kind, x.rec), unitName: (company_(x.unit) || {}).name || '', fin: finOut_(f) };
}

function hFinSave_(p, ctx) {
  const u = ctx.user, kind = p.kind === 'so' ? 'so' : 'req';
  const x = finRecord_(u, kind, p.id);
  const money = function (v, label) {
    if (v === '' || v === null || v === undefined) return 0;
    const n = Number(String(v).replace(/[^\d]/g, ''));
    if (!isFinite(n) || n < 0 || n > 1e13) throw err_(label + ' tidak valid', 'VALIDATION');
    return Math.round(n);
  };
  const day = function (v, label) {
    v = String(v || '').trim();
    if (!v) return '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(Date.parse(v + 'T00:00:00Z'))) throw err_('Tanggal ' + label + ' tidak valid', 'VALIDATION');
    return v;
  };
  const row = { kind: kind, refId: String(x.rec.id), code: x.rec.code || '', fee: money(p.fee, 'Biaya layanan'), note: str_(p.note, 1000) };
  if (!row.fee) throw err_('Biaya layanan wajib diisi', 'VALIDATION');
  FIN_PAYS.forEach(function (k) {
    if (kind === 'so') { row[k[0]] = 0; row[k[0] + 'At'] = ''; return; }
    row[k[0]] = money(p[k[0]], 'Nominal ' + k[1]);
    row[k[0] + 'At'] = day(p[k[0] + 'At'], k[1]);
    if (row[k[0] + 'At'] && !row[k[0]]) throw err_('Isi nominal ' + k[1] + ' sebelum tanggal diterima', 'VALIDATION');
  });
  const planned = row.dp + row.t2 + row.lunas;
  if (planned > row.fee) throw err_('Jumlah DP, Termin 2 dan Pelunasan melebihi biaya layanan', 'VALIDATION');
  finSheet_(x.unit, true);   // Unit Usaha: spreadsheet dibuat sekali di sini (di luar kunci)
  return withLock_(function () {
    delete _fin['r_' + x.unit];
    const sh = finSheet_(x.unit, true), all = finRead_(x.unit), now = Date.now();
    const ex = all.find(function (r) { return r.kind === kind && String(r.refId) === row.refId; });
    Object.assign(row, { updatedAt: now, updatedBy: u.id, updatedByName: u.name });
    if (ex) {
      Object.assign(ex, row);
      sh.getRange(ex._row, 1, 1, FIN_COLS.length).setValues([finVals_(ex)]);
    } else {
      Object.assign(row, { id: uid_('fn'), createdAt: now });
      sh.getRange(sh.getLastRow() + 1, 1, 1, FIN_COLS.length).setValues([finVals_(row)]);
    }
    delete _fin['r_' + x.unit];
    return { kind: kind, id: row.refId, side: finSide_(x.unit, kind, x.rec), unitName: (company_(x.unit) || {}).name || '', fin: finOut_(row) };
  });
}
function finVals_(o) {
  return FIN_COLS.map(function (c) {
    const v = o[c];
    if (v === undefined || v === null) return '';
    if (typeof v === 'string' && /^[=+\-@]/.test(v) && v.length > 1) return "'" + v;
    return v;
  });
}

/* ---------- rekap ---------- */
function finRange_(p) {
  const d = function (s, end) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) ? Date.parse(s + (end ? 'T23:59:59.999+07:00' : 'T00:00:00+07:00')) : null; };
  return { from: d(p.from, false), to: d(p.to, true) };
}

/** Semua baris dalam cakupan pengguna (sesuai periode tanggal diajukan). */
function finRows_(u, p) {
  if (!finUserOk_(u)) throw err_('Catatan keuangan hanya untuk Admin & Direktur unit', 'FORBIDDEN');
  const rg = finRange_(p || {});
  const inRange = function (t) { t = Number(t) || 0; return (rg.from === null || t >= rg.from) && (rg.to === null || t <= rg.to); };
  const items = [];
  if (u.role === 'admin_us') {
    readAll_('SupportOrders').forEach(function (o) {
      if (o.supportId !== u.companyId || !inRange(o.createdAt)) return;
      items.push({ kind: 'so', rec: o, unit: u.companyId });
    });
  } else {
    readAll_('Requests').forEach(function (r) {
      if (!inRange(r.createdAt) || !canSeeRequest_(u, r)) return;
      const unit = finUnitFor_(u, 'req', r);
      if (unit) items.push({ kind: 'req', rec: r, unit: unit });
    });
  }
  const byUnit = {};
  items.forEach(function (it) {
    if (!byUnit[it.unit]) {
      const m = {};
      finRead_(it.unit).forEach(function (f) { m[f.kind + ':' + f.refId] = f; });
      byUnit[it.unit] = m;
    }
  });
  const multi = Object.keys(byUnit).length > 1;
  const out = [];
  items.forEach(function (it) {
    const r = it.rec, f = finOut_(byUnit[it.unit][it.kind + ':' + r.id]);
    const st = it.kind === 'so' ? r.status : requestOut_(r).status;
    const cancelled = st === 'Dibatalkan';
    if (cancelled && (it.kind === 'so' || !f || !f.paid)) return;   // dibatalkan tanpa pembayaran → tidak dihitung
    out.push({
      kind: it.kind, id: r.id, code: r.code, status: st, createdAt: Number(r.createdAt) || 0,
      title: it.kind === 'so' ? (r.serviceName + (r.clientName ? ' · ' + r.clientName : '')) : r.clientName,
      sub: it.kind === 'so' ? ((r.fromArea || '') + (r.toArea ? ' → ' + r.toArea : '')) : r.serviceName,
      side: finSide_(it.unit, it.kind, r), unitName: multi ? ((company_(it.unit) || {}).name || '') : '',
      fin: f, cancelled: cancelled
    });
  });
  out.sort(function (a, b) { return b.createdAt - a.createdAt; });
  return out;
}

function finTotals_(rows) {
  const t = { fee: 0, paid: 0, left: 0, n: rows.length, noted: 0 };
  rows.forEach(function (x) {
    if (!x.fin) return;
    t.noted++;
    t.paid += x.fin.paid;
    if (x.cancelled) t.fee += x.fin.paid;            // sisa pengajuan dibatalkan tidak ditagih
    else { t.fee += x.fin.fee; t.left += x.fin.left; }
  });
  return t;
}

function hFinList_(p, ctx) {
  const rows = finRows_(ctx.user, p);
  return { rows: rows, totals: finTotals_(rows), support: ctx.user.role === 'admin_us' };
}

function hFinExport_(p, ctx) {
  const rows = finRows_(ctx.user, p), sup = ctx.user.role === 'admin_us';
  const d = function (iso) { return iso ? dayLabelIso_(iso) : ''; };
  let head, body;
  if (sup) {
    head = ['Kode', 'Layanan', 'Rute', 'Tanggal pesanan', 'Status', 'Biaya layanan', 'Catatan'];
    body = rows.map(function (x) { return [x.code, x.title, x.sub, dayLabelIso_(fmtDate_(x.createdAt, 'yyyy-MM-dd')), x.status, x.fin ? x.fin.fee : '', x.fin ? x.fin.note : 'Belum dicatat']; });
  } else {
    head = ['Kode', 'Klien', 'Layanan', 'Tanggal diajukan', 'Status', 'Pencatatan'].concat(rows.some(function (x) { return x.unitName; }) ? ['Unit'] : [])
      .concat(['Biaya layanan', 'DP', 'DP diterima', 'Termin 2', 'Termin 2 diterima', 'Pelunasan', 'Pelunasan diterima', 'Diterima', 'Sisa', 'Catatan']);
    const withUnit = head.indexOf('Unit') >= 0;
    body = rows.map(function (x) {
      const f = x.fin;
      const base = [x.code, x.title, x.sub, dayLabelIso_(fmtDate_(x.createdAt, 'yyyy-MM-dd')), x.status, x.side === 'penerima' ? 'Harga layanan' : 'Harga ke klien'].concat(withUnit ? [x.unitName] : []);
      if (!f) return base.concat(['', '', '', '', '', '', '', '', '', 'Belum dicatat']);
      return base.concat([f.fee, f.dp || '', d(f.dpAt), f.t2 || '', d(f.t2At), f.lunas || '', d(f.lunasAt), f.paid, x.cancelled ? 'Tidak ditagih' : f.left, f.note]);
    });
  }
  const t = finTotals_(rows);
  const sum = sup ? [['Ringkasan', ''], ['Pesanan tercatat', t.noted], ['Belum dicatat', rows.length - t.noted], ['Total biaya layanan', t.fee]]
    : [['Ringkasan', ''], ['Pengajuan tercatat', t.noted], ['Belum dicatat', rows.length - t.noted], ['Biaya layanan', t.fee], ['Diterima', t.paid], ['Sisa', t.left]];
  const label = (p.from || 'semua') + '_' + (p.to || '');
  return xlsx_('Keuangan-Unit-' + label + '.xlsx', [{ name: 'Catatan keuangan', rows: [head].concat(body) }, { name: 'Ringkasan', rows: sum }]);
}
function dayLabelIso_(iso) { const p = String(iso).split('-'); return p.length === 3 ? Number(p[2]) + ' ' + BULAN_[Number(p[1]) - 1] + ' ' + p[0] : String(iso); }
