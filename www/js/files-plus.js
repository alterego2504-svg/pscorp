/* PSCorp — update-48: kompres foto otomatis, seret & lepas berkas, tempel gambar (Ctrl+V). */
'use strict';
var IMG_MAX = 1920, IMG_Q = 0.8, IMG_MIN = 400 * 1024;

/* ---------- kompres foto ---------- */
function isPhoto(f) { return /^image\/(jpe?g|png|webp|heic|heif)$/i.test(f.mime || '') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || ''); }
function jpgName(n) { return String(n || 'foto').replace(/\.[^./]+$/, '') + '.jpg'; }
function loadBitmap(file) {
  if (window.createImageBitmap) return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return createImageBitmap(file); });
  return new Promise(function (res, rej) {
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () { URL.revokeObjectURL(url); res(img); };
    img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Gambar tidak bisa dibaca')); };
    img.src = url;
  });
}
/** Perkecil di perangkat: sisi terpanjang ≤ 1920 px, JPEG 80%, latar putih untuk gambar transparan. */
function compressBlob(file) {
  return loadBitmap(file).then(function (img) {
    var W = img.width || img.naturalWidth, H = img.height || img.naturalHeight;
    var k = Math.min(1, IMG_MAX / Math.max(W, H)), w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h);
    if (img.close) img.close();
    return new Promise(function (res) { c.toBlob(function (b) { res(b); }, 'image/jpeg', IMG_Q); });
  });
}
function prepOne(f) {
  if (!f || !isPhoto(f) || !(Number(f.size) > IMG_MIN)) return Promise.resolve(f);
  var p;
  if (f.ref && Native.available) {
    p = Native.call('compressImage', { ref: f.ref, max: IMG_MAX, q: Math.round(IMG_Q * 100) }).then(function (r) {
      return r && r.ref && r.size ? { name: jpgName(f.name), size: Number(r.size), mime: 'image/jpeg', ref: r.ref } : null;
    });
  } else if (f.file) {
    p = compressBlob(f.file).then(function (b) {
      if (!b) return null;
      var nm = jpgName(f.name), file;
      try { file = new File([b], nm, { type: 'image/jpeg' }); } catch (e) { file = b; file.name = nm; }
      return { name: nm, size: b.size, mime: 'image/jpeg', file: file };
    });
  } else return Promise.resolve(f);
  return p.then(function (n) { if (!n || n.size >= f.size * 0.9) return f; n.origSize = f.size; return n; }).catch(function () { return f; });
}
/** Siapkan daftar berkas sebelum diunggah: foto besar diperkecil, PDF dan berkas lain tidak diubah. */
function prepUpload(list) {
  list = (list || []).filter(function (f) { return f && Number(f.size) > 0; });
  var big = list.filter(function (f) { return isPhoto(f) && Number(f.size) > IMG_MIN; }).length;
  if (big) toast('Memperkecil ' + big + ' foto…');
  var out = [], chain = Promise.resolve();
  list.forEach(function (f) { chain = chain.then(function () { return prepOne(f).then(function (x) { out.push(x); }); }); });
  return chain.then(function () {
    var c = out.filter(function (x) { return x.origSize; });
    if (c.length) {
      var a = c.reduce(function (s, x) { return s + x.origSize; }, 0), b = c.reduce(function (s, x) { return s + x.size; }, 0);
      toast(c.length + ' foto diperkecil: ' + fmtSize(a) + ' → ' + fmtSize(b), 'ok');
    }
    return out;
  });
}

