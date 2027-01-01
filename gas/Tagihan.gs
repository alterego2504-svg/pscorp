/**
 * Tagihan.gs — modul Keuangan: tagihan internal antarunit (update-82).
 * Data & berkas disimpan di Spreadsheet dan folder Drive milik Unit Pusat (diisi Superadmin di Organisasi → Unit Pusat).
 * Selama belum diisi, seluruh modul tersembunyi. Superadmin tidak punya akses, termasuk saat me-remote akun lain.
 */
const PST_TABLES = ['Paket', 'Tagihan', 'Rekening', 'BukaTagihan', 'FinSettings', 'FinCounters', 'FinSigns'];
let _pss = null;
function pstUnit_() { return readAll_('Companies').find(function (c) { return c.type === 'pusat' && c.status !== 'disabled'; }) || null; }
function pstReady_() { const c = pstUnit_(); return !!(c && c.sheetId && c.driveFolderId); }
function pstSs_() {
  if (_pss) return _pss;
  const c = pstUnit_();
  if (!c || !c.sheetId) throw err_('Penyimpanan keuangan belum diatur di Unit Pusat', 'MODULE_DB');
  try { return (_pss = SpreadsheetApp.openById(c.sheetId)); } catch (e) { throw err_('Spreadsheet keuangan tidak bisa dibuka. Hubungi Superadmin.', 'MODULE_DB'); }
}

/** Peran di modul Keuangan: admin (finance unit) | direktur | pusat | '' (tidak berhak). */
const B_ADMIN = ['admin_uu', 'fin_uk', 'admin_uk'];
function bRole_(u) {
  if (u.actorId) { const a = getUser_(u.actorId); if (!a || a.role === 'superadmin') return ''; }
  if (B_ADMIN.indexOf(u.role) >= 0) return 'admin';
  if (u.role === 'dir_uu' || u.role === 'dir_uk') return 'direktur';
  return R_PST.indexOf(u.role) >= 0 ? 'pusat' : '';
}
function billOn_(u) { try { return !!bRole_(u) && pstReady_(); } catch (e) { return false; } }
function bUser_(u) { return Object.assign({}, u, { finRole: bRole_(u) }); }
/** Bungkus aksi: hanya peran yang berhak, dan hanya bila modul sudah diatur. */
function billFn_(roles, fn) {
  return function (p, ctx) {
    const u = bUser_(ctx.user);
    if (!u.finRole || (roles && roles.indexOf(u.finRole) < 0)) throw err_('Akses ditolak', 'FORBIDDEN');
    if (!pstReady_()) throw err_('Modul Keuangan belum diatur', 'MODULE_DB');
    return fn(p, Object.assign({}, ctx, { user: u }));
  };
}

const B_SETTINGS = { invoicePattern: 'INV/{KODE}/{TAHUN}/{BULAN}/{NO}', invoiceReset: 'month', dueWorkDays: 3, kopName: 'PSCorp', kopAddress: '', kopPhone: '', kopEmail: '', kopLogo: '', signTitle: 'Hormat kami,', footNote: '' };
function bSet_() {
  const out = Object.assign({ appName: 'PSCorp' }, B_SETTINGS);
  readAll_('FinSettings').forEach(function (r) { if (r.key && B_SETTINGS[r.key] !== undefined) out[r.key] = r.value; });
  return out;
}
function hBillSettings_() { const s = bSet_(), o = {}; Object.keys(B_SETTINGS).forEach(function (k) { o[k] = s[k]; }); return o; }
function hBillSettingsSave_(p, ctx) {
  const v = p.settings || {}, patch = {};
  Object.keys(B_SETTINGS).forEach(function (k) { if (v[k] !== undefined) patch[k] = k === 'kopLogo' ? String(v[k] || '').slice(0, 45000) : str_(v[k], 2000); });
  if (patch.dueWorkDays !== undefined && !(num_(patch.dueWorkDays) >= 1 && num_(patch.dueWorkDays) <= 30)) throw err_('Jatuh tempo harus 1 sampai 30 hari kerja', 'VALIDATION');
  if (patch.invoiceReset && ['month', 'year'].indexOf(patch.invoiceReset) < 0) throw err_('Pilihan reset nomor tidak valid', 'VALIDATION');
  if (patch.invoicePattern !== undefined && patch.invoicePattern.indexOf('{NO}') < 0) throw err_('Pola nomor harus memuat {NO}', 'VALIDATION');
  if (patch.kopLogo && !/^data:image\/(png|jpe?g);base64,/.test(patch.kopLogo)) throw err_('Logo kop harus berupa gambar PNG atau JPG', 'VALIDATION');
  withLock_(function () {
    const rows = readAll_('FinSettings');
    Object.keys(patch).forEach(function (k) {
      const r = rows.find(function (x) { return x.key === k; });
      if (r) { r.value = patch[k]; update_('FinSettings', r); } else insert_('FinSettings', { key: k, value: patch[k] });
    });
  });
  log_(ctx.user.id, 'bill.settings', Object.keys(patch).join(','));
  return hBillSettings_();
}

/* ---------- tanda tangan & stempel (satu gambar per akun, diunggah Superadmin di Organisasi) ----------
 * Muncul di invoice HANYA untuk orang yang benar-benar bertindak: penagih saat mengajukan, Pusat saat memverifikasi, Direktur Unit Usaha saat menyetujui.
 * Gambar yang berlaku saat itu disalin ke FinSigns, jadi invoice lama tidak ikut berubah bila gambarnya diganti. */
const SIGN_ROLES = ['fin_uk', 'admin_uk', 'dir_uu', 'dir_pst', 'fin_pst'];
function signRow_(userId) { const r = findBy_('Signs', 'userId', userId); return r && r.data ? r : null; }
function hSignGet_(p) { const r = signRow_(str_(p.id, 40)); return { data: r ? r.data : '' }; }
/** Superadmin: pasang / hapus gambar. payload: {id, data: 'data:image/…' | ''} */
function hSignSave_(p, ctx) {
  const u = getUser_(str_(p.id, 40)), data = String(p.data || '');
  if (!u) throw err_('Akun tidak ditemukan');
  if (data && SIGN_ROLES.indexOf(u.role) < 0) throw err_('Peran ini tidak menandatangani invoice', 'VALIDATION');
  if (data && (data.length > 45000 || !/^data:image\/(png|jpeg);base64,/.test(data))) throw err_('Gambar tanda tangan tidak valid atau terlalu besar', 'VALIDATION');
  withLock_(function () {
    const r = findBy_('Signs', 'userId', u.id), row = { userId: u.id, data: data, updatedAt: Date.now() };
    if (r) { Object.assign(r, row); update_('Signs', r); } else if (data) insert_('Signs', row);
  });
  log_(ctx.user.id, data ? 'sign_save' : 'sign_delete', u.username);
  // pemiliknya tahu bila gambar tanda tangannya dipasang, diganti, atau dihapus
  notifyUsers_([u.id], data ? 'Tanda tangan Anda diperbarui' : 'Tanda tangan Anda dihapus', 'Dipakai di invoice yang Anda proses. Dipasang oleh ' + ctx.user.name + '. Hubungi Superadmin bila tidak sesuai.', '');
  return { data: data };
}
/** Catat siapa yang bertindak sebagai side ('owner' | 'pusat' | 'payer') beserta gambarnya saat ini. */
function signAs_(b, side, u) {
  const s = parseJson_(b.signs, {}), r = signRow_(u.id), x = { id: u.id, name: u.name, img: '' };
  if (r) { x.img = u.id + '_' + r.updatedAt; if (!findBy_('FinSigns', 'id', x.img)) insert_('FinSigns', { id: x.img, data: r.data }); }
  s[side] = x; b.signs = s;
}
function unsign_(b, sides) { const s = parseJson_(b.signs, {}); sides.forEach(function (k) { delete s[k]; }); b.signs = s; }
/** Gambar untuk invoice; bila saat bertindak gambarnya belum ada, dipakai gambar yang sekarang. */
function signOf_(b, side) {
  const x = parseJson_(b.signs, {})[side];
  if (!x) return null;
  let id = x.img, data = '';
  if (id) data = (findBy_('FinSigns', 'id', id) || {}).data || '';
  else { const r = signRow_(x.id); if (r) { id = x.id + '_' + r.updatedAt; data = r.data; } }
  const out = { name: x.name, key: id || '-' };
  try { const bytes = data ? Utilities.base64Decode(data.split(',')[1]) : null, z = bytes && imgSize_(bytes); if (z && z.w && z.h) out.img = { bytes: bytes, w: z.w, h: z.h, ext: z.ext, data: data }; } catch (e) { /* tanpa gambar */ }
  return out;
}

function num_(v) { return Number(v) || 0; }
function bDay_(n) { return Number(n) ? dayLabel_(n) : '-'; }
function bCounter_(key) {
  const r = findBy_('FinCounters', 'key', key);
  if (r) { r.n = num_(r.n) + 1; update_('FinCounters', r); return r.n; }
  insert_('FinCounters', { key: key, n: 1 });
  return 1;
}
function addWorkDays_(n, count, unitId) {
  for (let i = 0; i < 400 && count > 0; i++) { n = addDays_(n, 1); if (isWorkDay_(n, unitId)) count--; }
  return n;
}

