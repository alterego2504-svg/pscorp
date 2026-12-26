/* PSCorp — isian "Alamat (lokasi)" universal + bantuan Google Maps (Rp 0).
 * Nilai: { text, lat, lng, src: ''|'map'|'link'|'gps'|'mark'|'unit', mark }
 *  - text selalu boleh diketik manual (alamat yang belum ada di peta tetap bisa disimpan)
 *  - titik (lat/lng) opsional: dari Cari di peta, tempel link Google Maps, Pakai lokasi saya, atau Titik patokan
 *  - patokan: tempat terdekat yang dipilih dari peta; teks alamat TIDAK diubah, titiknya dipakai untuk jarak & navigasi */
'use strict';
var GEO = {
  has: function (l) { return !!(l && l.lat !== '' && l.lng !== '' && l.lat != null && l.lng != null && isFinite(l.lat) && isFinite(l.lng)); },
  q: function (l) { return GEO.has(l) ? l.lat + ',' + l.lng : (l && l.text) || ''; },
  /** Buka lokasi / rute di aplikasi Google Maps (APK & EXE: aplikasi bawaan; web: tab baru). */
  open: function (url) { if (window.Native && Native.available) Native.call('openExternal', { url: url }); else window.open(url, '_blank', 'noopener'); },
  pointUrl: function (l) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(GEO.q(l)); },
  /** Navigasi dari posisi saat ini ke tujuan (atau rute lengkap bila origin/waypoint diberikan). */
  dirUrl: function (dest, origin, via) {
    var u = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(GEO.q(dest));
    if (origin && GEO.q(origin)) u += '&origin=' + encodeURIComponent(GEO.q(origin));
    if (via && GEO.q(via)) u += '&waypoints=' + encodeURIComponent(GEO.q(via));
    return u;
  },
  label: function (l) { return l ? (l.text || '') + (l.mark ? ' · patokan: ' + l.mark : '') : ''; },
  /** HTML ringkas untuk daftar jawaban: alamat + tautan Buka di Google Maps. */
  html: function (l) {
    if (!l) return '';
    if (typeof l === 'string') return esc(l);
    return esc(l.text || '') + (l.mark ? ' <span class="muted">(patokan: ' + esc(l.mark) + ')</span>' : '') +
      (GEO.has(l) || l.text ? ' <a class="maplink" href="' + esc(GEO.pointUrl(l)) + '" data-ext>' + ic('pin', 'sm') + ' Buka di Google Maps</a>' : '');
  },
  km: function (x) { return x === null || x === undefined || x === '' ? '–' : String(Math.round(x * 10) / 10).replace('.', ',') + ' km'; },
  min: function (x) { if (x === null || x === undefined || x === '') return '–'; x = Math.round(x); return x >= 60 ? '±' + Math.floor(x / 60) + ' jam ' + (x % 60) + ' mnt' : '±' + x + ' mnt'; }
};
/* tautan bertanda data-ext dibuka lewat GEO.open (aplikasi Google Maps di HP) */
document.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[data-ext]');
  if (a) { e.preventDefault(); GEO.open(a.getAttribute('href')); }
});

/**
 * Komponen isian lokasi.
 * opts: { value, onChange(v), placeholder, quick: true (pilihan cepat Kantor saya / Kantor unit lain / Alamat lain), mine: true (pilihan cepat awal = kantor saya) }
 */
