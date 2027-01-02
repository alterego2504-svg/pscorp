/**
 * Dana.gs — Pengajuan Keuangan antarunit (update-98): sewa, maintenance, pengadaan, kegiatan, dan lainnya.
 *
 * Unit Usaha / Unit Kerja: Admin Finance → Direktur unit → verifikasi Admin Finance Pusat → Direktur Pusat → Surat Persetujuan.
 * Unit Support: Admin Unit Support → verifikasi Admin Finance Pusat → Direktur Pusat → Surat Persetujuan.
 * Dikembalikan Pusat: Direktur unit sendiri yang merevisi lalu langsung ke verifikasi, tanpa persetujuan ulang (Unit Support: Admin-nya).
 * Pembayaran dilakukan di luar aplikasi. Data & berkas disimpan di Spreadsheet dan folder Unit Pusat; Superadmin tidak punya akses.
 */
const DANA_ADMIN = ['admin_uu', 'fin_uk', 'admin_us'];
const DANA_KINDS = ['Sewa / Maintenance Gedung', 'Pengadaan', 'Kegiatan'];   // isi awal; selanjutnya diatur Admin Finance Unit Pusat
const DS = { DIR: 'direktur', FIN: 'verifikasi', PST: 'pusat', REV: 'revisi', REVDIR: 'revisidir', OK: 'setuju', NO: 'tolak', BACK: 'tarik' };
const DS_LABEL = { direktur: 'Menunggu Direktur', verifikasi: 'Menunggu verifikasi', pusat: 'Menunggu Direktur Pusat', revisi: 'Perlu revisi', revisidir: 'Direvisi Direktur', setuju: 'Disetujui', tolak: 'Ditolak', tarik: 'Ditarik' };
const DS_END = [DS.OK, DS.NO, DS.BACK];
const DANA_FILES = 3;

/** admin | direktur | finpst | dirpst | '' (tidak berhak). */
function dRole_(u) {
  if (u.actorId) { const a = getUser_(u.actorId); if (!a || a.role === 'superadmin') return ''; }
  if (DANA_ADMIN.indexOf(u.role) >= 0) return 'admin';
  if (u.role === 'dir_uu' || u.role === 'dir_uk') return 'direktur';
  return u.role === 'fin_pst' ? 'finpst' : u.role === 'dir_pst' ? 'dirpst' : '';
}
function danaOn_(u) { try { return !!dRole_(u) && pstReady_(); } catch (e) { return false; } }
function danaFn_(roles, fn) {
  return function (p, ctx) {
    const u = Object.assign({}, ctx.user, { dRole: dRole_(ctx.user) });
    if (!u.dRole || (roles && roles.indexOf(u.dRole) < 0)) throw err_('Akses ditolak', 'FORBIDDEN');
    if (!pstReady_()) throw err_('Modul Keuangan belum diatur', 'MODULE_DB');
    return fn(p || {}, Object.assign({}, ctx, { user: u }));
  };
}
function dIsPst_(u) { return u.dRole === 'finpst' || u.dRole === 'dirpst'; }
function dIsDir_(u, d) { return u.dRole === 'direktur' && !!d.approverId && d.approverId === u.companyId; }
function dIsAdm_(u, d) { return u.dRole === 'admin' && d.companyId === u.companyId; }
/** Pusat baru melihat pengajuan setelah Direktur unit menyetujuinya. */
function danaSee_(u, d) {
  if (dIsPst_(u)) return !d.approverId || !!parseJson_(d.steps, {}).dir;
  return d.companyId === u.companyId || dIsDir_(u, d);
}
function getDana_(u, id) {
  const d = findBy_('Dana', 'id', str_(id, 60));
  if (!d || !danaSee_(u, d)) throw err_('Pengajuan tidak ditemukan');
  return d;
}
function dStatus_(d, st) { if ([].concat(st).indexOf(d.status) < 0) throw err_('Pengajuan sedang berstatus ' + DS_LABEL[d.status] + '. Muat ulang halaman.', 'STATE'); }
function dRev_(d, p) { if (p.rev !== undefined && num_(p.rev) !== num_(d.rev)) throw err_('Pengajuan ini sudah direvisi. Muat ulang halaman.', 'STATE'); }

