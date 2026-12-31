/**
 * Geo.gs — layanan peta bawaan Apps Script (Rp 0, tanpa billing):
 *   cari alamat / titik patokan, ubah link Google Maps → titik + alamat, alamat dari koordinat (GPS),
 *   dan estimasi jarak + waktu tempuh (mode mobil, tanpa memperhitungkan macet).
 * Kuota akun Gmail: ±1.000 geocode & 1.000 rute per hari → hasil di-cache 6 jam.
 * Nilai isian "Alamat (lokasi)": { text, lat, lng, src: ''|'map'|'link'|'gps'|'mark'|'unit', mark }.
 *   text = alamat yang dibaca orang (boleh ketik manual); lat/lng = titik untuk jarak & navigasi;
 *   mark = nama titik patokan (bila titik dipilih dari tempat terdekat, teks alamat tidak diubah).
 */
function geoCache_() { return CacheService.getScriptCache(); }
function geoKey_(s) { return 'geo_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(s))).slice(0, 22); }
function geoCached_(key, fn) {
  const c = geoCache_(), k = geoKey_(key);
  const hit = c.get(k);
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* hitung ulang */ } }
  const v = fn();
  try { c.put(k, JSON.stringify(v), 21600); } catch (e) { /* terlalu besar */ }
  return v;
}
function geoErr_(e) {
  const m = String(e && e.message || e);
  if (/too many times|quota|limit/i.test(m)) return err_('Kuota peta hari ini habis. Alamat tetap bisa diketik manual; estimasi tersedia lagi besok.', 'QUOTA');
  return err_('Layanan peta sedang tidak bisa dihubungi. Alamat tetap bisa diketik manual.', 'GEO');
}
function geoNum_(x) { const n = Number(x); return isFinite(n) ? Math.round(n * 1e6) / 1e6 : NaN; }
function geoOkPt_(lat, lng) { return isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0); }

/** Normalisasi nilai lokasi (dipakai isian formulir, alamat unit, order support). */
function locClean_(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { v = { text: v }; } }
  if (typeof v !== 'object') return null;
  const text = str_(v.text, 300), lat = geoNum_(v.lat), lng = geoNum_(v.lng);
  const has = geoOkPt_(lat, lng);
  if (!text && !has) return null;
  const out = { text: text, lat: has ? lat : '', lng: has ? lng : '', src: has ? str_(v.src, 8) : '', mark: has ? str_(v.mark, 150) : '' };
  if (v.src === 'unit' && v.unitId) { out.src = 'unit'; out.unitId = str_(v.unitId, 40); }
  return out;
}

/* ---------- Label rute otomatis (update-45): nama unit untuk kantor unit, kota untuk alamat lain ---------- */
function cityFromResults_(res) {
  const list = (res && res.results) || [];
  for (let i = 0; i < list.length; i++) {
    const comps = list[i].address_components || [];
    const a2 = comps.find(function (c) { return (c.types || []).indexOf('administrative_area_level_2') >= 0; });
    if (a2 && a2.long_name) return a2.long_name.replace(/^Kabupaten\s+/i, 'Kab. ');
    const loc = comps.find(function (c) { return (c.types || []).indexOf('locality') >= 0; });
    if (loc && loc.long_name) return loc.long_name;
  }
  return '';
}
function cityOf_(loc) {
  if (!loc) return '';
  const has = locHasPt_(loc);
  if (!has && !loc.text) return '';
  return geoCached_('city|' + (has ? Number(loc.lat).toFixed(4) + ',' + Number(loc.lng).toFixed(4) : loc.text), function () {
    try {
      const g = Maps.newGeocoder().setRegion('id').setLanguage('id');
      return cityFromResults_(has ? g.reverseGeocode(Number(loc.lat), Number(loc.lng)) : g.geocode(loc.text));
    } catch (e) { console.warn('kota: ' + e.message); return ''; }
  });
}
function shortAddr_(text) {
  const t = String(text || '').split(',')[0].trim();
  return t.length > 40 ? t.slice(0, 38) + '…' : t;
}
function areaLabel_(loc) {
  if (!loc || !(loc.text || locHasPt_(loc))) return '';
  if (loc.src === 'unit' && loc.unitId) { const c = company_(loc.unitId); if (c) return c.name; }
  if (locHasPt_(loc)) {
    const hit = readAll_('Companies').find(function (c) {
      const l = locClean_(c.location);
      return locHasPt_(l) && Math.abs(Number(l.lat) - Number(loc.lat)) < 0.0005 && Math.abs(Number(l.lng) - Number(loc.lng)) < 0.0005;
    });
    if (hit) return hit.name;
  }
  return cityOf_(loc) || shortAddr_(loc.text) || 'Lokasi peta';
}
/** Teks rute untuk notifikasi & rekap: "Kantor Alfa → Kota Bogor - 3 titik". */
function soRoute_(o) {
  if (!o.fromArea && !o.toArea) return '';   // Tim Kreatif: tanpa rute
  const n = parseJson_(o.stops, []).length;
  return (o.fromArea || '') + ' → ' + (o.toArea || '') + (n > 2 ? ' - ' + n + ' titik' : '');
}
function locHasPt_(l) { return !!(l && l.lat !== '' && l.lng !== '' && geoOkPt_(Number(l.lat), Number(l.lng))); }