/* ---------- giliran & notifikasi: notifikasi dikirim SETELAH giliran dilepas, supaya pengguna lain tidak menunggu ---------- */
let _bq = null;
function bLock_(fn) {
  const own = !_bq; if (own) _bq = [];
  let out;
  try { out = withLock_(fn); } catch (e) { if (own) _bq = null; throw e; }
  if (own) { const q = _bq; _bq = null; q.forEach(function (x) { try { notifyUsers_(x[0], x[1], x[2], x[3]); } catch (e) { console.warn('notifikasi: ' + e.message); } }); }
  return out;
}
/** Jejak perintah (sheet Ops di database umum) hanya menyimpan id tagihan, tidak pernah isinya. */
function bOnce_(opId, u, fn) {
  const id = once_(opId, function () { return bLock_(fn).id; });
  return billOut_(getBill_(u, id), u);
}
function bNotify_(ids, title, body, link, actorId) {
  ids = ids.filter(function (x, i, a) { return x && x !== actorId && a.indexOf(x) === i; });
  if (!ids.length) return;
  if (_bq) _bq.push([ids, title, body, link]); else notifyUsers_(ids, title, body, link);
}
/** which: 'admin' | 'dir'. Unit Kerja: bila sudah ada Admin Finance, Admin Unit Kerja (cadangan) tidak ikut dikirimi. */
function bUsers_(companyId, which) {
  const of = function (roles) { return usersWhere_(function (u) { return u.companyId === companyId && roles.indexOf(u.role) >= 0; }); };
  if (which === 'dir') return of(['dir_uu', 'dir_uk']);
  const fin = of(['admin_uu', 'fin_uk']);
  return fin.length ? fin : of(['admin_uk']);
}
function billParties_(b, sides) {
  let out = [];
  sides.forEach(function (s) {
    if (s === 'owner') out = out.concat(bUsers_(b.ownerId, 'admin'));
    if (s === 'ownerDir') out = out.concat(bUsers_(b.ownerId, 'dir'));
    if (s === 'payer') out = out.concat(bUsers_(b.companyId, 'admin'), b.approverId !== b.companyId ? bUsers_(b.approverId, 'admin') : []);
    if (s === 'approver') out = out.concat(bUsers_(b.approverId, 'dir'));
    if (s === 'pusat') out = out.concat(usersWhere_(function (u) { return R_PST.indexOf(u.role) >= 0; }));
  });
  return out;
}
function bNotifyBill_(b, title, body, sides, actorId) { bNotify_(billParties_(b, sides), title, body, 'bill/' + b.id, actorId); }

/* ---------- sinkron & MyTask ---------- */
const B_TABLES = ['Tagihan', 'Paket', 'Rekening', 'BukaTagihan'];
/** Pekerjaan yang belum ditagih milik Unit Kerja u. Proses ikut dikirim dengan tanda sudah/belum dibuka Direktur. */
function readyFor_(u) {
  if (u.finRole === 'pusat' || (company_(u.companyId) || {}).type !== 'kerja') return [];
  const billed = billedMap_(), opened = openedMap_();
  return readAll_('Requests').filter(function (r) {
    return r.ownerId === u.companyId && !billed[r.id] && [ST.SELESAI, ST.PROSES, ST.KEMBALI].indexOf(r.status) >= 0;
  }).map(function (r) {
    const o = opened[r.id];
    return { id: r.id, code: r.code, serviceName: r.serviceName, summary: r.summary || '', companyId: r.companyId, clientName: r.clientName, status: r.status,
      startedAt: num_(r.startedAt), finishedAt: num_(r.finishedAt), ok: billable_(r, opened), openedBy: o ? o.byName : '', openedAt: o ? num_(o.at) : 0 };
  });
}
/** Paket yang DP-nya sudah lunas tetapi pelunasannya belum ditagih. */
function settleFor_(u) {
  if (u.finRole === 'pusat') return [];
  const byPack = {}; readAll_('Tagihan').forEach(function (b) { if (b.status !== BS.BATAL) (byPack[b.packId] = byPack[b.packId] || []).push(b); });
  return readAll_('Paket').filter(function (pk) {
    const l = byPack[pk.id] || [];
    return pk.ownerId === u.companyId && pk.status === 'aktif' && isTrue_(pk.dpOn) && l.some(function (b) { return b.kind === 'dp' && b.status === BS.LUNAS; }) && !l.some(function (b) { return b.kind === 'pelunasan'; });
  }).map(function (pk) { return { packId: pk.id, companyId: pk.companyId, total: num_(pk.total), dpAmount: num_(pk.dpAmount), rest: num_(pk.total) - num_(pk.dpAmount), jobs: jobsOf_(pk) }; });
}
/** Data modul untuk aplikasi. null = tidak berhak / belum diatur. Tagihan yang tuntas lebih dari setahun hanya ada di Laporan. */
function billSync_(user) {
  const u = bUser_(user);
  if (!u.finRole || !pstReady_()) return null;
  const old = Date.now() - 370 * 864e5;
  const out = { ready: readyFor_(u), settle: settleFor_(u),
    bills: readAll_('Tagihan').filter(function (b) { return canSeeBill_(u, b) && !((b.status === BS.LUNAS || b.status === BS.BATAL) && num_(b.updatedAt) < old); }).map(function (b) { return billOut_(b, u); }) };
  if (u.finRole === 'pusat') out.accounts = readAll_('Rekening').map(function (a) { return { companyId: a.companyId, bank: a.bank, number: String(a.number), holder: a.holder }; });
  return out;
}
/** Siapa yang harus bertindak sekarang. */
function billNeeds_(u, b) {
  if (u.finRole === 'pusat') return b.status === BS.VERIF ? 'Verifikasi tagihan' : '';
  if (bOwnerAdmin_(u, b)) return b.status === BS.REVISI ? 'Revisi tagihan' : b.status === BS.CEK ? 'Cek pembayaran' : '';
  if (bApproverDir_(u, b)) return b.status === BS.SETUJU ? 'Persetujuan tagihan' : '';
  return bPayerAdmin_(u, b) && b.status === BS.BAYAR ? 'Bayar tagihan' : '';
}
function billTasks_(user) {
  const u = bUser_(user);
  if (!u.finRole || !pstReady_()) return [];
  return readAll_('Tagihan').filter(function (b) { return canSeeBill_(u, b) && billNeeds_(u, b); }).map(function (b) {
    const j = jobsOf_(findBy_('Paket', 'id', b.packId) || {});
    return { type: 'tagihan', title: billNeeds_(u, b) + ': ' + (j.length === 1 ? j[0].clientName : j.length + ' pekerjaan'), sub: KIND_LABEL[b.kind] + ' ' + rp_(b.total) + ' · ' + (b.no || b.code), link: 'bill/' + b.id, at: num_(b.updatedAt) };
  });
}

/** Dipanggil pekerjaan berkala (tiap 5 menit): pengingat jatuh tempo sekali sehari mulai pukul 08.00. */
function billDueTick_() {
  const day = String(todayNum_()), sp = PropertiesService.getScriptProperties();
  if (sp.getProperty('BILL_DUE_DAY') === day || Number(Utilities.formatDate(new Date(), tz_(), 'H')) < 8 || !pstReady_()) return 0;
  sp.setProperty('BILL_DUE_DAY', day);
  return billDueJob_();
}

/**
 * Bills.gs — alur tagihan internal:
 *   Unit Kerja (penagih) mengajukan → Unit Pusat (Admin/Direktur Unit Pusat) memverifikasi & menentukan pajak, atau mengembalikan
 *   → Direktur Unit Usaha menyetujui, atau banding → Admin Unit Usaha membayar & mengunggah bukti
 *   → Unit Kerja mengecek rekening & menyatakan lunas.
 * PAKET berisi satu atau beberapa pekerjaan (satu penagih, satu tertagih). Tanpa DP: satu tagihan Pelunasan.
 * Dengan DP: tagihan DP dulu; setelah lunas, Unit Kerja menagih Pelunasan lewat jalur yang sama persis (verifikasi & pajak sendiri).
 * Dikembalikan / banding → Unit Kerja merevisi: v1 → Rev1 → Rev2 …, lalu diverifikasi Pusat lagi.
 */
const BS = { VERIF: 'verifikasi', REVISI: 'revisi', SETUJU: 'persetujuan', BAYAR: 'bayar', CEK: 'cek', LUNAS: 'lunas', BATAL: 'batal' };
const BS_LABEL = { verifikasi: 'Menunggu verifikasi', revisi: 'Perlu revisi', persetujuan: 'Menunggu persetujuan', bayar: 'Belum dibayar', cek: 'Menunggu pengecekan', lunas: 'Lunas', batal: 'Dibatalkan' };
const KIND_LABEL = { dp: 'DP', pelunasan: 'Pelunasan' };
const MAX_JOBS = 50;

/* ---------- Hak akses ---------- */
function bOwnerAdmin_(u, b) { return u.finRole === 'admin' && u.companyId === b.ownerId; }
function bPayerAdmin_(u, b) { return u.finRole === 'admin' && u.companyId !== b.ownerId && (u.companyId === b.companyId || u.companyId === b.approverId); }
function bApproverDir_(u, b) { return u.finRole === 'direktur' && u.companyId === b.approverId && u.companyId !== b.ownerId; }
/** Unit usaha baru melihat tagihan setelah diverifikasi Pusat (termasuk yang sedang direvisi karena bandingnya sendiri). */
function canSeeBill_(u, b) {
  if (u.finRole === 'pusat' || b.ownerId === u.companyId) return true;
  if (b.companyId !== u.companyId && b.approverId !== u.companyId) return false;
  return !!b.no;
}
function need_(ok, msg) { if (!ok) throw err_(msg, 'FORBIDDEN'); }
function getBill_(u, id) {
  const b = findBy_('Tagihan', 'id', str_(id, 60));
  if (!b || !canSeeBill_(u, b)) throw err_('Tagihan tidak ditemukan');
  return b;
}
function inStatus_(b, st, msg) { if ((Array.isArray(st) ? st : [st]).indexOf(b.status) < 0) throw err_(msg || ('Tagihan sedang berstatus ' + BS_LABEL[b.status] + '. Muat ulang halaman.'), 'STATE'); }

/* ---------- Hitungan (dipakai server; aplikasi memakai rumus yang sama untuk pratinjau) ---------- */
function money_(v, label) {
  const n = Number(v);
  if (!isFinite(n) || Math.round(n) !== n || n <= 0) throw err_(label + ' harus diisi dengan angka lebih dari 0', 'VALIDATION');
  if (n > 1e12) throw err_(label + ' terlalu besar', 'VALIDATION');
  return n;
}
/** taxes: [{name, sign: 1 (ditambah) | -1 (dikurangi), rate: persen}] — jenis & persentase sepenuhnya ditentukan Pusat. */
function calcTax_(amount, taxes) {
  const list = (Array.isArray(taxes) ? taxes : []).slice(0, 10).map(function (t) {
    const name = str_(t && t.name, 40), rate = Number(t && t.rate), sign = Number(t && t.sign) < 0 ? -1 : 1;
    if (!name) throw err_('Isi nama pajak', 'VALIDATION');
    if (!isFinite(rate) || rate <= 0 || rate > 100) throw err_('Persentase ' + name + ' harus antara 0 dan 100', 'VALIDATION');
    return { name: name, sign: sign, rate: Math.round(rate * 1000) / 1000, amount: Math.round(amount * rate / 100) };
  });
  const taxTotal = list.reduce(function (a, t) { return a + t.sign * t.amount; }, 0);
  if (amount + taxTotal <= 0) throw err_('Total tagihan setelah pajak harus lebih dari 0', 'VALIDATION');
  return { taxes: list, taxTotal: taxTotal, total: amount + taxTotal };
}
function sumJobs_(jobs) { return jobs.reduce(function (a, j) { return a + num_(j.amount); }, 0); }