/* ---------- siapa yang dituju ---------- */
function danaUsers_(d, side) {
  if (side === 'finpst' || side === 'dirpst') return usersWhere_(function (u) { return u.role === (side === 'finpst' ? 'fin_pst' : 'dir_pst'); });
  if (side === 'dir') return d.approverId ? usersWhere_(function (u) { return u.companyId === d.approverId && (u.role === 'dir_uu' || u.role === 'dir_uk'); }) : [];
  return usersWhere_(function (u) { return u.companyId === d.companyId && DANA_ADMIN.indexOf(u.role) >= 0; });
}
function danaNotify_(d, title, body, sides, actorId) {
  bNotify_(sides.reduce(function (a, s) { return a.concat(danaUsers_(d, s)); }, []), title, body, 'dana/' + d.id, actorId);
}
function danaLine_(d) { return ((company_(d.companyId) || {}).name || '') + ' · ' + d.kind + ' ' + rp_(d.amount) + ' · ' + str_(d.purpose, 80); }
function danaHist_(d, u, act, note) { hist_(d, u, act, note); }
function danaStep_(d, key, u) { const s = parseJson_(d.steps, {}); s[key] = { name: u.name, role: (ROLE_INFO[u.role] || {}).label || '', unit: (company_(u.companyId) || {}).name || '', at: Date.now() }; d.steps = s; }
/** Surat ditandatangani otomatis: tanpa gambar tanda tangan, Direktur belum bisa menyetujui. */
function danaSign_(d, side, u) {
  if (!signRow_(u.id)) throw err_('Tanda tangan Anda belum terpasang. Minta Superadmin memasangnya di Organisasi, lalu coba lagi.', 'SIGN');
  signAs_(d, side, u);
}

/* ---------- isian ---------- */
/** Jenis pengajuan (update-99): satu daftar untuk semua unit, disimpan di FinSettings Unit Pusat. */
function danaKinds_() {
  const r = findBy_('FinSettings', 'key', 'danaKinds'), l = r ? parseJson_(r.value, null) : null;
  return Array.isArray(l) && l.length ? l : DANA_KINDS.slice();
}
/** payload: {op: add | rename | delete, name, old}. Pengajuan yang sudah dibuat tidak ikut berubah. */
function hDanaKinds_(p, ctx) {
  const name = str_(p.name, 50).replace(/\s+/g, ' ').trim(), old = str_(p.old, 50), same = function (x) { return x.toLowerCase() === name.toLowerCase(); };
  return withLock_(function () {
    const l = danaKinds_(), i = l.indexOf(old);
    if (p.op !== 'add' && i < 0) throw err_('Jenis ini sudah diubah. Muat ulang halaman.', 'STATE');
    if (p.op === 'delete') { if (l.length === 1) throw err_('Sisakan minimal satu jenis', 'VALIDATION'); l.splice(i, 1); }
    else {
      if (!name) throw err_('Isi nama jenis', 'VALIDATION');
      if (l.some(function (x, k) { return same(x) && !(p.op === 'rename' && k === i); })) throw err_('Jenis ' + name + ' sudah ada', 'VALIDATION');
      if (p.op === 'rename') l[i] = name; else if (l.length >= 50) throw err_('Maksimal 50 jenis', 'VALIDATION'); else l.push(name);
    }
    const r = findBy_('FinSettings', 'key', 'danaKinds');
    if (r) { r.value = JSON.stringify(l); update_('FinSettings', r); } else insert_('FinSettings', { key: 'danaKinds', value: JSON.stringify(l) });
    bust_('Dana');   // semua aplikasi mengambil daftar jenis yang baru
    log_(ctx.user.id, 'dana.kinds', p.op + ': ' + (p.op === 'add' ? name : p.op === 'rename' ? old + ' → ' + name : old));
    return { kinds: l };
  });
}
/** was: jenis pengajuan yang direvisi; tetap boleh dipakai walaupun sudah dihapus dari daftar. */
function danaInput_(p, was) {
  const kind = str_(p.kind, 50);
  if (!kind) throw err_('Pilih jenis pengajuan', 'VALIDATION');
  if (kind !== was && danaKinds_().indexOf(kind) < 0) throw err_('Jenis ' + kind + ' sudah tidak ada di daftar. Pilih jenis lain.', 'VALIDATION');
  const purpose = str_(p.purpose, 500);
  if (!purpose) throw err_('Isi keperluan', 'VALIDATION');
  return { kind: kind, purpose: purpose, amount: money_(p.amount, 'Nominal') };
}
function danaFiles_(list) {
  return (Array.isArray(list) ? list : []).slice(0, DANA_FILES).map(function (f) {
    if (!/^(image\/(png|jpe?g|webp|heic)|application\/pdf)$/.test(String(f.mime))) throw err_('Lampiran harus berupa foto atau PDF', 'VALIDATION');
    const bytes = Utilities.base64Decode(String(f.data || ''));
    if (bytes.length > 5 * 1024 * 1024) throw err_('Ukuran lampiran maksimal 5 MB', 'VALIDATION');
    return { name: str_(f.name, 120) || 'lampiran', mime: f.mime, bytes: bytes };
  });
}
/** Lampiran disimpan ke Drive di luar giliran; bila perintahnya gagal, berkas yang terlanjur naik dibuang lagi. */
function danaRun_(p, u, files, fn) {
  const id = once_(p.opId, function () {
    const up = [];
    try {
      files.forEach(function (f) { const nm = fmtDate_(Date.now(), 'yyyy-MM-dd') + ' ' + ((company_(u.companyId) || {}).code || '') + ' - ' + f.name; up.push({ id: bStore_(Utilities.newBlob(f.bytes, f.mime, nm), nm, 'Pengajuan Keuangan'), name: f.name, mime: f.mime }); });
      return bLock_(function () { return fn(up); }).id;
    } catch (e) { up.forEach(function (x) { trashFile_(x.id); }); throw e; }
  });
  return danaOut_(getDana_(u, id));
}

