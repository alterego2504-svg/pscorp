/**
 * Theme.gs — tema latar header Beranda (HP).
 * Superadmin membuat tema: nama, gambar (data URL terkompres), tanggal mulai–selesai,
 * cakupan seluruh perusahaan ('all') atau satu Unit Usaha, dan warna teks (terang/gelap).
 * Aplikasi memilih sendiri tema yang sedang berlaku; tema Unit Usaha mengalahkan tema seluruh perusahaan.
 * Tanpa tema berlaku → header polos.
 */
const THEME_TEXT = { light: 'Terang', dark: 'Gelap' };
/** Paket warna aplikasi (nilai warnanya di app.css). Kosong = Biru PSCorp (bawaan). */
const APP_COLORS = ['krem-marun', 'krem-biru', 'tahun-baru', 'natal', 'ramadan', 'idul-adha', 'imlek', 'hut-ri'];
function appColor_(v) { v = String(v || ''); return APP_COLORS.indexOf(v) >= 0 || v === 'biru' ? v : ''; }

function themeOn_(t) { return !(t.deleted && String(t.deleted) !== 'false'); }
function themeOut_(t, withImg) {
  const o = { id: t.id, name: t.name, start: Number(t.start), end: Number(t.end), scope: t.scope || 'all', text: t.text === 'dark' ? 'dark' : 'light', color: appColor_(t.color), updatedAt: Number(t.updatedAt) || 0 };
  if (withImg) o.image = t.image || '';
  return o;
}
/** Unit Usaha yang relevan untuk pengguna: unitnya sendiri + induknya (bila anak perusahaan). */
function themeScopesOf_(u) {
  const s = ['all'];
  const c = u.companyId && company_(u.companyId);
  if (c) { s.push(c.id); if (c.parentId) s.push(c.parentId); }
  return s;
}
/** Tema yang belum berakhir dan berlaku untuk pengguna (disimpan di HP; Superadmin mengelola semuanya lewat theme.list). */
function themesFor_(u) {
  const today = Number(Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd'));
  const sc = themeScopesOf_(u);
  return readAll_('Themes').filter(function (t) {
    return themeOn_(t) && Number(t.end) >= today && sc.indexOf(t.scope || 'all') >= 0;
  }).map(function (t) { return themeOut_(t, true); });
}

/* ---------- API (Superadmin) ---------- */
function themeGuard_(u) { if (u.role !== 'superadmin') throw err_('Hanya Superadmin yang bisa mengatur tema', 'FORBIDDEN'); }

/** Semua tema (termasuk yang sudah selesai), dengan gambar. */
function hThemeList_(p, ctx) {
  themeGuard_(ctx.user);
  return readAll_('Themes').filter(themeOn_).map(function (t) { return themeOut_(t, true); })
    .sort(function (a, b) { return b.start - a.start; });
}

function hThemeSave_(p, ctx) {
  const u = ctx.user;
  themeGuard_(u);
  const name = str_(p.name, 80);
  const start = Number(p.start), end = Number(p.end);
  const scope = p.scope && p.scope !== 'all' ? str_(p.scope, 40) : 'all';
  const text = p.text === 'dark' ? 'dark' : 'light';
  const color = scope === 'all' ? appColor_(p.color) : '';   // warna aplikasi seragam: hanya dari tema seluruh perusahaan
  if (!name) throw err_('Nama tema wajib diisi', 'VALIDATION');
  if (!validDay_(start) || !validDay_(end)) throw err_('Tanggal mulai dan selesai wajib diisi', 'VALIDATION');
  if (end < start) throw err_('Tanggal selesai tidak boleh sebelum tanggal mulai', 'VALIDATION');
  if (scope !== 'all') { const c = company_(scope); if (!c || c.type !== 'usaha') throw err_('Pilih Unit Usaha yang valid', 'VALIDATION'); }
  if (p.image !== undefined && p.image !== '' && (String(p.image).length > 48000 || !/^data:image\/(png|jpeg|webp);base64,/.test(p.image))) throw err_('Gambar tidak valid atau terlalu besar', 'VALIDATION');
  return once_(p.opId, function () {
    return withLock_(function () {
      ensureHeader_('Themes');   // kolom 'color' (update-79)
      const now = Date.now();
      if (p.id) {
        const t = readAll_('Themes').find(function (x) { return x.id === p.id && themeOn_(x); });
        if (!t) throw err_('Tema tidak ditemukan', 'NOT_FOUND');
        Object.assign(t, { name: name, start: start, end: end, scope: scope, text: text, color: color, updatedAt: now });
        if (p.image) t.image = p.image;
        if (!t.image) throw err_('Pilih gambar latar', 'VALIDATION');
        update_('Themes', t);
      } else {
        if (!p.image) throw err_('Pilih gambar latar', 'VALIDATION');
        insert_('Themes', { id: uid_('th'), name: name, image: p.image, start: start, end: end, scope: scope, text: text, color: color, createdBy: u.id, createdAt: now, updatedAt: now, deleted: '' });
      }
      log_(u.id, 'theme_save', name + ' · ' + start + '–' + end + ' · ' + scope);
      return hThemeList_(p, ctx);
    });
  });
}

function hThemeDelete_(p, ctx) {
  const u = ctx.user;
  themeGuard_(u);
  return withLock_(function () {
    const t = readAll_('Themes').find(function (x) { return x.id === p.id && themeOn_(x); });
    if (!t) throw err_('Tema tidak ditemukan', 'NOT_FOUND');
    t.deleted = Date.now(); t.updatedAt = Date.now(); t.image = '';
    update_('Themes', t);
    log_(u.id, 'theme_delete', t.name);
    return hThemeList_(p, ctx);
  });
}
