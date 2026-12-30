/* PSCorp — formulir dinamis (logika bertingkat), editor kondisi, unggah & unduh. */
'use strict';
var FIELD_TYPES = [
  ['text', 'Teks singkat', 'edit'], ['textarea', 'Paragraf', 'list'], ['number', 'Angka', 'grid'], ['email', 'Email', 'send'], ['tel', 'Telepon', 'chat'],
  ['date', 'Tanggal', 'calendar'], ['select', 'Dropdown', 'down'], ['radio', 'Pilihan tunggal', 'check'], ['checkbox', 'Centang (multi)', 'task'],
  ['file', 'Unggah file', 'upload'], ['location', 'Alamat (lokasi)', 'pin'], ['section', 'Judul bagian', 'flag'], ['info', 'Teks info', 'alert']
];
var OPT_TYPES = ['select', 'radio', 'checkbox'];
var NONINPUT = ['section', 'info'];
var OPS = [['eq', 'sama dengan'], ['neq', 'tidak sama dengan'], ['contains', 'mengandung'], ['not_contains', 'tidak mengandung'], ['in', 'salah satu dari'],
  ['not_in', 'bukan salah satu dari'], ['gt', 'lebih dari'], ['gte', 'minimal'], ['lt', 'kurang dari'], ['lte', 'maksimal'], ['empty', 'kosong'], ['not_empty', 'terisi']];
var NOVAL_OPS = ['empty', 'not_empty'];

/**
 * Render formulir dengan logika kondisional bertingkat (judul isian & pilihan isian).
 * Bagian (section) ditampilkan sebagai kartu terpisah bila opts.cards = true.
 */