function geoResults_(res, max) {
  return ((res && res.results) || []).slice(0, max || 5).map(function (r) {
    const g = r.geometry && r.geometry.location;
    return g ? { label: r.formatted_address, lat: geoNum_(g.lat), lng: geoNum_(g.lng) } : null;
  }).filter(Boolean);
}

/** Cari alamat / tempat (dipakai juga untuk titik patokan). */
function hGeoSearch_(p) {
  const q = str_(p.q, 200);
  if (q.length < 3) throw err_('Ketik minimal 3 huruf untuk mencari di peta', 'VALIDATION');
  try {
    return { items: geoCached_('s|' + q.toLowerCase(), function () {
      return geoResults_(Maps.newGeocoder().setRegion('id').setLanguage('id').geocode(q), 5);
    }) };
  } catch (e) { throw geoErr_(e); }
}

/** Alamat yang bisa dibaca dari koordinat (GPS / link). */
function geoReverse_(lat, lng) {
  return geoCached_('r|' + lat.toFixed(5) + ',' + lng.toFixed(5), function () {
    const r = geoResults_(Maps.newGeocoder().setLanguage('id').reverseGeocode(lat, lng), 1)[0];
    return r ? r.label : '';
  });
}
function hGeoReverse_(p) {
  const lat = geoNum_(p.lat), lng = geoNum_(p.lng);
  if (!geoOkPt_(lat, lng)) throw err_('Lokasi tidak valid', 'VALIDATION');
  try { return { text: geoReverse_(lat, lng), lat: lat, lng: lng }; } catch (e) { throw geoErr_(e); }
}