/* ---------- Paket & pekerjaan ---------- */
function jobsOf_(pk) { return parseJson_(pk.jobs, []); }
/** requestId → id paket yang masih berlaku. */
function billedMap_() {
  const m = {};
  readAll_('Paket').forEach(function (pk) { if (pk.status !== 'batal') jobsOf_(pk).forEach(function (j) { m[j.requestId] = pk.id; }); });
  return m;
}
/** Selesai → siap ditagih; Proses / Kembali Proses → harus dibuka Direktur Unit Kerja. */
function billable_(r, opened) {
  if (r.status === ST.SELESAI) return true;
  return (r.status === ST.PROSES || r.status === ST.KEMBALI) && !!opened[r.id];
}
function openedMap_() { const m = {}; readAll_('BukaTagihan').forEach(function (x) { m[x.requestId] = x; }); return m; }

function readDp_(p, total) {
  const dp = p.dp && p.dp.on ? p.dp : null;
  if (!dp) return { on: false, amount: 0, note: '' };
  const amount = money_(dp.amount, 'Nominal DP');
  if (amount >= total) throw err_('Nominal DP harus lebih kecil dari jumlah tagihan', 'VALIDATION');
  const note = str_(dp.note, 1000);
  if (!note) throw err_('Catatan DP wajib diisi', 'VALIDATION');
  return { on: true, amount: amount, note: note };
}

function hist_(b, u, act, note) {
  const h = parseJson_(b.history, []);
  h.push({ at: Date.now(), rev: num_(b.rev), by: u ? u.name : 'Sistem', act: act, note: str_(note, 1000) });
  b.history = h.slice(-40);
}
function revLabel_(n) { return num_(n) ? 'Rev' + num_(n) : 'v1'; }

function docNumber_(pattern, kind, ownerId, reset) {
  const ROM = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const c = company_(ownerId) || {}, d = ymd_(Date.now()), y = d.slice(0, 4), mm = d.slice(5, 7);
  const n = bCounter_(kind + ':' + ownerId + ':' + (reset === 'year' ? y : y + mm));
  return String(pattern).replace(/\{KODE\}/g, c.code || 'UNIT').replace(/\{TAHUN\}/g, y).replace(/\{BULAN_ROMAWI\}/g, ROM[Number(mm) - 1])
    .replace(/\{BULAN\}/g, mm).replace(/\{NO\}/g, ('000' + n).slice(-Math.max(4, String(n).length)));
}
function ymd_(ms) { return Utilities.formatDate(new Date(Number(ms)), tz_(), 'yyyy-MM-dd'); }

function newBill_(pk, kind, amount, u) {
  const now = Date.now(), c = company_(pk.ownerId) || {};
  const b = { id: uid_('T'), code: 'TGH-' + (c.code || 'UNIT') + '-' + ('0000' + bCounter_('TGH:' + pk.ownerId)).slice(-4), no: '', packId: pk.id, kind: kind,
    ownerId: pk.ownerId, companyId: pk.companyId, approverId: pk.approverId, amount: amount, taxes: [], taxTotal: 0, total: amount, status: BS.VERIF, rev: 0,
    note: '', noteBy: '', createdByName: u.name, createdAt: now, updatedAt: now, proofs: [], history: [] };
  signAs_(b, 'owner', u);
  hist_(b, u, 'Diajukan', kind === 'dp' ? pk.dpNote : '');
  insert_('Tagihan', b);
  bNotifyBill_(b, 'Tagihan baru: ' + b.code, billLine_(pk, b) + '. Mohon diverifikasi.', ['pusat'], u.id);
  return b;
}
function billLine_(pk, b) {
  const jobs = jobsOf_(pk), n = (company_(pk.ownerId) || {}).name || '';
  return n + ' · ' + KIND_LABEL[b.kind] + ' ' + rp_(b.total) + ' · ' + (jobs.length === 1 ? jobs[0].clientName : jobs.length + ' pekerjaan');
}

/** payload: {opId, jobs: [{requestId, amount}], dp: {on, amount, note}} */
function hBillCreate_(p, ctx) {
  const u = ctx.user;
  need_(u.finRole === 'admin', 'Hanya admin Unit Kerja yang bisa mengajukan tagihan');
  return bOnce_(p.opId, u, function () {
    const inp = Array.isArray(p.jobs) ? p.jobs : [];
    if (!inp.length) throw err_('Pilih pekerjaan yang ditagih', 'VALIDATION');
    if (inp.length > MAX_JOBS) throw err_('Maksimal ' + MAX_JOBS + ' pekerjaan dalam satu tagihan', 'VALIDATION');
    const billed = billedMap_(), opened = openedMap_(), seen = {};
    const jobs = inp.map(function (x) {
      const r = findBy_('Requests', 'id', str_(x.requestId, 60));
      if (!r) throw err_('Pekerjaan tidak ditemukan.');
      need_(r.ownerId === u.companyId, 'Pekerjaan ' + r.clientName + ' bukan milik unit Anda');
      if (seen[r.id]) throw err_('Pekerjaan ' + r.clientName + ' terpilih dua kali', 'VALIDATION');
      seen[r.id] = 1;
      if (billed[r.id]) throw err_('Pekerjaan ' + r.clientName + ' sudah ditagih', 'STATE');
      if (!billable_(r, opened)) throw err_('Pekerjaan ' + r.clientName + ' (' + r.status + ') belum bisa ditagih' + (r.status === ST.PROSES || r.status === ST.KEMBALI ? '. Minta Direktur unit membuka tagihannya.' : ''), 'STATE');
      return { requestId: r.id, code: r.code, serviceName: r.serviceName, clientName: r.clientName, summary: r.summary || '', companyId: r.companyId, approverId: r.approverId || r.companyId, amount: money_(x.amount, 'Tagihan ' + r.clientName) };
    });
    if (jobs.some(function (j) { return j.companyId !== jobs[0].companyId; })) throw err_('Tagihan gabungan hanya untuk satu unit usaha yang sama', 'VALIDATION');
    const total = sumJobs_(jobs), dp = readDp_(p, total), now = Date.now();
    const pk = { id: uid_('P'), ownerId: u.companyId, companyId: jobs[0].companyId, approverId: jobs[0].approverId,
      jobs: jobs.map(function (j) { return { requestId: j.requestId, code: j.code, serviceName: j.serviceName, clientName: j.clientName, summary: j.summary, amount: j.amount }; }),
      total: total, dpOn: dp.on, dpAmount: dp.amount, dpNote: dp.note, status: 'aktif', createdBy: u.id, createdByName: u.name, createdAt: now, updatedAt: now };
    insert_('Paket', pk);
    const b = newBill_(pk, dp.on ? 'dp' : 'pelunasan', dp.on ? dp.amount : total, u);
    log_(u.id, 'bill.create', b.code);
    return billOut_(b, u);
  });
}

/** Terapkan nominal baru pada pekerjaan paket (susunan pekerjaan tidak berubah). */
function reviseJobs_(pk, input) {
  const map = {}; (Array.isArray(input) ? input : []).forEach(function (x) { map[str_(x.requestId, 60)] = x.amount; });
  const jobs = jobsOf_(pk).map(function (j) { return Object.assign({}, j, map[j.requestId] === undefined ? {} : { amount: money_(map[j.requestId], 'Tagihan ' + j.clientName) }); });
  pk.jobs = jobs; pk.total = sumJobs_(jobs);
}
/** Tagihan paket yang masih berlaku (belum dibatalkan). */
function packBills_(pk) { return readAll_('Tagihan').filter(function (x) { return x.packId === pk.id && x.status !== BS.BATAL; }); }
/** update-93: siapa yang berhak membatalkan paket: 'pusat' (verifikasi), 'owner' (revisi), 'payer' (Direktur unit usaha: persetujuan s.d. lunas). '' = sudah batal. */
function billCancelBy_(pk) {
  const l = packBills_(pk), has = function (st) { return l.some(function (x) { return x.status === st; }); };
  if (!l.length) return '';
  if ([BS.SETUJU, BS.BAYAR, BS.CEK, BS.LUNAS].some(has)) return 'payer';
  return has(BS.REVISI) ? 'owner' : 'pusat';
}
function billCancelWho_(pk, who) { return who === 'pusat' ? 'Unit Pusat' : who === 'owner' ? 'Admin Finance ' + ((company_(pk.ownerId) || {}).name || 'Unit Kerja') : 'Direktur ' + ((company_(pk.approverId) || {}).name || 'unit usaha'); }
/** Paket berlaku yang memuat pengajuan ini (null = belum ditagih / tagihannya sudah batal). */
function packOfReq_(requestId) { return pstReady_() ? readAll_('Paket').find(function (k) { return k.status !== 'batal' && jobsOf_(k).some(function (j) { return j.requestId === requestId; }); }) || null : null; }
/** Pengajuan yang sudah ditagih tidak bisa dibatalkan / dihapus sebelum tagihannya dibatalkan. */
function reqBillGuard_(r) {
  const pk = packOfReq_(r.id), who = pk ? billCancelBy_(pk) : '';
  if (who) throw err_('Pengajuan ini sudah ditagih. Tagihannya harus dibatalkan dulu oleh ' + billCancelWho_(pk, who) + '.', 'BILLED');
}
function dpBillPaid_(pk) { return readAll_('Tagihan').find(function (x) { return x.packId === pk.id && x.kind === 'dp' && x.status === BS.LUNAS; }) || null; }