function renderForm(fields, root, opts) {
  opts = opts || {};
  var values = clone(opts.initial || {}), files = {}, nodes = {};
  root.innerHTML = '';
  var holder = root, firstCard = null;
  function newCard(title, help) {
    var c = el('div', { class: 'card' }, title ? el('h3', null, title) : null, help ? el('p', { class: 'muted sm', style: 'margin:-6px 0 12px' }, help) : null);
    root.append(c); return c;
  }
  if (opts.cards && (!fields[0] || fields[0].type !== 'section')) { holder = firstCard = newCard(opts.firstTitle || 'Rincian layanan'); }
  fields.forEach(function (f) {
    var n = { f: f, opts: {} };
    nodes[f.id] = n;
    if (f.type === 'section') {
      if (opts.cards) { holder = newCard(f.label, f.help); n.w = holder; return; }
      n.w = el('div', { class: 'fld-section' }, el('h3', null, f.label || 'Bagian'), f.help ? el('div', { class: 'muted sm' }, f.help) : null);
      holder.append(n.w); return;
    }
    var w = el('div', { class: 'fld' });
    n.w = w;
    if (f.type === 'info') { w.append(el('div', { class: 'fld-info' }, f.label ? el('b', null, f.label) : null, f.label && f.help ? el('br') : null, f.help || '')); holder.append(w); return; }
    w.append(el('label', { class: 'lbl' }, f.label || '(tanpa judul)', f.required ? el('span', { class: 'req' }, ' *') : null));
    if (f.help) w.append(el('div', { class: 'help' }, f.help));
    var input, v0 = values[f.id];
    if (f.type === 'textarea') input = el('textarea', { placeholder: f.placeholder || '', value: v0 || '', oninput: function (e) { values[f.id] = e.target.value; refresh(); } });
    else if (f.type === 'select') { input = el('select', { onchange: function (e) { values[f.id] = e.target.value; refresh(); } }); n.select = input; }
    else if (f.type === 'checkbox' && (f.options || []).length > 5) {
      // banyak pilihan (mis. Sub bidang / KBLI) → pilihan ganda dengan pencarian
      input = el('div', { class: 'pmulti' });
      var mbtn = el('button', { type: 'button', class: 'psel ph' }, '— Pilih —');
      var chips = el('div', { class: 'pchips' });
      input.append(mbtn, chips);
      n.multi = { btn: mbtn, chips: chips, allowed: [] };
      n.multi.draw = function () {
        var vs = values[f.id] || [];
        mbtn.textContent = vs.length ? vs.length + ' dipilih' : '— Pilih —';
        mbtn.classList.toggle('ph', !vs.length);
        chips.innerHTML = '';
        vs.forEach(function (v) {
          var o = f.options.find(function (x) { return String(x.value) === String(v); });
          chips.append(el('span', { class: 'pchip' }, o ? o.label : v, mbtn.disabled ? null : el('button', { type: 'button', 'aria-label': 'Hapus', onclick: function () {
            values[f.id] = (values[f.id] || []).filter(function (x) { return x !== v; }); refresh();
          } }, '✕')));
        });
      };
      mbtn.onclick = function () {
        Pick.multi({ anchor: mbtn, title: f.label, max: Number(f.maxSelect) || 0, selected: (values[f.id] || []).map(String),
          items: f.options.filter(function (o) { return n.multi.allowed.indexOf(String(o.value)) >= 0; }).map(function (o) { return { value: o.value, label: o.label }; }),
          done: function (vs) {
            // simpan sesuai urutan pilihan di formulir
            values[f.id] = f.options.map(function (o) { return String(o.value); }).filter(function (v) { return vs.indexOf(v) >= 0; }); refresh();
          } });
      };
    }
    else if (f.type === 'radio' || f.type === 'checkbox') {
      input = el('div');
      (f.options || []).forEach(function (o) {
        var box = el('input', { type: f.type, name: 'r_' + f.id + '_' + (opts.uid || ''), value: o.value,
          checked: f.type === 'radio' ? String(v0) === String(o.value) : (v0 || []).indexOf(o.value) >= 0,
          onchange: function () {
            if (f.type === 'radio') values[f.id] = o.value;
            else values[f.id] = $$('input:checked', input).map(function (x) { return x.value; });
            refresh();
          } });
        var lab = el('label', { class: 'opt' }, box, el('span', null, o.label));
        n.opts[o.value] = { lab: lab, box: box };
        input.append(lab);
      });
    } else if (f.type === 'location') {
      var li = locInput({ value: v0, placeholder: f.placeholder, onChange: function (nv) { values[f.id] = nv; refresh(); } });
      input = li.el; n.loc = li;
    } else if (f.type === 'file') {
      input = el('input', { type: 'file', onchange: function (e) { var fl = e.target.files[0]; files[f.id] = fl || null; values[f.id] = fl ? fl.name : ''; refresh(); } });
    } else {
      var t = { number: 'number', email: 'email', tel: 'tel', date: 'date' }[f.type] || 'text';
      input = el('input', { type: t, placeholder: f.placeholder || '', min: f.min, max: f.max, value: v0 || '', inputmode: t === 'number' ? 'decimal' : null,
        oninput: function (e) { values[f.id] = e.target.value; refresh(); } });
    }
    w.append(input, el('div', { class: 'emsg' }));
    holder.append(w);
  });
  function applyOptions(n, allowed) {
    var f = n.f;
    if (n.select) {
      var cur = values[f.id] || '', sig = allowed.join('|');
      if (n.sig !== sig) {
        n.sig = sig; n.select.innerHTML = '';
        n.select.append(el('option', { value: '' }, '— Pilih —'));
        f.options.forEach(function (o) { if (allowed.indexOf(String(o.value)) >= 0) n.select.append(el('option', { value: o.value }, o.label)); });
      }
      if (cur && allowed.indexOf(String(cur)) < 0) { values[f.id] = ''; cur = ''; }
      n.select.value = cur; return;
    }
    if (n.multi) {
      n.multi.allowed = allowed.map(String);
      var keep = (values[f.id] || []).filter(function (x) { return allowed.indexOf(String(x)) >= 0; });
      if (keep.length !== (values[f.id] || []).length) values[f.id] = keep;
      n.multi.draw(); return;
    }
    Object.keys(n.opts).forEach(function (v) {
      var ok = allowed.indexOf(String(v)) >= 0, o = n.opts[v];
      o.lab.style.display = ok ? '' : 'none';
      if (!ok && o.box.checked) {
        o.box.checked = false;
        if (f.type === 'radio') values[f.id] = ''; else values[f.id] = (values[f.id] || []).filter(function (x) { return x !== v; });
      }
    });
  }
  function refresh() {
    for (var pass = 0; pass < 5; pass++) {
      var before = JSON.stringify(values), r = lgResolve_(fields, values);
      fields.forEach(function (f) {
        var n = nodes[f.id];
        n.w.style.display = r.visible[f.id] ? '' : 'none';
        if (f.options) applyOptions(n, r.options[f.id] || []);
      });
      if (JSON.stringify(values) === before) break;
    }
    if (firstCard) firstCard.style.display = fields.length ? '' : 'none';
    if (opts.onChange) opts.onChange(values);
  }
  refresh();
  if (opts.readonly) {
    $$('input,select,textarea,.pmulti .psel', root).forEach(function (x) { x.disabled = true; });
    Object.keys(nodes).forEach(function (k) { if (nodes[k].multi) nodes[k].multi.draw(); });
  }
  return {
    validate: function () {
      var v = lgValidate_(fields, values);
      fields.forEach(function (f) {
        var n = nodes[f.id], m = n.w.querySelector('.emsg');
        n.w.classList.toggle('err', !!v.errors[f.id]);
        if (m) m.textContent = v.errors[f.id] || '';
      });
      var first = fields.find(function (f) { return v.errors[f.id]; });
      if (first) nodes[first.id].w.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return v;
    },
    showErrors: function (errs) { Object.keys(errs || {}).forEach(function (id) { var n = nodes[id]; if (n) { n.w.classList.add('err'); var m = n.w.querySelector('.emsg'); if (m) m.textContent = errs[id]; } }); },
    values: function () { return values; },
    files: function () { return files; }
  };
}