/** payload: {opId, kind, purpose, amount, files: [{name, mime, data}]} */
function hDanaCreate_(p, ctx) {
  const u = ctx.user, v = danaInput_(p), files = danaFiles_(p.files), c = company_(u.companyId) || {};
  const appr = c.type === 'support' ? '' : approverCompanyId_(u.companyId), probe = { companyId: u.companyId, approverId: appr };
  if (appr && !danaUsers_(probe, 'dir').length) throw err_('Direktur unit belum punya akun. Hubungi Superadmin.', 'VALIDATION');
  if (!danaUsers_(probe, 'finpst').length || !danaUsers_(probe, 'dirpst').length) throw err_('Admin Finance atau Direktur Unit Pusat belum punya akun. Hubungi Superadmin.', 'VALIDATION');
  return danaRun_(p, u, files, function (up) {
    const now = Date.now();
    const d = Object.assign({ id: uid_('K'), no: '', companyId: u.companyId, approverId: appr }, v, { status: appr ? DS.DIR : DS.FIN, rev: 0, files: up, note: '', noteBy: '',
      createdBy: u.id, createdByName: u.name, createdAt: now, updatedAt: now, steps: {}, signs: {}, doc: '', history: [] });
    danaStep_(d, 'adm', u); danaHist_(d, u, 'Diajukan'); insert_('Dana', d);
    danaNotify_(d, 'Pengajuan keuangan baru', danaLine_(d) + (appr ? '. Menunggu persetujuan Anda.' : '. Mohon diverifikasi.'), [appr ? 'dir' : 'finpst'], u.id);
    return d;
  });
}
/** Yang boleh merevisi: Admin (dikembalikan Direktur, atau Unit Support) | Direktur unit (dikembalikan Pusat). payload: + {id, rev, keep: [id lampiran lama]} */
function hDanaRevise_(p, ctx) {
  const u = ctx.user, files = danaFiles_(p.files), drop = [];
  const may = function () {
    const d = getDana_(u, p.id);
    need_(d.status === DS.REVDIR ? dIsDir_(u, d) : dIsAdm_(u, d), 'Pengajuan ini tidak menunggu revisi Anda');
    dStatus_(d, [DS.REV, DS.REVDIR]); dRev_(d, p);
    return d;
  };
  const v = danaInput_(p, may().kind);
  const out = danaRun_(p, u, files, function (up) {
    const d = may(), old = parseJson_(d.files, []), keep = old.filter(function (f) { return (p.keep || []).indexOf(f.id) >= 0; });
    if (keep.length + up.length > DANA_FILES) throw err_('Maksimal ' + DANA_FILES + ' lampiran', 'VALIDATION');
    old.forEach(function (f) { if (keep.indexOf(f) < 0) drop.push(f.id); });
    const was = num_(d.amount), dir = d.status === DS.REVDIR, toFin = dir || !d.approverId;
    if (dir) { danaSign_(d, 'dir', u); danaStep_(d, 'dir', u); }
    Object.assign(d, v, { files: keep.concat(up), rev: num_(d.rev) + 1, status: toFin ? DS.FIN : DS.DIR, note: '', noteBy: '', updatedAt: Date.now() });
    danaHist_(d, u, 'Direvisi', was !== v.amount ? rp_(was) + ' menjadi ' + rp_(v.amount) : '');
    update_('Dana', d);
    danaNotify_(d, 'Pengajuan sudah direvisi', danaLine_(d), toFin ? ['finpst', 'adm'] : ['dir'], u.id);
    return d;
  });
  drop.forEach(trashFile_);
  return out;
}