/** Revisi setelah dikembalikan Pusat atau banding unit usaha. payload: {opId, id, jobs, dp} */
function hBillRevise_(p, ctx) {
  const u = ctx.user;
  return bOnce_(p.opId, u, function () {
    const b = getBill_(u, p.id);
    need_(bOwnerAdmin_(u, b), 'Hanya admin unit penagih yang bisa merevisi');
    inStatus_(b, BS.REVISI);
    const pk = findBy_('Paket', 'id', b.packId), paid = dpBillPaid_(pk);
    reviseJobs_(pk, p.jobs);
    if (paid) {
      if (num_(pk.total) <= num_(pk.dpAmount)) throw err_('Jumlah tagihan harus lebih besar dari DP yang sudah dibayar (' + rp_(pk.dpAmount) + ')', 'VALIDATION');
      b.kind = 'pelunasan'; b.amount = num_(pk.total) - num_(pk.dpAmount);
    } else {
      const dp = readDp_(p, num_(pk.total));
      Object.assign(pk, { dpOn: dp.on, dpAmount: dp.amount, dpNote: dp.note });
      b.kind = dp.on ? 'dp' : 'pelunasan'; b.amount = dp.on ? dp.amount : num_(pk.total);
    }
    const now = Date.now(); pk.updatedAt = now; update_('Paket', pk);
    // pajak ditentukan ulang oleh Pusat; susunan pajak versi sebelumnya disimpan sebagai isian awal
    const prev = parseJson_(b.taxes, []);
    let c; try { c = calcTax_(num_(b.amount), prev); } catch (e) { c = calcTax_(num_(b.amount), []); }
    Object.assign(b, c, { status: BS.VERIF, rev: num_(b.rev) + 1, note: '', noteBy: '', verifiedAt: '', verifiedByName: '', dueDay: '', approvedAt: '', approvedByName: '', remindDay: '', updatedAt: now });
    signAs_(b, 'owner', u); unsign_(b, ['pusat', 'payer']);
    hist_(b, u, 'Direvisi', b.kind === 'dp' ? pk.dpNote : '');
    update_('Tagihan', b);
    bNotifyBill_(b, 'Tagihan direvisi (' + revLabel_(b.rev) + '): ' + (b.no || b.code), billLine_(pk, b) + '. Mohon diverifikasi.', ['pusat'], u.id);
    return billOut_(b, u);
  });
}

/** Tagih Pelunasan setelah DP lunas. payload: {opId, packId} */
function hBillSettle_(p, ctx) {
  const u = ctx.user;
  return bOnce_(p.opId, u, function () {
    const pk = findBy_('Paket', 'id', str_(p.packId, 60));
    if (!pk || pk.ownerId !== u.companyId) throw err_('Tagihan tidak ditemukan');
    need_(u.finRole === 'admin', 'Hanya admin unit penagih yang bisa menagih pelunasan');
    if (pk.status !== 'aktif' || !isTrue_(pk.dpOn) || !dpBillPaid_(pk)) throw err_('Pelunasan baru bisa ditagih setelah DP lunas', 'STATE');
    if (readAll_('Tagihan').some(function (x) { return x.packId === pk.id && x.kind === 'pelunasan' && x.status !== BS.BATAL; })) throw err_('Pelunasan sudah ditagih', 'STATE');
    return billOut_(newBill_(pk, 'pelunasan', num_(pk.total) - num_(pk.dpAmount), u), u);
  });
}

/** Pusat: verifikasi & tentukan pajak. payload: {opId, id, rev, taxes} */
function hBillVerify_(p, ctx) {
  const u = ctx.user;
  return bOnce_(p.opId, u, function () {
    const b = getBill_(u, p.id);
    inStatus_(b, BS.VERIF);
    sameRev_(b, p);
    if (!accountOf_(b.ownerId)) throw err_('Nomor rekening ' + ((company_(b.ownerId) || {}).name || 'unit penagih') + ' belum diisi. Isi dulu di menu Rekening.', 'ACCOUNT');
    const now = Date.now(), set = bSet_(), pk = findBy_('Paket', 'id', b.packId);
    Object.assign(b, calcTax_(num_(b.amount), p.taxes));
    if (!b.no) b.no = docNumber_(set.invoicePattern, 'INV', b.ownerId, set.invoiceReset);
    Object.assign(b, { status: BS.SETUJU, verifiedAt: now, verifiedByName: u.name, dueDay: addWorkDays_(dayNum_(new Date(Number(now))), Math.max(1, num_(set.dueWorkDays) || 3), b.companyId), note: '', noteBy: '', remindDay: '', updatedAt: now });
    signAs_(b, 'pusat', u); unsign_(b, ['payer']);
    hist_(b, u, 'Diverifikasi Pusat', '');
    update_('Tagihan', b);
    bNotifyBill_(b, 'Tagihan masuk: ' + b.no, billLine_(pk, b) + ', jatuh tempo ' + bDay_(b.dueDay) + '. Invoice sudah tersedia, menunggu persetujuan Direktur.', ['approver', 'payer'], u.id);
    bNotifyBill_(b, 'Tagihan diverifikasi: ' + b.no, 'Total ' + rp_(b.total) + ' sudah diteruskan ke ' + ((company_(b.companyId) || {}).name || 'unit usaha') + '.', ['owner'], u.id);
    return billOut_(b, u);
  });
}
/** Layar bisa menampilkan versi lama saat tagihannya sudah direvisi: tolak supaya tidak memutuskan angka yang berbeda. */
function sameRev_(b, p) { if (p.rev !== undefined && num_(p.rev) !== num_(b.rev)) throw err_('Tagihan ini sudah direvisi (' + revLabel_(b.rev) + '). Muat ulang halaman.', 'STATE'); }

function toRevise_(b, u, note, by, act) {
  note = str_(note, 1000);
  if (!note) throw err_('Catatan wajib diisi', 'VALIDATION');
  Object.assign(b, { status: BS.REVISI, note: note, noteBy: by, dueDay: '', remindDay: '', updatedAt: Date.now() });
  hist_(b, u, act, note);
  update_('Tagihan', b);
}

/** payload: {opId, id, rev, act, note} */
function hBillAct_(p, ctx) {
  const u = ctx.user;
  return bOnce_(p.opId, u, function () {
    const b = getBill_(u, p.id), now = Date.now(), pk = findBy_('Paket', 'id', b.packId), nm = b.no || b.code;
    switch (p.act) {
      case 'return':        // Pusat → Unit Kerja
        need_(u.finRole === 'pusat', 'Hanya Unit Pusat yang bisa mengembalikan tagihan');
        inStatus_(b, BS.VERIF); sameRev_(b, p);
        toRevise_(b, u, p.note, 'Pusat', 'Dikembalikan Pusat');
        bNotifyBill_(b, 'Tagihan dikembalikan: ' + nm, 'Catatan Pusat: ' + b.note, ['owner'], u.id);
        break;
      case 'recall':        // Pusat menarik kembali sebelum disetujui Direktur (mis. salah persentase pajak)
        need_(u.finRole === 'pusat', 'Hanya Unit Pusat yang bisa menarik kembali tagihan');
        inStatus_(b, BS.SETUJU, b.status === BS.BAYAR ? 'Tagihan sudah disetujui Direktur, tidak bisa ditarik kembali' : '');
        Object.assign(b, { status: BS.VERIF, dueDay: '', remindDay: '', updatedAt: now });
        unsign_(b, ['pusat', 'payer']);
        hist_(b, u, 'Ditarik kembali Pusat', p.note); update_('Tagihan', b);
        bNotifyBill_(b, 'Tagihan ditarik kembali: ' + nm, 'Sedang diperiksa ulang oleh Pusat.', ['approver', 'payer', 'owner'], u.id);
        break;
      case 'approve':       // Direktur Unit Usaha
        need_(bApproverDir_(u, b), 'Hanya Direktur unit usaha yang bisa menyetujui');
        inStatus_(b, BS.SETUJU); sameRev_(b, p);
        if (p.total !== undefined && num_(p.total) !== num_(b.total)) throw err_('Nilai tagihan ini baru saja diperbarui Pusat. Muat ulang halaman.', 'STATE');
        Object.assign(b, { status: BS.BAYAR, approvedAt: now, approvedByName: u.name, updatedAt: now });
        signAs_(b, 'payer', u);
        hist_(b, u, 'Disetujui', p.note); update_('Tagihan', b);
        bNotifyBill_(b, 'Tagihan disetujui: ' + nm, 'Silakan bayar ' + rp_(b.total) + ' lalu unggah buktinya, paling lambat ' + bDay_(b.dueDay) + '.', ['payer'], u.id);
        bNotifyBill_(b, 'Tagihan disetujui: ' + nm, 'Disetujui ' + u.name + '. Menunggu pembayaran.', ['owner'], u.id);
        break;
      case 'appeal': {      // Direktur Unit Usaha → banding
        need_(bApproverDir_(u, b), 'Hanya Direktur unit usaha yang bisa mengajukan banding');
        inStatus_(b, BS.SETUJU); sameRev_(b, p);
        const pay = (company_(b.approverId) || {}).name || 'unit usaha';
        toRevise_(b, u, p.note, pay, 'Banding dari ' + pay);
        bNotifyBill_(b, 'Banding tagihan: ' + nm, 'Catatan ' + pay + ': ' + b.note, ['owner', 'pusat'], u.id);
        break;
      }
      case 'paid':          // Unit Kerja menyatakan lunas
        need_(bOwnerAdmin_(u, b), 'Hanya admin unit penagih yang bisa menyatakan lunas');
        inStatus_(b, BS.CEK, b.status === BS.LUNAS ? 'Tagihan sudah lunas' : 'Belum ada bukti bayar dari unit usaha');
        if (p.confirm !== true) throw err_('Pastikan dana sudah masuk ke rekening', 'VALIDATION');
        Object.assign(b, { status: BS.LUNAS, paidAt: now, paidByName: u.name, updatedAt: now });
        hist_(b, u, 'Lunas', p.note); update_('Tagihan', b);
        if (b.kind === 'pelunasan') { pk.status = 'lunas'; pk.updatedAt = now; update_('Paket', pk); }
        bNotifyBill_(b, KIND_LABEL[b.kind] + ' lunas: ' + nm, rp_(b.total) + ' sudah diterima.', ['payer', 'approver', 'pusat'], u.id);
        break;
      case 'reject':        // bukti tidak sesuai
        need_(bOwnerAdmin_(u, b), 'Hanya admin unit penagih yang bisa mengembalikan bukti bayar');
        inStatus_(b, BS.CEK);
        if (!str_(p.note)) throw err_('Catatan wajib diisi', 'VALIDATION');
        Object.assign(b, { status: BS.BAYAR, returnNote: str_(p.note, 1000), updatedAt: now });
        hist_(b, u, 'Bukti bayar dikembalikan', p.note); update_('Tagihan', b);
        bNotifyBill_(b, 'Bukti bayar dikembalikan: ' + nm, 'Catatan: ' + b.returnNote, ['payer'], u.id);
        break;
      case 'cancel': {      // update-93: seluruh paket (DP + Pelunasan) batal sekaligus; pekerjaannya kembali ke Siap Ditagih
        const who = billCancelBy_(pk);
        if (!who) throw err_('Tagihan ini sudah dibatalkan', 'STATE');
        need_(who === 'pusat' ? u.finRole === 'pusat' : who === 'owner' ? bOwnerAdmin_(u, b) : bApproverDir_(u, b), 'Tagihan ini hanya bisa dibatalkan oleh ' + billCancelWho_(pk, who));
        const all = packBills_(pk);
        // tagihan yang sedang dibuka disimpan terakhir supaya hasil kirim balik memuat status terbaru
        all.filter(function (x) { return x.id !== b.id; }).concat([b]).forEach(function (x) {
          x.status = BS.BATAL; x.updatedAt = now; x.remindDay = '';
          hist_(x, u, 'Dibatalkan', ''); update_('Tagihan', x);
        });
        pk.status = 'batal'; pk.updatedAt = now; update_('Paket', pk);
        bNotifyBill_(b, 'Tagihan dibatalkan: ' + nm, billLine_(pk, b).replace(/ Rp [\d.]+/, '') + '. Dibatalkan oleh ' + u.name + '.', all.some(function (x) { return x.no; }) ? ['owner', 'pusat', 'approver', 'payer'] : ['owner', 'pusat'], u.id);
        break;
      }
      case 'reopen':        // Pusat membatalkan status lunas
        need_(u.finRole === 'pusat', 'Hanya Unit Pusat yang bisa membatalkan status lunas');
        inStatus_(b, BS.LUNAS);
        if (!str_(p.note)) throw err_('Alasan wajib diisi', 'VALIDATION');
        if (b.kind === 'dp' && readAll_('Tagihan').some(function (x) { return x.packId === pk.id && x.kind === 'pelunasan' && x.status !== BS.BATAL; })) throw err_('Pelunasannya sudah ditagih, status DP tidak bisa dibuka lagi', 'STATE');
        Object.assign(b, { status: BS.CEK, paidAt: '', paidByName: '', updatedAt: now });
        hist_(b, u, 'Status lunas dibatalkan Pusat', p.note); update_('Tagihan', b);
        if (pk.status === 'lunas') { pk.status = 'aktif'; pk.updatedAt = now; update_('Paket', pk); }
        bNotifyBill_(b, 'Status lunas dibatalkan: ' + nm, 'Alasan: ' + str_(p.note, 300), ['owner', 'payer'], u.id);
        break;
      default: throw err_('Aksi tidak dikenal');
    }
    log_(u.id, 'bill.' + p.act, nm);
    return billOut_(b, u);
  });
}