/** Ringkasan teks kondisi. */
function describeGroup(g, fields) {
  if (!g || !g.rules || !g.rules.length) return 'selalu';
  var lbl = function (id) { var f = fields.find(function (x) { return x.id === id; }); return f ? (f.label || id) : id; };
  var opl = function (op) { var o = OPS.find(function (x) { return x[0] === op; }); return o ? o[1] : op; };
  return g.rules.map(function (r) {
    if (r.rules) return '(' + describeGroup(r, fields) + ')';
    var f = fields.find(function (x) { return x.id === r.field; }), val = r.value;
    if (f && f.options) { var o = f.options.find(function (x) { return String(x.value) === String(r.value); }); if (o) val = o.label; }
    return '“' + lbl(r.field) + '” ' + opl(r.op) + (NOVAL_OPS.indexOf(r.op) >= 0 ? '' : ' “' + val + '”');
  }).join(g.op === 'OR' ? ' ATAU ' : ' DAN ');
}

/** Editor kondisi bertingkat (rekursif). refs = isian yang boleh dirujuk. */
function condEditor(group, refs) {
  var root = el('div');
  function draw() { root.innerHTML = ''; root.append(groupNode(group, null, 0)); }
  function groupNode(g, parent, depth) {
    var box = el('div', { class: 'cg d' + (depth % 3) });
    box.append(el('div', { class: 'cg-head' },
      el('select', { onchange: function (e) { g.op = e.target.value; } },
        el('option', { value: 'AND', selected: g.op !== 'OR' }, depth ? 'Grup: SEMUA syarat (DAN)' : 'Penuhi SEMUA syarat (DAN)'),
        el('option', { value: 'OR', selected: g.op === 'OR' }, depth ? 'Grup: SALAH SATU (ATAU)' : 'Penuhi SALAH SATU (ATAU)')),
      parent ? el('button', { class: 'iconbtn danger', type: 'button', title: 'Hapus grup', html: ic('x', 'sm'), onclick: function () { parent.rules.splice(parent.rules.indexOf(g), 1); draw(); } }) : null));
    g.rules.forEach(function (r) { box.append(r.rules ? groupNode(r, g, depth + 1) : ruleNode(r, g)); });
    if (!g.rules.length) box.append(el('div', { class: 'sm muted' }, 'Belum ada syarat.'));
    box.append(el('div', { class: 'row', style: 'margin-top:6px' },
      el('button', { class: 'btn sm', type: 'button', onclick: function () { g.rules.push({ field: refs[0] ? refs[0].id : '', op: 'eq', value: '' }); draw(); } }, '+ Syarat'),
      depth < 5 ? el('button', { class: 'btn sm ghost', type: 'button', onclick: function () { g.rules.push({ op: g.op === 'OR' ? 'AND' : 'OR', rules: [{ field: refs[0] ? refs[0].id : '', op: 'eq', value: '' }] }); draw(); } }, '+ Grup bertingkat') : null));
    return box;
  }
  function ruleNode(r, g) {
    var ref = refs.find(function (x) { return x.id === r.field; });
    var fsel = el('select', { onchange: function (e) { r.field = e.target.value; r.value = ''; draw(); } },
      !ref ? el('option', { value: r.field || '', selected: true }, r.field ? '⚠ ' + r.field + ' (tidak valid)' : '— pilih isian —') : null,
      refs.map(function (x) { return el('option', { value: x.id, selected: x.id === r.field }, x.label || x.id); }));
    var osel = el('select', { onchange: function (e) { r.op = e.target.value; draw(); } }, OPS.map(function (o) { return el('option', { value: o[0], selected: r.op === o[0] }, o[1]); }));
    var vin = null;
    if (NOVAL_OPS.indexOf(r.op) < 0) {
      if (ref && ref.options && ['eq', 'neq', 'contains', 'not_contains'].indexOf(r.op) >= 0) {
        vin = el('select', { onchange: function (e) { r.value = e.target.value; } }, el('option', { value: '' }, '— nilai —'),
          ref.options.map(function (o) { return el('option', { value: o.value, selected: String(o.value) === String(r.value) }, o.label); }));
      } else {
        var isDate = ref && ref.type === 'date' && ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'].indexOf(r.op) >= 0;
        vin = el('input', { type: isDate ? 'date' : 'text', value: r.value == null ? '' : r.value, placeholder: ['in', 'not_in'].indexOf(r.op) >= 0 ? 'nilai1, nilai2' : 'nilai', oninput: function (e) { r.value = e.target.value; } });
      }
    }
    return el('div', { class: 'cr' }, fsel, osel, vin, el('button', { class: 'iconbtn danger', type: 'button', html: ic('x', 'sm'), onclick: function () { g.rules.splice(g.rules.indexOf(r), 1); draw(); } }));
  }
  draw();
  return root;
}

