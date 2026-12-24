/* DIBUAT OTOMATIS dari gas/Logic.gs — jangan diedit di sini. */
/**
 * Logic.gs — mesin kondisi bertingkat untuk Service Builder.
 * Kode yang SAMA dipakai di server (validasi) dan di browser (lewat logicSource()).
 *
 * Struktur kondisi (bisa bersarang tanpa batas praktis):
 *   { op: 'AND' | 'OR', rules: [ {field, op, value} | {op, rules:[...]} ] }
 *
 * Kondisi dipasang pada:
 *   - field.showIf          → judul isian (termasuk tipe 'section' yang menyembunyikan semua isian di bawahnya)
 *   - field.options[].showIf → pilihan isian
 * Kondisi hanya boleh merujuk isian SEBELUMNYA, sehingga evaluasi berurutan & deterministik.
 * Isian yang tersembunyi dianggap kosong bagi kondisi lain (cascade).
 */

function lgEmpty_(v) {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

function lgNum_(x) {
  if (Array.isArray(x)) x = x[0];
  if (x === null || x === undefined || x === '') return NaN;
  const s = String(x).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return Date.parse(s);
  return parseFloat(s.replace(',', '.'));
}

function lgRule_(rule, ans) {
  if (!rule) return true;
  if (rule.rules) return lgGroup_(rule, ans);
  const v = ans[rule.field];
  const t = rule.value === undefined || rule.value === null ? '' : String(rule.value);
  const arr = Array.isArray(v) ? v.map(String) : (lgEmpty_(v) ? [] : [typeof v === 'object' ? (v.name || 'file') : String(v)]);
  const list = t.split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(String);
  const a = lgNum_(v), b = lgNum_(t);
  switch (rule.op) {
    case 'eq': return Array.isArray(v) ? arr.indexOf(t) >= 0 : (arr[0] || '') === t;
    case 'neq': return !lgRule_({ field: rule.field, op: 'eq', value: t }, ans);
    case 'contains':
      return Array.isArray(v) ? arr.indexOf(t) >= 0 : (arr[0] || '').toLowerCase().indexOf(t.toLowerCase()) >= 0;
    case 'not_contains': return !lgRule_({ field: rule.field, op: 'contains', value: t }, ans);
    case 'in': return arr.some(function (x) { return list.indexOf(x.toLowerCase()) >= 0; });
    case 'not_in': return !lgRule_({ field: rule.field, op: 'in', value: t }, ans);
    case 'gt': return !isNaN(a) && !isNaN(b) && a > b;
    case 'gte': return !isNaN(a) && !isNaN(b) && a >= b;
    case 'lt': return !isNaN(a) && !isNaN(b) && a < b;
    case 'lte': return !isNaN(a) && !isNaN(b) && a <= b;
    case 'empty': return lgEmpty_(v);
    case 'not_empty': return !lgEmpty_(v);
    default: return true;
  }
}

function lgGroup_(g, ans) {
  if (!g || !g.rules || !g.rules.length) return true;
  if (g.op === 'OR') return g.rules.some(function (r) { return lgRule_(r, ans); });
  return g.rules.every(function (r) { return lgRule_(r, ans); });
}

/** Hitung visibilitas setiap isian & pilihan, serta nilai efektif (yang tersembunyi dibuang). */
function lgResolve_(fields, answers) {
  answers = answers || {};
  const eff = {};
  const out = { visible: {}, options: {}, values: eff };
  let secVisible = true;
  (fields || []).forEach(function (f) {
    if (f.type === 'section') {
      secVisible = lgGroup_(f.showIf, eff);
      out.visible[f.id] = secVisible;
      return;
    }
    const vis = secVisible && lgGroup_(f.showIf, eff);
    out.visible[f.id] = vis;
    let allowed = null;
    if (f.options) {
      allowed = f.options.filter(function (o) { return lgGroup_(o.showIf, eff); })
        .map(function (o) { return String(o.value); });
      out.options[f.id] = allowed;
    }
    if (!vis || f.type === 'info') return;
    let v = answers[f.id];
    if (allowed) {
      if (Array.isArray(v)) v = v.map(String).filter(function (x) { return allowed.indexOf(x) >= 0; });
      else if (!lgEmpty_(v) && allowed.indexOf(String(v)) < 0) v = '';
    }
    eff[f.id] = v;
  });
  return out;
}

function lgValidate_(fields, answers) {
  const r = lgResolve_(fields, answers);
  const errors = {};
  (fields || []).forEach(function (f) {
    if (!r.visible[f.id] || f.type === 'section' || f.type === 'info') return;
    let v = r.values[f.id];
    if (f.type === 'location') {
      // isian "Alamat (lokasi)": { text, lat, lng, src, mark } — teks alamat wajib, titik opsional
      if (typeof v === 'string') v = { text: v };
      if (v && typeof v === 'object' && !String(v.text || '').trim()) v = '';
      r.values[f.id] = v;
    }
    if (lgEmpty_(v)) { if (f.required) errors[f.id] = 'Wajib diisi'; return; }
    const s = typeof v === 'object' ? '' : String(v);
    if (f.type === 'number') {
      const n = lgNum_(v);
      if (isNaN(n)) errors[f.id] = 'Harus berupa angka';
      else if (f.min !== undefined && f.min !== '' && n < Number(f.min)) errors[f.id] = 'Minimal ' + f.min;
      else if (f.max !== undefined && f.max !== '' && n > Number(f.max)) errors[f.id] = 'Maksimal ' + f.max;
    } else if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
      errors[f.id] = 'Format email tidak valid';
    } else if (f.type === 'tel' && !/^[0-9+()\-\s]{6,20}$/.test(s)) {
      errors[f.id] = 'Nomor telepon tidak valid';
    }
    if (!errors[f.id] && f.maxLength && s.length > Number(f.maxLength)) errors[f.id] = 'Maksimal ' + f.maxLength + ' karakter';
    if (!errors[f.id] && f.type === 'checkbox' && Array.isArray(v)) {
      if (f.maxSelect && v.length > Number(f.maxSelect)) errors[f.id] = 'Pilih maksimal ' + f.maxSelect;
      else if (f.minSelect && v.length < Number(f.minSelect)) errors[f.id] = 'Pilih minimal ' + f.minSelect;
    }
  });
  return { ok: Object.keys(errors).length === 0, errors: errors, values: r.values, visible: r.visible };
}

/** Daftar persyaratan yang berlaku untuk jawaban tertentu (juga memakai logika kondisional). */
function lgRequirements_(requirements, fields, answers) {
  const r = lgResolve_(fields, answers);
  return (requirements || []).filter(function (q) { return lgGroup_(q.showIf, r.values); });
}

/** Sumber fungsi logika untuk disisipkan ke browser — satu sumber kebenaran. */
function logicSource() {
  return [lgEmpty_, lgNum_, lgRule_, lgGroup_, lgResolve_, lgValidate_, lgRequirements_]
    .map(function (f) { return f.toString(); }).join('\n');
}