/** Direktur Unit Kerja membuka / menutup penagihan pekerjaan yang masih Proses. payload: {requestId, on} */
function hUnlock_(p, ctx) {
  const u = ctx.user;
  return bLock_(function () {
    const r = findBy_('Requests', 'id', str_(p.requestId, 60));
    if (!r) throw err_('Pekerjaan tidak ditemukan');
    need_(u.finRole === 'direktur' && u.companyId === r.ownerId, 'Hanya Direktur Unit Kerja yang bisa membuka tagihan');
    const x = findBy_('BukaTagihan', 'requestId', r.id);
    if (p.on) {
      if (r.status !== ST.PROSES && r.status !== ST.KEMBALI) throw err_('Hanya pekerjaan berstatus Proses yang perlu dibuka', 'STATE');
      if (!x) {
        insert_('BukaTagihan', { requestId: r.id, ownerId: r.ownerId, byId: u.id, byName: u.name, at: Date.now() });
        bNotify_(bUsers_(r.ownerId, 'admin'), 'Tagihan dibuka: ' + r.clientName, r.serviceName + ' sudah bisa ditagih walaupun masih Proses.', 'ready', u.id);
      }
    } else if (x) {
      if (billedMap_()[r.id]) throw err_('Pekerjaan ini sudah ditagih', 'STATE');
      deleteRows_('BukaTagihan', [x]);
    }
    log_(u.id, p.on ? 'unlock' : 'lock', r.code);
    return true;
  });
}

/* ---------- Bukti bayar ---------- */
function bFolder_(sub) {
  const c = pstUnit_();
  let root;
  try { root = DriveApp.getFolderById(c.driveFolderId); } catch (e) { throw err_('Folder Drive keuangan tidak bisa dibuka. Hubungi Superadmin.', 'VALIDATION'); }
  const it = root.getFoldersByName(sub);
  return it.hasNext() ? it.next() : root.createFolder(sub);
}

/** Simpan berkas keuangan di folder Unit Pusat (milik akun Pusat bila Penyimpan terpasang). Mengembalikan ID berkas. */
function bStore_(blob, name, sub) {
  const c = pstUnit_();
  return c.storeUrl ? storePut_(c.id, blob, name, sub).id : bFolder_(sub).createFile(blob.setName(name)).getId();
}

/** payload: {opId, id, files: [{name, mime, data}], note} — maks. 3 berkas × 5 MB */
function hBillProof_(p, ctx) {
  const u = ctx.user, files = (Array.isArray(p.files) ? p.files : []).slice(0, 3);
  if (!files.length) throw err_('Pilih berkas bukti bayar', 'VALIDATION');
  const saved = files.map(function (f) {
    if (!/^(image\/(png|jpe?g|webp|heic)|application\/pdf)$/.test(String(f.mime))) throw err_('Bukti bayar harus berupa foto atau PDF', 'VALIDATION');
    const bytes = Utilities.base64Decode(String(f.data || ''));
    if (bytes.length > 5 * 1024 * 1024) throw err_('Ukuran berkas maksimal 5 MB', 'VALIDATION');
    return { name: str_(f.name, 120) || 'bukti', mime: f.mime, bytes: bytes };
  });
  const id = once_(p.opId, function () {
    const chk = function () { const x = getBill_(u, p.id); need_(bPayerAdmin_(u, x), 'Hanya admin unit usaha yang bisa mengunggah bukti bayar'); inStatus_(x, BS.BAYAR); return x; };
    const b0 = chk(), up = [];
    // berkas disimpan ke Drive dulu, di luar giliran, supaya pengguna lain tidak ikut menunggu unggahan
    try {
      saved.forEach(function (f) { const nm = b0.no.replace(/[\\/]/g, '-') + ' - ' + f.name; up.push(bStore_(Utilities.newBlob(f.bytes, f.mime, nm), nm, 'Bukti Bayar')); });
      return bLock_(function () {
        const b = chk();
        const now = Date.now();
        const list = up.map(function (f, i) { return { id: f, name: saved[i].name, mime: saved[i].mime }; });
        Object.assign(b, { status: BS.CEK, proofs: list, proofAt: now, proofByName: u.name, proofNote: str_(p.note, 500), returnNote: '', account: accountOf_(b.ownerId) || '', updatedAt: now });
        hist_(b, u, 'Bukti bayar diunggah', p.note);
        update_('Tagihan', b);
        bNotifyBill_(b, 'Bukti bayar masuk: ' + b.no, KIND_LABEL[b.kind] + ' ' + rp_(b.total) + '. Periksa rekening lalu nyatakan lunas.', ['owner'], u.id);
        return b.id;
      });
    } catch (e) { up.forEach(trashFile_); throw e; }
  });
  return billOut_(getBill_(u, id), u);
}

/** payload: {id, format: 'pdf' | 'docx'} → invoice; {id, fileId} → bukti bayar. */
function hBillFile_(p, ctx) {
  const b = getBill_(ctx.user, p.id);
  if (p.fileId) {
    const f = parseJson_(b.proofs, []).find(function (x) { return x.id === p.fileId; });
    if (!f) throw err_('Berkas tidak ditemukan');
    let file = null;
    try { file = DriveApp.getFileById(f.id); if (file.isTrashed()) file = null; } catch (e) { file = null; }
    if (!file) throw err_('Berkas sudah dihapus dari Drive Unit Pusat', 'GONE');
    return { name: f.name, mime: f.mime, data: Utilities.base64Encode(file.getBlob().getBytes()) };
  }
  if (!b.no || b.status === BS.VERIF || b.status === BS.REVISI || b.status === BS.BATAL) throw err_('Invoice tersedia setelah diverifikasi Pusat', 'STATE');
  return invoiceFile_(b, p.format === 'docx' ? 'docx' : 'pdf');
}

/* ---------- Rekening Unit Kerja (diisi Pusat) ---------- */
function accountOf_(companyId) {
  const a = findBy_('Rekening', 'companyId', companyId);
  return a && a.number ? { bank: a.bank, number: String(a.number), holder: a.holder } : null;
}
function hAccountSave_(p, ctx) {
  const c = company_(str_(p.companyId, 60));
  if (!c || c.type !== 'kerja') throw err_('Unit Kerja tidak ditemukan');
  const bank = str_(p.bank, 60), number = str_(p.number, 40).replace(/[^\d -]/g, ''), holder = str_(p.holder, 100);
  if (!bank || !/\d{5,}/.test(number.replace(/\D/g, '')) || !holder) throw err_('Isi nama bank, nomor rekening, dan nama pemilik', 'VALIDATION');
  return bLock_(function () {
    const row = findBy_('Rekening', 'companyId', c.id);
    const rec = { companyId: c.id, bank: bank, number: "'" + number, holder: holder, updatedAt: Date.now(), updatedByName: ctx.user.name };
    if (row) { Object.assign(row, rec); update_('Rekening', row); } else insert_('Rekening', rec);
    log_(ctx.user.id, 'bill.account', c.code);
    bNotify_(bUsers_(c.id, 'admin').concat(bUsers_(c.id, 'dir')), 'Rekening unit diperbarui', bank + ' ' + number + ' a.n. ' + holder + '. Hubungi Pusat bila tidak sesuai.', 'bills', ctx.user.id);
    return accountOf_(c.id);
  });
}