/* ================= Unggah ================= */
/**
 * Pilih file: di APK/EXE memakai pemilih native (agar unggahan langsung ke Drive), di browser <input type=file>.
 * Mengembalikan [{name,size,mime, ref (native) | file (browser)}]
 */
function pickFiles(multiple, accept) {
  return pickFilesRaw(multiple, accept).then(function (l) { return typeof prepUpload === 'function' ? prepUpload(l) : l; });
}
function pickFilesRaw(multiple, accept) {
  if (Native.available) {
    return Native.call('pickFiles', { multiple: !!multiple, accept: accept || '*/*' }).then(function (list) { return (list || []).map(function (x) { return { name: x.name, size: x.size, mime: x.mime, ref: x.ref }; }); });
  }
  return new Promise(function (res) {
    var inp = el('input', { type: 'file', multiple: !!multiple, accept: accept || null, style: 'display:none', onchange: function () {
      res(Array.prototype.slice.call(inp.files).map(function (f) { return { name: f.name, size: f.size, mime: f.type || 'application/octet-stream', file: f }; }));
      inp.remove();
    } });
    document.body.append(inp); inp.click();
  });
}

function readB64(blob) {
  return new Promise(function (res, rej) {
    var r = new FileReader();
    r.onload = function () { res(String(r.result).split(',')[1] || ''); };
    r.onerror = function () { rej(new Error('Gagal membaca file')); };
    r.readAsDataURL(blob);
  });
}

