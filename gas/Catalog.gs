/**
 * Catalog.gs — kategori, layanan (Service Builder), favorit, klien.
 * Layanan dimiliki satu perusahaan: Unit Kerja (layanan utama) atau Unit Support (antar dokumen, driver).
 */
const FIELD_TYPES = ['text', 'textarea', 'number', 'email', 'tel', 'date', 'select', 'radio', 'checkbox', 'file', 'location', 'section', 'info'];
const OPTION_TYPES = ['select', 'radio', 'checkbox'];
const RULE_OPS = ['eq', 'neq', 'contains', 'not_contains', 'in', 'not_in', 'gt', 'gte', 'lt', 'lte', 'empty', 'not_empty'];
const ICONS = ['certificate', 'leaf', 'shield', 'helmet', 'bolt', 'flame', 'badge', 'users', 'chat', 'building', 'document', 'truck', 'car', 'briefcase', 'award', 'book', 'brush', 'images', 'presentation', 'video', 'banner', 'camera'];
const COLORS = ['blue', 'purple', 'green', 'orange', 'red', 'teal', 'slate', 'maroon', 'indigo', 'gold'];

function canManageService_(user, ownerId) {
  if (user.role === 'superadmin') return true;
  const c = company_(ownerId);
  return user.role === 'dir_uk' && c && c.type === 'kerja' && user.companyId === ownerId;
}

/* ---------- Kategori ---------- */
function categories_() {
  return readAll_('Categories').map(function (c) { return { id: c.id, name: c.name, sort: Number(c.sort) || 0 }; })
    .sort(function (a, b) { return a.sort - b.sort; });
}

function hCategorySave_(p, ctx) {
  const name = str_(p.name, 60);
  if (!name) throw err_('Nama kategori wajib');
  return withLock_(function () {
    const ex = p.id ? findBy_('Categories', 'id', p.id) : null;
    const obj = { id: ex ? ex.id : uid_('k'), name: name, sort: Number(p.sort) || 0 };
    if (ex) { Object.assign(ex, obj); update_('Categories', ex); } else insert_('Categories', obj);
    return obj;
  });
}

function hCategoryDelete_(p) {
  if (readAll_('Services').some(function (s) { return s.categoryId === p.id; })) throw err_('Kategori masih dipakai layanan');
  return withLock_(function () { const ex = findBy_('Categories', 'id', p.id); if (ex) deleteRows_('Categories', [ex]); return true; });
}

/* ---------- Layanan ---------- */
/** Formulir besar (mis. ribuan pilihan KBLI) disimpan terpecah di kolom fields..fields4. */
const FIELD_CHUNK = 45000;
function svcFields_(s) {
  const t = function (x) { return String(x == null ? '' : x).replace(/^~/, ''); };
  return parseJson_(String(s.fields || '') + t(s.fields2) + t(s.fields3) + t(s.fields4), []);
}
function splitFields_(json) {
  if (json.length > FIELD_CHUNK * 4) throw err_('Formulir terlalu besar (maks. ±180.000 karakter). Kurangi jumlah/panjang pilihan.', 'VALIDATION');
  // potongan lanjutan diawali "~" agar Spreadsheet tidak mengubahnya jadi angka/tanggal/rumus
  const parts = [];
  for (let i = 0; i < 4; i++) { const x = json.slice(i * FIELD_CHUNK, (i + 1) * FIELD_CHUNK); parts.push(i && x ? '~' + x : x); }
  return parts;
}

function serviceOut_(s) {
  const owner = company_(s.ownerId);
  return {
    id: s.id, ownerId: s.ownerId, kind: owner ? owner.type : '', categoryId: s.categoryId, name: s.name, subtitle: s.subtitle,
    description: s.description, icon: s.icon || 'document', color: s.color || 'blue', jenisDefault: s.jenisDefault || '',
    fields: svcFields_(s), requirements: parseJson_(s.requirements, []), active: isTrue_(s.active),
    sort: Number(s.sort) || 0, updatedAt: s.updatedAt,
    photoUrl: s.photoUrl || '', video: s.videoId ? { ver: Number(s.videoVer) || 0, size: Number(s.videoSize) || 0 } : null
  };
}