/* ---------- Data keluar ---------- */
const _st = { src: null, map: {} };
function reqStatus_() {
  const src = readAll_('Requests');
  if (_st.src !== src) { _st.src = src; _st.map = {}; src.forEach(function (r) { _st.map[r.id] = r.status; }); }
  return _st.map;
}
function billOut_(b, u) {
  const pk = findBy_('Paket', 'id', b.packId) || {}, st = reqStatus_();
  const dpB = isTrue_(pk.dpOn) ? readAll_('Tagihan').find(function (x) { return x.packId === pk.id && x.kind === 'dp' && x.status !== BS.BATAL; }) : null;
  const open = b.status === BS.SETUJU || b.status === BS.BAYAR;
  const out = {
    id: b.id, code: b.code, no: b.no || '', packId: b.packId, kind: b.kind, ownerId: b.ownerId, companyId: b.companyId, approverId: b.approverId,
    jobs: jobsOf_(pk).map(function (j) { return Object.assign({}, j, { status: st[j.requestId] || '' }); }),
    // rincian paket untuk pratinjau hitungan DP & Pelunasan
    pack: { total: num_(pk.total), dpOn: isTrue_(pk.dpOn), dpAmount: num_(pk.dpAmount), dpNote: pk.dpNote || '', rest: num_(pk.total) - (isTrue_(pk.dpOn) ? num_(pk.dpAmount) : 0), status: pk.status,
      dpTotal: dpB ? num_(dpB.total) : 0, dpStatus: dpB ? dpB.status : '', dpId: dpB ? dpB.id : '' },
    amount: num_(b.amount), taxes: parseJson_(b.taxes, []), taxTotal: num_(b.taxTotal), total: num_(b.total), status: b.status, rev: num_(b.rev), note: b.note || '', noteBy: b.noteBy || '',
    createdByName: b.createdByName, createdAt: num_(b.createdAt), updatedAt: num_(b.updatedAt), verifiedAt: num_(b.verifiedAt), verifiedByName: b.verifiedByName || '',
    dueDay: num_(b.dueDay), late: open && b.dueDay ? lateDays_(num_(b.dueDay), b.companyId) : 0, approvedAt: num_(b.approvedAt), approvedByName: b.approvedByName || '',
    proofs: parseJson_(b.proofs, []), proofAt: num_(b.proofAt), proofByName: b.proofByName || '', proofNote: b.proofNote || '', returnNote: b.returnNote || '',
    cancelBy: b.status === BS.BATAL ? '' : billCancelBy_(pk), account: b.status === BS.CEK || b.status === BS.LUNAS ? parseJson_(b.account, null) : accountOf_(b.ownerId), paidAt: num_(b.paidAt), paidByName: b.paidByName || '', history: parseJson_(b.history, [])
  };
  // unit usaha: angka yang belum diverifikasi Pusat tidak ditampilkan, begitu pula catatan antara Pusat dan Unit Kerja
  if (u && u.finRole !== 'pusat' && u.companyId !== b.ownerId) {
    out.history = out.history.filter(function (h) { return h.act !== 'Dikembalikan Pusat'; });
    if (b.status === BS.VERIF || b.status === BS.REVISI || (b.status === BS.BATAL && !num_(b.dueDay))) {   // batal setelah diverifikasi: nilainya tetap tampil
      out.hidden = true;
      Object.assign(out, { amount: 0, taxes: [], taxTotal: 0, total: 0, note: b.noteBy === 'Pusat' ? '' : out.note });
      out.jobs = out.jobs.map(function (j) { return Object.assign({}, j, { amount: 0 }); });
      Object.assign(out.pack, { total: 0, dpAmount: 0, rest: 0, dpNote: '' });
    }
  }
  return out;
}

/** Jumlah hari kerja yang sudah lewat sejak jatuh tempo (0 = belum lewat). */
function lateDays_(due, unitId) {
  const today = todayNum_();
  let c = 0;
  for (let n = due, i = 0; n < today && i < 1000; i++) { n = addDays_(n, 1); if (isWorkDay_(n, unitId)) c++; }
  return c;
}

/** Trigger harian 08.00: ingatkan admin & direktur unit usaha sekali sehari (hari kerja) selama tagihan lewat jatuh tempo dan bukti bayar belum ada. */
function billDueJob_() {
  const today = todayNum_();
  const list = readAll_('Tagihan').filter(function (b) { return (b.status === BS.SETUJU || b.status === BS.BAYAR) && num_(b.dueDay) && num_(b.dueDay) < today; }).map(function (b) { return b.id; });
  let n = 0;
  if (list.length) bLock_(function () {
    list.forEach(function (id) {
      const b = findBy_('Tagihan', 'id', id);
      if (!b || (b.status !== BS.SETUJU && b.status !== BS.BAYAR) || num_(b.remindDay) === today || !isWorkDay_(today, b.companyId)) return;
      const late = lateDays_(num_(b.dueDay), b.companyId);
      if (!late) return;
      b.remindDay = today; update_('Tagihan', b); n++;
      bNotifyBill_(b, 'Lewat jatuh tempo ' + late + ' hari: ' + b.no, KIND_LABEL[b.kind] + ' ' + rp_(b.total) + ' ke ' + ((company_(b.ownerId) || {}).name || '') + (b.status === BS.SETUJU ? '. Menunggu persetujuan Direktur.' : '. Mohon bayar dan unggah buktinya.'), ['payer', 'approver']);
    });
  });
  return n;
}