/** Unggah satu file ke target {type:'cart'} | {type:'request', requestId, docRequestId}. onProgress(0..1). */
function uploadFile(item, target, onProgress) {
  onProgress = onProgress || function () {};
  var useNative = !!item.ref && Native.available;
  return API.call('upload.start', { name: item.name, mime: item.mime, size: item.size, target: target, native: useNative }).then(function (t) {
    if (useNative) {
      return Native.call('upload', { ref: item.ref, session: t.session, size: item.size, mime: item.mime, chunk: t.chunk }, onProgress)
        .then(function (r) { return API.call('upload.commit', { uploadId: t.uploadId, fileId: r.fileId }); }).then(function (r) { onProgress(1); return r.doc; });
    }
    var off = 0;
    function next() {
      var part = item.file.slice(off, Math.min(item.size, off + t.chunk));
      return readB64(part).then(function (b64) { return API.call('upload.chunk', { uploadId: t.uploadId, offset: off, data: b64 }); }).then(function (r) {
        if (r.done) { onProgress(1); return r.doc; }
        off = r.next; onProgress(off / item.size); return next();
      });
    }
    return next();
  });
}

/* downloadDoc ada di offline.js (memakai salinan offline bila ada) */
function saveB64Parts(parts, name, mime) {
  if (Native.available) return Native.call('saveFile', { name: name, mime: mime, parts: parts }).then(function (p) { toast('Tersimpan: ' + (p || name), 'ok'); });
  var bytes = parts.map(function (b) { var s = atob(b), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; });
  var url = URL.createObjectURL(new Blob(bytes, { type: mime || 'application/octet-stream' }));
  var a = el('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
}

/** Foto tanda tangan + stempel → latar kertas diputihkan (bayangan dihilangkan), tepi kosong dipotong, JPEG kecil. */
function compressSign(file) {
  return new Promise(function (res, rej) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onerror = function () { rej(new Error('Gambar tidak valid')); };
    img.onload = function () {
      var s = Math.min(1, 1000 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * s)), h = Math.max(1, Math.round(img.height * s));
      var c = document.createElement('canvas'); c.width = w; c.height = h;
      var g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url);
      // warna kertas di sekitar tiap titik = titik paling terang per petak (termasuk petak tetangga)
      var d = g.getImageData(0, 0, w, h), p = d.data, B = Math.max(24, Math.round(Math.max(w, h) / 14)), gx = Math.ceil(w / B), gy = Math.ceil(h / B), hist = [], i, x, y;
      for (i = 0; i < gx * gy; i++) hist.push(new Uint16Array(256));
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) { i = (y * w + x) * 4; hist[Math.floor(y / B) * gx + Math.floor(x / B)][Math.round(p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11)]++; }
      var top = hist.map(function (q) { var n = 0, k, sum = 0; for (k = 0; k < 256; k++) sum += q[k]; for (k = 255; k > 0; k--) { n += q[k]; if (n >= sum * .25) return k; } return 0; });
      var paper = top.map(function (v, k) { var a = k % gx, b = Math.floor(k / gx), m = 0, da, db; for (db = -1; db <= 1; db++) for (da = -1; da <= 1; da++) { var X = a + da, Y = b + db; if (X >= 0 && Y >= 0 && X < gx && Y < gy) m = Math.max(m, top[Y * gx + X]); } return Math.max(60, m); });
      var at = function (px, py) {   // haluskan antarpetak
        var fx = Math.max(0, Math.min(gx - 1, px / B - .5)), fy = Math.max(0, Math.min(gy - 1, py / B - .5)), a = Math.floor(fx), b = Math.floor(fy), a2 = Math.min(gx - 1, a + 1), b2 = Math.min(gy - 1, b + 1), u = fx - a, v = fy - b;
        return (paper[b * gx + a] * (1 - u) + paper[b * gx + a2] * u) * (1 - v) + (paper[b2 * gx + a] * (1 - u) + paper[b2 * gx + a2] * u) * v;
      };
      var x0 = w, y0 = h, x1 = 0, y1 = 0, rows = new Uint16Array(h), cols = new Uint16Array(w);
      for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
        i = (y * w + x) * 4; var q = at(x, y), lo = 255, k;
        for (k = 0; k < 3; k++) { var t = p[i + k] / q; t = t >= .86 ? 1 : t / .86; p[i + k] = Math.round(255 * t); lo = Math.min(lo, p[i + k]); }
        if (lo < 150) { rows[y]++; cols[x]++; }
      }
      for (y = 0; y < h; y++) if (rows[y] > 1) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      for (x = 0; x < w; x++) if (cols[x] > 1) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
      if (x1 <= x0 || y1 <= y0) return rej(new Error('Tanda tangan tidak terbaca. Coba foto yang lebih jelas.'));
      g.putImageData(d, 0, 0);
      var m = Math.round(Math.max(w, h) * .015); x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(w - 1, x1 + m); y1 = Math.min(h - 1, y1 + m);
      var cw = x1 - x0 + 1, ch = y1 - y0 + 1, out = '';
      [[600, .85], [520, .8], [440, .78], [360, .75], [280, .7]].some(function (o) {
        var z = Math.min(1, o[0] / Math.max(cw, ch)), r = document.createElement('canvas'); r.width = Math.max(1, Math.round(cw * z)); r.height = Math.max(1, Math.round(ch * z));
        var e = r.getContext('2d'); e.fillStyle = '#fff'; e.fillRect(0, 0, r.width, r.height); e.imageSmoothingQuality = 'high'; e.drawImage(c, x0, y0, cw, ch, 0, 0, r.width, r.height); out = r.toDataURL('image/jpeg', o[1]);
        return out.length <= 44000;
      });
      if (out.length > 44000) return rej(new Error('Gambar terlalu besar. Potong fotonya lebih dekat ke tanda tangan.'));
      res(out);
    };
    img.src = url;
  });
}