/** payload: {opId, id, rev, act: approve | verify | accept | return | reject | withdraw, note} */
function hDanaAct_(p, ctx) {
  const u = ctx.user;
  const id = once_(p.opId, function () {
    return bLock_(function () {
      const d = getDana_(u, p.id), now = Date.now(), note = str_(p.note, 1000), dir = dIsDir_(u, d), fin = u.dRole === 'finpst', top = u.dRole === 'dirpst';
      const mustNote = function () { if (!note) throw err_('Alasan wajib diisi', 'VALIDATION'); };
      dRev_(d, p);
      switch (p.act) {
        case 'approve':
          need_(dir, 'Hanya Direktur unit yang bisa menyetujui'); dStatus_(d, DS.DIR);
          danaSign_(d, 'dir', u); danaStep_(d, 'dir', u); d.status = DS.FIN; danaHist_(d, u, 'Disetujui Direktur unit');
          danaNotify_(d, 'Pengajuan keuangan menunggu verifikasi', danaLine_(d), ['finpst', 'adm'], u.id);
          break;
        case 'verify':
          need_(fin, 'Hanya Admin Finance Unit Pusat yang bisa memverifikasi'); dStatus_(d, DS.FIN);
          danaStep_(d, 'fin', u); d.status = DS.PST; danaHist_(d, u, 'Diverifikasi Pusat');
          danaNotify_(d, 'Pengajuan keuangan menunggu persetujuan', danaLine_(d), ['dirpst'], u.id);
          break;
        case 'accept':
          need_(top, 'Hanya Direktur Unit Pusat yang bisa menyetujui'); dStatus_(d, DS.PST);
          danaSign_(d, 'pusat', u); danaStep_(d, 'ok', u); d.status = DS.OK;
          if (!d.no) d.no = docNumber_('PK/{KODE}/{TAHUN}/{BULAN}/{NO}', 'PK', d.companyId, 'month');
          danaHist_(d, u, 'Disetujui Direktur Pusat');
          danaNotify_(d, 'Pengajuan keuangan disetujui', danaLine_(d) + '. Surat Persetujuan ' + d.no + ' sudah tersedia.', ['adm', 'dir', 'finpst'], u.id);
          break;
        case 'return': {
          const atDir = d.status === DS.DIR;
          need_(atDir ? dir : d.status === DS.PST ? top : fin, 'Pengajuan ini tidak menunggu keputusan Anda'); dStatus_(d, [DS.DIR, DS.FIN, DS.PST]); mustNote();
          Object.assign(d, { status: atDir || !d.approverId ? DS.REV : DS.REVDIR, note: note, noteBy: atDir ? 'Direktur' : 'Unit Pusat' });
          danaHist_(d, u, 'Dikembalikan ' + d.noteBy, note);
          danaNotify_(d, 'Pengajuan keuangan dikembalikan', danaLine_(d) + '. Catatan: ' + note, d.status === DS.REV ? ['adm'] : ['dir', 'adm'], u.id);
          break;
        }
        case 'reject':
          need_(d.status === DS.DIR || d.status === DS.REVDIR ? dir : d.status === DS.FIN ? fin : top, 'Pengajuan ini tidak menunggu keputusan Anda'); dStatus_(d, [DS.DIR, DS.REVDIR, DS.FIN, DS.PST]); mustNote();
          { const pst = dIsPst_(u); Object.assign(d, { status: DS.NO, note: note, noteBy: pst ? 'Unit Pusat' : 'Direktur' }); }
          danaHist_(d, u, 'Ditolak ' + d.noteBy, note);
          danaNotify_(d, 'Pengajuan keuangan ditolak', danaLine_(d) + '. Alasan: ' + note, ['adm', 'dir'], u.id);
          break;
        case 'withdraw':
          need_(dIsAdm_(u, d), 'Hanya pengaju yang bisa menarik pengajuan'); dStatus_(d, d.approverId ? [DS.DIR, DS.REV] : [DS.FIN, DS.REV]);
          { const to = d.status === DS.REV ? [] : [d.approverId ? 'dir' : 'finpst']; d.status = DS.BACK; danaHist_(d, u, 'Ditarik pengaju'); if (to.length) danaNotify_(d, 'Pengajuan keuangan ditarik', danaLine_(d), to, u.id); }
          break;
        default: throw err_('Tindakan tidak dikenal', 'VALIDATION');
      }
      d.updatedAt = now; update_('Dana', d);
      return d;
    }).id;
  });
  return danaOut_(getDana_(u, id));
}