/* ---------- Media kartu layanan: foto (link) & video pendek (unggah, disimpan di Drive unit) ---------- */
const SVC_VIDEO_MAX = 2.5 * 1048576;   // 2 MB + toleransi
/** Link foto: https saja; link berbagi Google Drive diubah ke alamat gambar langsung. */
function normPhotoUrl_(raw) {
  const u = String(raw || '').trim();
  if (!u) return '';
  if (u.length > 600 || !/^https:\/\//i.test(u)) throw err_('Link foto harus diawali https://', 'VALIDATION');
  const m = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([a-zA-Z0-9_-]{20,})/.exec(u) || /docs\.google\.com\/uc\?(?:export=\w+&)?id=([a-zA-Z0-9_-]{20,})/.exec(u);
  return m ? 'https://lh3.googleusercontent.com/d/' + m[1] + '=w800' : u;
}

function hServiceVideo_(p, ctx) {
  return withLock_(function () {
    const s = findBy_('Services', 'id', str_(p.serviceId, 40));
    if (!s) throw err_('Layanan tidak ditemukan', 'NOT_FOUND');
    if (!canManageService_(ctx.user, s.ownerId)) throw err_('Anda tidak berhak mengubah layanan ini', 'FORBIDDEN');
    const old = s.videoId;
    if (p.remove) {
      s.videoId = ''; s.videoSize = ''; s.videoVer = Date.now();
    } else {
      const mime = String(p.mime || '');
      if (['video/mp4', 'video/webm'].indexOf(mime) < 0) throw err_('Format video harus MP4 atau WebM', 'VALIDATION');
      const bytes = Utilities.base64Decode(String(p.data || ''));
      if (!bytes.length) throw err_('File video kosong', 'VALIDATION');
      if (bytes.length > SVC_VIDEO_MAX) throw err_('Video maksimal 2 MB', 'VALIDATION');
      const folderId = (unitInfo_(s.ownerId) || {}).driveFolderId;
      if (!folderId) throw err_('Folder Drive unit belum diatur di Organisasi', 'VALIDATION');
      const blob = Utilities.newBlob(bytes, mime, 'Video kartu - ' + s.name + (mime === 'video/webm' ? '.webm' : '.mp4'));
      const f = storePut_(s.ownerId, blob, blob.getName ? blob.getName() : 'Video kartu - ' + s.name);
      if (f.held) { killFile_(f.id); throw err_('Penyimpan Unit tidak bisa dihubungi. Coba lagi nanti.', 'STORE'); }
      s.videoId = f.id; s.videoSize = bytes.length; s.videoVer = Date.now();
    }
    s.updatedAt = Date.now();
    update_('Services', s);
    if (old) trashFile_(old);
    log_(ctx.user.id, p.remove ? 'service_video_remove' : 'service_video', s.name);
    return serviceOut_(s);
  });
}

/** Isi video untuk diputar di kartu (semua akun yang bisa melihat layanan). */
function hServiceVideoGet_(p, ctx) {
  const s = findBy_('Services', 'id', str_(p.serviceId, 40));
  if (!s || !s.videoId) throw err_('Video tidak tersedia', 'NOT_FOUND');
  if (!isTrue_(s.active) && !canManageService_(ctx.user, s.ownerId)) throw err_('Video tidak tersedia', 'NOT_FOUND');
  const key = 'svv_' + s.videoId, c = CacheService.getScriptCache();
  let data = null;
  try { data = c.get(key); } catch (e) { data = null; }
  const f = DriveApp.getFileById(s.videoId);
  if (!data) { data = Utilities.base64Encode(f.getBlob().getBytes()); try { if (data.length < 95000) c.put(key, data, 21600); } catch (e) { /* terlalu besar untuk cache */ } }
  return { data: data, mime: f.getMimeType() || 'video/mp4', ver: Number(s.videoVer) || 0 };
}

/** Layanan yang boleh dilihat pengguna: semua yang aktif; ditambah yang nonaktif bila ia pengelolanya. */
function servicesFor_(user) {
  return readAll_('Services').filter(function (s) {
    return isTrue_(s.active) || canManageService_(user, s.ownerId);
  }).map(serviceOut_).sort(function (a, b) { return a.sort - b.sort || String(a.name).localeCompare(b.name); });
}

function sanitizeGroup_(g, depth) {
  if (!g || !Array.isArray(g.rules) || depth > 8) return null;
  const rules = g.rules.map(function (r) {
    if (r && Array.isArray(r.rules)) return sanitizeGroup_(r, depth + 1);
    if (r && r.field) return { field: str_(r.field, 40), op: RULE_OPS.indexOf(r.op) >= 0 ? r.op : 'eq', value: str_(r.value, 200) };
    return null;
  }).filter(Boolean);
  if (!rules.length) return null;
  return { op: g.op === 'OR' ? 'OR' : 'AND', rules: rules };
}

function sanitizeFields_(fields) {
  if (!Array.isArray(fields)) throw err_('Format formulir tidak valid');
  if (fields.length > 150) throw err_('Maksimal 150 isian per layanan');
  const seen = {};
  return fields.map(function (f) {
    const id = String(f.id || '').replace(/[^\w]/g, '').slice(0, 40);
    if (!id || seen[id]) throw err_('ID isian kosong/duplikat: ' + f.id);
    seen[id] = 1;
    const type = FIELD_TYPES.indexOf(f.type) >= 0 ? f.type : 'text';
    const o = { id: id, type: type, label: str_(f.label, 300) };
    if (f.help) o.help = str_(f.help, 1500);
    if (f.placeholder) o.placeholder = str_(f.placeholder, 200);
    if (f.required && type !== 'section' && type !== 'info') o.required = true;
    if (f.summary && OPTION_TYPES.indexOf(type) >= 0) o.summary = true;
    if (f.letter && type !== 'section' && type !== 'info' && type !== 'file') o.letter = true;
    ['min', 'max', 'maxLength', 'minSelect', 'maxSelect'].forEach(function (k) {
      if (f[k] !== '' && f[k] !== null && f[k] !== undefined && !isNaN(Number(f[k]))) o[k] = Number(f[k]);
    });
    if (OPTION_TYPES.indexOf(type) >= 0) {
      const vals = {};
      if ((f.options || []).length > 3000) throw err_('Maksimal 3.000 pilihan per isian (' + (f.label || id) + ')', 'VALIDATION');
      o.options = (f.options || []).map(function (x) {
        const v = str_(x.value, 100);
        if (!v || vals[v]) return null;
        vals[v] = 1;
        const op = { value: v, label: str_(x.label || v, 200) };
        const g = sanitizeGroup_(x.showIf, 0);
        if (g) op.showIf = g;
        return op;
      }).filter(Boolean);
    }
    const g = sanitizeGroup_(f.showIf, 0);
    if (g) o.showIf = g;
    return o;
  });
}

function sanitizeRequirements_(reqs) {
  if (!Array.isArray(reqs)) return [];
  const seen = {};
  return reqs.slice(0, 100).map(function (r) {
    const id = String(r.id || '').replace(/[^\w]/g, '').slice(0, 40);
    if (!id || seen[id] || !str_(r.label)) return null;
    seen[id] = 1;
    const o = { id: id, label: str_(r.label, 200) };
    if (r.note) o.note = str_(r.note, 500);
    const g = sanitizeGroup_(r.showIf, 0);
    if (g) o.showIf = g;
    return o;
  }).filter(Boolean);
}

function hServiceSave_(p, ctx) {
  const s = p.service || {};
  const name = str_(s.name, 120);
  if (!name) throw err_('Nama layanan wajib diisi');
  const owner = company_(s.ownerId);
  if (!owner || (owner.type !== 'kerja' && owner.type !== 'support')) throw err_('Pilih pemilik layanan (Unit Kerja / Unit Support)');
  if (!canManageService_(ctx.user, owner.id)) throw err_('Anda tidak berhak mengelola layanan unit ini', 'FORBIDDEN');
  const fields = sanitizeFields_(s.fields || []);
  const reqs = sanitizeRequirements_(s.requirements || []);
  const parts = splitFields_(JSON.stringify(fields));
  ensureHeader_('Services');
  return withLock_(function () {
    const now = Date.now();
    const ex = s.id ? findBy_('Services', 'id', s.id) : null;
    if (ex && !canManageService_(ctx.user, ex.ownerId)) throw err_('Anda tidak berhak mengubah layanan ini', 'FORBIDDEN');
    const obj = {
      id: ex ? ex.id : uid_('s'), ownerId: owner.id, categoryId: str_(s.categoryId, 40), name: name, subtitle: str_(s.subtitle, 120),
      description: str_(s.description, 3000), icon: ICONS.indexOf(s.icon) >= 0 ? s.icon : 'document', color: COLORS.indexOf(s.color) >= 0 ? s.color : 'blue',
      jenisDefault: str_(s.jenisDefault, 60), fields: parts[0], fields2: parts[1], fields3: parts[2], fields4: parts[3], requirements: JSON.stringify(reqs),
      active: s.active !== false, sort: Number(s.sort) || 0, createdAt: ex ? ex.createdAt : now, updatedAt: now,
      photoUrl: normPhotoUrl_(s.photoUrl)
    };
    if (obj.requirements.length > 49000) throw err_('Data persyaratan terlalu besar (batas sel 50.000 karakter)');
    if (ex) { Object.assign(ex, obj); update_('Services', ex); } else insert_('Services', obj);
    log_(ctx.user.id, 'service_save', obj.name);
    return serviceOut_(obj);
  });
}

function hServiceDelete_(p, ctx) {
  return withLock_(function () {
    const ex = findBy_('Services', 'id', p.id);
    if (!ex) return true;
    if (!canManageService_(ctx.user, ex.ownerId)) throw err_('Anda tidak berhak menghapus layanan ini', 'FORBIDDEN');
    deleteRows_('Services', [ex]);
    if (ex.videoId) trashFile_(ex.videoId);
    log_(ctx.user.id, 'service_delete', ex.name);
    return true;
  });
}

/* ---------- Favorit ---------- */
function favoritesOf_(uid) {
  return readAll_('Favorites').filter(function (f) { return f.userId === uid; }).map(function (f) { return f.serviceId; });
}

function hFavoriteToggle_(p, ctx) {
  return withLock_(function () {
    const ex = readAll_('Favorites').find(function (f) { return f.userId === ctx.user.id && f.serviceId === p.serviceId; });
    if (ex) deleteRows_('Favorites', [ex]); else insert_('Favorites', { userId: ctx.user.id, serviceId: str_(p.serviceId, 40) });
    return favoritesOf_(ctx.user.id);
  });
}

/* ---------- Klien (milik Unit Usaha pengaju) ---------- */
function clientsOf_(companyId) {
  return readAll_('Clients').filter(function (c) { return c.companyId === companyId; })
    .map(function (c) { return { id: c.id, name: c.name, address: c.address, loc: locClean_(c.loc) }; });
}

function upsertClient_(companyId, name, address, loc) {
  const key = String(name).trim().toLowerCase();
  const l = locClean_(loc), ls = l ? JSON.stringify(l) : '';
  const ex = readAll_('Clients').find(function (c) { return c.companyId === companyId && String(c.name).trim().toLowerCase() === key; });
  if (ex) {
    let ch = false;
    if (address && address !== ex.address) { ex.address = address; ch = true; }
    if (l && ls !== String(ex.loc || '')) { ex.loc = ls; ch = true; }         // titik lokasi klien diingat untuk pengajuan berikutnya
    if (ch) update_('Clients', ex);
    return ex;
  }
  const obj = { id: uid_('k'), companyId: companyId, name: name, address: address || '', createdAt: Date.now(), loc: ls };
  insert_('Clients', obj);
  return obj;
}