/** Logo: perkecil bertahap (WebP, transparansi tetap) sampai muat di satu sel Spreadsheet. */
function compressLogo(file, maxChars) {
  maxChars = maxChars || 44000;
  var sizes = [256, 200, 160, 128, 96];
  function attempt(i) {
    if (i >= sizes.length) return Promise.reject(new Error('Logo terlalu besar, gunakan gambar yang lebih sederhana'));
    return compressImage(file, sizes[i], 0.9, 'image/webp').then(function (u) {
      if (!/^data:image\/webp/.test(u)) return compressImage(file, sizes[i], 0.9, 'image/png');
      return u;
    }).then(function (u) { return u.length <= maxChars ? u : attempt(i + 1); });
  }
  return attempt(0);
}

/** Logo untuk surat Word/PDF (PNG, atau JPEG berlatar putih bila terlalu besar). */
function compressDocLogo(file, maxChars) {
  maxChars = maxChars || 44000;
  var sizes = [360, 300, 240, 180, 140, 110];
  function attempt(i, type) {
    if (i >= sizes.length) return type === 'image/png' ? attempt(0, 'image/jpeg') : Promise.reject(new Error('Logo terlalu besar untuk surat'));
    return compressImage(file, sizes[i], 0.9, type, type === 'image/jpeg' ? '#ffffff' : null).then(function (u) { return u.length <= maxChars ? u : attempt(i + 1, type); });
  }
  return attempt(0, 'image/png');
}

/** Kompres gambar (foto bukti, logo) di perangkat sebelum dikirim. */
function compressImage(file, maxSide, quality, type, bg) {
  return new Promise(function (res, rej) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () {
      var s = Math.min(1, maxSide / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      var g = c.getContext('2d');
      if (bg) { g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      res(c.toDataURL(type || 'image/jpeg', quality || 0.8));
    };
    img.onerror = function () { rej(new Error('Gambar tidak valid')); };
    img.src = url;
  });
}