/* ---------- data keluar, sinkron, MyTask ---------- */
function danaOut_(d) {
  return { id: d.id, no: d.no || '', companyId: d.companyId, approverId: d.approverId || '', kind: d.kind, purpose: d.purpose, amount: num_(d.amount), status: d.status, rev: num_(d.rev),
    files: parseJson_(d.files, []), note: d.note || '', noteBy: d.noteBy || '', createdByName: d.createdByName, createdAt: num_(d.createdAt), updatedAt: num_(d.updatedAt), steps: parseJson_(d.steps, {}), history: parseJson_(d.history, []) };
}
/** Yang tuntas lebih dari setahun hanya ada di Excel. */
function danaSync_(user) {
  const u = Object.assign({}, user, { dRole: dRole_(user) });
  if (!u.dRole || !pstReady_()) return null;
  const old = Date.now() - 370 * 864e5;
  return readAll_('Dana').filter(function (d) { return danaSee_(u, d) && !(DS_END.indexOf(d.status) >= 0 && num_(d.updatedAt) < old); }).map(danaOut_);
}
function danaNeeds_(u, d) {
  if (d.status === DS.DIR && dIsDir_(u, d)) return 'Persetujuan';
  if (d.status === DS.REVDIR && dIsDir_(u, d)) return 'Revisi';
  if (d.status === DS.REV && dIsAdm_(u, d)) return 'Revisi';
  if (d.status === DS.FIN && u.dRole === 'finpst') return 'Verifikasi';
  return d.status === DS.PST && u.dRole === 'dirpst' ? 'Persetujuan' : '';
}
function danaTasks_(user) {
  const u = Object.assign({}, user, { dRole: dRole_(user) });
  if (!u.dRole || !pstReady_()) return [];
  return readAll_('Dana').filter(function (d) { return danaSee_(u, d) && danaNeeds_(u, d); }).map(function (d) {
    return { type: 'dana', title: danaNeeds_(u, d) + ' pengajuan: ' + str_(d.purpose, 60), sub: ((company_(d.companyId) || {}).name || '') + ' · ' + d.kind + ' ' + rp_(d.amount), link: 'dana/' + d.id, at: num_(d.updatedAt) };
  });
}