/** Titik dari link Google Maps (termasuk link pendek maps.app.goo.gl) atau teks "lat, lng". */
function geoPtFromText_(s) {
  s = decodeURIComponent(String(s || '')).replace(/\+/g, ' ');
  let m = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(s)               // titik tempat yang dipilih
    || /[?&](?:q|query|ll|destination|daddr|center|sll)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/.exec(s)
    || /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(s)
    || /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(s);
  if (m) { const lat = geoNum_(m[1]), lng = geoNum_(m[2]); if (geoOkPt_(lat, lng)) return { lat: lat, lng: lng }; }
  const q = /[?&](?:q|query|destination)=([^&]+)/.exec(s) || /\/place\/([^/@?]+)/.exec(s);
  return q ? { q: q[1].replace(/\+/g, ' ').trim() } : null;
}
function hGeoLink_(p) {
  let url = str_(p.url, 2000).trim();
  if (!url) throw err_('Tempel link Google Maps', 'VALIDATION');
  try {
    let pt = geoPtFromText_(url);
    for (let i = 0; (!pt || !pt.lat) && /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs|maps\.google\.|www\.google\.[^/]+\/maps)/i.test(url) && i < 4; i++) {
      const res = UrlFetchApp.fetch(url, { followRedirects: false, muteHttpExceptions: true });
      const loc = res.getHeaders().Location || res.getHeaders().location;
      if (!loc) { pt = pt || geoPtFromText_(res.getContentText().slice(0, 20000)); break; }
      url = loc; pt = geoPtFromText_(url) || pt;
    }
    if (pt && !pt.lat && pt.q) { const r = hGeoSearch_({ q: pt.q }).items[0]; if (r) pt = { lat: r.lat, lng: r.lng, label: r.label }; }
    if (!pt || !pt.lat) throw err_('Titik lokasi tidak ditemukan di link ini. Coba bagikan ulang dari Google Maps, atau ketik alamat manual.', 'VALIDATION');
    return { text: pt.label || geoReverse_(pt.lat, pt.lng), lat: pt.lat, lng: pt.lng };
  } catch (e) { if (e.code === 'VALIDATION') throw e; throw geoErr_(e); }
}

/** Jarak & waktu tempuh per ruas antara titik-titik berurutan (2–3 titik), satu panggilan rute. */
function geoRoute_(pts) {
  pts = pts.filter(locHasPt_);
  if (pts.length < 2) return null;
  const key = 'd|' + pts.map(function (x) { return Number(x.lat).toFixed(5) + ',' + Number(x.lng).toFixed(5); }).join(';');
  return geoCached_(key, function () {
    const f = Maps.newDirectionFinder().setRegion('id').setLanguage('id').setMode(Maps.DirectionFinder.Mode.DRIVING)
      .setOrigin(Number(pts[0].lat), Number(pts[0].lng)).setDestination(Number(pts[pts.length - 1].lat), Number(pts[pts.length - 1].lng));
    pts.slice(1, -1).forEach(function (x) { f.addWaypoint(Number(x.lat), Number(x.lng)); });
    const r = f.getDirections();
    const route = r && r.routes && r.routes[0];
    if (!route) return { legs: [] };
    return { legs: route.legs.map(function (l) { return { km: Math.round(l.distance.value / 100) / 10, min: Math.max(1, Math.round(l.duration.value / 60)) }; }) };
  });
}

/** Estimasi order support: ruas A = kantor Unit Support → jemput, ruas B = jemput → tujuan (tanpa kepulangan). */
function supportEstimate_(supportId, from, to) {
  const office = locClean_((company_(supportId) || {}).location);
  const out = { distA: '', durA: '', distB: '', durB: '' };
  const hasF = locHasPt_(from), hasT = locHasPt_(to), hasO = locHasPt_(office);
  let pts = [];
  if (hasO && hasF && hasT) pts = [office, from, to];
  else if (hasF && hasT) pts = [from, to];
  else if (hasO && hasF) pts = [office, from];
  if (pts.length < 2) return out;
  const r = geoRoute_(pts);
  const legs = (r && r.legs) || [];
  if (pts.length === 3) { if (legs[0]) { out.distA = legs[0].km; out.durA = legs[0].min; } if (legs[1]) { out.distB = legs[1].km; out.durB = legs[1].min; } }
  else if (pts[0] === office) { if (legs[0]) { out.distA = legs[0].km; out.durA = legs[0].min; } }
  else if (legs[0]) { out.distB = legs[0].km; out.durB = legs[0].min; }
  return out;
}
function hGeoEstimate_(p) {
  try {
    if (Array.isArray(p.stops)) { const m = stopsEstimate_(str_(p.supportId, 40), stopsClean_(p.stops)); return { legs: m ? m.legs : null }; }
    return supportEstimate_(str_(p.supportId, 40), locClean_(p.from), locClean_(p.to));
  } catch (e) { throw geoErr_(e); }
}

