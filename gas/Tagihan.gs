/**
 * Tagihan.gs — modul Keuangan: tagihan internal antarunit (update-82).
 * Data & berkas disimpan di Spreadsheet dan folder Drive milik Unit Pusat (diisi Superadmin di Organisasi → Unit Pusat).
 * Selama belum diisi, seluruh modul tersembunyi. Superadmin tidak punya akses, termasuk saat me-remote akun lain.
 */
const PST_TABLES = ['Paket', 'Tagihan', 'Rekening', 'BukaTagihan', 'FinSettings', 'FinCounters', 'FinSigns', 'Dana'];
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
const SIGN_ROLES = ['fin_uk', 'admin_uk', 'dir_uk', 'dir_uu', 'dir_pst', 'fin_pst'];   // dir_uk: Surat Persetujuan (update-98)
function signRow_(userId) { const r = findBy_('Signs', 'userId', userId); return r && r.data ? r : null; }
function hSignGet_(p) { const r = signRow_(str_(p.id, 40)); return { data: r ? r.data : '' }; }
/** Superadmin: pasang / hapus gambar. payload: {id, data: 'data:image/…' | ''} */
function hSignSave_(p, ctx) {
  const u = getUser_(str_(p.id, 40)), data = String(p.data || '');
  if (!u) throw err_('Akun tidak ditemukan');
  if (data && SIGN_ROLES.indexOf(u.role) < 0) throw err_('Peran ini tidak menandatangani surat', 'VALIDATION');
  if (data && (data.length > 45000 || !/^data:image\/(png|jpeg);base64,/.test(data))) throw err_('Gambar tanda tangan tidak valid atau terlalu besar', 'VALIDATION');
  withLock_(function () {
    const r = findBy_('Signs', 'userId', u.id), row = { userId: u.id, data: data, updatedAt: Date.now() };
    if (r) { Object.assign(r, row); update_('Signs', r); } else if (data) insert_('Signs', row);
  });
  log_(ctx.user.id, data ? 'sign_save' : 'sign_delete', u.username);
  // pemiliknya tahu bila gambar tanda tangannya dipasang, diganti, atau dihapus
  notifyUsers_([u.id], data ? 'Tanda tangan Anda diperbarui' : 'Tanda tangan Anda dihapus', 'Dipakai di invoice dan surat yang Anda proses. Dipasang oleh ' + ctx.user.name + '. Hubungi Superadmin bila tidak sesuai.', '');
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

function docNumber_(pattern, kind, ownerId, reset, at) {
  const ROM = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const c = company_(ownerId) || {}, d = ymd_(at || Date.now()), y = d.slice(0, 4), mm = d.slice(5, 7);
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
        receiptNo_(b);
        hist_(b, u, 'Lunas', p.note); update_('Tagihan', b);
        if (b.kind === 'pelunasan') { pk.status = 'lunas'; pk.updatedAt = now; update_('Paket', pk); }
        bNotifyBill_(b, KIND_LABEL[b.kind] + ' lunas: ' + nm, rp_(b.total) + ' sudah diterima. Kuitansi ' + receiptNo_(b) + ' tersedia di halaman tagihan.', ['payer', 'approver', 'pusat'], u.id);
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
        { const f = parseJson_(b.files, {}); if (f.kw && f.kw.id) { trashFile_(f.kw.id); f.kw = { no: f.kw.no }; b.files = JSON.stringify(f); } }   // kuitansinya ditarik, nomornya tetap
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

/** payload: {id, format: 'pdf' | 'docx'} → invoice; {id, doc: 'kuitansi'} → kuitansi; {id, fileId} → bukti bayar. */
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
  if (p.doc === 'kuitansi') return receiptFile_(b);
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
    cancelBy: b.status === BS.BATAL ? '' : billCancelBy_(pk), account: b.status === BS.CEK || b.status === BS.LUNAS ? parseJson_(b.account, null) : accountOf_(b.ownerId), paidAt: num_(b.paidAt), paidByName: b.paidByName || '', receipt: num_(b.paidAt) ? (parseJson_(b.files, {}).kw || {}).no || '' : '', history: parseJson_(b.history, [])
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
  const row = function (k, v, bold) { return '<tr><td style="' + td + (bold ? 'font-weight:bold' : '') + '">' + k + '</td><td style="' + td + r + (bold ? 'font-weight:bold' : '') + '">' + v + '</td></tr>'; };
  const sign = function (g) {
    return '<td style="width:33%;vertical-align:top">' + esc_(g.title) + '<br><b>' + esc_(g.unit) + '</b><div style="height:96px;margin:6px 0">' + (g.img ? '<img src="' + g.img.data + '" style="max-height:96px;max-width:190px">' : '') + '</div>' + esc_(g.name || '(..............................)') + '</td>';
  };
  return '<html><head><meta charset="utf-8"><style>body{font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#000;margin:28px 34px}table{border-collapse:collapse;width:100%}.box{border:1px solid #000;padding:10px 12px}.mut{color:#000}</style></head><body>' +
    kopHtml_(set.kopName, set.kopAddress, set.kopPhone, set.kopEmail, set.kopLogo, own) +
    '<div style="text-align:center;font-size:16pt;font-weight:bold">INVOICE ' + (b.kind === 'dp' ? 'DP' : 'PELUNASAN') + '</div><div style="text-align:center" class="mut">No. ' + esc_(b.no) + (num_(b.rev) ? ' · ' + revLabel_(b.rev) : '') + '</div><br>' +
    '<table><tr><td style="width:50%;vertical-align:top;padding-right:8px"><div class="box"><div class="mut" style="font-size:9.5pt">Kepada</div><b>' + esc_(pay.name || '-') + '</b><div class="mut" style="font-size:10pt">' + esc_(pay.address || '') + '</div></div></td>' +
    '<td style="width:50%;vertical-align:top;padding-left:8px"><div class="box"><table style="font-size:10.5pt"><tr><td class="mut">Tanggal tagihan</td><td style="text-align:right">' + bDay_(dayNum_(new Date(Number(b.verifiedAt)))) + '</td></tr>' +
    '<tr><td class="mut">Jatuh tempo</td><td style="text-align:right">' + bDay_(b.dueDay) + '</td></tr><tr><td class="mut">Penagih</td><td style="text-align:right">' + esc_(own.name || '-') + '</td></tr></table></div></td></tr></table><br>' +
    '<table style="border:1px solid #000"><tr style="background:#e6e6e6"><th style="' + td + 'text-align:left">Pekerjaan</th><th style="' + td + r + '">Tagihan</th></tr>' +
    jobs.map(function (j) { return '<tr><td style="' + td + 'border-top:1px solid #000"><b>' + esc_(j.clientName) + '</b><div class="mut" style="font-size:9.5pt">' + esc_(j.serviceName) + (j.summary ? ' · ' + esc_(j.summary) : '') + ' · ' + esc_(j.code) + '</div></td><td style="' + td + r + 'border-top:1px solid #000">' + rp_(j.amount) + '</td></tr>'; }).join('') + '</table>' +
    '<table style="margin-top:6px"><tr><td style="width:40%"></td><td><table>' + row('Jumlah pekerjaan', rp_(pk.total)) +
    (dpOn ? row(b.kind === 'dp' ? 'Ditagihkan sekarang: DP' : 'DP yang sudah ditagih', (b.kind === 'dp' ? '' : '− ') + rp_(pk.dpAmount)) : '') +
    (dpOn && b.kind === 'pelunasan' ? row('Sisa pelunasan', rp_(b.amount)) : '') +
    taxes.map(function (t) { return row(esc_(t.name) + ' ' + String(t.rate).replace('.', ',') + '%', (t.sign < 0 ? '− ' : '+ ') + rp_(t.amount)); }).join('') +
    '<tr><td colspan="2" style="border-top:2px solid #000"></td></tr>' + row('Total yang dibayar', rp_(b.total), true) + '</table></td></tr></table>' +
    '<div class="box" style="margin-top:10px;font-size:10.5pt"><span class="mut">Terbilang:</span> <i>' + terbilang_(b.total) + '</i></div>' +
    (acc ? '<div class="box" style="margin-top:8px;font-size:10.5pt"><span class="mut">Transfer ke:</span> <b>' + esc_(acc.bank) + ' ' + esc_(acc.number) + '</b> a.n. ' + esc_(acc.holder) + '</div>' : '') +
    '<div class="mut" style="margin-top:8px;font-size:9.5pt">' + esc_(set.footNote) + '</div>' +
    '<table style="margin-top:28px;text-align:center;font-size:10.5pt"><tr>' + invoiceSigns_(b).map(sign).join('') + '</tr></table></body></html>';
}

/** PDF cadangan kuitansi (bila konversi Google Docs gagal). */
function kuitansiHtml_(b, pk, no, dpNo) {
  const set = bSet_(), own = company_(b.ownerId) || {}, pay = company_(b.companyId) || {}, dp = b.kind === 'dp', acc = parseJson_(b.account, null) || accountOf_(b.ownerId);
  const row = function (k, v) { return v ? '<tr><td style="width:27%;vertical-align:top;border:1px solid #000;padding:7px 9px">' + k + '</td><td style="border:1px solid #000;padding:7px 9px">' + v + '</td></tr>' : ''; };
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#000;margin:28px 34px">' + kopHtml_(set.kopName, set.kopAddress, set.kopPhone, set.kopEmail, set.kopLogo, own) +
    '<div style="text-align:center;font-size:16pt;font-weight:bold">KUITANSI ' + (dp ? 'DP' : 'PELUNASAN') + '</div><div style="text-align:center">No. ' + esc_(no) + '</div><div style="text-align:center;margin:10px 0 14px"><span style="border:4px solid #bbb;color:#bbb;font-size:22pt;font-weight:bold;padding:4px 18px">' + (dp ? 'DP LUNAS' : 'LUNAS') + '</span></div>' +
    '<table style="width:100%;border-collapse:collapse">' + row('Sudah terima dari', '<b>' + esc_(pay.name || '-') + '</b><br>' + esc_(pay.address || '')) + row('Uang sejumlah', '<b><i>' + terbilang_(b.total) + '</i></b>') +
    row('Untuk pembayaran', (dp ? 'DP' : 'Pelunasan') + ' Invoice No. ' + esc_(b.no) + jobsOf_(pk).map(function (j, i) { return '<br>' + (i + 1) + '. ' + esc_([j.clientName, j.serviceName, j.code].join(' · ')); }).join('')) +
    row('Rincian', receiptAmount_(b, pk).map(esc_).join('<br>')) + row('Tanggal diterima', idDate_(b.paidAt)) + row('Diterima di rekening', acc ? esc_(acc.bank + ' ' + acc.number + ' a.n. ' + acc.holder) : '') + row('Keterangan', dpNo ? esc_(receiptDpNote_(dpNo)) : '') + '</table>' +
    '<table style="width:100%;margin-top:22px"><tr><td style="vertical-align:top"><span style="border:2px solid #000;padding:9px 22px;font-size:15pt;font-weight:bold">' + rp_(b.total) + '</span></td><td style="width:38%;text-align:center">Diterima oleh,<br><b>' + esc_(own.name || '') + '</b><br><br><br><br><br><u>' + esc_(b.paidByName || '') + '</u></td></tr></table></body></html>';
}
function receiptAmount_(b, pk) {
  return [(b.kind === 'dp' ? 'Nilai DP ' : isTrue_(pk.dpOn) ? 'Sisa pelunasan ' : 'Jumlah pekerjaan ') + rp_(b.amount)].concat(parseJson_(b.taxes, []).map(function (t) { return t.name + ' ' + String(t.rate).replace('.', ',') + '%  ' + (t.sign < 0 ? '− ' : '+ ') + rp_(t.amount); }));
}
function receiptDpNote_(no) { return 'DP sudah diterima dengan Kuitansi No. ' + no + '. Seluruh tagihan lunas.'; }

/** Logo PSCorp (sama dengan logo aplikasi) sebagai kop bawaan invoice. */
const B_LOGO = 'data:image/png;base64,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';
function invoiceLogo_() { return bytesLogo_(String(bSet_().kopLogo || '') || B_LOGO); }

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
  const ac = '000000', grey = '000000', mute = '000000', light = 'E6E6E6', ulogo = unitLogo_(own, 'rIdLogoUnit');
  const T = function (t, o) { return wr_(t, Object.assign({ font: 'Arial', sz: 10, color: '000000' }, o || {})); };
  const jobs = jobsOf_(pk), taxes = parseJson_(b.taxes, []), dpOn = isTrue_(pk.dpOn), acc = parseJson_(b.account, null) || accountOf_(b.ownerId);
  let x = '';
  x += kopSurat_(logo, ulogo, set.kopName, [set.kopAddress, [set.kopPhone ? 'Telp. ' + set.kopPhone : '', set.kopEmail].filter(Boolean).join('   ·   ')]);
  x += wp_(T('INVOICE ' + (b.kind === 'dp' ? 'DP' : 'PELUNASAN'), { b: true, sz: 17 }), { al: 'center', before: 240, after: 20 });
  x += wp_(T('No. ' + b.no + (num_(b.rev) ? '  ·  ' + revLabel_(b.rev) : ''), { sz: 9.5, color: mute }), { al: 'center', after: 200 });
  const kv = function (k, v) { return wp_(T(k + ': ', { sz: 9.5, color: mute }) + T(v, { sz: 9.5, b: true }), { after: 30 }); };
  const half = Math.floor(W / 2);
  x += wt_([half, W - half], [[wc_(wp_(T('Kepada', { sz: 9, color: mute })) + wp_(T(pay.name || '-', { b: true, sz: 11 })) + (pay.address ? wp_(T(pay.address, { sz: 9, color: mute })) : ''), { w: half, vAlign: 'top' }),
    wc_(kv('Tanggal tagihan', bDay_(dayNum_(new Date(Number(b.verifiedAt))))) + kv('Jatuh tempo', bDay_(b.dueDay)) + kv('Penagih', own.name || '-'), { w: W - half, vAlign: 'top' })]], { border: grey, mar: [90, 140, 70, 140] });
  x += wp_('', { after: 140 });
  const a = 560, c = 2500, m = W - a - c;
  x += wt_([a, m, c], [{ header: true, cells: [wc_(wp_(T('No', { b: true }), { al: 'center' }), { w: a, fill: light }), wc_(wp_(T('Pekerjaan', { b: true })), { w: m, fill: light }), wc_(wp_(T('Tagihan', { b: true }), { al: 'right' }), { w: c, fill: light })] }]
    .concat(jobs.map(function (j, i) {
      return [wc_(wp_(T(i + 1), { al: 'center' }), { w: a }), wc_(wp_(T(j.clientName, { b: true })) + wp_(T([j.serviceName, j.summary, j.code].filter(Boolean).join(' · '), { sz: 8.5, color: mute })), { w: m }), wc_(wp_(T(rp_(j.amount)), { al: 'right' }), { w: c })];
    })), { border: grey, mar: [70, 110, 70, 110] });
  x += wp_('', { after: 60 });
  const lines = [['Jumlah pekerjaan', rp_(pk.total)]];
  if (dpOn) lines.push(b.kind === 'dp' ? ['DP ditagihkan', rp_(pk.dpAmount)] : ['DP yang sudah dibayar', '− ' + rp_(pk.dpAmount)]);
  if (dpOn && b.kind === 'pelunasan') lines.push(['Sisa pelunasan', rp_(b.amount)]);
  taxes.forEach(function (t) { lines.push([t.name + ' ' + String(t.rate).replace('.', ',') + '%', (t.sign < 0 ? '− ' : '+ ') + rp_(t.amount)]); });
  const s1 = W - 6200, s2 = 3700, s3 = 2500;
  x += wt_([s1, s2, s3], lines.map(function (l) { return [wc_(wp_(''), { w: s1 }), wc_(wp_(T(l[0], { color: '000000' })), { w: s2 }), wc_(wp_(T(l[1]), { al: 'right' }), { w: s3 })]; })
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
  return { images: signs.filter(function (g) { return g.img; }).map(function (g) { return { rid: g.rid, bytes: g.img.bytes, ext: g.img.ext }; }).concat(ulogo ? [ulogo] : []), document: xml + '<w:document ' + W_NS + '><w:body>' + x + sect + '</w:body></w:document>',
    footer: xml + '<w:ftr ' + W_NS + '>' + wp_(T('Dibuat otomatis oleh aplikasi ' + set.appName + '.', { sz: 7.5, color: '000000' }), { al: 'center' }) + '</w:ftr>' };
}


const WM_LUNAS = 'iVBORw0KGgoAAAANSUhEUgAAAmwAAAG9CAQAAAACFuK5AABNI0lEQVR42u2da3erSJeknwRx18X2qep3+v//tpk1a7rKF0mABIKcD8I+PjaSMiWQkdjRq7vfPl11bCEIdu69IwIEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBHcBVy6BQDAiKAB8KgJCHDyq+/2YAoFgDGVMTMSGgAkFIQ4VipKCFJfynihOiE0gGAMmTInwcKhxvvz/NCUOFTvW5EJsAoHgFhAwI2By4GnXn/58R8kbGyE2gUAwZETMCHAsnvSCJSlaiE0gEAwRCTP8bwfP49gTWk3Oyy333ITYBIL7g8OU2cHDpxleSSmF2AQCwRCe6AkJs04WuXb871s9kk7kThAI7qZO80lILA+fh4+kE0JKdlKxCQSCnypRfBLizp/ogv8jFZtAILg+fAISQsuKTLX+56//jEfM9vbGCFKxCQS3jJCICN/y3yrx2FLjQvPvHia3ipx/hdgEAsF1nt2YiADPslLLydjhk6NxAI+A6dG+XMX/3NrSrhCbQMANjgkSYnzL2WdFRtqiCVX4eCREB+o2Tco/QmwCgYBeVZ8xE8vZ546UlB31wX/C479wD/ytJf9DIcQmEAjoZUwwJca1fG5LVmRUJ3fSXKY8tlZtmjdeZSoqEAjofEwwI0JZkZqmYEl+pE7786i6OXAYVUSsb2mjTSo2gWD4T2nEnMCS0jQbVtY2RBMWzFr+vOaFlVRsAoGAjswh59aTz5qMNVvOkVHlrdoFh4jsdvbZhNgEgiGrPqeWz2hNRcb6Avn6lg0xba5uAZkQm0Ag4Ox1Do+ExHqdoyRnZdhRO/y35IQtNZtLTH4ronghNoFgiKrPyHqdY0vekUFkzpSAtvFFcCuLukJsAgEDWufYS6SwFKpvydh0Vk3tyPFbRhUTIra3UbMJsQkEDEb1GbZWSsewIWdz1pjgGDKS1oFFzOo2lj6E2ASCn0dMfJbqM6XoxeW2YNPqv+sR3cbShxCbQMCPzj6nZ6g+azJSih7XL1KiVnaY3cbShxCbQPBzT1/C9KA+8zCprcgoL5x9nj7iFq3s4BGSCrEJBAJaCWJ2hupzx4rUQPXZBdatSx+KKdnwBwhCbAIBVw8wnhNaZX3uVZ+rq+Z9ZpS3u/QhxCYQcMXF2z2p2ao+t6x+YOt/3br0oZgJsQkEAprN/X0qO1akVrFl2fk6B4YDhEUrQyS8Dj1x1JX7TSCg78mnx4xHZlaFRE1JxjOrH5tCatSBZWFl7RoiFZtAcGdZnzGx5ZO2V32mP74Mu2beWvzEvA576UOITSDo7+kKiIjPUn3mgyCOipR560lvNmxHXSE2gYBe1jkiIssxAZTk5B2qPi/H6kCCVcKy5006ITaBgGGtc8SErRNFjvqgpWx/aExwjGozpgeWiwcsrhJiEwj4YdUn5KRsBzppXLUSm2LKeriLukJsAgEdzT4TpnjWmwYp615Vn1wsiM9bZ6Me8XDFVUJsAgEdrE3tTbxtVZ9r1pQDFyhpVq3EppgKsQkE90tqcxJL1aemYv2DG2pYpyCErdt50VD32YTYBIJLFm/nxJZZn3UjZa9v5nNWpK3hfxNiITaBgDtTfc5a05xOLd6ubsEdg68mRiU+7YL4LUJsAgH3sHgbMm05nJ1Wfa5uJQyFr0vDWSux7VMQhNgEgps/fIZMWx/yY6RWNjbetwpN3ppwqohIh7imIsQmEJgfPkMS6wDjLRuyobthYKKJmNHuqCvEJhBwm5PPfSyebYDxZjCqz0tRkxO3fH6HeIgpCEJsAgEGqs/AWsqekbO9odknJwcI29ZhSTDEFAQhNoGAjlWfBSkbipubfZ6u2dpSEBwi8qERuBCbQNCOiCm+tepzw5rNbYQKY5+CMG11AI5ZDW02KsQmEPBt1hcztc76hIzVXR0++dYzzFqrV4d4aPWpEJtA8DWqJMGzVn2mLNnd2eGzvWbzWt3Z1sOajQqxCQR88oWdnqH6TFnd6eGTlqWPSau4KhJiEwiGuHg7ZWY5JKipmgDj8SA9kN8wHdZ1EGITIIu3TIktSa2iZH3VAGMG4vRRtNa0PhFrITaBYChxK9MDEXOHD587tqRDD6CjP0fd9iSH6ZBoXohNMFb4hCTWAcZFk00wXuSUrbPRkHA4ZC/EJhjn4TMistxR02zuQvV5OZb81frncyE2gYAfU33GBNZS9vxuVJ90sPRxyJ3NH4qDiSvfkoDxdNSmLJhZ6j53rHljxXZ0gwKOTJHbUxAUmVRsAgFX7KhNCc5SfeaDj1u5PtbMW7kjwhvGUV2ITXD/2PvdutYBxqu7VX1ysSA+ZUFb93LKixCbQEDvAcZTAhxLNcGG5V2rPulggDBrOdArEpZD6EQKsQm42z7QlKml6lOjyVjdneVQPzXb7EDN9ibEJhD0c18nzKxVnzUpK1nnMLxaa6atTh8Jy59/LQixCe5P9Zm0HpNOqT7XrGWdAxtBfEZC26ZF8vPiKiE2AXe0o+YxJbYktYqCjLUcPs84jLYpbF3inxdXCbEJ7kf1mRBZTj5LCtKh7F5xe4L4bWu6qv/z4iohNgF3sKMWEVkGGO8fy+xGA4wZiKNuStDqzhaz+dmaTYhNwE131EIiQusA4w0b8hsOMGYwyVWHxVVbITaB4BxSSwgJz1B9Zmxl8ZZuBghpK7FNiIXYBAKsxwQJMZ51gHFKRimzz45rNq+1kv5RcZUQm4CbCzCeEjGxDjBeieqzBxRsWu2f/J9NQRBiE3BTAcazM1SfBSsyqdPoZ1E3J2rhEUVE9nMHfiE2ATcTYDwnQFmrPlfkUqfRp6Nu0cojIb4Qm0DAEcfbiLml5ZBGk7OSdY4r1GwZYasgPmbzU0YCQmwCBj35dImZWZt412QsRfV5xZotbHVWWf3UbFSITTDcOs1lSmK9zrEjYzWqjppC4aA/ZsS6+a/6aou6eeuirkPyUz4pQmwCBqr6TEjOUn2mo/FRc5gwAQI8FC4uGhfdiPpLCgp2VFegloxpa1Ud/5RbihCbgMGpPkNiYrBWfWZkoxgT7EnMJ8DH+TYjVg3lBY1wbMOmd4FTSc7kgLjq7WcukUDAjas+CzajUX1OCPDw8D9VSBoF6OZ53v9v/en53pGR9yxL9/lP67p0yf/9ibaAEJuAwaxznKP63AvZi5GkoYb4eMZ7fO8Up4Adac+m3X+3mhjBPz/hzibEJhjC0So+I+tTk41G9ekSE+Gf2Tp6r+hyVj3WbSH/aeWTgv8jxCZAVJ+GxtQZxShmnx5TQsvshkPktuO1x/rpP61po/D/ru94J8MDAT8aYBxbqz4rVmQjUX36zIisJWSHS5gJTyhWPf22K8LW33QuxCZgNFL2+RmPbMGaNXoUpBYyJbIMDsSgU/fApKfsz4yimcXyReEbXnu0I8Qm4Ortj4A5obXqc8tqJOscEDRbfKqXw/+MXU9V27qV2GAmxCbgzlWfM8t1Do1my9toVJ8eEVPrA7rN9XRYUJP2QmyLA04f/nUn1648a4KrLZVO+cXc6mWqqcj5l+VIHG8VEQumrcuu3f0MjUtA2cs1VQcGCFw33kUqNsF1sj5jpmepPtcjMvH2mDK9QrGhgAnzXqbKKYsDTh9v15xhC7EJ+j4T+MRnqD5L0lGZQyoS5pbryVwkXK9xeri+FWvmrU2IGa9CbALuRPUZHdhH54iJ95aMfDRS9j39T5kx+dg3o/dE0JS0l9eGJmXa8hpziFhe7zsVYhPQo+ozsF7nyNn8dNgu15+BLj6inpXlyu2fAiqTf1+Tsmbb23y5IGPaetBOetugE2ITcI0NrNha9UkjZC9GeLUWRGfUagpNjaLCgY+NQH2U3Gq2rNj2esTXpMQHararWUoJsQnoeCY2PUPTmJGONOsz4aG5WspqVlyxZYumpsalxsclbCrkdorUlKyvErBSsG2djQaE19IgCLEJ6GxHLSE5S/WZjjbrM2aBZ1Wt7QmtYMfuj8PkFpjgM216mp//Ro1Ck5FeKdamIm0lNof4WsE6QmyCbkhtfpbqc83qKg6vQ6W1X80VU4Z2jpsm8FkfGLvs2JAww/vjb1TsWPY0LODAcGLbokFQBATXWbQWYhPQgeoztpT/aHasrvqoMciRgWtM6iU5KeXJHlXNii1/4X9UbfvXx3WP+SV5q7hqQnQdYhPbIsFlqs8ZseV9VLNjSTaqdY62R/y/DMcrmooNawqLK+bxSPwxLMj4Cdr+qzUFYcu/1xgQScUmOPfwGTI7KJ85HItXsBzdOkfbK2Fu2FvTFKzILWvbkld8FCnrH5ozb9m0CsMCAiE2wVCrjYjpAR+HU3WHBBgDJCSok5WupiY9Uydb8D+oH73aGVErvyTXUJQIsQnsKg2f8EDU2rHDZ0lONsIdtUNP3dxodrzj7QK/2+0Pf8oNRSu/BAT9H46F2ARYqD4jEst1jpot+VW2p26pXjMRTxW8/Uh3jM4WdTPCVkH8lE3fHVYhNoG56jO0JLUdG/KRqT4xEJvtLQHU0XSpitebprX3GOWwVWvh931IFmITmKk+fcsdtYKcvEdFIjcsofIMdhXebp7WoCZvvW8ckr7vDCE2AUeH9lMCa9XnlpTNSOJW7A/04UfW52Fxe/4TWZz0Ee8ybX0hxiwphdgE/MhefGKd9Qk565GqPjHcMAsNjqFvd/JSqMmYt3xal6RfdzYhNkEbpkytVZ81OUuD3fixH+ydkwfR6scnmnSYgtDuCTzr151NiE3AN6fT5AzVZ8paDp+cXpc5NQ9VQHFH17Ekb3b2vltrLoXYBNfy3J9Zx+LVLEnl8Gn42vCMyOCesDrgoTwTYhNcY/F21vpmPaX6XF3PPPAuiM219MW9fWzZELdyT9JLBKAQm+Bj8Xb2YU1tXqftffMFdi8Qxygcjzur2druLsVMiE3Q1+EzOLBEedxyaCuqzwvcdNTJBFbnrqrgnKJVWRwQ9WWIIMQ2btVnYrmjpinYkIrq84LDKAaTU/fOjvdL/m7985kQm6DLhysgPuC9gKg+6VM/WeGc7KN5xLz18CpTqMYQVKGbhkJ9lQlsTtkyNlGE+P28JIXYGF1HLTpD9VmRk7MZteNtN8RWG9lyJmSdzEZdHBw8HBTep+GFal5VFTU7asqeJU41K54O+NL9I8Qm4MKOWkJorfosycit/FsFhx/wymjy6TPn9ezXiMuECQ4BLjDBaaq1Y13TgpK0x0WTjHkL2yhCvD5+qhAbo1F9JoRfQj4wkLKvRfXZKbGVhkbqMZpny5RRHx+XCR4uCqflBfYnpb5nkCo8PDQxeW/904qURSsJ9yKuEmIbA/Z+t64lqW1Yieqz86NoQW1UMbtMUSel4vuuWcCECRO8pjI7rms4/H/5eMSsWPXwItNkreIqRcS6+7tMiI27NzWcnZH1mbGSw2dvh1HH6DtwmBI2zsP1l9rMw8XFx0PhNe5uXSz2KjweCHjt4XhYkjNtbZBErITYBOadloRZa6DGscdJk7Ia3eEz5pENz1f41GXrfPBQbeUxYUpF+RGPPEHh4lF/BB6qTlULGocYl9fO9xRr0lZti0PcvXpFiI07lVonzKyzPivWfRwLBj8lnuOhcNG89E5tFYWxymPv26Zw8D5+L/VtH+43nXVTswGEPPLcucdIQd4qrvKJutYguMIC3J/M+oFHywjjfSzeP/170Q+K/j1m/GKKi0Lj4HONCBRtsWyjmhb/7z20z03//rKBFRNCio7XezSqldQddNeLukJs9+bO+sATgdVCx44tyx7ez0On/wVPxB9Xal8debi9S8V00xuzW6xVX/6kf+GXy4RNxxWsxm89JToU3Z4UhNi4ox21BQ/4Vjd9Sc4br6OSSLmELHj8lqCkAAcf3fPV0OjW9KYh3lOqY2+4mglBa83WsbmmENs9HKkCZiyYWaV9agpS3liNqqd2mv4VPvRMbTWe9UYhP5ROpjuu5GuiVtZxu00zk+HBrZNaREhkHWC8JWNzZ4aGnFxRjohO5tdrXBboXna5Ps8HfeuInJ85sk87EnfxMUDYtE7qPcIuf45UbNxwnyhhwfzAG5CDU7mMN1ajGhNAzJx5E1R8ur+k8DuvVL5+Cy7BibSqYbw4XVTHjX1N1HoQd8m7e5lIxcaNBhgnZ2R9VqxHp/pUJMQHWtbHXvhzNOveqjbNCt/S3JMf061068CxZdv6bfiE3S19SMXGDeYcLVgQW3ZpSt54JftY9BzLtfovEssp8fuBNKDusdemKZtE+OFXbXRcs6nW4YlCdVezCbFxYynijywILfUEG155Hdnh872yfTDwP2t/mB18dj32ISvqRuymel8wUc1/n7P3pnDYdrrRtiNurdkmbLoaZQmx3c6RKuYXc3xLMXvGM293FeiGVR8yttRf/Fm1RVQ9Vm0FujmO9lO16U+iK/XHiu/XJd9rJ506rUsfHdaG0mO7lTHBzPLoqdFkLEdu4u1c8OreV20LajL6ixPWPOD1Nkao0ShKdPOf3u0m1YemQRldxYhVp/X+mnlreyDhrZsaWYiNwU+lEqaW6xyaioylWA5RsMO7gDQ0Hn/xT4/UllLzxKQzatONceQ+R6ykYsfu01HUYe+nETWuIKY8EXZ6DWrWLA4kVz13J54QDLPamDAlsaw5akoy1mLi3TyQ/9XBvljBS1+hIwC4PBBb15b6D1+P/etsR82OLQX6xB2gmFqcAjRLXjr+Zv679RNX/O8uakPpsTFgz4knS+nNXvX52rnC75Yxw72oFtLAhICqxzGCZsMO54/UUf2phtOfOmN/it9rampKNmxZs2RFRk5pFNFSkOMZjqEUdcd3VY3XuiztUHfRz5OjKAOU/YTERNj6fG3JejwycaOOtTvLY/whX7QH6h7l8ZqUlJgI/yOjgBY7oj3Z7UNYNAUVFbuzNxN3vKAIDftsTsengFWz7vIV0y76eUJsDEz2ExKflP18V33m5KNy5+iq4aKblvrxmk6j8HniuWfnj4yMCQEOYVO9OX/8plBRoijZUVN1QDQlr/xtxAIT3I5r1oJNqzubR8xaiO1+Hr6waenaHmLGp/q0G6McX6YoGtn7acNHn0deejc12rED1qhmw019HEs1mqrzJsOWnKlBzebgdf7Z31qJDWakl35OITYGsm1lL/vRpOQSt3KyN3S8GttS8sDkxD+lmnr6kX+vskCjmwTSa2BtNLhQPRgtFWwIaXfUzYTYuHnVZ8zEOsA4/RbyITh01OTEwoXDwnDE4PPI650d+gsK645uV9/OspXYYH4psclUlB8dEzzwYLlRBCVLnken+jz/GsdHKEtRkTfHUZPvQDHBuztxmtuqA/j6yXc9rLzUhK0xyupSR12p2PixMcGc0Frus2VNJjtq1rv3p5rib3hERqpSRcAvXu5K0WH2itz1opddH1j6mF7W0RNi40fGBHMCS+d6zZZll45VozmMmvSONG9woJX9fUIa8sA/d1W1mS189IG8NY5QEVxmliTExtXHBDPLXAJNzYalrHOcXY0cW+d4r5kLnpkYLNqoxrjyb57vZhatDVJJ654+bUXKQyszxUJst/FOdJhaqz5rKnJWss5xwavkeEUy+XgGKl54wjfUKUQ83k3VNjGo2vqa0moyZi29fkV0ScatDA+u83D5zPhlqQesKVnx0n1K9sheKLOjFZtm81EZ7CgJjFYfADxcyrv4bmYGw4OSdW/UNjnQZ7vALEkqNq4wcYpJLIcEFQWZUBpdDA92Rxdw/+x0bnjl8eRW2/vBbYri+eZHOY6RqKrubV+yJmsVVzlE55OpEBu9rhoExNbO9iUb8pGpPl0mPZlhOn+oLg+lZ+pPW23wZFy1xWheb3xFeu8fo48Kz6DscWy1PSCu8onOTUEQYmNAqs+9wGXTu2xniKJ/p6cs+h31icdW/UFskOKyMGoaaBQJmrcbpjaPKc4JPa2i7NW2qSZv9bFxic5NGxVio5dcn+SM3Mic/FO/h5GErewdLRSaqBdic076xH7fJVyhmBtWbYop8HqjB1KH+clxiQJ2Pb9sc5JWDUKEf95PFmJjAGFvmoxsdKrPkCnBx5RYEZH2MP3VjQmjsjDk0SxxmBnGwCgSapY3SG2KBcmXevVQRaV7XsrJWwcYLhHbc362EFu3qdlxkzuEVYDxqjkwjSmYJvlG/x1ngf/h73Fa4P7133oDY2pzmKF4vbHv0GXO7MQx9H01fN37b5OTtJ5xYtbn3BVCbHS0CTQjxrXczt6xJh2Z5lMxI2lVxzrE5D1UrdpovPC9SnnDbeqZ0xNShyk1yxuiNodF0107Hdx3jel8waaV2CZEQmz8UJ9oRmItkNqxHJ3q02VGcsSM2sfvgdhqg2yJovXfe0EbeZUpNA5z4O1GXlI+D0bTeoUmv0K9BpC1po0qEjL7u0KI7VLV54zIKhRHoylYkY1M9enywPTElXJJOo7m5WSoybGd+ooXPAKDqu13VN+61+rGJ7i4qvVIDoTffa90FQVvV7pDNhStmbkBgRDbNUv5iNkBN6njqs91r6PzIfvOmfideVevYo954dU8Nw12s+WPOQ6vPQb8LJiQ8XI2tbn4zJqFXBMnk5r1Fef06wO6j6n90odIqs6p0zwS/mJm9VrQ7Eh5HW3aZ2W0AOP2EJnikBzVQmq2RxZNKgoiHOOqLWTXS9fUZc4cD4WHOmtS6OAzb2hNGYwMFJolyyveIyVJa83m2VepQmz2N8eUJ6aWqs+CNS+ko3ZSqwz7VV0fRj3iE7O//GhVUlMwMUzg1E2CwrZjUkt4amRH+5/gWapUHQJmLIiM71sFrFlevWESt15nZavEkaOoXRkfWwfbVmzJxRyyEc5ERjqEouMum3O0XlNNDvux3/wVt5FeKYNnakF1eRwJv3tMs0/T2f3/jnFYGW2XKSb4RK1OtcdfxpsfWDvOWLT638R4drNRqdjM3/oLFpYBxiUZS97OWzHkHk0fE0zsnbq23k6O7KOpRp2rT7yedk248OktfY2Dj+6EnhVTFh/zy9//U+ER4B4djThMCEmYMyOwuG/3nzD9EXm/PiDJVyi7zrRUbBg0tBMCyzEBH1mfQml/Hvl8o5ptfTVHNm24qJMDT0bPi2qqtvriyXdI8umEoL6Z/cyJ2FBQ/CFRd3Fw8fFx8Vp7VqdXPNIfE4mtD/SuYztFrhAbJ1SfMYG16nNDKlmfB1KJ/jJq9mcd1mw19ZEMKgWGD3/OKw+GRqEal0fUBQTtkjA78tP2dZuPT82OEqhwqHFxcHCObAueqtYqlqx/rHVSkTFvvR5Tm3mzENuxA0xyhupz73crWZ+X1GwBYae2TdWR1r9GGUfqZCgeLKq2OfWZn8NvlCwmh0bnDMMFjqR2LVn9qIJiyaz1+5jaKDukx9b+9c55IrHqTEDNmmfWd+Kq2l8PJTKihbzDb3N6xDpSNSYEtWHXFMOgvneTUfuXnMOMJ6NurvqD4Lr4dja8dDj2OLfC9lqJWlGbT5uF2L7XsHP+ss76rFnyPDrd53m3bWxwZScdep0oIryj6x7KYk9qC0ZahN/rQZVVUyLgrwPbXJdlTJloQtcDCYOumB2Y767kKHreAWDK9AzV52rkG2pYCf/beyjfBfGbzojtlCObtnodrVEsjF57GoXHEzuLCanCMfQU6fp7eRuMFX1B1uqo65KYOupKxfZb9fnI48dWtmn1seWNf2X2aVmzmUiU3HO9U1srtsNmivsem43MWrPFMYg/eW/wO0wsEgN2aMulosurtR1r/hnUXaxbF3UVjhAbVhq8Jx6t0j41FRte7ywR/Fo3rWfQ7HY6FFftl3WO9dgKyyPYvtdmqkWYEFjQdIGDd7WqrWLDG6uBvZqrAwvFjmnP0hXVJ48Htp2PveEyXlnKQsfZ/ZzIyL6xGwcURXCyvsqtX1AlsdE0dV+1ufiUxu2KAmVUEV5eO29Zsxzgy/nQPaLAbM7sjjzr84GpVZ+xZkvK6w/u+dzHYTQweJVclCvJ12SF4w+RTcW2v3MeTwwkvv4EF5+tYdWm2eBZ25baUkfJmrfODvx9DJncVgVCYfLsjZPYXCJmLCx1nxUbVgO+FW6pZnONKpKuarbJUSmXmajq853z0IjJTWsq1cz0PHbGL8QttcX01fb6b1nz1ukadD8129ktivFNRSdERNbt2V2TIVWPqqaNcXqa9+YkJ6MJFT5xZ+Kqw5NRU1HVeXfO558S8sCzYQOjYolmjtfhntq7uD1jM/gVck3eIq7aX8XJ6d9+Mrqwt9C6e1GSshnZ5NMlISREEfLaQw+mZGPQfFfEnVQVO+omhu+wqMo0JpCzO33vs3fz67miZN7MB7sgtx05mdlRbgAoyb/ts+2r60oqNv4QFAeGrlqfDwTr0ak+PZJPC8oxLmvzxUhsHO49o7b/5RqE05tsCucggYYkhGdqL9tWTzSvxnfUhpItc9wPYyV1Vo1aU5KT35QqRpMRtTCU+y0ucbTEFjPFt/Y5yFh3bnrI4PPrp388xBpFgIfXufPvlo3RACHugNj0UeGR/pYF/7linOJ1+pQoYrAw965YkjH7CDo5vWzMHyZHFTu2bCiobu7MUVC2XPuA6HSDYnL3faKEGRPLvogmZU0xsiFB1Ph2qRZ/sRkTVh1nNeSt7+Pvi9PhxftsFdWRw6YCPNwvr7Dz7hxTatO8GlObpuSFlOSTKkZ/qkV/16P6w/JbN3rbLduerMqv85oNDgT1jfoo6jJlanmE0GjWrEaX9RkzP6iOVc2EyuetUyfgzCg1YtIBsTkn65zaKibw8nnfvmqrrOaYW94IiJoEhj9tJz/XaztKSnZNC+WW7+OCosUHcT9dHiWxKSbMSIztaD5LS1Yjq9PcpjI5nZU+4RGPtw6pLTXwT1FEZBeOL2r0iaOo+9HBOufOsR8j7AOWba9lRUaGi4OPh4eDi6LGpWz6aPuDp636lcHqijctxOYSnj47TO7w8OkxM3KQ+PPWL1mzHlmd9l6ZmFcacwJeOpM6ZcyNHHWDC4lNH31ZqeanVPhMDaP2TnmkmWAKvJ7xGq0++YU41B9HT32Hq1lByxWtTe6G+1rQdYl44MlyLL9jy+tADFuuGUyz4BeR8QtAfayZhuiOjur7rSTVewqCQ3xiHq7RTC31woftf5TRP6cIgOKiK6nvXqHyfTnLoTz9ap3c0ZJCRGwdYFxSsO48yXL4b8KnoyKjY2sTigm/8DtSyqbMDe5B75ws8G9p8McIx2l1ALOXk9dNSJ7JcVSjmKHOqtoYyd5p2PK97cYyPFAEhMSW9sg1BZuLuze3e8XO7w9pFFN8Xg1lSMfJIGVhUF/GbC7q7Z1eklAXLpNuycnR1CRH/Hq/+wnPqUbX1zUnNv/L97bX9W7u/yjqEDG3Vn3W5KxYjjbts2Zy4aFrfyRVHRxJd0Y1jnOho25EcJRs1EVi8pQV6+ZQWaCNvEtotucUPu7ozgymFul+S4dtfe89NpcpC2aW6r2KlCWrkek+v9PJ9OyH+X2d1SXAt5B1HyJZ/wrubJ5BL+9c258V6af4O01hEa78HsZSi68f37fYHr69chSwNemGT+5C9mOj+swvbNfeB0pyg/Di08HAMS6rC4XqS6ZGNdf6godf9WCFuCVj21Kzal7RzI1/pkaxwOVV7ssvxNau79X36scW8MCC2HKBcsuSN4vQjntHxezCzpJqYnsDJhe9LCp8I3FVfcHcenIRjbflNryRHqz6NSWOsS5ZNUtKWqq2T1gw/7ZNuO+wvZjca+7NyX6eWBBY6j5zXnkb+eHzPLNHkznpPtfykiNpzfQkySrUBU54k1YPfc7ahl/zRnpCTl5TMME3HktoHIImA0sACYuW0+ReJnZnDrqKhL+Y4VtthWsynlmO6vipDL9V3UkVoxqL9bBJAuiPZN0m8fy8Kj+5mNg0BSveyIxGJjU7JsaniverWIvdPPDfTA885TtezV6g7s3MR36dFP583zZP+YfVqA6fipi/mFMYfOpDgRnnLVO4RDhn2uJoMJgkKtTZjrqOxSpy+/ruhiWvVjVjRYlvcYU1LiHVyA+kiphZq/WnpuLZdIQ0uTPZz/vbsiJlNbJlDoeEaSNCMRGO16wv3rT/3JpXzPF5Oes4lVMazEZDItP4tc529HXjOXvOMbjglccTiyZfe20P1GaHrbs8aSQHjRE0isr8yriDflADFvxlvc5RsuSZfFSHzwlzfn0E0yiUUXBIZbn/ZxI0l1Cd5fzV7nDfVrNx1mrQOZ+0ZkfK8oJWxo6KwPgn7zNOoxFWbQ4+c34d0XgrNP+an76GWrFN8Emse0A7StYdBYDc0i0RM/1yQ3gEBt2amjWPnUm7VfNgPpFbGCn+drjfGdyNAcFZ+2y1db2195y9XJmS88IjnvFWG2gC0hHdwy4+U4PhTmXjBzgZpJAiILFUfULBlqxjK0RuwP0gbr0lHBLyk0dxTcbcqJ4wb4Hvf/bEWnC1MxRXJWcu6mrLHbW8M0v4HHgyfNJKNqZzP+5D4b1/1tXJ12rJ0u7RYGDJBPaqT82WDfnIRuU+AfGRWyIgMHhAdqTMDUy1Tcwa+cNO/ImMpZWVYs7UgGQj/DOqKH3Uke1PaimaxdsuvftdHnBP/Py92nQ7ogXciOikannvg1LxZrcGPhnQkSoktt6t0k0s3riG5CER4YlbwiEx2NzT5CQnbLM1sGKKi7Y4UHnMmbC0eFALcgMNwoTkLGKrDCq6ioy8lxSnNfBw5DrnTdQKI+kJh8SExs96ytqW8CcDOWXHRBZN1vcuSEo+urgVjwejTX0I8Q2ObVs2J3qZCkXJM7NWE5ljb9oEj6Vxv6gmb4KIORHNsz6DApRBvZmZbbWfVbWtUDy25GXVZOQXepdwY2m1sfEajEZRW70eBzMVnTDngQTfava5Y8Ur6Qh1n5MmRJeOhOP7PINTlj4uK3IcJsZHUtXcXwGucSar2aKuQ2V9o2uCk11bxbbXHm2B/rJevmPNy4juYpc5D0wtnnXF63m5tu4P94keeLBWfRa88UI+ssCV34/oxNhNzTXavtInKsB9oLAmY9M8mubjhL3gKjAUXGkcIxcOx3qZR7V6sX79lLueh08l7sd3V7Lk1VDFcC8njUciy2Tfirfzuo7uD/aJzlF9bnkZuepTo40P7WY1W417kk4ULiUlBQVeE99rtnSqUXiNCbbJpwsNIvkcdtZv8Yjw6O+8n7ylPX93WxQBBS+WKgZuvCf8wCOh5bNe8MLLuX1H94ckrr+auDdl8Tjn/MubmA6h8Yznxo7RVl9NcJJOnCZ5YMcGj4lBuvrnFPYJERMDwVXN5ERl9VsMra37uOrk37rq/bvbkrI0PpxzB2HlTyysFd4bXni55Fl3r946nPIXM7xWNdhhUUvGv51nkd8usWEQW/f+/Zr0o2q8k3SyH7oXzdAGi1v13Sk2wDM4kmpCg7vSobR8l4cnOomqGV/UvX971UhIzWlsK+yedU3KC2+XTognV5X9xIbroH9ujKdnTcHuGQWF8TcXszJ4kDLik237CTM2zctlScFj4xNrut22N+h+ORFyuGVr0HN1iCxrttooX0qMrbp61iOjmJ6vz3rGqptn3b2a6vO4EowDqs8Vz2Ryu327BZRxzTYxqm0qQoO27ud55I5NMyU19fdXzQbTqSOpNnDiUDhGDiZ/Jso7J9dBxpqC0a3Eb8aTYVrXZ/+6dZfPev8V2171aWsas6MgG5Vizg5bSuOX0tSoz7Y2OAI6JKQfj37JC0XzXtYWU9IZPm9H6q2cwmA2OiGy6lQpw8dScJnqM7EOK99RkHcdVu72vM4Rs2BhaY5TkLHkTYyST3h3BYZX1bVwZ1NWBt26IVjPckq6X1g5tugQGcUo2yxnOwbLv5pM+ricn0Iyt46cLslZnrvS8TPEFjJj3rQOzbFhzXJk5pCcrbUzr7czQ+MgdbLeUl9qrf3ihWe1uLun5cOjhB2xwWdT7CweCMfo7yzEnPusO3HG3Hhx/PepY28JVfZTPNKLB+aCmdGN9OfDt2QlXQ6LRV3fsEoyq212RCe+sb0V4tcdspoNteV2G6gmdq84k2Tfo9hq4zv91Kfbp4JKwieW+4ELayvYvR/xirS/AmbSOalNiawMkd/1cmkv4mPueICwMe5muMRGSx+ZAVU6xN8MkTQrSuZExtT27gEywee1hZxSZga7egGB8aOxd2Q79dtJj80uhSQ+41nPSS0HPz9csbnMebRWfVaN6rOUQUFvee4K10itUX4zrGx/+IuW48OODTTfvTY+kjr4eOhvt7k2dNTFeIDgEJ9oi6imyyYwedb3k8/Acva54pU1Rf97Dm6HSrAnayXYjtdR6eW6Pow6xjeWMkrlNBtJOAfoRLNlh49rYUypm4Sr75maJZHBKon7sVln0kH0T1Ju36Iq7mJMsGiedcdS9flyvWfd7UgJ9mSp+tSUvPAsWZ9XElepRhB1+lUzNxKhHzJiLD8EV1h4t+09QKo/fj8zQbyDNqzZ9EkZ/N4iZy23Fcf2HB6tVZ+aklf+ve6z7l48JnjigcBSNLHhhWdRfXZwGHUtajYT4Xht5B2yX/rQB3t/dUNJNknowTcPELN4QMfQy0yRnPhkqhlhyav2kDnkEw9Wqk+NZsvrTzzr7gX/ZsJfzK0On3vVZwdKMMGnd6iZ6ZODmXC8ZmpUsx2mk/12m82UlA9twOfA4BrH4GDsGh2y383U1ckuoxBb+/DpFw/WCu8Nz7z+zLPunr258r+MHOq/Rpk9sx7VjtqEELfHT1xbLOoqQ3GVWSr7cXF9SYFqbCmVcU3gEOOy+6CW2oi2HUPpun/iaKubeD+Zzf+p+pzyZKn71OzIeP5J2wr3rA8bEBFbPX7bbpVgN3FL+Ex5ZH6GLWI/i7pm7mxQkxh1x47TSUWOwjW+w9THCoj/cSStUQapsq7hom50gtjUR7Up+FP16VqrPl8+Se9uhtgC/kNk/CbesWFpHcZ267dEwJxFc0toyl5rtolxzWa2qGvW23INenYbKiYWWtJ3wVWEbtZ/aiYGzQ5lpIadGCz96hFFqpxaZ57xaKnxrtiwGoaFpntGltSMwPBGLckuytG+1X7EnMUnZeI5Hv22FbSpo67Zb6INoqqVkYllSQH4jb0RBhSlmxfDXnBVo41qNpNDtmf0mG5Hr1Heqz4Xxq/Lz6rPwVhoumd43wZGt+h2hKpPr9HH/jmpVKheVRU1vuEIx3TpozZKi2pf1G0LH66ZNAsCytCW0sHHR1NSGcxp972xrohtO3rV58zatmLFiuWQluztiG3GgknTZD2uBHsbneozYM6cpJVinMZ7lp622czd2RyjfpTGMdz7zw3tsCuc5spoCzvxAJeC0sBQycTBxDWi6+1o1aK/VZ92thVv/ao+r0Fs/4V34q2ryXhhZSFOvo9b4oE50cFbQqF6vSL7zAJTw0eTUYaZQffEWPNXsmmoTRlSm/o4km4/9uKOk2zWCbHVIxRVKRKemBpdH/5Q9L6yGmYm6sTq8XVP3BJrUoPAjvtCwrSREXFi1aC/pnRFbtxnCwgNZEMluVHCZ2wcWFfxTMHCQpXw2+WjoDx52I4IT9RatQGhq9HJ4B0SpkwsKU2zJr2G5vMaFdvfzTGU1tnnG88jVH3+t2H8qzKW/vRfs2E0oTZp2sPEyuyxIMdrCFNZbFLtt93VySucc2p33jMwZKhHNOha8ERsqfrcseKfoT/rE4sYLbeV1jSaf3re1BouNsZBeKFRpXR+zbY5mXT+u7bxDfpIBRumRjXb1mp29g8LZpb2RspQ3rc+0cl0juoZ10axN9zNoGtObBWK936V1rdA/a5xa/yv1opAN3L2sWLHzPhQVffaltbGi7oKbfCbaEOzR9dS3KzZUBoc3r8u7prR+/YkpX//u2q2vPE8mmmoIuSRJwIrWqubAOMbSUQ1vb0eDkzJKp55hlF7ogWGt5Pb66KutljUdY1WKGsjcZUy1mp+rtvKZgHE3HH38mUW9c1WS1Ox4YXX0eyuucQ8WiYT7FWfF6SyD5fYnI81j+89iRXjRmUkQPpdG/RHbGaTzHezn42RO1toULOpMxoRO/ImKYFOG+HH1RAx/gdN7vWMr6OJ4VZ4jcTPs1Z9vtzeVXINA9ySb50OjeKNNxg9sQWGt8o+C7Pq2Z3NtGYzESFVhou6uzMqHs0G3UzjtFWn59RmnT4pg9/rGV9Zj2TTUhEw5ZGp1RbETV8l17jx3dZfW0qalFXNpnoVV2kwmmSam/3UhlSpzhweFWyb8L7uarZj4qqEoNEzvo3GkMElYs4DsdUGxIBUn30S2/5Np77Ua2nXIafc6gAhMm7bO70u6uom+cnsm0+NarbYKJW9PLP/svcAcTqr244vs3jsGj1jPRLTrIQ5c+PX3fv9nA5J9dknsT0QfGnhKmApGYwWonEbH9trpCCYHSArIx2q6W7coSNpYWUnfvrVsTuydjyW0CCfGXOmZ6g+l6xv/yq5htHHzrd6rWAllnxWovFriKs0vnHHTxmJh2qjmk1dFKi2a2wplcXi7jnLLGM5X4Q8MDuZysW3ncwlb2T30V5yjUYHccsbOpXYC8uwuHcKKHscm2sjO20bs5/dyX393ykIXLRgvGuyMy6r2vavjrG+cvcpJDPLuBWayecdRSu5Rv/M1zO6braXxB3+nJqNnrsXgcXsKzPUKqje6URTUHxYgV9Cbo6ho+79kdqMJ2aWub41Kf+yvjfPRLOK7etMdF+xSbTs150v04qi6DkFwTd2ZzP5TUpiI0fd8uLu4Y4c5+O3Vxf12eqRSdnn/LK0HNLUrPmX9B4V3q6hBMNpPZNLxfb5NomN2/b9CuLNHXVPC8c/e2xco3uo2VJ/JFydQ26aHemIjOgVHg/8RWSZ9bljyb/3u/Riusc2afXPF3f4r5Im08Nov466E4uazeQAuWNmQNpmjrom1FZYOO5+XSl95WU0tOYQ8MCvb8tYp65SyRvP932VXCNfj7akyc2ovBDM1mNj41AV3euirjLeXDJbGd6nspskl3ZTie57ZHvBlXlo0JZXXkaTr+ES8WCt+qzY/EyA8RCJrV001G+n6DapzXzVgt7FVd2mIOxIjGq2bUf3RE3+6UiqTprpZLyNKIbbI+GRhaXqsyQfz1UyPYr6Zwqpx0VsjoFo/BriqhrHuGYzW9Q1czHp9p4oKHFPTEk1W1LeRhPDrQjPUH2O7SoZEtuEWau3hztMt3N+cukjNA4v1r0v6nbrqGumiO32ntix+eQBolqquhXL0YQGOUTMWViqPsd2lSyIrcZrXfp0epUH3a47mxqAuMouRtksRs9Eh+pQdVrH7xOu9nXb51dr9aFnHIuUfcqC2Vmqz9UY9xdcw9ur3elrMhqPhD4Wdftd+tjXbGbEZubtW7UOkb7/bV07QhQUf3iAlKx4uwc9I+Ym3gvDbA0+bR+ueSMdVVi5NbHtxwdSs2FY16gBiKsO1dntZGRygNRGznN95N5XbKgJUGxZ8kY+ml5RwAMLa9XnlrdG9TnavQXX+P3flqKtcIwMCxnVCCEybttXPb9PzRZ1tXGMMgYuJntxve78qhYUZPelZ+TUmtUjc2vVZ35vqs9+iW1H1Pq2djtZyuSu3NlCK0fdXa81m28cTmzSrTILjHF7quN3ozl8wvRD9WmzeJvxzHJEV6mjXNE2WY2p+c24EA1igGCzqOuyMaDY2jAFAbknLngiZ/zF1OrwqdGseGYlm6X2xFYybf2nPXJZ+vhypZKBuLPVRjaR7xS7NTxou0YxyvKIcYbqc8FfxFaHz5qKFf+SylN4bsWmDrytf75mU/hEg2qVRsZt+35rNtd4Zbgy2marjV1MpGbDakfNZ8GT8X3z/p2VrPhHOmqXEVvJtPVg45H+4IV1CRvLluF0+3bGNRvQqxhZW7izmfqphQaOuu6IzR6xTiYIeOTReIb9e3l5OaKY5x6J7ZAUeh969jO3RMSCBwIUmnow8RMax9hR1+nZUdczXj8xM4XejyS6MkQaOzwSHniwXOfYz4ffZGzXDbEdlkKbJR7RcVhFwoLFxy2xrxJ2A4rkcyw8+vt0Zzu9fqKb4LptZyF/CiUHpJONnRkLZlaqT9iMTfV5DWLbL322fUn1FUtiRcic+TchsBqQLL+2cGfre+njdDN6v/BRGRJsZZiCUMkx6UgywZz5GarPN1YyJuie2PaWg21LH5Mr1WyKhAXz1tncsGI8SiMBUv+ErJuXkTq5GlIZxh5rXIN+kKkh0vieuHfVp12A8b5Ok5yRnoitPiCFvoa4ymHGA9MjyZlqQFVCbRxebOpjez5mBq5mCoytQyujpQ8R3PGtJzzngcRS9bljyRupLN72SWxQMz3wpa17vSUWPBKfvCWGFONRMTOuQ+tea7bI4DAKyngjsTaq2UCNKHuAk/K2BQ/EVnErUPLaaGPlOvZObH6rn65i19uUJuQ/hAa3hOp5l/8cH1vz5Kqqt0r3dMrUPlBxbfw7mMUoOyK4AyDikYW16nPDCy9y+LwWsR2SQiscUvoTBE8GscvfVwpCv4fo6OSheF+xmbelK6M1EtXzlh43MCZI+MXcSvWpgZxn3sZqOfQzxHZo6bPPvMzaYi+sXzOg/hx1+1yPCAgNQlEUqcX3p41qtjEnY7hMP1SfykL1mfIvS1nnuD6x1Qe8/R3q3pYya+PUziFVCTYpCPR4iA5PdsQ0Cs3Sglp3Rs0B56qLQENSfc75xdRS9blrAoxlneNHiO2wT2x/6xY2qZ2KcjDvOxtH3f5a7cHJelc1+s6d1XeSGHU9x7X04eDxwKPxi/j9aF+w4rlz92EhtjPE1dddytRWqZ2bQSVXmVaafR2iTxPbfniwsnqsTruY7NiQjqhi20v8no4sJB26SiteBiMIHDGxAQccdft7P5tpFK+R2tmfo25fKQixAbkqKmszA03MKT3jWDbZfBLmLKwCjKFosj5l36/zdwxnBmzkrftsPhGrnogtN6YIj2gwE6WC3HCfTRHg91JrTk4kquumXrR9GWSUrQstGzbkI6rUQkIiw1YJn9xUMjYiOxtWxXbInXXv9KF7WngNLJLWh7P/Y+5j24/mVrHAPSqq2usSNtajH436csjVjZ5xPCmWe9VnYhlgPLardDMVG+QUrZ2bkKCn2WhFbty98IgGs/SxYXvkyPbnYTTA6/xYYhLDt38V2L+QUuYff3tNRjqgJgC9jwkSYnzL4kCTkolb3XCJrT5AMw5xb9VSTmJY8LuEljM+epyM5sY1m0/UuSZw/7PVyWWP3Vkvm5QFULMioxzNTG9CQsLEakgAFetRXaWbJDbIDtBMzKqnZmjJxrg5GxD2ql61I+SpISE7BEw6rTUVyYkO2/u1Pe81sCIiJaUazUzPY0aEa0lqJWvW1DL5ZOBT0XfPMXXlpY/QeC+sHswAobbIHnA7vnpJY5+kThxE12c2EGrWI9pUC3jiwVL1qSl45UUMAW6F2A6vn7pkPd3qhzLpr2/geI7Dxk8MPn7hGdRrWoymDcwhf/FgqfrUbHjmVVSft0Vsh2jGpextM2dISes2V8o3PkR7HdZsC6ZGSsUNa+n8HFV9PrGwshzS1I2UXVSfN0dshzWcbm9LHzvj3MVhOerWxoRMZxlPEXMmRvXacjBajaHVaRNmPH2zoT+t+kx5ZiWzT25weLB/05etpXlA0Fuy5Mq49uljxnguthTGnRmfKW8XPxQTFvhGpuCF0NqBrM/YKkhxX5vvyKx8UgQDrNigPiCFdntzZ6ssQjDUgBZ1a0O1q0bhoi88jvr8MlSpalYSldei+pzzaLym81n1+SpZD/dAbDui1rpvYmw0zVmqB9MBwnAcdSuLQ7SDd5FHScADoUHSgUax5U0eRP7M+lwwtwwwLklZspQxwb0QG3Bgr76/mm1nFVw2pDF7bJQU8G5/U571anBIeGyoXxlI399Er/jphTBj0ZhD2rQZViwl6/PeiO0Qzbg91mwTYzMgZ0COuqUFIe8d6HbWD4vHnLmRpnZvVZT2ZFrADao+F43qU1ktXy9ZiurzHolNHzDu3gvi+6KImXGawNBqNox/bxcfbXGUVsx4sNqYK3mRR7KpcaeWWZ+alFdW0lG736NoybS1yTrpbVFXDyZp3b4j6Vp+SpfK4Cq6zPiL2PgQpVHs+Hf0TmAucx6ZWmZ9Vqx5JpWO2n0T2yGa6TPj3Dy1c28Tw0AUCMowlua9pnIICOFosqTPgiciq0PUvruWMe7Z5wNPZ2R9LnkmG5E6drTEBrvWo6Fiwrqnr9/GUdcZkJnOjsAyX3K/fJAwoUahcdDN+rFPQMwDD2f8nZolyxHf+T6PPFleN03JK89y+Lz/Bd3fj2va6qjrMO3p8dGsjVMQXKLBTP4qVkysrvt+acNjwRzNjpodDhqPCbpZj9aWVWPFkjfGqiYImRn3On+rPguWvelpBAOt2A4t6vYZo1xbOOoOa1HXxTfYMfu6AKIBB5cJPh4+LupD9aGsaK1mPVJac0l44sHwvnm/YhUbXngVm4BxEpvfersodj3dEPt+1RCS1m1/76qJnFaWn/ZzbWZDjF+/j7cR0prCY8ovZpaqz5KMF1ayozZWYtO0r5869Lf0URnPGJ1B5VtWYCnW+U2CqvkvzqI12PE6us01h4AZT5a6z5ota14lwHjcxAY1YevbsM91C5sZ425Aqw275jh67Vpxw+vIJqEuEXMWFt4q7/kaovoUYvs4LMVXXtStrdZRh7Ooq9k1IwR1xd5eyuuo5FO/VZ+OpepzJapPIbZTPrEKpzdftEOZ9O0DhN2A2r81ZVPh6quQ25blqDpFAXPmZ6g+1yxJZUwgxGZCMw51j45f4Y8nrXNmp61ignv2GMBuGedlRKsKEQ/MrRdvRfUpxGZJM30GGFcExou6DCz1sqT66P2onipazWZUzhPTs1Sf+8mndNSE2I56+7f9nKK31r2yrNmGhB0FHpPeqrYdK5YjyUdSzHk6Q/WZ8i/pYJyWBQOt2NTBmm3Tm7jKfFGXAS3qvlNPid8cmrokN03FipfebAgYmIJmzl+Wh09NzZKXUWWiCrFdULOFrTQzYdPTcUjjGrudOgNa1P19xTIUHqqzuk2zY8W/oyA1hc8Dv6yzPne88Uwuh08hNnN3trBVXNVnzRYa7pMr9OBqtv1+WYX/oS1QF05bVzyPYlTgEDRSdmVxzSoKXvl3UIMkweCJ7TDNuGx6at3XeBY1226QHmQFKTCxiOP9fhUqNryNJHN8QsQTD1ZrzpqKnFdRfQqxnfeATVppxqHu7Rh4KN/0UM02xAdfs6FAf5K2H6vePv9/agqKJkykHMXhM+GRuZXqU1OS8cpSVJ+IbdGZSA8EzCa9rYgWbA7EAH5/LAL8wcbNbdjgExLi4RztGil0k2JZUFKwG8X+lYNPRGzlzrEn/o2s3QqxcfF+VjvNTIh7MzdcG4urJkSDPqwVFKzwmRDh4OI0FZyDRgM1mpqSHbqhtLGcLkIiK2t1gIoNeW+xQoJRERssD5hAzlj31LrfUBinjYb4A9dMarZsyVBMUDg4aCbUTZ9IsTPKQbin+zQmstR8wo6cbIDDIsHNElvBptUrzSPqzXhyZagaBY/wJsTg2iqjirs18U4Irb1QCtKmZylAhgf07KgLE9b0lwA1Me7VXE9cFfA4+ApxqAh5YG4ZUwMbXkX1KRVbP8jZtlZQPlFPrXvN2vC9rvAIrlALKUJiAjw0mdRelkhICCzXXzQ5q4EpggV3RWywal36UMx6m0muDTPQwSEm77Xt7jak5uAAiljUiNgEGM+YWHbUNCkrOXwK+ia29EBoRkjQ08FMs+YR085N0Bux7ePyvD+qjWREDhuXXbuEuXWdplmxlnUOQf89tmPG3ao3e+r2fNPrOeoqfKY8knzTELjspM928toteCK2orW9hOwfUX0KrlWxwZpFq6NuhNfT27VizdzwMQoIOj0Uvy+PHmp0J72tutzD4dNjbplLABUl696GUQKp2I4K4tu35je9eWUkFu/7TYeRITMWREfUAhO2clg6cHB/5NFyoWNHzhsvMpIRXL9ig5RZa80W89ZT9VKStWbSt1UJXSzqKiaEhEaerXNJEv82nQ5JCLDdktyyloO94KcqNtBMWm9b1aOXbX1A9dD9b6HwmTFjargT358n3S2SWsiMxQFV8bGszxVL1rLQIfjJik2TkrQ89A4Rq55qtoKtYdqoQ4h35mHGISAisDxAzXsMteGGOmoRkbGH3p+qT3k1CAZAbHtxVdy6bhH31PatWRnHKHtEZxDbXo4dWO7DA4T4I+8Knaf6rEjJZfFWMJSj6H7HKD7gqJv1dhg1d9RVltlEHlMWJJZW1NcIj+YGVJ8zFiSWVW7JkjeJWxEMq2KD7UFxVdjTQ16RGjekJ4TGlWNARMTkotdBPAozyLZadXrGy2DLumeFiEAqtrNrNtV6GFXo3qoXTWD42fY1mzZodc9ZNAaQXNRfUqOr2SJ+MSewpLWcF97EdEgw1IptX7MFrWTRl7iqYGMco+wRHD0UuwSNHNvhUrqFtDfbJgY5JoiZW6o+NZCxkrAVwdCJbU8z7e5sfS19ZMSGn25CfLDPNiEkwb8gYuVzr3HNakTHULeRstupPmuykR7WBTdHbJAf8KmPenOi37IxXNRV+Pjf1jAUE2LiJu+TC4cZOzJWo5npKVxmTC0bHfurtJSjp+B2iG3LtvXdHRD0RGyazNgff1856i+qzwivmWNy0SCjJGU9mmOVi0fC1PK67a9SKqQmuC1iO0wzSW9BG1sKw302RfCxqOsSEh7VfGKxqFCQjkhGNSEgaR0UcVT1WbAWsZngFokNNmxbb/n+wvAqMuNFUJ+QEpfIUPWJkf4hHZHOwCckNk6d+Nx9zUSNIbhdYqvJCVvFVUlvYXgZU8N9NocYF6/1NzwnYSpjMyKFQURIZDiF/nyVcnJx5xDcNrHtY5SD1pXVVU+z0YqN8d5Z0Gpkfg59j0nP6BARE1jeR5pMVJ+CeyG2mryVZhyS3pzq160S/PYl4ss/33pUekaXmATPevaZkonqU3A/xAYrpq00M2XZ09u7JDea0KmLLcnXZCNSM06YElvHrYztKglGQmwVWWsmgUPCG33Zk8c9C8cKVmTUo3lcfeZnqD7HdpUEIyI2WB+on2Yse7rlt2yMjSc5Y9a7IhvRwxqyILBeWd6wkrAVwT0TW0HeSjMTpqx6I9Ooc2LTaDYsR6RnVMTMLAcs47tKgpESG6wOLHD2R2w5pbWr/vHHtSIfkZ5RoZgytV7nGNdVEoyc2DYH3dni3ownl/xNV5PdHTmr0SwqKDzi1kCe06pPCYgWjIjYYHkgkm/WG7FllK0SfKz1jBnpiNY5fOKzVJ9jukoCIbYPmilajzUhYU/iGs2KJy5b5yhIRzQmmBAQWw9ddmzJRjVMEQix/VGz/dX657PeVIMp87Nl7QU5mxG53u5Vn4H1OseGfMR5DgIhNvLWo6HqMcOpYs0D53QEx6X63AvZfeurJKpPgRAbFWseaVMeTnm+aib98X9jTHpGRUyMb92LzMhE9SkQYnt/HGYtP1sR4fW0ILAjY4boGWl9oSTE+GeoPlNKGRMIhNg+08z8QP7AW08DBDNB/I6UNdVo9uRdZmepPsd1lQRCbIY0k7YK4hUR655qgJKchOMN8DXpiPSMHnNi66CakhUZlcw+BUJsbY9H1hq24hMZBxhjeXTKDi4waAqWo9IzhsyILFWf47tKAiG2M2gmaXX6iEl7E8R/Vz1oNFuWI1pUUETMCK1Vn+O6SgIhNs5PG40O1GxZb529z/tZmopNb/69DNQccnaG6nNcV0kgxHYRzeStdcOEqLfMovxDzL1Xfa5HJGX3iFpn0ae1sWuRsguE2GxoJmn13Qjxe6oPSjb41BQjU316xCSW6xyi+hQIsV1AM6plWhf2dvDJcNj01sUbquozsl7n2IzqKgnu7oDyswj4q3XXveB/5PjD5arPfU7qOarPjZCaQCo2LhggeK0bVqEQG5eqPgNrg01RfQqE2OhiUTcjahVXJWTS3TkTMYm16lOTk7IV1adAiI1OHHWL1t8iIOjNePKeWwvTs1SfGWtRfQqE2Lqt2YKWB1GRsJEdd2xmn1OmuJZjgpoVqWR9CoTY6MUEsu1AtZSlUExVnzMSS9WnpmJFKodPgRBbX4L4SasgfkohlcTJw6fPjNhS9VlTsmYtV1cgxEaPMcqz1gNUwqv0fTjmoxYwt1Z91mxZS/9SwF33ZRhEzea2euwr6C0F4fZfSTFPLPAsaG2f9fnKm6zSCKRiu07NNm0l2YQ3GSC0qj4Tayl7wZa17KgJhNi4orgqb3VnmzBlKV/TH4fPiNhayr4lJ5MxgUCIjatH8iWth6opK2lxN22DiOgM1eeWjI30KgVCbAzInc0jJkXWOeIzVJ8lOTlbOcwLhNh+smaLWv98PnJiC0gIWl1QOOoWnI4qEVUgGCixbdh8M+5+b5WP1ZI6IiFgYklqOWtRfQqE2BjI0se6hdhAMRshsSkSpniWCzmajLUcPgVCbENCTtGyxKDwCUYlrnJJmFmrPjUr1qL6FAiGRmwVa54OPOjb0XwjMxJca9XnmpVMPgWCIRIb5Oxa3dkivLvflldMmBul1fNF9ZnKSoxAMGRi25GyOCAgeuO+F29nxNYVbsGaTEhNIBg2sWmyVkG8ImZ9p0etCSHT1rEJR3fUCtYSYCwQ3AKxQUnWKq7yiFndoeVQeJbqc0MmXnUCwe0QW01O3FKzOUSkd7TGcInqMxd3DoHgtogNNmxbNQgB4Z24iO1Vn6F1gHFOLqpPgeA2ia0iI2ip2VyiO0hB2Ks+A2spe8pGFm8FgtslNthQtiZiRqxvurPkkxBZWUMCFKzZyOKtQHDrxFaSt4q+J0Q3m4IQMiOwXLyFDWs2ovoUCO6B2CAnaQ38jUlvrnGuiJlZqz4hYyWHT4Hgnohty6aV2DzCmyI2h4RZawYXR9Y5NBlLOXwKBPdGbJARtYqrErIbmQu6zJieofpMWcrkUyC4T2LLKVtJISQY/NKHwmPK1Fr1uWNNKqQmENwvscG6NZIPZuQDPqS5+ExJsF1xKVmTyuFTILh3YsuYH1j68Ae69OERkBwwOOfIDHhLJgHGAsE4iE2zPuD0PxsgsQVNNoGoPgUCIbajSJkfWPoYkjubIiQiav1Nj5HaRlSfAsEYia0m5YG2JYoZzwxH9RlYS9kzcolbEQjGSWywYta62Jrw9uPTw0kjkHItVZ8ZGYUs3goE4yW2ioxZa6U0/VFHXY8ZoeXiLRSkZOxk9ikQjJvYYNlKbDBj9UNVT8D8DNXnlhW57KgJBEJsACVp61aYS/IDjroxMwKUpZpgw1JUnwKBEBt/9NniFiJRTK9KbIqE2YH1k8OUVjekJhAIhNi+CeKjA5aN2VUozW2k7FiqPjNWss4hEAixHVrUDVsqJYdp78Tm4BG35mZxdJ2jYk0q6xwCgRAbRx11/VZH2pANfao+k9ZgGU5kfWasZfIpEAixnSKLFb8ODBA2Pa1z7G28lag+BQIhNno0MfJaxUw+BV2vc4RE1gHGWzbkPdaPAoHg7oitImPR+vvHHRKbIiQmsAwwponFK+R2EgiE2LAaIOQkrY66EetOmvSK5CzVZ05KIWMCgUCIjTOXPqa0dcOii/fZHGZnqD4rUlJKWbwVCITYzq/ZMqIW6nGILkpB8JgS41oHGO/XOWT2KRAIsV1Ys22JocMUhIApMY717HN5M4EyAoEQG0MfIOSELZWVQ3RGlytiRmit+tyyHHTigkAgAMta5edp+O8D5tua/2usyHSImFurPjU5K1nnEAikYusaO/JWQtIoQnYnj4cKt0llx1r1uZZ1DoFAKrZ+4PP3AVqqqfh/RyTnDhOS1pURTmR9Zh0tlAgEAqnYaPeg3TJppWOFxxMpJcW3HpiLR0Jsvc5RkJHKOodAIBVb3wj5+yhB1azZUgI1ioiCCfFZqs+cTMYEAoEQ23Xwi+igMbdu/rwAKhyCVo3pqaowF9WnQCDExpUj7wL+Rn2Q2CFy+/qfMTJIStnKmEAgQHpsXF8QXx5Z11BnEbcmE9WnQCAV288Sssd/0B19gpqUVLI+BQKp2PjhjbaKXSe/fcVKVJ8CgVRsQ4FHwgOXyOp3rFhLnSYQCLExqDHCI1GjHlWWh8+CFancAAKBENswP0HC3MLzVlM3qewCgUCIjSEv7S7wPnXcDi+C7NiykgBjgUCI7TYQMWWCS4337VPVONSU5KL6FAiE2Li5nptHRYKPh8alZoPPji0huZhDCgRCbLf9qQI0E3Zsm3g+JescAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQCAQCAQCgUAgEAgEAoFAIBAIBAKBQHBj+P82LNLIY7lRlQAAAABJRU5ErkJggg==', WM_DP = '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';
/** Kuitansi pembayaran (DP / Pelunasan), dibuat setelah Unit Kerja menyatakan lunas. */
function kuitansiDocx_(b, pk, logo, no, dpNo) {
  const set = bSet_(), own = company_(b.ownerId) || {}, pay = company_(b.companyId) || {}, W = 10206, bk = '000000', dp = b.kind === 'dp', ulogo = unitLogo_(own, 'rIdLogoUnit');
  const T = function (t, o) { return wr_(t, Object.assign({ font: 'Arial', sz: 10.5, color: bk }, o || {})); };
  const acc = parseJson_(b.account, null) || accountOf_(b.ownerId), raw = Utilities.base64Decode(dp ? WM_DP : WM_LUNAS), z = imgSize_(raw), ww = 12.5;
  let x = kopSurat_(logo, ulogo, set.kopName, [set.kopAddress, [set.kopPhone ? 'Telp. ' + set.kopPhone : '', set.kopEmail].filter(Boolean).join('   ·   ')]);
  x += wp_(wback_('rIdWm', ww, ww * z.h / z.w) + T('KUITANSI ' + (dp ? 'DP' : 'PELUNASAN'), { b: true, sz: 17 }), { al: 'center', before: 240, after: 20 });
  x += wp_(T('No. ' + no, { sz: 9.5 }), { al: 'center', after: 220 });
  const k1 = 2700, k2 = W - k1, row = function (k, v) { return [wc_(wp_(T(k)), { w: k1, vAlign: 'top' }), wc_(v, { w: k2, vAlign: 'top' })]; };
  const rows = [row('Sudah terima dari', wp_(T(pay.name || '-', { b: true })) + (pay.address ? wp_(T(pay.address, { sz: 9 })) : '')),
    row('Uang sejumlah', wp_(T(terbilang_(b.total), { i: true, b: true }))),
    row('Untuk pembayaran', wp_(T((dp ? 'DP' : 'Pelunasan') + ' Invoice No. ' + b.no)) + jobsOf_(pk).map(function (j, i) { return wp_(T((i + 1) + '. ' + j.clientName + ' · ' + j.serviceName + ' · ' + j.code, { sz: 9 }), { before: 30 }); }).join('')),
    row('Rincian', receiptAmount_(b, pk).map(function (t) { return wp_(T(t), { after: 30 }); }).join('')),
    row('Tanggal diterima', wp_(T(idDate_(b.paidAt))))];
  if (acc) rows.push(row('Diterima di rekening', wp_(T(acc.bank + ' ' + acc.number + ' a.n. ' + acc.holder))));
  if (!dp && dpNo) rows.push(row('Keterangan', wp_(T(receiptDpNote_(dpNo)))));
  x += wt_([k1, k2], rows, { border: bk, mar: [90, 130, 90, 130] }) + wp_('', { after: 260 });
  const s = 3900, l = W - s;
  const pic = wp_('', { after: 1700 });
  const nominal = wt_([3900], [[wc_(wp_(T(rp_(b.total), { b: true, sz: 16 }), { al: 'center' }), { w: 3900 })]], { border: bk, bsz: 12, mar: [140, 100, 140, 100] });
  x += wt_([l, s], [[wc_(nominal + wp_('', { line: 60 }), { w: l, vAlign: 'top' }), wc_(wp_(T('Diterima oleh,'), { al: 'center' }) + wp_(T(own.name || '', { b: true }), { al: 'center' }) + pic + wp_(T(b.paidByName || '(..............................)', { u: !!b.paidByName }), { al: 'center' }), { w: s, vAlign: 'top' })]], { mar: [0, 0, 0, 0] });
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return { images: [{ rid: 'rIdWm', bytes: raw, ext: 'png' }].concat(ulogo ? [ulogo] : []),
    document: xml + '<w:document ' + W_NS + '><w:body>' + x + '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="800" w:right="850" w:bottom="800" w:left="850" w:header="400" w:footer="300" w:gutter="0"/></w:sectPr></w:body></w:document>',
    footer: xml + '<w:ftr ' + W_NS + '>' + wp_(T('Dibuat otomatis oleh aplikasi ' + set.appName + '.', { sz: 7.5 }), { al: 'center' }) + '</w:ftr>' };
}
/* ---------- kuitansi (update-97) ----------
 * Nomor diberikan saat Unit Kerja menyatakan lunas; PDF-nya baru dibuat saat pertama kali diunduh, lalu disimpan di Drive unit penagih.
 * Disimpan di Tagihan.files → kw: {no, key, id}. Satu tagihan = satu nomor, juga bila status lunasnya dibatalkan lalu dinyatakan lunas lagi. */
function receiptNo_(b) {
  const f = parseJson_(b.files, {});
  if (!f.kw) { f.kw = { no: docNumber_('KWT/{KODE}/{TAHUN}/{BULAN}/{NO}', 'KWT', b.ownerId, 'month', num_(b.paidAt)) }; b.files = JSON.stringify(f); }
  return f.kw.no;
}
/** Simpan hanya kolom files, tanpa membangunkan semua aplikasi. */
function billFilesSave_(row) { sheet_('Tagihan').getRange(row._row, SHEETS.Tagihan.indexOf('files') + 1, 1, 1).setValues([[row.files]]); }
function receiptFile_(b) {
  if (!num_(b.paidAt)) throw err_('Kuitansi tersedia setelah tagihan dinyatakan lunas', 'STATE');
  const pk = findBy_('Paket', 'id', b.packId), key = '1|' + b.paidAt;
  const dpOf = function () { return b.kind === 'pelunasan' && isTrue_(pk.dpOn) ? dpBillPaid_(pk) : null; };
  let kw = parseJson_(b.files, {}).kw, dp = dpOf(), dpNo = dp ? (parseJson_(dp.files, {}).kw || {}).no : '';
  if (!kw || (dp && !dpNo)) withLock_(function () {   // lunas sebelum update-97: nomor diberikan saat pertama kali dibuka
    dp = dpOf();
    if (dp) { dpNo = receiptNo_(dp); billFilesSave_(dp); }
    const row = findBy_('Tagihan', 'id', b.id);
    if (!row || String(row.paidAt) !== String(b.paidAt)) throw err_('Status tagihan berubah. Muat ulang halaman.', 'STATE');
    receiptNo_(row); billFilesSave_(row); kw = parseJson_(row.files, {}).kw;
  });
  const base = kw.no.replace(/[\\/]/g, '-'), out = { name: base + '.pdf', mime: 'application/pdf', no: kw.no };
  if (kw.id && kw.key === key) {
    try { const f = DriveApp.getFileById(kw.id); if (!f.isTrashed()) { out.data = Utilities.base64Encode(f.getBlob().getBytes()); return out; } } catch (e) { /* buat ulang */ }
  }
  const logo = invoiceLogo_();
  let blob;
  try { blob = docxToPdf_(docxBlob_(kuitansiDocx_(b, pk, logo, kw.no, dpNo), logo, base + '.docx'), stagingFolder_(), base); }
  catch (e) { console.warn('docx→pdf: ' + e.message); blob = HtmlService.createHtmlOutput(kuitansiHtml_(b, pk, kw.no, dpNo)).getAs('application/pdf'); }
  out.data = Utilities.base64Encode(blob.getBytes());
  let id = '';
  try { id = storePut_(b.ownerId, blob, out.name, 'Kuitansi').id; } catch (e) { console.warn('simpan kuitansi: ' + e.message); return out; }   // tetap bisa diunduh
  try {
    withLock_(function () {
      const row = findBy_('Tagihan', 'id', b.id), f = row ? parseJson_(row.files, {}) : {};
      if (!f.kw || String(row.paidAt) !== String(b.paidAt)) return trashFile_(id);
      if (f.kw.id) trashFile_(f.kw.id);
      f.kw.key = key; f.kw.id = id; row.files = JSON.stringify(f); billFilesSave_(row);
    });
  } catch (e) { console.warn('simpan kuitansi: ' + e.message); }
  return out;
}

/** Invoice PDF / Word sebuah tagihan. Dibuat saat pertama kali diminta, lalu dipakai ulang selama verifikasinya sama. */
function invoiceFile_(b, fmt) {
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', sg = invoiceSigns_(b), key = ['97', b.verifiedAt, b.approvedAt || 0].concat(sg.map(function (s) { return s.key; })).join('|');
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
      if (cur !== nf && cur.kw) nf.kw = cur.kw;
      if (cur !== nf) ['pdf', 'docx'].forEach(function (k) { if (cur[k]) trashFile_(cur[k]); });   // versi sebelum tanda tangan lengkap
      nf[fmt] = file; row.files = JSON.stringify(nf);
      billFilesSave_(row);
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