/* ---------- berkas ---------- */
/** payload: {id, fileId} → lampiran; {id} → Surat Persetujuan (PDF, dibuat saat pertama kali diunduh). */
function hDanaFile_(p, ctx) {
  const d = getDana_(ctx.user, p.id);
  if (p.fileId) {
    const f = parseJson_(d.files, []).find(function (x) { return x.id === p.fileId; });
    if (!f) throw err_('Lampiran tidak ditemukan');
    let file = null;
    try { file = DriveApp.getFileById(f.id); if (file.isTrashed()) file = null; } catch (e) { file = null; }
    if (!file) throw err_('Lampiran sudah dihapus dari Drive Unit Pusat', 'GONE');
    return { name: f.name, mime: f.mime, data: Utilities.base64Encode(file.getBlob().getBytes()) };
  }
  if (d.status !== DS.OK) throw err_('Surat tersedia setelah disetujui Direktur Unit Pusat', 'STATE');
  const base = d.no.replace(/[\\/]/g, '-'), out = { name: base + '.pdf', mime: 'application/pdf' };
  if (d.doc) { try { const f = DriveApp.getFileById(d.doc); if (!f.isTrashed()) { out.data = Utilities.base64Encode(f.getBlob().getBytes()); return out; } } catch (e) { /* buat ulang */ } }
  const logo = invoiceLogo_();
  let blob;
  try { blob = docxToPdf_(docxBlob_(danaDocx_(d, logo), logo, base + '.docx'), stagingFolder_(), base); }
  catch (e) { console.warn('docx→pdf: ' + e.message); blob = HtmlService.createHtmlOutput(danaHtml_(d)).getAs('application/pdf'); }
  out.data = Utilities.base64Encode(blob.getBytes());
  try {
    const id = bStore_(blob, out.name, 'Surat Persetujuan');
    withLock_(function () {
      const row = findBy_('Dana', 'id', d.id);
      if (!row) return trashFile_(id);
      if (row.doc) trashFile_(row.doc);
      row.doc = id;
      sheet_('Dana').getRange(row._row, SHEETS.Dana.indexOf('doc') + 1, 1, 1).setValues([[id]]);   // tanpa membangunkan semua aplikasi
    });
  } catch (e) { console.warn('simpan surat: ' + e.message); }   // tetap bisa diunduh
  return out;
}
/** Isi surat: dipakai versi docx dan HTML cadangan. */
function danaLetter_(d) {
  const s = parseJson_(d.steps, {}), c = company_(d.companyId) || {}, n = parseJson_(d.files, []).length;
  const who = function (x) { return x ? x.name + (x.role ? ' (' + x.role + ')' : '') : '-'; }, at = function (x) { return x ? idDate_(x.at) + ', ' + fmtDate_(x.at, 'HH:mm').replace(':', '.') : '-'; };
  const sg = function (side, t, x) { const g = signOf_(d, side) || {}; return { title: t, unit: (x || {}).unit || '', name: (x || {}).name || '', role: (x || {}).role || '', img: g.img || null, rid: 'rIdSign_' + side }; };
  return { unit: c,
    rows: [['Unit pengaju', c.name || '-'], ['Jenis', d.kind], ['Keperluan', d.purpose], ['Nominal disetujui', rp_(d.amount), terbilang_(d.amount)], ['Tanggal pengajuan', idDate_(d.createdAt)], ['Tanggal persetujuan', idDate_((s.ok || {}).at)], ['Lampiran', n ? n + ' berkas' : 'Tidak ada']],
    steps: [['Diajukan', who(s.adm), at(s.adm)]].concat(d.approverId ? [['Disetujui unit', who(s.dir), at(s.dir)]] : [], [['Diverifikasi', who(s.fin), at(s.fin)], ['Disetujui Unit Pusat', who(s.ok), at(s.ok)]]),
    signs: (d.approverId ? [sg('dir', 'Mengajukan,', s.dir)] : []).concat([sg('pusat', 'Menyetujui,', s.ok)]) };
}
const DANA_FOOT = 'Surat ini adalah persetujuan pengajuan, bukan bukti pembayaran.';
function danaDocx_(d, logo) {
  const set = bSet_(), L = danaLetter_(d), W = 10206, bk = '000000', ul = unitLogo_(L.unit, 'rIdLogoUnit');
  const T = function (t, o) { return wr_(t, Object.assign({ font: 'Arial', sz: 10.5, color: bk }, o || {})); };
  let x = kopSurat_(logo, ul, set.kopName, [set.kopAddress, [set.kopPhone ? 'Telp. ' + set.kopPhone : '', set.kopEmail].filter(Boolean).join('   ·   ')]);
  x += wp_(T('SURAT PERSETUJUAN', { b: true, sz: 17 }), { al: 'center', before: 220, after: 10 }) + wp_(T('PENGAJUAN KEUANGAN', { b: true, sz: 12 }), { al: 'center', after: 20 }) + wp_(T('No. ' + d.no, { sz: 9.5 }), { al: 'center', after: 220 });
  x += wp_(T('Pengajuan keuangan dari ' + (L.unit.name || '') + ' di bawah ini telah disetujui:'), { after: 140 });
  const k1 = 2700, k2 = W - k1;
  x += wt_([k1, k2], L.rows.map(function (r, i) {
    return [wc_(wp_(T(r[0])), { w: k1, vAlign: 'top' }), wc_(wp_(T(r[1], i === 0 || r[2] ? { b: true, sz: r[2] ? 12 : 10.5 } : {})) + (r[2] ? wp_(T(r[2], { i: true, sz: 9.5 }), { before: 30 }) : ''), { w: k2, vAlign: 'top' })];
  }), { border: bk, mar: [90, 130, 90, 130] }) + wp_('', { after: 200 });
  const c = [2700, 4906, 2600], line = function (r, o, f) { return r.map(function (t, i) { return wc_(wp_(T(t, Object.assign({ sz: 9.5 }, o))), Object.assign({ w: c[i] }, f)); }); };
  x += wt_(c, [line(['Tahap', 'Oleh', 'Tanggal'], { b: true }, { fill: 'E6E6E6' })].concat(L.steps.map(function (r) { return line(r); })), { border: bk, mar: [65, 120, 65, 120] }) + wp_('', { after: 240 });
  const half = W / 2, cells = L.signs.map(function (g) {
    const pic = g.img ? (function () { const k = Math.min(4.6 / g.img.w, 2.4 / g.img.h); return wp_(wimg_(g.rid, g.img.w * k, g.img.h * k), { al: 'center', before: 60, after: 40 }); })() : wp_('', { after: 1300 });
    return wc_(wp_(T(g.title), { al: 'center' }) + wp_(T(g.unit, { b: true }), { al: 'center' }) + pic + wp_(T(g.name, { u: true }), { al: 'center' }) + wp_(T(g.role, { sz: 9 }), { al: 'center' }), { w: half, vAlign: 'top' });
  });
  if (cells.length === 1) cells.unshift(wc_(wp_(''), { w: half }));
  x += wt_([half, half], [cells], { mar: [0, 0, 0, 0] });
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  return { images: L.signs.filter(function (g) { return g.img; }).map(function (g) { return { rid: g.rid, bytes: g.img.bytes, ext: g.img.ext }; }).concat(ul ? [ul] : []),
    document: xml + '<w:document ' + W_NS + '><w:body>' + x + '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="800" w:right="850" w:bottom="800" w:left="850" w:header="400" w:footer="300" w:gutter="0"/></w:sectPr></w:body></w:document>',
    footer: xml + '<w:ftr ' + W_NS + '>' + wp_(T(DANA_FOOT, { b: true, sz: 8.5 }), { al: 'center' }) + wp_(T('Dibuat otomatis oleh aplikasi ' + set.appName + '.', { sz: 7.5 }), { al: 'center' }) + '</w:ftr>' };
}
/** PDF cadangan (bila konversi Google Docs gagal). */
function danaHtml_(d) {
  const set = bSet_(), L = danaLetter_(d), td = '<td style="border:1px solid #000;padding:6px 9px;vertical-align:top">';
  const tr = function (r) { return '<tr>' + r.map(function (t) { return td + esc_(t) + '</td>'; }).join('') + '</tr>'; };
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#000;margin:28px 34px">' + kopHtml_(set.kopName, set.kopAddress, set.kopPhone, set.kopEmail, set.kopLogo, L.unit) +
    '<div style="text-align:center"><div style="font-size:16pt;font-weight:bold">SURAT PERSETUJUAN</div><b>PENGAJUAN KEUANGAN</b><div>No. ' + esc_(d.no) + '</div></div><p>Pengajuan keuangan dari ' + esc_(L.unit.name || '') + ' di bawah ini telah disetujui:</p>' +
    '<table style="width:100%;border-collapse:collapse">' + L.rows.map(function (r) { return tr([r[0], r[1] + (r[2] ? ' (' + r[2] + ')' : '')]); }).join('') + '</table><br><table style="width:100%;border-collapse:collapse;font-size:10pt">' + tr(['Tahap', 'Oleh', 'Tanggal']) + L.steps.map(tr).join('') + '</table>' +
    '<table style="width:100%;margin-top:22px"><tr>' + (L.signs.length === 1 ? '<td style="width:50%"></td>' : '') + L.signs.map(function (g) { return '<td style="width:50%;text-align:center;vertical-align:top">' + esc_(g.title) + '<br><b>' + esc_(g.unit) + '</b><br>' + (g.img ? '<img src="' + g.img.data + '" style="max-height:86px;max-width:170px"><br>' : '<br><br><br><br>') + '<u>' + esc_(g.name) + '</u><br>' + esc_(g.role) + '</td>'; }).join('') + '</tr></table>' +
    '<p style="text-align:center;font-size:9pt;margin-top:26px"><b>' + DANA_FOOT + '</b></p></body></html>';
}