function locInput(opts) {
  opts = opts || {};
  var v = opts.value && typeof opts.value === 'object' ? Object.assign({}, opts.value) : { text: opts.value || '' };
  var mode = v.src === 'unit' ? 'unit' : 'other';
  var root = el('div', { class: 'loc' });
  var emit = function () { draw(); if (opts.onChange) opts.onChange(v.text || GEO.has(v) ? Object.assign({}, v) : ''); };
  var set = function (nv) { v = Object.assign({ text: '', lat: '', lng: '', src: '', mark: '' }, nv); emit(); };
  var units = function () { return (DB.companies || []).filter(function (c) { return c.location && (c.location.text || GEO.has(c.location)); }); };
  var useUnit = function (c) { var l = c.location; mode = 'unit'; set({ text: l.text || c.name, lat: l.lat, lng: l.lng, src: 'unit', mark: l.mark || '', unitId: c.id }); };

  var quick = el('div', { class: 'loc-quick' });
  var inp = el('input', { type: 'text', placeholder: opts.placeholder || 'Ketik alamat, atau tempel link Google Maps', value: v.text || '' });
  var findBtn = el('button', { class: 'btn soft sm', type: 'button', title: 'Cari di peta' }, icEl('search', 'sm'), ' Cari');
  var sugg = el('div', { class: 'loc-sugg', hidden: true });
  var foot = el('div', { class: 'loc-foot' });
  root.append(quick, el('div', { class: 'loc-row' }, inp, findBtn), sugg, foot);

  var linkT;
  inp.oninput = function () {
    var t = inp.value;
    v.text = t; if (v.src === 'unit') { v.src = GEO.has(v) ? 'map' : ''; mode = 'other'; }
    if (opts.onChange) opts.onChange(v.text || GEO.has(v) ? Object.assign({}, v) : '');
    drawQuick();
    clearTimeout(linkT);
    if (/^https?:\/\/\S*(maps|goo\.gl|g\.co)/i.test(t.trim()) || /^\s*-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/.test(t)) linkT = setTimeout(function () { fromLink(t.trim()); }, 400);
  };
  function fromLink(url) {
    foot.innerHTML = '<span class="xs muted">Membaca titik dari link…</span>';
    API.call('geo.link', { url: url }).then(function (r) { inp.value = r.text; set({ text: r.text, lat: r.lat, lng: r.lng, src: 'link' }); toast('Titik lokasi dari Google Maps', 'ok'); })
      .catch(function (e) { draw(); toast(e.network ? 'Butuh sinyal untuk membaca link' : e.message, 'err'); });
  }
  function search(q, pick) {
    sugg.hidden = false; sugg.innerHTML = '<div class="loc-s muted">Mencari di peta…</div>';
    API.call('geo.search', { q: q }).then(function (r) {
      sugg.innerHTML = '';
      (r.items || []).forEach(function (x) { sugg.append(el('button', { type: 'button', class: 'loc-s', onclick: function () { sugg.hidden = true; pick(x); } }, icEl('pin', 'sm'), ' ' + x.label)); });
      if (!(r.items || []).length) sugg.append(el('div', { class: 'loc-s muted' }, 'Tidak ditemukan di peta. Alamat ketikan tetap bisa dipakai, atau pilih titik patokan terdekat.'));
      sugg.append(el('button', { type: 'button', class: 'loc-s muted', onclick: function () { sugg.hidden = true; } }, icEl('edit', 'sm'), ' Tetap pakai yang saya ketik'));
    }).catch(function (e) { sugg.innerHTML = ''; sugg.append(el('div', { class: 'loc-s muted' }, e.network ? 'Butuh sinyal untuk mencari di peta.' : e.message)); });
  }
  findBtn.onclick = function () {
    var q = inp.value.trim();
    if (q.length < 3) return toast('Ketik alamat dulu (minimal 3 huruf)', 'err');
    search(q, function (x) { inp.value = x.label; mode = 'other'; set({ text: x.label, lat: x.lat, lng: x.lng, src: 'map' }); });
  };
  function gps() {
    if (!navigator.geolocation) return toast('Perangkat ini tidak mendukung lokasi', 'err');
    foot.innerHTML = '<span class="xs muted">Mengambil lokasi HP…</span>';
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = Math.round(pos.coords.latitude * 1e6) / 1e6, lng = Math.round(pos.coords.longitude * 1e6) / 1e6;
      API.call('geo.reverse', { lat: lat, lng: lng }).then(function (r) { inp.value = r.text; mode = 'other'; set({ text: r.text, lat: lat, lng: lng, src: 'gps' }); })
        .catch(function () { mode = 'other'; set({ text: inp.value || (lat + ', ' + lng), lat: lat, lng: lng, src: 'gps' }); });
    }, function (err) {
      draw();
      toast(err && err.code === 1 ? (window.Native && Native.kind === 'android' ? 'Izin lokasi belum diberikan. Perlu versi aplikasi terbaru (APK) yang mendukung lokasi, lalu izinkan.' : 'Izin lokasi ditolak. Aktifkan izin lokasi untuk aplikasi ini.') : 'Lokasi HP tidak bisa diambil', 'err');
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  }
  function patokan() {
    var box = el('div', { class: 'loc-sugg' });
    var q = el('input', { type: 'search', placeholder: 'mis. Masjid Al-Ikhlas Cempaka Putih, Mall …, Gedung …' });
    var go = function () { if (q.value.trim().length < 3) return toast('Ketik nama tempat (minimal 3 huruf)', 'err');
      var keep = sugg; sugg = box; search(q.value.trim(), function (x) { sugg = keep; close(); set(Object.assign({}, v, { lat: x.lat, lng: x.lng, src: 'mark', mark: x.label.split(',')[0] })); toast('Titik patokan dipilih', 'ok'); }); sugg = keep; };
    q.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); go(); } };
    var close = modal({ title: 'Pilih titik patokan', body: el('div', null,
      el('p', { class: 'sm muted', style: 'margin-top:0' }, 'Pilih tempat yang dikenal di peta dan paling dekat dengan alamat (gedung, tempat ibadah, sekolah, mal, tempat wisata, dll). Teks alamat tidak diubah; titik patokan dipakai untuk estimasi jarak dan navigasi.'),
      el('div', { class: 'loc-row' }, q, el('button', { class: 'btn soft sm', type: 'button', onclick: go }, icEl('search', 'sm'), ' Cari')), box) });
    setTimeout(function () { q.focus(); }, 100);
  }
  function chooseUnit() {
    var list = units();
    if (!list.length) return toast('Belum ada alamat kantor unit yang diisi Superadmin', 'err');
    Pick.single({ title: 'Pilih kantor unit', selected: v.unitId ? [v.unitId] : [], items: list.map(function (c) { return { value: c.id, label: c.name + ' · ' + (c.typeLabel || '') + (c.location.text ? ' — ' + c.location.text : '') }; }),
      done: function (vs) { var c = list.find(function (x) { return x.id === vs[0]; }); if (c) { useUnit(c); inp.value = v.text; } } });
  }
  function drawQuick() {
    quick.innerHTML = '';
    if (!opts.quick) return;
    var me = DB.me && comp(DB.me.companyId), mine = me && me.location && (me.location.text || GEO.has(me.location)) ? me : null;
    var chip = function (lbl, on, fn) { return el('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), onclick: fn }, lbl); };
    if (mine && opts.hideMine && opts.hideMine() && !(mode === 'unit' && v.unitId === mine.id)) mine = null;   // kantor saya sudah dipakai di alamat lain
    if (mine) quick.append(chip('Kantor saya', mode === 'unit' && v.unitId === mine.id, function () { useUnit(mine); inp.value = v.text; }));
    quick.append(chip('Kantor unit lain…', mode === 'unit' && (!mine || v.unitId !== mine.id), chooseUnit));
    quick.append(chip('Alamat lain', mode !== 'unit', function () { mode = 'other'; if (v.src === 'unit') { inp.value = ''; set({ text: '' }); } else drawQuick(); setTimeout(function () { inp.focus(); }, 50); }));
  }
  function draw() {
    drawQuick();
    foot.innerHTML = '';
    if (GEO.has(v)) {
      var srcTxt = { map: 'dari peta', link: 'dari link Google Maps', gps: 'dari lokasi HP', mark: 'patokan: ' + (v.mark || ''), unit: 'alamat kantor unit' }[v.src] || 'tersimpan';
      foot.append(el('span', { class: 'xs loc-ok' }, icEl('check', 'sm'), ' Titik lokasi ' + srcTxt),
        el('a', { class: 'xs maplink', href: GEO.pointUrl(v), 'data-ext': '' }, 'Lihat'),
        v.src !== 'unit' ? el('button', { type: 'button', class: 'xs linkbtn', onclick: function () { set({ text: v.text }); } }, 'Hapus titik') : '');
    } else {
      foot.append(el('button', { type: 'button', class: 'xs linkbtn', onclick: gps }, icEl('pin', 'sm'), ' Pakai lokasi saya'),
        el('button', { type: 'button', class: 'xs linkbtn', onclick: patokan }, icEl('flag', 'sm'), ' Pilih titik patokan'),
        el('span', { class: 'xs muted' }, 'opsional, untuk estimasi jarak'));
    }
  }
  draw();
  return { el: root, refresh: drawQuick, get: function () { return v.text || GEO.has(v) ? Object.assign({}, v) : ''; }, set: function (nv) { set(nv || { text: '' }); inp.value = v.text || ''; }, input: inp,
    useMine: function () { var me = DB.me && comp(DB.me.companyId); if (me && me.location && (me.location.text || GEO.has(me.location))) { useUnit(me); inp.value = v.text; return true; } return false; } };
}