function rp_(n) {
  const s = String(Math.round(Math.abs(Number(n) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (Number(n) < 0 ? '-' : '') + 'Rp ' + s;
}

function terbilang_(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  const s = ['', 'satu', 'dua', 'tiga', 'empat', 'lima', 'enam', 'tujuh', 'delapan', 'sembilan', 'sepuluh', 'sebelas'];
  const t = function (x) {
    if (x < 12) return s[x];
    if (x < 20) return t(x - 10) + ' belas';
    if (x < 100) return t(Math.floor(x / 10)) + ' puluh ' + t(x % 10);
    if (x < 200) return 'seratus ' + t(x - 100);
    if (x < 1000) return t(Math.floor(x / 100)) + ' ratus ' + t(x % 100);
    if (x < 2000) return 'seribu ' + t(x - 1000);
    if (x < 1e6) return t(Math.floor(x / 1000)) + ' ribu ' + t(x % 1000);
    if (x < 1e9) return t(Math.floor(x / 1e6)) + ' juta ' + t(x % 1e6);
    if (x < 1e12) return t(Math.floor(x / 1e9)) + ' miliar ' + t(x % 1e9);
    return t(Math.floor(x / 1e12)) + ' triliun ' + t(x % 1e12);
  };
  const r = (n === 0 ? 'nol' : t(n)).replace(/\s+/g, ' ').trim();
  return r.charAt(0).toUpperCase() + r.slice(1) + ' rupiah';
}

function invoiceHtml_(b, pk) {
  const set = bSet_(), own = company_(b.ownerId) || {}, pay = company_(b.companyId) || {};
  const jobs = jobsOf_(pk), taxes = parseJson_(b.taxes, []), dpOn = isTrue_(pk.dpOn), acc = parseJson_(b.account, null) || accountOf_(b.ownerId);
  const td = 'padding:6px 8px;', r = 'text-align:right;white-space:nowrap;';
  const row = function (k, v, bold) { return '<tr><td style="' + td + (bold ? 'font-weight:bold' : 'color:#445') + '">' + k + '</td><td style="' + td + r + (bold ? 'font-weight:bold' : '') + '">' + v + '</td></tr>'; };
  const logo = '<img src="' + (set.kopLogo || B_LOGO) + '" style="height:58px">';
  const sign = function (g) {
    return '<td style="width:33%;vertical-align:top">' + esc_(g.title) + '<br><b>' + esc_(g.unit) + '</b><div style="height:96px;margin:6px 0">' + (g.img ? '<img src="' + g.img.data + '" style="max-height:96px;max-width:190px">' : '') + '</div>' + esc_(g.name || '(..............................)') + '</td>';
  };
  return '<html><head><meta charset="utf-8"><style>body{font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#1d2433;margin:28px 34px}table{border-collapse:collapse;width:100%}.box{border:1px solid #cfd8e6;padding:10px 12px}.mut{color:#667}</style></head><body>' +
    '<table><tr><td style="width:150px">' + logo + '</td><td><div style="font-size:17pt;font-weight:bold;color:#1e3a6e">' + esc_(set.kopName) + '</div><div class="mut" style="font-size:10pt">' + esc_(set.kopAddress) + '</div>' +
    '<div class="mut" style="font-size:10pt">' + [set.kopPhone && 'Telp. ' + esc_(set.kopPhone), set.kopEmail && esc_(set.kopEmail)].filter(Boolean).join(' · ') + '</div></td></tr></table>' +
    '<hr style="border:0;border-top:2px solid #1e3a6e;margin:10px 0 16px">' +
    '<div style="text-align:center;font-size:16pt;font-weight:bold">INVOICE ' + (b.kind === 'dp' ? 'DP' : 'PELUNASAN') + '</div><div style="text-align:center" class="mut">No. ' + esc_(b.no) + (num_(b.rev) ? ' · ' + revLabel_(b.rev) : '') + '</div><br>' +
    '<table><tr><td style="width:50%;vertical-align:top;padding-right:8px"><div class="box"><div class="mut" style="font-size:9.5pt">Kepada</div><b>' + esc_(pay.name || '-') + '</b><div class="mut" style="font-size:10pt">' + esc_(pay.address || '') + '</div></div></td>' +
    '<td style="width:50%;vertical-align:top;padding-left:8px"><div class="box"><table style="font-size:10.5pt"><tr><td class="mut">Tanggal tagihan</td><td style="text-align:right">' + bDay_(dayNum_(new Date(Number(b.verifiedAt)))) + '</td></tr>' +
    '<tr><td class="mut">Jatuh tempo</td><td style="text-align:right">' + bDay_(b.dueDay) + '</td></tr><tr><td class="mut">Penagih</td><td style="text-align:right">' + esc_(own.name || '-') + '</td></tr></table></div></td></tr></table><br>' +
    '<table style="border:1px solid #cfd8e6"><tr style="background:#eef3fa"><th style="' + td + 'text-align:left">Pekerjaan</th><th style="' + td + r + '">Tagihan</th></tr>' +
    jobs.map(function (j) { return '<tr><td style="' + td + 'border-top:1px solid #dde4ee"><b>' + esc_(j.clientName) + '</b><div class="mut" style="font-size:9.5pt">' + esc_(j.serviceName) + (j.summary ? ' · ' + esc_(j.summary) : '') + ' · ' + esc_(j.code) + '</div></td><td style="' + td + r + 'border-top:1px solid #dde4ee">' + rp_(j.amount) + '</td></tr>'; }).join('') + '</table>' +
    '<table style="margin-top:6px"><tr><td style="width:40%"></td><td><table>' + row('Jumlah pekerjaan', rp_(pk.total)) +
    (dpOn ? row(b.kind === 'dp' ? 'Ditagihkan sekarang: DP' : 'DP yang sudah ditagih', (b.kind === 'dp' ? '' : '− ') + rp_(pk.dpAmount)) : '') +
    (dpOn && b.kind === 'pelunasan' ? row('Sisa pelunasan', rp_(b.amount)) : '') +
    taxes.map(function (t) { return row(esc_(t.name) + ' ' + String(t.rate).replace('.', ',') + '%', (t.sign < 0 ? '− ' : '+ ') + rp_(t.amount)); }).join('') +
    '<tr><td colspan="2" style="border-top:2px solid #1e3a6e"></td></tr>' + row('Total yang dibayar', rp_(b.total), true) + '</table></td></tr></table>' +
    '<div class="box" style="margin-top:10px;font-size:10.5pt"><span class="mut">Terbilang:</span> <i>' + terbilang_(b.total) + '</i></div>' +
    (acc ? '<div class="box" style="margin-top:8px;font-size:10.5pt"><span class="mut">Transfer ke:</span> <b>' + esc_(acc.bank) + ' ' + esc_(acc.number) + '</b> a.n. ' + esc_(acc.holder) + '</div>' : '') +
    '<div class="mut" style="margin-top:8px;font-size:9.5pt">' + esc_(set.footNote) + '</div>' +
    '<table style="margin-top:28px;text-align:center;font-size:10.5pt"><tr>' + invoiceSigns_(b).map(sign).join('') + '</tr></table></body></html>';
}

/** Logo PSCorp (sama dengan logo aplikasi) sebagai kop bawaan invoice. */
const B_LOGO = 'data:image/png;base64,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';
function invoiceLogo_() {
  const k = String(bSet_().kopLogo || '') || B_LOGO;   // bawaan: logo PSCorp
  if (!/^data:image\/(png|jpe?g);base64,/.test(k)) return null;
  try { const bytes = Utilities.base64Decode(k.split(',')[1]), z = imgSize_(bytes); return z && z.w && z.h ? { bytes: bytes, w: z.w, h: z.h, ext: z.ext } : null; } catch (e) { return null; }
}

/** Isi invoice sebagai bagian-bagian .docx (A4). */
/** Tiga kolom tanda tangan: penagih, Unit Pusat, Direktur Unit Usaha. */
function invoiceSigns_(b) {
  const set = bSet_(), nm = function (id) { return (company_(id) || {}).name || ''; };
  return [['owner', set.signTitle, nm(b.ownerId)], ['pusat', 'Diverifikasi oleh,', (pstUnit_() || {}).name || 'Unit Pusat'], ['payer', 'Diterima oleh,', nm(b.approverId)]].map(function (x) {
    const s = signOf_(b, x[0]) || {};
    return { rid: 'rIdSign_' + x[0], title: x[1], unit: x[2], name: s.name || '', img: s.img || null, key: s.key || '' };
  });
}
function invoiceDocx_(b, pk, logo, signs) {
  signs = signs || invoiceSigns_(b);
  const set = bSet_(), own = company_(b.ownerId) || {}, pay = company_(b.companyId) || {}, W = 10206;
  const ac = '1D4E89', grey = 'CFD8E6', mute = '5B6472', light = 'EEF3FA';
  const T = function (t, o) { return wr_(t, Object.assign({ font: 'Arial', sz: 10, color: '1F2937' }, o || {})); };
  const jobs = jobsOf_(pk), taxes = parseJson_(b.taxes, []), dpOn = isTrue_(pk.dpOn), acc = parseJson_(b.account, null) || accountOf_(b.ownerId);
  let x = '';
  const kop = wp_(T(set.kopName, { b: true, sz: 16, color: ac }), { after: 20 }) + (set.kopAddress ? wp_(T(set.kopAddress, { sz: 9, color: mute })) : '') +
    (set.kopPhone || set.kopEmail ? wp_(T([set.kopPhone ? 'Telp. ' + set.kopPhone : '', set.kopEmail].filter(Boolean).join('   ·   '), { sz: 9, color: mute })) : '');
  if (logo) { const h = 1.7, w = Math.min(4, h * logo.w / logo.h); x += wt_([2500, W - 2500], [[wc_(wp_(wimg_('rIdLogo', w, w * logo.h / logo.w)), { w: 2500, borders: { bottom: ac }, bsz: 14 }), wc_(kop, { w: W - 2500, borders: { bottom: ac }, bsz: 14 })]], { mar: [0, 0, 100, 0] }); }
  else x += wt_([W], [[wc_(kop, { w: W, borders: { bottom: ac }, bsz: 14 })]], { mar: [0, 0, 100, 0] });
  x += wp_(T('INVOICE ' + (b.kind === 'dp' ? 'DP' : 'PELUNASAN'), { b: true, sz: 17 }), { al: 'center', before: 240, after: 20 });
  x += wp_(T('No. ' + b.no + (num_(b.rev) ? '  ·  ' + revLabel_(b.rev) : ''), { sz: 9.5, color: mute }), { al: 'center', after: 200 });
  const kv = function (k, v) { return wp_(T(k + ': ', { sz: 9.5, color: mute }) + T(v, { sz: 9.5, b: true }), { after: 30 }); };
  const half = Math.floor(W / 2);
  x += wt_([half, W - half], [[wc_(wp_(T('Kepada', { sz: 9, color: mute })) + wp_(T(pay.name || '-', { b: true, sz: 11 })) + (pay.address ? wp_(T(pay.address, { sz: 9, color: mute })) : ''), { w: half, vAlign: 'top' }),
    wc_(kv('Tanggal tagihan', bDay_(dayNum_(new Date(Number(b.verifiedAt))))) + kv('Jatuh tempo', bDay_(b.dueDay)) + kv('Penagih', own.name || '-'), { w: W - half, vAlign: 'top' })]], { border: grey, mar: [90, 140, 70, 140] });
  x += wp_('', { after: 140 });
  const a = 560, c = 2500, m = W - a - c;
  x += wt_([a, m, c], [{ header: true, cells: [wc_(wp_(T('No', { b: true, color: 'FFFFFF' }), { al: 'center' }), { w: a, fill: ac }), wc_(wp_(T('Pekerjaan', { b: true, color: 'FFFFFF' })), { w: m, fill: ac }), wc_(wp_(T('Tagihan', { b: true, color: 'FFFFFF' }), { al: 'right' }), { w: c, fill: ac })] }]
    .concat(jobs.map(function (j, i) {
      return [wc_(wp_(T(i + 1), { al: 'center' }), { w: a }), wc_(wp_(T(j.clientName, { b: true })) + wp_(T([j.serviceName, j.summary, j.code].filter(Boolean).join(' · '), { sz: 8.5, color: mute })), { w: m }), wc_(wp_(T(rp_(j.amount)), { al: 'right' }), { w: c })];
    })), { border: grey, mar: [70, 110, 70, 110] });
  x += wp_('', { after: 60 });
  const lines = [['Jumlah pekerjaan', rp_(pk.total)]];
  if (dpOn) lines.push(b.kind === 'dp' ? ['DP ditagihkan', rp_(pk.dpAmount)] : ['DP yang sudah dibayar', '− ' + rp_(pk.dpAmount)]);
  if (dpOn && b.kind === 'pelunasan') lines.push(['Sisa pelunasan', rp_(b.amount)]);
  taxes.forEach(function (t) { lines.push([t.name + ' ' + String(t.rate).replace('.', ',') + '%', (t.sign < 0 ? '− ' : '+ ') + rp_(t.amount)]); });
  const s1 = W - 6200, s2 = 3700, s3 = 2500;
  x += wt_([s1, s2, s3], lines.map(function (l) { return [wc_(wp_(''), { w: s1 }), wc_(wp_(T(l[0], { color: '374151' })), { w: s2 }), wc_(wp_(T(l[1]), { al: 'right' }), { w: s3 })]; })
    .concat([[wc_(wp_(''), { w: s1 }), wc_(wp_(T('Total yang dibayar', { b: true, sz: 11 })), { w: s2, fill: light, borders: { top: ac }, bsz: 12 }), wc_(wp_(T(rp_(b.total), { b: true, sz: 11 }), { al: 'right' }), { w: s3, fill: light, borders: { top: ac }, bsz: 12 })]]), { mar: [50, 110, 50, 110] });
  x += wp_('', { after: 100 });
  const box = [[wc_(wp_(T('Terbilang: ', { sz: 9.5, color: mute }) + T(terbilang_(b.total), { sz: 9.5, i: true })), { w: W })]];
  if (acc) box.push([wc_(wp_(T('Transfer ke: ', { sz: 9.5, color: mute }) + T(acc.bank + ' ' + acc.number, { b: true }) + T(' a.n. ' + acc.holder)), { w: W })]);
  x += wt_([W], box, { border: grey, mar: [90, 140, 90, 140] });
  if (set.footNote) x += wp_(T(set.footNote, { sz: 8.5, color: mute }), { before: 100 });
  x += wp_('', { after: 220 });
  const w3 = Math.floor(W / 3), cell = function (g) {
    let pic = wp_('', { after: 1300, keep: true });
    if (g.img) { const k = Math.min(4.6 / g.img.w, 2.6 / g.img.h); pic = wp_(wimg_(g.rid, g.img.w * k, g.img.h * k), { al: 'center', before: 60, after: 60, keep: true }); }
    return wc_(wp_(T(g.title), { al: 'center', keep: true }) + wp_(T(g.unit, { b: true }), { al: 'center', keep: true }) + pic + wp_(T(g.name || '(..............................)', { u: !!g.name }), { al: 'center' }), { w: w3, vAlign: 'top' });
  };
  x += wt_([w3, w3, w3], [signs.map(cell)], { mar: [0, 60, 0, 60] });
  const sect = '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="800" w:right="850" w:bottom="800" w:left="850" w:header="400" w:footer="300" w:gutter="0"/></w:sectPr>';
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return { images: signs.filter(function (g) { return g.img; }).map(function (g) { return { rid: g.rid, bytes: g.img.bytes, ext: g.img.ext }; }), document: xml + '<w:document ' + W_NS + '><w:body>' + x + sect + '</w:body></w:document>',
    footer: xml + '<w:ftr ' + W_NS + '>' + wp_(T('Dibuat otomatis oleh aplikasi ' + set.appName + '.', { sz: 7.5, color: '9CA3AF' }), { al: 'center' }) + '</w:ftr>' };
}

/** Invoice PDF / Word sebuah tagihan. Dibuat saat pertama kali diminta, lalu dipakai ulang selama verifikasinya sama. */
function invoiceFile_(b, fmt) {
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', sg = invoiceSigns_(b), key = [b.verifiedAt, b.approvedAt || 0].concat(sg.map(function (s) { return s.key; })).join('|');
  const base = b.no.replace(/[\\/]/g, '-') + (num_(b.rev) ? '-' + revLabel_(b.rev) : ''), out = fmt === 'docx' ? { name: base + '.docx', mime: DOCX } : { name: base + '.pdf', mime: 'application/pdf' };
  const have = parseJson_(b.files, {});
  if (have.key === key && have[fmt]) {
    try { const f = DriveApp.getFileById(have[fmt]); if (!f.isTrashed()) { out.data = Utilities.base64Encode(f.getBlob().getBytes()); return out; } } catch (e) { /* buat ulang */ }
  }
  const pk = findBy_('Paket', 'id', b.packId), logo = invoiceLogo_();
  const docx = docxBlob_(invoiceDocx_(b, pk, logo, sg), logo, base + '.docx');
  let blob = docx;
  if (fmt !== 'docx') {
    try { blob = docxToPdf_(docx, stagingFolder_(), base); }
    catch (e) { console.warn('docx→pdf: ' + e.message); blob = HtmlService.createHtmlOutput(invoiceHtml_(b, pk)).getAs('application/pdf'); }
  }
  out.data = Utilities.base64Encode(blob.getBytes());
  let file = '';
  try { file = bStore_(blob, out.name, 'Invoice'); } catch (e) { console.warn('simpan invoice: ' + e.message); return out; }   // tetap bisa diunduh
  try {
    withLock_(function () {
      const row = findBy_('Tagihan', 'id', b.id);
      if (!row || String(row.verifiedAt) !== String(b.verifiedAt) || String(row.approvedAt || 0) !== String(b.approvedAt || 0)) return trashFile_(file);
      const cur = parseJson_(row.files, {}), nf = cur.key === key ? cur : { key: key };
      if (cur !== nf) ['pdf', 'docx'].forEach(function (k) { if (cur[k]) trashFile_(cur[k]); });   // versi sebelum tanda tangan lengkap
      nf[fmt] = file; row.files = JSON.stringify(nf);
      sheet_('Tagihan').getRange(row._row, SHEETS.Tagihan.indexOf('files') + 1, 1, 1).setValues([[row.files]]);   // tanpa membangunkan semua aplikasi
    });
  } catch (e) { console.warn('simpan invoice: ' + e.message); }
  return out;
}

/**
 * Report.gs — laporan berdasarkan TANGGAL TAGIHAN (hari diverifikasi Pusat / masuk ke unit usaha).
 * Cakupan: Pusat semua unit; unit kerja sebagai penagih; unit usaha sebagai tertagih.
 */
const REPORT_ST = [BS.SETUJU, BS.BAYAR, BS.CEK, BS.LUNAS];

/** p: {from, to} yyyymmdd; kosong = tanpa batas. */
function bReport_(u, p) {
  const from = num_(p.from) || 0, to = num_(p.to) || 99999999;
  const bills = readAll_('Tagihan').filter(function (b) {
    if (REPORT_ST.indexOf(b.status) < 0 || !canSeeBill_(u, b)) return false;
    const d = dayNum_(new Date(Number(b.verifiedAt))); return d >= from && d <= to;
  });
  const packs = {}; readAll_('Paket').forEach(function (k) { packs[k.id] = k; });
  const sum = { count: 0, total: 0, paid: 0, left: 0, late: 0 }, own = {}, pay = {}, svc = {}, tax = {};
  const add = function (m, k, name, b, val, paid) {
    const x = m[k] = m[k] || { id: k, name: name, count: 0, total: 0, paid: 0, left: 0 };
    x.count++; x.total += val; if (paid) x.paid += val; else x.left += val;
  };
  const cn = function (id) { return (company_(id) || {}).name || id; };
  bills.forEach(function (b) {
    const paid = b.status === BS.LUNAS, t = num_(b.total);
    add({ s: sum }, 's', '', b, t, paid);
    if (!paid && (b.status === BS.SETUJU || b.status === BS.BAYAR) && lateDays_(num_(b.dueDay), b.companyId)) sum.late++;
    add(own, b.ownerId, cn(b.ownerId), b, t, paid);
    add(pay, b.companyId, cn(b.companyId), b, t, paid);
    // nilai per layanan: bagian tagihan ini dibagi menurut nominal pekerjaan (sebelum pajak); pembulatan masuk ke pekerjaan terakhir
    const jobs = jobsOf_(packs[b.packId] || {}), all = sumJobs_(jobs); let used = 0;
    jobs.forEach(function (j, i) { const v = i === jobs.length - 1 ? num_(b.amount) - used : Math.round(num_(b.amount) * num_(j.amount) / all); used += v; add(svc, j.serviceName, j.serviceName, b, v, paid); });
    parseJson_(b.taxes, []).forEach(function (x) { const k = x.name.toUpperCase() + (x.sign < 0 ? '-' : '+'), y = tax[k] = tax[k] || { name: x.name, sign: x.sign, total: 0, count: 0 }; y.total += num_(x.amount); y.count++; });
  });
  const arr = function (m) { return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.total - a.total; }); };
  return { sum: sum, owners: arr(own), payers: arr(pay), services: arr(svc), taxes: arr(tax), bills: bills, packs: packs };
}
function hBillReport_(p, ctx) { const d = bReport_(ctx.user, p || {}); delete d.bills; delete d.packs; return d; }

function hBillExport_(p, ctx) {
  const u = ctx.user, d = bReport_(u, p || {}), cn = function (id) { return (company_(id) || {}).name || id; };
  const names = d.taxes.map(function (t) { return t.name + (t.sign < 0 ? ' (−)' : ' (+)'); });
  const bills = [['No. invoice', 'Versi', 'Jenis', 'Penagih', 'Tertagih', 'Pekerjaan', 'Sebelum pajak'].concat(names, ['Total', 'Status', 'Tanggal tagihan', 'Jatuh tempo', 'Lunas'])];
  const jobs = [['No. invoice', 'Jenis', 'Kode pekerjaan', 'Klien', 'Layanan', 'Rincian', 'Penagih', 'Tertagih', 'Nominal pekerjaan', 'Status tagihan']];
  d.bills.forEach(function (b) {
    const tx = parseJson_(b.taxes, []), js = jobsOf_(d.packs[b.packId] || {});
    bills.push([b.no, revLabel_(b.rev), KIND_LABEL[b.kind], cn(b.ownerId), cn(b.companyId), js.length, num_(b.amount)].concat(d.taxes.map(function (t) {
      return tx.reduce(function (a, x) { return a + (x.name.toUpperCase() === t.name.toUpperCase() && x.sign === t.sign ? x.sign * num_(x.amount) : 0); }, 0);
    }), [num_(b.total), BS_LABEL[b.status], bDay_(dayNum_(new Date(Number(b.verifiedAt)))), bDay_(b.dueDay), b.paidAt ? bDay_(dayNum_(new Date(Number(b.paidAt)))) : '']));
    js.forEach(function (j) { jobs.push([b.no, KIND_LABEL[b.kind], j.code, j.clientName, j.serviceName, j.summary || '', cn(b.ownerId), cn(b.companyId), num_(j.amount), BS_LABEL[b.status]]); });
  });
  const tab = function (list) { return [['Nama', 'Jumlah tagihan', 'Ditagihkan', 'Dibayar', 'Belum dibayar']].concat(list.map(function (x) { return [x.name, x.count, x.total, x.paid, x.left]; })); };
  const taxes = [['Pajak', 'Jenis', 'Jumlah tagihan', 'Nominal']].concat(d.taxes.map(function (t) { return [t.name, t.sign < 0 ? 'Dikurangi' : 'Ditambah', t.count, t.total]; }));
  return xlsx_('Laporan Tagihan.xlsx', [{ name: 'Tagihan', rows: bills }, { name: 'Pekerjaan', rows: jobs }, { name: 'Per unit kerja', rows: tab(d.owners) }, { name: 'Per unit usaha', rows: tab(d.payers) },
    { name: 'Per layanan (sblm pajak)', rows: tab(d.services) }, { name: 'Pajak', rows: taxes }]);
}