/* ---------- Excel: {from, to} yyyymmdd menurut tanggal pengajuan ---------- */
function hDanaExport_(p, ctx) {
  const from = num_(p.from) || 0, to = num_(p.to) || 99999999, unit = {}, kind = {}, mon = {}, cn = function (id) { return (company_(id) || {}).name || id; };
  const rows = [['No. surat', 'Tanggal pengajuan', 'Unit pengaju', 'Jenis', 'Keperluan', 'Nominal', 'Status', 'Diajukan oleh', 'Direktur unit', 'Diverifikasi', 'Disetujui Pusat', 'Tanggal persetujuan', 'Catatan']];
  const add = function (m, k, d) { const x = m[k] = m[k] || [k, 0, 0, 0, 0]; x[1]++; x[2] += num_(d.amount); if (d.status === DS.OK) { x[3]++; x[4] += num_(d.amount); } };
  readAll_('Dana').forEach(function (d) {
    const day = dayNum_(new Date(Number(d.createdAt)));
    if (!danaSee_(ctx.user, d) || day < from || day > to) return;
    const s = parseJson_(d.steps, {}), nm = function (k) { return (s[k] || {}).name || ''; };
    rows.push([d.no || '', bDay_(day), cn(d.companyId), d.kind, d.purpose, num_(d.amount), DS_LABEL[d.status], nm('adm'), nm('dir'), nm('fin'), nm('ok'), s.ok ? bDay_(dayNum_(new Date(Number(s.ok.at)))) : '', d.note || '']);
    if (d.status === DS.BACK) return;
    add(unit, cn(d.companyId), d); add(kind, d.kind, d); add(mon, String(day).slice(0, 4) + '-' + String(day).slice(4, 6), d);
  });
  const tab = function (t, m) { return [[t, 'Jumlah pengajuan', 'Nominal diajukan', 'Jumlah disetujui', 'Nominal disetujui']].concat(Object.keys(m).sort().map(function (k) { return m[k]; })); };
  return xlsx_('Pengajuan Keuangan.xlsx', [{ name: 'Pengajuan', rows: rows }, { name: 'Per unit', rows: tab('Unit', unit) }, { name: 'Per jenis', rows: tab('Jenis', kind) }, { name: 'Per bulan', rows: tab('Bulan', mon) }]);
}