/* ================= Multi-titik (maks. 5 titik per order) ================= */
const STOP_KINDS = { jemput: 'Jemput', antar: 'Antar' };
function stopsClean_(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 5).map(function (x, i) {
    const loc = locClean_(x && x.loc);
    return { id: str_(x && x.id, 20) || ('t' + (i + 1)), kind: STOP_KINDS[x && x.kind] ? x.kind : (i === 0 ? 'jemput' : 'antar'), loc: loc,
      name: str_(x && x.name, 100), phone: str_(x && x.phone, 40), note: str_(x && x.note, 300), doneAt: '', doneBy: '', photoId: '' };
  }).filter(function (x) { return x.loc && x.loc.text; });
}
/** Estimasi seluruh perjalanan: kantor Unit Support → titik 1 → … → titik terakhir (tanpa kepulangan). Semua titik wajib punya titik lokasi. */
function stopsEstimate_(supportId, stops) {
  if (!stops.length || !stops.every(function (x) { return locHasPt_(x.loc); })) return null;
  const office = locClean_((company_(supportId) || {}).location);
  const pts = (locHasPt_(office) ? [office] : []).concat(stops.map(function (x) { return x.loc; }));
  if (pts.length < 2) return null;
  const r = geoRoute_(pts);
  const legs = ((r && r.legs) || []).map(function (l, i) {
    const fromLbl = locHasPt_(office) ? (i === 0 ? 'Kantor Unit Support' : 'Titik ' + i) : 'Titik ' + (i + 1);
    const toLbl = 'Titik ' + (locHasPt_(office) ? i + 1 : i + 2);
    return { from: fromLbl, to: toLbl, km: l.km, min: l.min };
  });
  return { legs: legs, fromOffice: locHasPt_(office) };
}
/** Saran urutan terpendek untuk titik yang belum selesai (info saja, tidak mengubah urutan pemesan). */
function stopsOptimize_(supportId, stops, start) {
  const todo = stops.filter(function (x) { return !x.doneAt && locHasPt_(x.loc); });
  if (todo.length < 2) return null;
  const origin = locHasPt_(start) ? start : locClean_((company_(supportId) || {}).location);
  let best = null;
  todo.forEach(function (end) {                                  // coba tiap titik sebagai akhir (maks. 5 hitungan rute, di-cache)
    const mid = todo.filter(function (x) { return x !== end; });
    const pts = (locHasPt_(origin) ? [origin] : []).concat(mid.map(function (x) { return x.loc; }), [end.loc]);
    const ids = mid.map(function (x) { return x.id; });
    const key = 'o|' + pts.map(function (x) { return Number(x.lat).toFixed(5) + ',' + Number(x.lng).toFixed(5); }).join(';');
    const r = geoCached_(key, function () {
      const f = Maps.newDirectionFinder().setRegion('id').setMode(Maps.DirectionFinder.Mode.DRIVING).setOptimizeWaypoints(true)
        .setOrigin(Number(pts[0].lat), Number(pts[0].lng)).setDestination(Number(end.loc.lat), Number(end.loc.lng));
      pts.slice(1, -1).forEach(function (x) { f.addWaypoint(Number(x.lat), Number(x.lng)); });
      const d = f.getDirections(), rt = d && d.routes && d.routes[0];
      if (!rt) return null;
      return { wo: rt.waypoint_order || [], legs: rt.legs.map(function (l) { return { km: Math.round(l.distance.value / 100) / 10, min: Math.max(1, Math.round(l.duration.value / 60)) }; }) };
    });
    if (!r) return;
    const midIds = locHasPt_(origin) ? ids : ids.slice(1);                 // tanpa kantor: titik pertama jadi asal tetap
    const order = (locHasPt_(origin) ? [] : [ids[0]]).concat(r.wo.map(function (k) { return midIds[k]; })).concat([end.id]).filter(Boolean);
    const km = Math.round(r.legs.reduce(function (a, l) { return a + l.km; }, 0) * 10) / 10, min = r.legs.reduce(function (a, l) { return a + l.min; }, 0);
    if (!best || km < best.km) best = { order: order, legs: r.legs, km: km, min: min };
  });
  return best;
}