/* ---------- seret & lepas + tempel ---------- */
var Drop = { zones: [] };
function hasFiles(e) { var t = e.dataTransfer && e.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, 'Files') >= 0; }
function asBrowserFiles(arr) {
  return arr.filter(function (f) { return f && f.size > 0; }).map(function (f) { return { name: f.name || 'berkas', size: f.size, mime: f.type || 'application/octet-stream', file: f }; });
}
/** Berkas dari drop. Di EXE: path asli dari Windows agar unggahan langsung ke Drive (lebih cepat). */
function filesFromDrop(fl) {
  var arr = Array.prototype.slice.call(fl || []);
  if (!arr.length) return Promise.resolve([]);
  if (Native.kind === 'windows' && Native.callWith) {
    return Native.callWith('dropRefs', {}, fl).then(function (refs) {
      if (refs && refs.length) return refs;
      return asBrowserFiles(arr);
    }).catch(function () { return asBrowserFiles(arr); });
  }
  return Promise.resolve(asBrowserFiles(arr));
}
function zoneVisible(z) {
  if (!z.node.isConnected || z.node.offsetParent === null) return false;
  var r = z.node.getBoundingClientRect();
  var vis = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
  return r.width > 0 && vis >= r.width * 0.5 && r.bottom > 0 && r.top < innerHeight;
}
function liveZones() { Drop.zones = Drop.zones.filter(function (z) { return z.node.isConnected; }); return Drop.zones.filter(zoneVisible); }
function deliver(z, list) {
  return prepUpload(list).then(function (l) { if (l.length) z.fn(l); }).catch(function (e) { toast(e.message, 'err'); });
}
/** Jadikan elemen sebagai tempat lepas berkas. onFiles(list) menerima berkas yang sudah disiapkan (foto diperkecil). */
function dropZone(node, onFiles, opts) {
  opts = opts || {};
  if (!node) return node;
  node.classList.add('dz-zone');
  var over = el('div', { class: 'dz-over', 'aria-hidden': 'true' }, el('span', { class: 'dz-ic', html: ic('upload') }), el('b', null, opts.label || 'Lepas untuk mengunggah'));
  node.append(over);
  var depth = 0, z = { node: node, fn: onFiles, focus: opts.focus || null };
  node.addEventListener('dragenter', function (e) { if (!hasFiles(e)) return; e.preventDefault(); depth++; node.classList.add('dz-on'); });
  node.addEventListener('dragover', function (e) { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  node.addEventListener('dragleave', function (e) { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) node.classList.remove('dz-on'); });
  node.addEventListener('drop', function (e) {
    if (!hasFiles(e)) return;
    e.preventDefault(); e.stopPropagation(); depth = 0; node.classList.remove('dz-on');
    filesFromDrop(e.dataTransfer.files).then(function (l) { return deliver(z, l); });
  });
  Drop.zones.push(z);
  return node;
}
// berkas yang dilepas di luar kotak: masuk ke satu-satunya kotak yang terlihat; jangan biarkan WebView membuka berkasnya
document.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', function (e) {
  if (!hasFiles(e)) return;
  e.preventDefault();
  var zs = liveZones();
  if (zs.length === 1) filesFromDrop(e.dataTransfer.files).then(function (l) { return deliver(zs[0], l); });
  else if (zs.length) toast('Lepaskan berkas di kotak unggah', 'err');
});
// tempel gambar dari papan klip (tangkapan layar, WhatsApp Desktop)
document.addEventListener('paste', function (e) {
  var cd = e.clipboardData; if (!cd) return;
  var files = Array.prototype.slice.call(cd.files || []).filter(function (f) { return f.size > 0; });
  if (!files.length) return;
  var zs = liveZones(), act = document.activeElement, z = null;
  z = zs.find(function (x) { return act && x.node.contains(act); }) || (zs.length === 1 ? zs[0] : null) || zs.find(function (x) { return x.focus; });
  if (!z) return;
  e.preventDefault();
  var stamp = new Date(), p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  var tag = stamp.getFullYear() + p2(stamp.getMonth() + 1) + p2(stamp.getDate()) + '-' + p2(stamp.getHours()) + p2(stamp.getMinutes()) + p2(stamp.getSeconds());
  var list = asBrowserFiles(files).map(function (f, i) {
    if (/^image\.(png|jpe?g|gif|webp)$/i.test(f.name) || !f.name) f.name = 'Tempelan ' + tag + (files.length > 1 ? '-' + (i + 1) : '') + '.' + ((f.mime.split('/')[1] || 'png').replace('jpeg', 'jpg'));
    return f;
  });
  toast('Gambar dari papan klip ditambahkan', 'ok');
  deliver(z, list);
});
