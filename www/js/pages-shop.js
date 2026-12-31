/* PSCorp — Beranda/katalog, halaman layanan, keranjang & checkout, Monitoring. */
'use strict';
var REQUESTERS = ['marketing', 'admin_uu', 'marketing_uk'];
var SO_REQUESTERS = ['marketing', 'admin_uu', 'admin_uk', 'marketing_uk'];
function role() { return DB.me ? DB.me.role : ''; }
function canOrder(s) { return s.kind === 'support' ? SO_REQUESTERS.indexOf(role()) >= 0 : REQUESTERS.indexOf(role()) >= 0; }

function unitLogo(c, cls) {
  if (!c) return '<span class="' + (cls || '') + '">—</span>';
  if (c.logo) return '<span class="' + (cls || '') + '"><img src="' + esc(c.logo) + '" alt="' + esc(c.code) + '"></span>';
  return '<span class="' + (cls || '') + '" style="color:' + esc(c.color || '#14233a') + '">' + esc(c.code) + '</span>';
}

/** Tanda unit kecil (logo, atau kode berwarna bila belum ada logo). Dipakai di kartu Tracking, detail, daftar akun, rekap. */
function unitMark(c, cls) {
  if (!c) return '';
  return '<span class="um' + (cls ? ' ' + cls : '') + (c.logo ? ' img' : '') + '" title="' + esc(c.name) + '"' + (c.logo ? '' : ' style="--uc:' + esc(c.color || '#5d6b7e') + '"') + '>' +
    (c.logo ? '<img src="' + esc(c.logo) + '" alt="">' : esc(String(c.code || c.name || '?').slice(0, 4))) + '</span>';
}

function serviceCard(s, opts) {
  opts = opts || {};
  var c = comp(s.ownerId), fav = DB.favorites.indexOf(s.id) >= 0, cat = catName(s.categoryId);
  var media = opts.media ? SvcMedia.html(s) : '';
  return '<div class="pcard" data-id="' + esc(s.id) + '">' +
    '<div class="ptop g-' + esc(s.color || 'blue') + (media ? ' has-media' : '') + '">' + media + unitLogo(c, 'ulogo') +
    (opts.noFav ? '' : '<button class="fav' + (fav ? ' on' : '') + '" data-fav="' + esc(s.id) + '" type="button" aria-label="Favorit">' + ic('heart', 'sm r') + '<svg class="i sm f" viewBox="0 0 256 256" aria-hidden="true"><path d="' + ICON_FILL.heart + '"/></svg></button>') +
    '<div class="kat">' + esc(cat || (s.kind === 'support' ? 'Support' : 'Layanan')) + '</div><div class="nm">' + esc(s.name) + '</div>' + bigIc(s.icon) + '</div>' +
    '<div class="pbody"><div class="u">' + esc(c ? c.code : '') + (cat ? ' · ' + esc(cat) : '') + '</div><div class="n">' + esc(s.name) + '</div>' +
    (s.subtitle ? '<div class="d">' + esc(s.subtitle) + '</div>' : '') + (s.active ? '' : '<div class="xs" style="color:var(--err)">Nonaktif</div>') + '</div></div>';
}

/* ---------- Media kartu layanan (hanya kartu Beranda): foto dari link, video pendek berulang ---------- */
var SvcMedia = {
  urls: {},
  BLANK: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  /** Link berbagi Google Drive → alamat gambar langsung (sama dengan normalisasi di server). */
  photo: function (u) {
    u = String(u || '').trim();
    var m = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([a-zA-Z0-9_-]{20,})/.exec(u);
    return m ? 'https://lh3.googleusercontent.com/d/' + m[1] + '=w800' : u;
  },
  html: function (s) {
    var out = '';
    if (s.photoUrl) out += '<img class="pmedia" src="' + esc(SvcMedia.photo(s.photoUrl)) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="SvcMedia.fail(this)">';
    if (s.video) {
      var url = SvcMedia.urls['svv_' + s.id + '_' + (s.video.ver || 0)];
      out += '<video class="pmedia pending" poster="' + SvcMedia.BLANK + '" muted loop playsinline autoplay disablepictureinpicture disableremoteplayback preload="' + (url ? 'auto' : 'none') + '" data-svid="' + esc(s.id) + '" data-ver="' + esc(String(s.video.ver || 0)) + '"' +
        (url ? ' src="' + url + '"' : '') + '></video>';
    }
    return out;
  },
  /** Foto/video gagal: lepas media; bila tak ada media tersisa, kartu kembali ke warna & ikon semula. */
  fail: function (elm) {
    var top = elm.closest('.ptop'); elm.remove();
    if (top && !top.querySelector('.pmedia')) top.classList.remove('has-media');
  },
  load: function (vid) {
    var id = vid.dataset.svid, key = 'svv_' + id + '_' + vid.dataset.ver;
    if (SvcMedia.urls[key]) return Promise.resolve(SvcMedia.urls[key]);
    return DocCache.get(key).then(function (hit) {
      if (hit && hit.blob) return hit.blob;
      return API.call('service.videoGet', { serviceId: id }).then(function (r) {
        var bin = atob(r.data), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        var blob = new Blob([arr], { type: r.mime || 'video/mp4' });
        DocCache.put(key, { blob: blob, name: 'Video kartu layanan', mime: blob.type, size: blob.size, media: true });
        return blob;
      });
    }).then(function (blob) { return (SvcMedia.urls[key] = URL.createObjectURL(blob)); });
  },
  /** Kumpulan video yang sudah pernah tampil (tetap disimpan walau kartunya sedang tidak tampil,
   *  mis. pindah kategori), supaya saat kembali tidak dimuat ulang / mulai dari awal. Maks. 12 video. */
  pool: {}, order: [],
  stash: function (root) {
    $$('video.pmedia', root).forEach(function (vd) {
      if (!vd.src || !vd._shown) return;
      var k = vd.dataset.svid + '_' + vd.dataset.ver;
      if (!SvcMedia.pool[k]) SvcMedia.order.push(k);
      SvcMedia.pool[k] = vd;
    });
    while (SvcMedia.order.length > 12) { var o = SvcMedia.order.shift(); var ov = SvcMedia.pool[o]; delete SvcMedia.pool[o]; if (ov && !ov.isConnected) { ov.removeAttribute('src'); ov.load(); } }
    return SvcMedia.pool;
  },
  /** Pasang kembali video yang sama di kartunya; lanjut berputar dari posisi terakhir. */
  restore: function (root) {
    $$('video.pmedia', root).forEach(function (nv) {
      var old = SvcMedia.pool[nv.dataset.svid + '_' + nv.dataset.ver];
      if (!old || old === nv) return;
      nv.replaceWith(old);
      var pr = old.play(); if (pr && pr.catch) pr.catch(function () { /* abaikan */ });
    });
  },
  /** Video hanya dimuat & diputar saat kartunya terlihat; berhenti saat digulir lewat (hemat baterai & kuota). */
  mount: function (root) {
    var vids = $$('video.pmedia', root);
    if (!vids.length) return;
    var io = SvcMedia.io = SvcMedia.io || ('IntersectionObserver' in window ? new IntersectionObserver(function (ents) {
      ents.forEach(function (en) {
        var v = en.target._vid;
        if (!v || !v.isConnected) { io.unobserve(en.target); return; }
        if (!en.isIntersecting) { try { v.pause(); } catch (e) { /* abaikan */ } return; }
        var go = function () {
          if (!v._shown) v.addEventListener('playing', function () { v.classList.remove('pending'); v._shown = true; }, { once: true });
          var pr = v.play(); if (pr && pr.catch) pr.catch(function () { /* autoplay diblok: biarkan foto/warna */ });
        };
        if (v.src) return go();
        if (v._loading) return;
        v._loading = true;
        SvcMedia.load(v).then(function (url) { v.src = url; v.onerror = function () { SvcMedia.fail(v); }; go(); })
          .catch(function () { v._loading = false; if (!v.previousElementSibling || !v.previousElementSibling.classList.contains('pmedia')) SvcMedia.fail(v); });
      });
    }, { threshold: 0.25 }) : null);
    // amati area gambar kartu (video disembunyikan sampai siap, elemen tersembunyi tak pernah "terlihat")
    vids.forEach(function (v) { var top = v.closest('.ptop'); if (io && top) { top._vid = v; io.observe(top); } });
  }
};

function toggleFav(id) {
  var i = DB.favorites.indexOf(id);
  if (i >= 0) DB.favorites.splice(i, 1); else DB.favorites.push(id);
  changed('fav');
  Outbox.push('fav.toggle', { serviceId: id }, 'Favorit');
}

/* ================= Beranda / katalog ================= */
var PageHome = {
  keep: true,
  render: function (v, params) {
    var supportOnly = params && params[0] === 'support';
    var st = v._st = v._st || { unit: '', cat: '', fav: false, q: '', page: 0 };
    var list = DB.services.filter(function (s) { return s.active && (supportOnly ? s.kind === 'support' : true) && !(role() === 'marketing_uk' && s.ownerId === DB.me.companyId); });   // Marketing UK: bukan layanan unit sendiri
    // banner unit pemilik layanan: semua Unit Kerja aktif (bertambah otomatis saat Superadmin menambah unit)
    var units = DB.companies.filter(function (c) { return c.status !== 'disabled' && (supportOnly ? c.type === 'support' : (c.type === 'kerja' || c.type === 'support')); })
      .sort(function (a, b) { return (a.type === b.type ? 0 : a.type === 'kerja' ? -1 : 1) || String(a.code || a.name).localeCompare(String(b.code || b.name)); });
    var cats = DB.categories.filter(function (c) { return list.some(function (s) { return s.categoryId === c.id; }); });
    var q = st.q.toLowerCase();
    var shown = list.filter(function (s) {
      var c = comp(s.ownerId) || {};
      return (!st.unit || s.ownerId === st.unit) && (!st.cat || s.categoryId === st.cat) && (!st.fav || DB.favorites.indexOf(s.id) >= 0) &&
        (!q || (s.name + ' ' + (s.subtitle || '') + ' ' + c.name + ' ' + c.code).toLowerCase().indexOf(q) >= 0);
    });
    var slice = shown;   // semua layanan tampil, cukup digulir ke bawah
    var liveVids = SvcMedia.stash(v);   // video yang sedang berjalan dipertahankan saat halaman digambar ulang
    v.innerHTML =
      (supportOnly ? '<div class="head"><h2>Layanan Support</h2><div class="grow"></div>' + (role() === 'dir_uk' ? '<a class="btn soft" href="#/builder">' + ic('layers', 'sm') + ' Kelola layanan unit</a>' : '') + '</div>' : '') +
      '<div class="search home-gap">' + ic('search') + '<input id="q" type="search" placeholder="Cari layanan atau unit kerja" value="' + esc(st.q) + '"></div>' +
      (units.length ? '<div class="sec"><div class="ubanners sbar" id="ubn">' + units.map(function (c) {
        var n = list.filter(function (s) { return s.ownerId === c.id; }).length;
        return '<button type="button" class="ub' + (st.unit === c.id ? ' on' : '') + '" data-unit="' + c.id + '" title="' + esc(c.name) + ' · ' + n + ' layanan">' +
          '<span class="ub-logo">' + unitLogo(c, 'code') + '</span><span class="ub-name">' + esc(c.name || c.code) + '</span></button>';
      }).join('') + '</div></div>' : '') +
      '<div class="sec"><div class="chips sbar"><button class="chip heart' + (st.fav ? ' on' : '') + '" data-favf="1" type="button">' + ic('heart', 'sm') + '</button>' +
      cats.map(function (c) { return '<button class="chip' + (st.cat === c.id ? ' on' : '') + '" data-cat="' + c.id + '" type="button">' + esc(c.name) + '</button>'; }).join('') + '</div></div>' +
      (slice.length ? '<div class="sec svc-sec"><div class="pgrid">' + slice.map(function (s) { return serviceCard(s, { media: true }); }).join('') + '</div></div>' : emptyHtml('search', DB.services.length ? 'Layanan tidak ditemukan' : 'Belum ada layanan. Superadmin/Direktur Unit Kerja dapat menambahkannya.'));
    var qi = $('#q', v);
    SvcMedia.restore(v);
    SvcMedia.mount(v);
    // kategori: gulir ke samping (roda mouse di laptop juga menggulir ke samping)
    var chips = $('.chips', v);
    if (chips) {
      chips.scrollLeft = st.chx || 0;
      chips.onscroll = function () { st.chx = chips.scrollLeft; };
      chips.addEventListener('wheel', function (e) { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && chips.scrollWidth > chips.clientWidth) { e.preventDefault(); chips.scrollLeft += e.deltaY; } }, { passive: false });
    }
    var ub = $('#ubn', v);
    if (ub) {
      ub.scrollLeft = st.ubx || 0;
      ub.onscroll = function () { st.ubx = ub.scrollLeft; };
      // roda mouse di laptop menggulir banner ke samping
      ub.addEventListener('wheel', function (e) { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && ub.scrollWidth > ub.clientWidth) { e.preventDefault(); ub.scrollLeft += e.deltaY; } }, { passive: false });
    }
    qi.oninput = function () { st.q = qi.value; st.page = 0; clearTimeout(st.t); st.t = setTimeout(function () { PageHome.render(v, params); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-fav],[data-unit],[data-cat],[data-favf],[data-pg],.pcard');
      if (!t) return;
      if (t.dataset.fav) { e.stopPropagation(); toggleFav(t.dataset.fav); return; }
      if (t.dataset.unit) { st.unit = st.unit === t.dataset.unit ? '' : t.dataset.unit; st.page = 0; }
      else if (t.dataset.cat) { st.cat = st.cat === t.dataset.cat ? '' : t.dataset.cat; st.page = 0; }
      else if (t.dataset.favf) { st.fav = !st.fav; st.page = 0; }
      else if (t.dataset.pg) { st.page += Number(t.dataset.pg); }
      else if (t.classList.contains('pcard')) return Router.go('svc/' + t.dataset.id);
      PageHome.render(v, params);
    };
  }
};

/* ================= Halaman layanan (formulir) ================= */
var PageService = {
  live: false,
  render: function (v, params) {
    var s = svcById(params[0]);
    if (!s) { v.innerHTML = emptyHtml('alert', 'Layanan tidak ditemukan'); return; }
    var mode = params[1] || '', modeArg = params[2] || '';
    var cart = Cart.get();
    var editItem = mode === 'edit' ? cart.items.find(function (i) { return i.key === modeArg; }) : null;
    var cycle = mode === 'cycle' ? DB.cycles.find(function (y) { return y.id === modeArg; }) : null;
    var c = comp(s.ownerId) || {}, cat = catName(s.categoryId);
    var orderable = canOrder(s);
    var jenis = s.kind === 'support' ? '' : cycle ? cycle.name : (editItem ? editItem.jenis : (s.jenisDefault || 'Pengajuan baru'));
    v.innerHTML = '';
    var left = el('div', { class: 'svc-left' }, el('div', { html: serviceCard(s, { noFav: false }) }).firstChild);
    var reqBtn = el('button', { class: 'btn soft block mt', type: 'button', html: ic('file', 'sm') + ' Data Persyaratan' });
    if (s.requirements && s.requirements.length) left.append(reqBtn);
    var mid = el('div', null, el('div', { class: 'card' },
      el('div', { class: 'xs b', style: 'color:var(--brand);letter-spacing:.08em' }, (c.code || '') + (cat ? ' · ' + cat.toUpperCase() : '')),
      el('h2', { style: 'margin:4px 0' }, s.name), s.subtitle ? el('div', { class: 'muted' }, s.subtitle) : null,
      el('hr', { style: 'border:0;border-top:1px solid var(--line2);margin:16px 0' }),
      jenis ? el('div', null, el('div', { class: 'muted sm' }, 'Jenis pengajuan'), el('div', { class: 'b', style: 'font-size:var(--t-num)' }, jenis)) : null,
      s.description ? el('p', { class: 'sm', style: 'white-space:pre-line' }, s.description) : null,
      cycle ? el('div', { class: 'note mt' }, 'Pengajuan siklus berikutnya untuk ' + cycle.clientName + '. Data klien dikunci.') : null,
      !orderable ? el('div', { class: 'note mt' }, s.kind === 'support' ? 'Layanan support dipesan oleh Marketing, Admin Finance Unit Usaha, atau Admin Unit Kerja.' : 'Pengajuan dibuat oleh Marketing atau Admin Finance Unit Usaha.') : null));
    var right = el('div');
    var grid = el('div', { class: 'svc-layout' }, left, mid, right);
    v.append(grid);
    var form, client = { name: '', address: '' }, route = {};
    if (cycle) client = { name: cycle.clientName, address: '' };
    else if (editItem) client = clone(cart.client || {});
    else if (cart.items.length) client = clone(cart.client || {});
    var reqBox = el('div', { class: 'reqbox mt', hidden: true });
    function updateReqs(vals) {
      var list = lgRequirements_(s.requirements || [], s.fields, vals || {});
      reqBox.hidden = !list.length;
      reqBox.innerHTML = '<h4>Daftar persyaratan (acuan pemeriksaan)</h4><ul>' + list.map(function (q) { return '<li>' + esc(q.label) + (q.note ? ' <span class="xs">— ' + esc(q.note) + '</span>' : '') + '</li>'; }).join('') +
        '</ul><div class="xs" style="margin-top:6px">Berubah mengikuti isian. Dokumen diunggah di halaman keranjang.</div>';
      return list;
    }
    reqBtn.onclick = function () { var list = updateReqs(form ? form.values() : {}); modal({ title: 'Data Persyaratan', body: list.length ? reqBox.innerHTML : 'Tidak ada persyaratan.', actions: [{ label: 'Tutup' }] }); };
    // update-59: kirim dokumen dari Dokumen Keluar — tujuan & barang dari permintaan pengaju (tidak bisa diubah)
    var dkS = mode === 'dk' ? LS.get('dkShip', null) : null;
    if (dkS && dkS.reqId !== modeArg) dkS = null;
    if (mode === 'dk' && !dkS) { v.innerHTML = emptyHtml('alert', 'Data pengiriman dokumen tidak ditemukan. Mulai lagi dari pengajuannya.'); return; }
    if (dkS) {
      var ukc = comp(dkS.ownerId) || {}, ul = ukc.location || {};
      route.needDate = ''; route.needTime = '';
      var rfd = function (k, label, type) {
        return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label, el('span', { class: 'req' }, ' *')),
          el('input', { type: type, min: type === 'date' ? isoDate() : null, oninput: function (e) { route[k] = e.target.value; } }), el('div', { class: 'emsg', 'data-k': k }));
      };
      var ro = function (t, b) { return el('div', { class: 'dk-ro' }, el('small', null, t), el('b', { html: b })); };
      // estimasi jarak & waktu tetap dihitung (kantor Unit Support → Unit Kerja → tujuan pengaju) bila kedua alamat punya titik lokasi
      var dkEst = el('div', { class: 'est-box' }), pFrom = GEO.has(ul) ? { text: ul.text || ukc.name, lat: ul.lat, lng: ul.lng, src: 'unit', unitId: ukc.id } : null, pTo = dkS.dest.loc;
      if (pFrom && pTo && GEO.has(pTo)) {
        dkEst.innerHTML = '<div class="xs muted">Menghitung estimasi…</div>';
        API.call('geo.estimate', { supportId: s.ownerId, from: pFrom, to: pTo }).then(function (e) { dkEst.innerHTML = estHtml(e, true); })
          .catch(function (er) { dkEst.innerHTML = '<div class="xs muted">' + esc(er.network ? 'Butuh sinyal untuk estimasi jarak.' : er.message) + '</div>'; });
      } else dkEst.hidden = true;
      right.append(
        el('div', { class: 'note dk-for' }, icEl('file', 'sm'), el('b', null, dkS.code), el('span', null, dkS.client)),
        el('div', { class: 'card so-box' }, el('h3', null, 'Alamat jemput'), ro('Unit Kerja', esc(ukc.name || '') + (ul.text ? '<br><span class="muted">' + esc(ul.text) + '</span>' : ''))),
        el('div', { class: 'card so-box' }, el('h3', null, 'Alamat tujuan'),
          ro('Nama PIC', esc(dkS.dest.pic || '-')), ro('Nomor kontak', esc(dkS.dest.phone || '-')), ro('Alamat', dkS.dest.loc ? GEO.html(dkS.dest.loc) : '-'), dkS.dest.note ? ro('Catatan', esc(dkS.dest.note)) : null),
        el('div', { class: 'card' }, el('h3', null, 'Jadwal'), dkEst, el('div', { class: 'grid2' }, rfd('needDate', 'Tanggal', 'date'), rfd('needTime', 'Jam', 'time')),
          ro('Barang', esc(dkS.names.join(', '))), ro('Klien terkait', esc(dkS.client))));
    } else if (s.kind === 'support' && soType(s) === 'kreatif') {
      var krF = krFormTop(s, right, orderable);   // update-86: tanpa klien, alamat, dan rute
    } else if (s.kind !== 'support') {
      var dl = el('datalist', { id: 'clientList' }, (DB.clients || []).map(function (k) { return el('option', { value: k.name }); }));
      var nameIn = el('input', { value: client.name || '', list: 'clientList', placeholder: 'Nama perusahaan klien', disabled: !!cycle || !orderable,
        oninput: function (e) { client.name = e.target.value; var k = (DB.clients || []).find(function (x) { return x.name === client.name; }); if (k && !client.address) { var kl = k.loc || (k.address ? { text: k.address } : ''); client.address = k.address || ''; client.loc = kl; addrLi.set(kl); } } });
      // alamat klien = isian lokasi (ketik manual / cari di peta / link / patokan); titiknya diingat di data klien
      var addrLi = locInput({ value: client.loc || client.address || '', placeholder: 'Alamat perusahaan klien', onChange: function (nv) { client.loc = nv || ''; client.address = nv ? nv.text : ''; } });
      if (!orderable) $$('input,button', addrLi.el).forEach(function (x) { x.disabled = true; });
      var addrIn = addrLi.el;
      right.append(el('div', { class: 'card' }, el('h3', null, 'Identitas perusahaan'), dl,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama perusahaan klien', el('span', { class: 'req' }, ' *')), nameIn),
        el('div', { class: 'fld', style: 'margin:0' }, el('label', { class: 'lbl' }, 'Alamat'), addrIn)));
    } else {
      var today = isoDate();
      /* update-46: kontainer Alamat jemput & Alamat tujuan terpisah (maks. 5 titik); Messenger: PIC di tiap tujuan; Driver: penumpang di tiap jemput */
      var sType = soType(s), mineId = DB.me && DB.me.companyId;
      var estBox = el('div', { class: 'est-box' }), estKey = '', estT;
      var item = function (kind) { return { kind: kind, loc: '', name: '', phone: '', note: '', pax: [] }; };
      var R = { pick: [item('jemput')], drop: [item('antar')] };
      route._R = R; route._type = sType;
      var all = function () { return R.pick.concat(R.drop); };
      var usesMine = function (it) { return it.loc && it.loc.src === 'unit' && it.loc.unitId === mineId; };
      var boxJ = el('div', { class: 'card so-box' }), boxT = el('div', { class: 'card so-box' });
      var preview = function (box, loc) {
        clearTimeout(box._t);
        if (!loc || !(loc.text || GEO.has(loc))) { box.hidden = true; return; }
        if (loc.src === 'unit' && loc.unitId) { var cu = comp(loc.unitId); if (cu) { box.hidden = false; box.textContent = 'Label: ' + cu.name; return; } }
        box._t = setTimeout(function () {
          var key = JSON.stringify([loc.text, loc.lat, loc.lng]); box._k = key;
          API.call('geo.area', { loc: loc }).then(function (r) { if (box._k === key && r.label) { box.hidden = false; box.textContent = 'Label: ' + r.label; } }).catch(function () { box.hidden = true; });
        }, 700);
      };
      var est = function () {
        clearTimeout(estT);
        estT = setTimeout(function () {
          var list = all().filter(function (x) { return x.loc && (x.loc.text || GEO.has(x.loc)); });
          if (list.length < 2 || !list.every(function (x) { return GEO.has(x.loc); })) { estKey = ''; estBox.innerHTML = '<div class="xs muted">' + ic('route', 'sm') + ' Estimasi jarak muncul bila semua alamat punya titik lokasi (cari di peta, link, lokasi HP, atau titik patokan).</div>'; return; }
          var two = list.length === 2, office = (comp(s.ownerId) || {}).location;
          var key = [GEO.q(office)].concat(list.map(function (x) { return GEO.q(x.loc); })).join('|');
          if (key === estKey) return;
          estKey = key; estBox.innerHTML = '<div class="xs muted">Menghitung estimasi…</div>';
          API.call('geo.estimate', two ? { supportId: s.ownerId, from: list[0].loc, to: list[1].loc } : { supportId: s.ownerId, stops: list.map(function (x) { return { kind: x.kind, loc: x.loc }; }) }).then(function (e) {
            if (key === estKey) estBox.innerHTML = two ? estHtml(e, true) : estLegsHtml(e.legs, true);
          }).catch(function (er) { estKey = ''; estBox.innerHTML = '<div class="xs muted">' + esc(er.network ? 'Butuh sinyal untuk estimasi jarak.' : er.message) + '</div>'; });
        }, 500);
      };
      var people = null;
      var pickPax = function (it, after) {
        var open = function (list) {
          Pick.multi({ title: 'Pilih nama PIC', selected: it.pax.map(function (p) { return p.id; }),
            items: list.map(function (p) { return { value: p.id, label: p.name + ' — ' + p.role + ' · ' + p.companyName }; }),
            done: function (vs) { it.pax = list.filter(function (p) { return vs.indexOf(p.id) >= 0; }).map(function (p) { return { id: p.id, name: p.name }; }); after(); } });
        };
        if (people) return open(people);
        API.call('so.people', {}).then(function (l) { people = l; open(l); }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk memuat daftar nama' : e.message, 'err'); });
      };
      function refreshQuick() { all().forEach(function (x) { if (x._li && x._li.refresh) x._li.refresh(); }); }
      function drawBox(kind) {
        var box = kind === 'jemput' ? boxJ : boxT, list = kind === 'jemput' ? R.pick : R.drop, word = kind === 'jemput' ? 'jemput' : 'tujuan';
        box.innerHTML = '';
        box.append(el('h3', null, kind === 'jemput' ? 'Alamat jemput' : 'Alamat tujuan', el('span', { class: 'req' }, ' *')));
        list.forEach(function (it, i) {
          var no = (kind === 'jemput' ? 0 : R.pick.length) + i + 1;
          var lb = el('div', { class: 'so-lbl', hidden: true });
          var li = locInput({ quick: true, value: it.loc, placeholder: kind === 'jemput' ? 'Alamat jemput' : 'Alamat tujuan',
            hideMine: function () { return all().some(function (x) { return x !== it && usesMine(x); }); },
            onChange: function (nv) { it.loc = nv || ''; preview(lb, nv); refreshQuick(); est(); } });
          it._li = li;
          var card = el('div', { class: 'stop-card' },
            el('div', { class: 'between' }, el('div', { class: 'row', style: 'gap:8px' }, el('span', { class: 'stop-no' }, String(no)), el('b', null, (kind === 'jemput' ? 'Jemput ' : 'Tujuan ') + (i + 1))),
              list.length > 1 ? el('button', { type: 'button', class: 'linkbtn xs', style: 'color:var(--err)', onclick: function () { list.splice(i, 1); drawAll(); est(); } }, 'Hapus') : null),
            li.el, lb, el('div', { class: 'emsg', 'data-k': 'loc_' + kind + '_' + i }));
          if (kind === 'antar' && sType === 'messenger') card.append(el('div', { class: 'grid2', style: 'margin-top:8px' },
              el('input', { placeholder: 'Nama PIC', value: it.name, oninput: function (e) { it.name = e.target.value; } }),
              el('input', { placeholder: 'No. kontak', inputmode: 'tel', value: it.phone, oninput: function (e) { it.phone = e.target.value; } })),
            el('input', { placeholder: 'Catatan', value: it.note, style: 'margin-top:8px', oninput: function (e) { it.note = e.target.value; } }));
          if (kind === 'jemput' && sType === 'driver') {
            var paxBox = el('div', { class: 'so-pax' });
            var drawPax = function () {
              paxBox.innerHTML = '';
              paxBox.append(el('div', { class: 'lbl' }, 'Nama PIC / penumpang', el('span', { class: 'req' }, ' *')));
              var row = el('div', { class: 'so-paxrow' });
              it.pax.forEach(function (p, j) { row.append(el('button', { type: 'button', class: 'tk-chip', 'aria-label': 'Hapus ' + p.name, onclick: function () { it.pax.splice(j, 1); drawPax(); } }, p.name + ' ', icEl('x', 'sm'))); });
              row.append(el('button', { type: 'button', class: 'so-paxadd', onclick: function () { pickPax(it, drawPax); } }, '+ Tambah nama'));
              paxBox.append(row, el('div', { class: 'emsg', 'data-k': 'pax_' + i }));
            };
            drawPax(); card.append(paxBox);
          }
          box.append(card);
          preview(lb, it.loc);
        });
        if (all().length < 5) box.append(el('button', { type: 'button', class: 'btn soft sm', onclick: function () { list.push(item(kind)); drawAll(); est(); } }, icEl('plus', 'sm'), ' Tambah alamat ' + word + (all().length > 2 ? ' (' + all().length + '/5)' : '')));
        else box.append(el('span', { class: 'xs muted' }, 'Maksimal 5 alamat'));
      }
      function drawAll() { drawBox('jemput'); drawBox('antar'); }
      var rf = function (k, label, type, req, ph) {
        return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label, req ? el('span', { class: 'req' }, ' *') : null),
          el('input', { type: type || 'text', placeholder: ph || '', min: type === 'date' ? today : null, disabled: !orderable, oninput: function (e) { route[k] = e.target.value; } }), el('div', { class: 'emsg', 'data-k': k }));
      };
      if (orderable && DB.me) { var me0 = comp(mineId); if (me0 && me0.location && (me0.location.text || GEO.has(me0.location))) { var l0 = me0.location; R.pick[0].loc = { text: l0.text || me0.name, lat: l0.lat, lng: l0.lng, src: 'unit', mark: l0.mark || '', unitId: me0.id }; } }   // lazimnya dijemput di kantor pemesan
      drawAll();
      right.append(boxJ, boxT, el('div', { class: 'card' }, el('h3', null, 'Jadwal'), estBox,
        el('div', { class: 'grid2' }, rf('needDate', 'Tanggal', 'date', true), rf('needTime', 'Jam', 'time', true)),
        sType === 'messenger' ? rf('item', 'Barang / keterangan', 'text', false, 'mis. Dokumen sertifikasi, 1 amplop') : rf('item', 'Keterangan', 'text', false, 'mis. Rapat di kantor klien'), rf('clientName', 'Klien terkait (opsional)')));
      est();
    }
    var formWrap = el('div', { class: 'mt' });
    right.append(formWrap, reqBox);
    if (krF) krF.bottom();
    form = renderForm(krF ? (s.fields || []).filter(function (x) { return x.type !== 'file'; }) : s.fields || [], formWrap, { cards: true, firstTitle: 'Rincian layanan', initial: editItem ? editItem.answers : {}, readonly: !orderable, onChange: updateReqs, uid: s.id });
    if (!s.fields || !s.fields.length) formWrap.hidden = true;
    updateReqs(form.values());
    if (cycle) {
      // isi otomatis dari pengajuan sebelumnya
      API.call('req.get', { id: cycle.requestId }).then(function (d) {
        var init = {};
        (d.answers || []).forEach(function (a) { if (a.type !== 'section' && a.type !== 'file') init[a.id] = a.value; });
        client.address = d.clientAddress || ''; client.loc = d.clientLoc || ''; if (typeof addrLi !== 'undefined' && addrLi) addrLi.set(client.loc || client.address);
        form = renderForm(s.fields || [], formWrap, { cards: true, firstTitle: 'Rincian layanan', initial: init, onChange: updateReqs, uid: s.id });
        updateReqs(form.values());
      }).catch(function () {});
    }
    if (!orderable) return;
    var back = el('button', { class: 'iconbtn', type: 'button', html: ic('left'), title: 'Kembali', onclick: function () { history.length > 1 ? history.back() : Router.go(App.home()); } });
    var bar = el('div', { class: 'actions-bar' }, back);
    right.append(bar);
    function check() {
      if (s.kind !== 'support' && !String(client.name || '').trim()) { toast('Nama perusahaan klien wajib diisi', 'err'); nameIn.focus(); return null; }
      var r = form.validate();
      if (!r.ok) { toast('Periksa kembali isian yang ditandai', 'err'); return null; }
      var ans = clone(form.values());
      s.fields.forEach(function (f) { if (f.type === 'file') delete ans[f.id]; });
      return ans;
    }
    if (dkS) {
      bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('send', 'sm') + ' Pesan Messenger', onclick: function (ev) {
        var miss = ['needDate', 'needTime'].filter(function (k) { return !String(route[k] || '').trim(); });
        $$('.emsg[data-k]', v).forEach(function (m) { m.textContent = miss.indexOf(m.dataset.k) >= 0 ? 'Wajib diisi' : ''; });
        if (miss.length) return toast('Isi tanggal & jam', 'err');
        var ans = check(); if (!ans) return;
        var b = ev.currentTarget; busy(b, true);
        API.call('so.create', { serviceId: s.id, answers: ans, needDate: route.needDate, needTime: route.needTime, dk: { reqId: dkS.reqId, itemIds: dkS.itemIds, all: dkS.all } }).then(function (o) {
          DB.orders[o.id] = o; changed('orders'); LS.del('dkShip'); LS.del('det_' + dkS.reqId);
          toast('Pesanan Messenger dikirim', 'ok');
          Router.go('req/' + dkS.reqId);
        }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk memesan Messenger' : e.message, 'err'); }).finally(function () { busy(b, false); });
      } }));
      return;
    }
    if (krF) {
      bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('send', 'sm') + ' Ajukan', onclick: function () { if (!krF.ok()) return; var ans = check(); if (ans) krSubmit(s, krF, ans); } }));
      return;
    }
    if (s.kind === 'support') {
      bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('send', 'sm') + ' Ajukan', onclick: function () {
        var Rr = route._R, hasLoc = function (l) { return !!(l && String(l.text || '').trim()); }, miss = [];
        ['needDate', 'needTime'].forEach(function (k) { if (!String(route[k] || '').trim()) miss.push(k); });
        Rr.pick.forEach(function (x, i) { if (!hasLoc(x.loc)) miss.push('loc_jemput_' + i); if (route._type === 'driver' && !x.pax.length) miss.push('pax_' + i); });
        Rr.drop.forEach(function (x, i) { if (!hasLoc(x.loc)) miss.push('loc_antar_' + i); });
        $$('.emsg[data-k]', v).forEach(function (m) {
          var k = m.dataset.k, bad = miss.indexOf(k) >= 0;
          m.textContent = !bad ? '' : /^loc_jemput/.test(k) ? 'Alamat jemput wajib diisi' : /^loc_antar/.test(k) ? 'Alamat tujuan wajib diisi' : /^pax_/.test(k) ? 'Pilih minimal 1 nama' : 'Wajib diisi';
        });
        if (miss.length) return toast(miss.some(function (k) { return /^loc_antar/.test(k); }) ? 'Alamat tujuan wajib diisi' : miss.some(function (k) { return /^loc_jemput/.test(k); }) ? 'Alamat jemput wajib diisi' : miss.some(function (k) { return /^pax_/.test(k); }) ? 'Pilih nama PIC / penumpang' : 'Lengkapi jadwal', 'err');
        var ans = check(); if (!ans) return;
        var pts = Rr.pick.concat(Rr.drop);
        route.stops = pts.map(function (x) { return { kind: x.kind, loc: x.loc, name: x.kind === 'jemput' && x.pax.length ? x.pax.map(function (p) { return p.name; }).join(', ') : x.name, phone: x.phone, note: x.note }; });
        route.fromLoc = pts[0].loc; route.toLoc = pts[pts.length - 1].loc;
        route.fromAddr = route.fromLoc.text || ''; route.toAddr = route.toLoc.text || '';
        var quick = function (l) { if (!l) return ''; if (l.src === 'unit' && l.unitId && comp(l.unitId)) return comp(l.unitId).name; return String(l.text || '').split(',')[0].trim().slice(0, 40); };
        delete route.fromArea; delete route.toArea;
        var payload = {};
        Object.keys(route).forEach(function (k) { if (k[0] !== '_') payload[k] = route[k]; });
        var tmp = 'tmp_' + Date.now();
        DB.orders[tmp] = Object.assign({ id: tmp, code: '…', serviceId: s.id, serviceName: s.name, supportId: s.ownerId, requesterId: DB.me.id, requesterName: DB.me.name,
          status: 'Menunggu', assigneeName: '', schedDate: route.needDate, schedTime: route.needTime, createdAt: Date.now(), updatedAt: Date.now(), pending: true }, payload,
          { fromArea: quick(route.fromLoc), toArea: quick(route.toLoc) });
        changed('orders');
        toast(navigator.onLine ? 'Pesanan dikirim' : 'Pesanan disimpan di perangkat — terkirim otomatis saat ada sinyal', 'ok');
        Router.go('track/support');
        Outbox.push('so.create', Object.assign({ serviceId: s.id, answers: ans }, payload), 'Pesan ' + s.name, function () { delete DB.orders[tmp]; changed(); }, { tmp: { orders: [tmp] } })
          .then(function (o) { delete DB.orders[tmp]; DB.orders[o.id] = o; changed('orders'); })
          .catch(function (e) { toast('Pesanan gagal: ' + e.message, 'err'); });
      } }));
      return;
    }
    if (!cycle) bar.append(el('button', { class: 'iconbtn', type: 'button', title: editItem ? 'Simpan ke keranjang' : 'Tambah ke keranjang', html: ic('cart'), onclick: function () {
      var ans = check(); if (!ans) return;
      addToCart(s, client, ans, jenis, editItem).then(function (ok) { if (ok) { toast(editItem ? 'Keranjang diperbarui' : 'Ditambahkan ke keranjang', 'ok'); if (editItem) Router.go('cart'); } });
    } }));
    bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('check', 'sm') + (cycle ? ' Ajukan siklus' : ' Checkout'), onclick: function () {
      var ans = check(); if (!ans) return;
      Checkout.direct = { cycleId: cycle ? cycle.id : '', client: clone(client), items: [{ key: 'd' + Date.now().toString(36), serviceId: s.id, jenis: jenis, answers: ans, summary: summaryOf(s, ans) }] };
      Router.go('checkout');
    } }));
  }
};

function summaryOf(s, ans) {
  var r = lgResolve_(s.fields, ans);
  var pick = s.fields.filter(function (f) { return f.summary && r.visible[f.id]; });
  if (!pick.length) pick = s.fields.filter(function (f) { return f.options && f.type !== 'checkbox' && r.visible[f.id]; }).slice(0, 2);
  return pick.map(function (f) {
    var v = r.values[f.id]; if (v == null || v === '') return '';
    var m = {}; (f.options || []).forEach(function (o) { m[o.value] = o.label; });
    return Array.isArray(v) ? v.map(function (x) { return m[x] || x; }).join(', ') : (m[v] || v);
  }).filter(String).join(' · ');
}

function addToCart(s, client, ans, jenis, editItem) {
  var cart = Cart.get();
  var go = function () {
    cart.client = { name: client.name, address: client.address || '', loc: client.loc || '' };
    if (editItem) Object.assign(editItem, { answers: ans, summary: summaryOf(s, ans) });
    else cart.items.push({ key: 'k' + Date.now().toString(36), serviceId: s.id, jenis: jenis, answers: ans, summary: summaryOf(s, ans), checked: true });
    Cart.save(); return true;
  };
  if (cart.items.length && !editItem && cart.client && cart.client.name && cart.client.name.trim().toLowerCase() !== client.name.trim().toLowerCase()) {
    return confirmDlg('Keranjang berisi layanan untuk ' + cart.client.name + '. Satu keranjang hanya untuk satu klien. Kosongkan keranjang dan ganti ke ' + client.name + '?', 'Ganti klien')
      .then(function (ok) { if (!ok) return false; cart.items = []; cart.docs = []; return go(); });
  }
  return Promise.resolve(go());
}

/* ================= Keranjang & checkout ================= */
var Checkout = { direct: null };

var PageCart = {
  live: true,
  render: function (v, params) {
    var direct = params[0] === 'direct';
    if (direct && !Checkout.direct) return Router.go('cart');
    var cart = Cart.get();
    var src = direct ? Checkout.direct : cart;
    var items = src.items;
    var docMap = direct ? (Checkout.direct.docs = Checkout.direct.docs || []) : cart.docs;
    var docs = (DB.cartDocs || []).filter(function (d) { return direct ? docMap.some(function (m) { return m.docId === d.id; }) : true; });
    var selected = items.filter(function (i) { return direct || i.checked !== false; });
    var ups = Outbox.uploadsFor('cart').filter(function (u) { return direct ? docMap.some(function (m) { return m.docId === u.opId; }) : true; });
    var used = docs.reduce(function (a, d) { return a + d.size; }, 0) + ups.reduce(function (a, u) { return a + u.size; }, 0);
    var maxMB = Number(DB.cfg.uploadMaxMB) || 200;
    v.innerHTML = '';
    if (!items.length) { v.innerHTML = emptyHtml('cart', 'Keranjang kosong', { btn: { label: 'Lihat layanan', href: '#/home' } }); return; }
    v.append(el('div', { class: 'head' }, el('h2', null, direct ? (src.cycleId ? 'Ajukan siklus' : 'Checkout langsung') : items.length + ' layanan dipilih'), el('div', { class: 'grow' }),
      !direct ? el('a', { class: 'btn soft', href: '#/home', html: ic('plus', 'sm') + ' Layanan' }) : null));
    var lay = el('div', { class: 'layout2' }), colA = el('div'), colB = el('div');
    lay.append(colA, colB); v.append(lay);
    items.forEach(function (it) {
      var s = svcById(it.serviceId) || { name: '(layanan dihapus)', fields: [] }, c = comp(s.ownerId) || {};
      colA.append(el('div', { class: 'card' },
        el('div', { class: 'row', style: 'flex-wrap:nowrap;align-items:flex-start' },
          direct ? null : el('input', { type: 'checkbox', checked: it.checked !== false, onchange: function (e) { it.checked = e.target.checked; Cart.save(); } }),
          el('div', { class: 'grow' }, el('div', { class: 'b', style: 'font-size:var(--t-num)' }, s.name), el('div', { class: 'muted' }, (c.code || '') + (s.subtitle ? ' · ' + s.subtitle : '')))),
        el('div', { class: 'between', style: 'border-top:1px solid var(--line2);margin-top:12px;padding-top:12px' },
          el('span', { class: 'muted' }, [it.jenis, it.summary].filter(String).join(' · ') || '—'),
          direct ? null : el('div', { class: 'row', style: 'flex-wrap:nowrap;flex:none' },
            el('button', { class: 'iconbtn', type: 'button', html: ic('edit', 'sm'), title: 'Ubah', onclick: function () { Router.go('svc/' + it.serviceId + '/edit/' + it.key); } }),
            el('button', { class: 'iconbtn danger', type: 'button', html: ic('trash', 'sm'), title: 'Hapus', onclick: function () {
              cart.items = cart.items.filter(function (x) { return x !== it; });
              cart.docs.forEach(function (m) { m.keys = (m.keys || []).filter(function (k) { return k !== it.key; }); });
              Cart.save();
            } })))));
    });
    // persyaratan gabungan
    var reqs = [];
    selected.forEach(function (it) {
      var s = svcById(it.serviceId); if (!s) return;
      lgRequirements_(s.requirements || [], s.fields, it.answers).forEach(function (q) { reqs.push({ label: q.label, code: (comp(s.ownerId) || {}).code }); });
    });
    // dokumen
    var docCard = el('div', { class: 'card' }, el('div', { class: 'between' }, el('h3', { style: 'margin:0' }, 'Dokumen persyaratan'), el('span', { class: 'muted sm' }, fmtSize(used) + ' / ' + maxMB + ' MB')));
    if (reqs.length) docCard.append(el('div', { class: 'reqbox', style: 'margin:12px 0' }, el('h4', null, 'Acuan pemeriksaan'),
      el('ul', null, reqs.map(function (q) { return el('li', null, q.label + ' (' + q.code + ')'); })), el('div', { class: 'xs mt' }, 'Kelengkapan tidak wajib saat checkout; kekurangan bisa disusulkan di Tracking.')));
    var dlist = el('div', { class: 'list' });
    docs.forEach(function (d) {
      var m = docMap.find(function (x) { return x.docId === d.id; });
      if (!m) { m = { docId: d.id, keys: items.map(function (i) { return i.key; }) }; docMap.push(m); }
      var codes = items.filter(function (i) { return (m.keys || []).indexOf(i.key) >= 0; }).map(function (i) { var s = svcById(i.serviceId); return s ? (comp(s.ownerId) || {}).code : ''; });
      dlist.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('file') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, d.name), el('div', { class: 's' }, (codes.filter(String).join(' dan ') || 'belum dipakai') + ' · ' + fmtSize(d.size))),
        items.length > 1 ? el('button', { class: 'iconbtn', type: 'button', title: 'Berlaku untuk', html: ic('layers', 'sm'), onclick: function () { pickTargets(items, m, function () { if (!direct) Cart.save(); else PageCart.render(v, params); }); } }) : null,
        el('span', { class: 'st st-Selesai' }, 'Terunggah'),
        el('button', { class: 'iconbtn danger', type: 'button', html: ic('trash', 'sm'), onclick: function () {
          DB.cartDocs = DB.cartDocs.filter(function (x) { return x.id !== d.id; });
          var i = docMap.indexOf(m); if (i >= 0) docMap.splice(i, 1);
          if (!direct) Cart.save(); else changed();
          API.call('doc.delete', { id: d.id }).catch(function () {});
        } })));
    });
    // unggahan di antrean (tersimpan di perangkat; terkirim otomatis saat ada sinyal)
    ups.forEach(function (u) {
      var m = docMap.find(function (x) { return x.docId === u.opId; });
      dlist.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('upload') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, u.name), el('div', { class: 'progress', 'data-up': u.opId }, el('i', { style: 'width:' + Math.round((u.p || 0) * 100) + '%' })),
          el('div', { class: 's' }, fmtSize(u.size) + ' · tersimpan di perangkat')),
        items.length > 1 && m ? el('button', { class: 'iconbtn', type: 'button', title: 'Berlaku untuk', html: ic('layers', 'sm'), onclick: function () { pickTargets(items, m, function () { if (!direct) Cart.save(); else PageCart.render(v, params); }); } }) : null,
        el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(u)),
        el('button', { class: 'iconbtn danger', type: 'button', html: ic('trash', 'sm'), onclick: function () { Outbox.cancel(u.opId); } })));
    });
    function addFiles(list) {
      list.forEach(function (f) {
        if (used + f.size > maxMB * 1048576) return toast(f.name + ': melebihi batas ' + maxMB + ' MB', 'err');
        used += f.size;
        Outbox.upload(f, { type: 'cart' }).then(function (id) {
          docMap.push({ docId: id, keys: items.map(function (i) { return i.key; }) });
          if (!direct) Cart.save(); else changed();
          if (!navigator.onLine) toast(f.name + ' disimpan di perangkat — terunggah otomatis saat ada sinyal', 'ok');
        }).catch(function (e) { toast(f.name + ': ' + e.message, 'err'); });
      });
    }
    docCard.append(dlist, el('button', { class: 'btn soft block mt', type: 'button', html: ic('upload', 'sm') + ' Unggah dokumen', onclick: function () {
      pickFiles(true).then(addFiles).catch(function (e) { toast(e.message, 'err'); });
    } }));
    dropZone(docCard, addFiles, { label: 'Lepas untuk menambah dokumen' });
    // update-48: berkas yang dibagikan dari aplikasi lain untuk pengajuan baru
    if (typeof Share !== 'undefined' && Share.forNew()) Share.consume(addFiles);
    colB.append(docCard);
    // tinjau
    var client = src.client = src.client || { name: '', address: '' };
    var locked = !!src.cycleId;
    colB.append(el('div', { class: 'card' }, el('h3', null, 'Tinjau pengajuan'),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama perusahaan klien', el('span', { class: 'req' }, ' *')),
        el('input', { value: client.name || '', disabled: locked, oninput: function (e) { client.name = e.target.value; if (!direct) { Cart.dirty = true; saveDb(); } } })),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Alamat'), locInput({ value: client.loc || client.address || '', placeholder: 'Alamat perusahaan klien',
        onChange: function (nv) { client.loc = nv || ''; client.address = nv ? nv.text : ''; if (!direct) { Cart.dirty = true; saveDb(); } } }).el),
      el('div', { class: 'muted sm' }, selected.length + ' layanan akan diajukan · ' + (docs.length + ups.length) + ' dokumen' + (ups.length ? ' (' + ups.length + ' masih di antrean unggah — checkout tetap bisa, dokumen menyusul otomatis)' : '')),
      el('button', { class: 'btn primary block mt', type: 'button', html: ic('check', 'sm') + ' Checkout', onclick: function () { submit(); } })));
    function submit() {
      if (!String(client.name || '').trim()) return toast('Nama perusahaan klien wajib diisi', 'err');
      if (!selected.length) return toast('Pilih minimal satu layanan', 'err');
      var keys = selected.map(function (i) { return i.key; });
      var payload = { client: { name: client.name.trim(), address: client.address || '', loc: client.loc || '' }, direct: true, cycleId: src.cycleId || '',
        items: selected.map(function (i) { return { key: i.key, serviceId: i.serviceId, jenis: i.jenis, answers: i.answers }; }),
        docs: docMap.filter(function (m) { return docs.some(function (d) { return d.id === m.docId; }) || ups.some(function (u) { return u.opId === m.docId; }); }).map(function (m) { return { docId: m.docId, keys: (m.keys || []).filter(function (k) { return keys.indexOf(k) >= 0; }) }; }) };
      // optimistic: tampil langsung di Tracking
      var temps = selected.map(function (it, n) {
        var s = svcById(it.serviceId) || {};
        var t = { id: 'tmp_' + Date.now().toString(36) + n, code: '…', serviceId: it.serviceId, serviceName: s.name, ownerId: s.ownerId, companyId: DB.me.companyId,
          clientName: client.name, createdBy: DB.me.id, createdByName: DB.me.name, jenis: it.jenis, summary: it.summary, status: 'Pemberkasan', createdAt: Date.now(), updatedAt: Date.now(), pending: true };
        DB.requests[t.id] = t; return t;
      });
      var usedDocIds = payload.docs.map(function (d) { return d.docId; });
      var backup = { cart: clone(cart), docs: clone(DB.cartDocs) };
      if (direct) Checkout.direct = null;
      else { cart.items = cart.items.filter(function (i) { return keys.indexOf(i.key) < 0; }); cart.docs = cart.docs.filter(function (m) { return usedDocIds.indexOf(m.docId) < 0; }); if (!cart.items.length) cart.client = { name: '', address: '' }; Cart.save(); }
      DB.cartDocs = DB.cartDocs.filter(function (d) { return usedDocIds.indexOf(d.id) < 0; });
      if (payload.cycleId) { var y = DB.cycles.find(function (c) { return c.id === payload.cycleId; }); if (y) y.status = 'terjadwal'; }
      changed('requests');
      toast(navigator.onLine ? 'Pengajuan terkirim' : 'Pengajuan disimpan di perangkat — terkirim otomatis saat ada sinyal', 'ok');
      Router.go('track');
      Outbox.push('checkout', payload, 'Checkout ' + client.name, function () {
        temps.forEach(function (t) { delete DB.requests[t.id]; });
        if (!direct) { DB.cart = backup.cart; Cart.save(); } DB.cartDocs = backup.docs; changed();
      }, { tmp: { requests: temps.map(function (t) { return t.id; }) } }).then(function (res) {
        temps.forEach(function (t) { delete DB.requests[t.id]; });
        res.requests.forEach(function (r) { DB.requests[r.id] = r; });
        changed('requests');
      }).catch(function (e) {
        modal({ title: 'Checkout gagal', body: el('p', null, e.message + (e.code === 'VALIDATION' ? ' — layanan dikembalikan ke keranjang.' : '')), actions: [{ label: 'OK', cls: 'primary' }] });
      });
    }
  }
};

function pickTargets(items, m, done) {
  var sel = (m.keys || []).slice();
  var body = el('div', null, items.map(function (i) {
    var s = svcById(i.serviceId) || {};
    return el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: sel.indexOf(i.key) >= 0, onchange: function (e) {
      if (e.target.checked) sel.push(i.key); else sel = sel.filter(function (k) { return k !== i.key; });
    } }), el('span', null, s.name + ' · ' + ((comp(s.ownerId) || {}).code || '')));
  }));
  modal({ title: 'Dokumen berlaku untuk', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c) { m.keys = sel; c(); done(); } }] });
}

/* ================= Monitoring ================= */
function cycleBadge(y) {
  if (y.status === 'terjadwal') return ['terjadwal', 'Terjadwal'];
  if (y.status === 'tidak_aktif') return ['tidak_aktif', 'Tidak Aktif'];
  var due = new Date(y.dueDate + 'T23:59:59'), days = Math.ceil((due - Date.now()) / 864e5);
  if (days < 0) return ['late', 'Lewat ' + (-days) + ' hari'];
  if (days <= (Number(DB.cfg.dueSoonDays) || 30)) return ['soon', days === 0 ? 'Hari ini' : days + ' hari lagi'];
  return ['aktif', 'Aktif'];
}

var MON_TILES = [['soon', 'Segera berakhir', 'warn'], ['late', 'Lewat waktu', 'err'], ['terjadwal', 'Terjadwal', 'info'], ['aktif', 'Aktif', 'ok']];
/** Rangkaian pengajuan satu siklus: dari pengajuan awal sampai pengajuan siklus berikutnya (bila sudah diajukan). */
function cycleChain(y) {
  var out = [], guard = 0, r = DB.requests[y.requestId];
  while (r && guard++ < 20) {
    var p = r.cycleOf ? DB.cycles.find(function (c) { return c.id === r.cycleOf; }) : null;
    out.unshift({ req: r, label: p ? p.name : (r.jenis || 'Pengajuan awal') });
    r = p ? DB.requests[p.requestId] : null;
  }
  if (!out.length) out.push({ req: { id: y.requestId, status: '', code: '' }, label: 'Pengajuan awal' });
  if (y.nextRequestId && DB.requests[y.nextRequestId]) out.push({ req: DB.requests[y.nextRequestId], label: y.name, next: true });
  return out;
}
/** Porsi waktu terpakai: dari selesai pengajuan terakhir sampai jatuh tempo (0–100+). */
function cycleUsed(y) {
  var r = DB.requests[y.requestId] || {}, s = Number(r.finishedAt) || Number(r.updatedAt) || 0, due = new Date(y.dueDate + 'T23:59:59').getTime();
  if (!s || !y.dueDate || due <= s) return null;
  return Math.max(0, Math.round((Date.now() - s) * 100 / (due - s)));
}
/** Siklus Terjadwal yang pengajuan lanjutannya sudah Selesai / Dibatalkan: tidak dipantau lagi. */
function cycleDone(y) { var n = y.nextRequestId && DB.requests[y.nextRequestId]; return !!(n && (n.status === 'Selesai' || n.status === 'Dibatalkan')); }
function canSubmitCycle(y) { return REQUESTERS.indexOf(role()) >= 0 && (y.status === 'aktif' || y.status === 'tidak_aktif') && (role() === 'admin_uu' || y.createdBy === DB.me.id); }
function monCardHtml(x, urgent) {
  var y = x.y, c = comp(y.ownerId) || {}, used = cycleUsed(y);
  var tone = x.b[0] === 'late' || y.status === 'tidak_aktif' ? 'err' : x.b[0] === 'soon' ? 'warn' : x.b[0] === 'terjadwal' ? 'info' : 'ok';
  var btn = canSubmitCycle(y) ? '<button class="btn sm ' + (urgent ? 'primary' : 'tk-out') + '" type="button" data-cycle="' + esc(y.id) + '" data-svc="' + esc(y.serviceId) + '">' + (y.status === 'tidak_aktif' ? 'Ajukan kembali ' : 'Ajukan ') + esc(y.name) + '</button>' : '';
  return '<div class="tk-card mn-card' + (urgent ? ' urgent ' + tone : '') + '" data-go="cyc/' + esc(y.id) + '">' +
    '<div class="tk-top"><div class="grow"><div class="tk-t">' + esc(y.clientName) + '</div><div class="tk-s">' + esc(y.serviceName) + (c.code ? ' · ' + esc(c.code) : '') + '</div></div>' +
    '<div class="tk-bd"><span class="st mn-' + tone + '">' + esc(x.b[1]) + '</span></div></div>' +
    (used !== null && y.status !== 'terjadwal' ? '<div class="mn-used ' + (used >= 100 ? 'err' : used >= 80 ? 'warn' : 'ok') + '"><i style="width:' + Math.min(used, 100) + '%"></i></div>' : '') +
    '<div class="tk-row"><div class="mn-meta"><span>Siklus berikutnya</span> <b>' + esc(y.name) + ' · ' + fmtIso(y.dueDate) + '</b><br><span>Berlaku hingga</span> <b>' + fmtIso(y.validUntil) + '</b></div>' + btn + '</div></div>';
}
var PageMonitoring = {
  keep: true,
  render: function (v) {
    var now = new Date();
    var st = v._st = v._st || { tab: 'list', tile: '', special: '', q: '', unit: '', month: now.getFullYear() * 12 + now.getMonth() };
    var keepY = window.scrollY;
    var q = st.q.toLowerCase();
    var all = DB.cycles.map(function (y) { return { y: y, b: cycleBadge(y) }; }).filter(function (x) {
      var y = x.y;
      if (cycleDone(y)) return false;   // siklus yang pengajuan lanjutannya sudah Selesai digantikan siklus baru
      return (!st.unit || y.ownerId === st.unit || y.companyId === st.unit) && (!q || (y.clientName + ' ' + y.serviceName + ' ' + y.name + ' ' + y.requestId + ' ' + ((DB.requests[y.requestId] || {}).code || '')).toLowerCase().indexOf(q) >= 0);
    });
    var base = all.filter(function (x) { return x.y.status !== 'tidak_aktif'; });
    var list = (st.special ? all.filter(function (x) { return x.y.status === 'tidak_aktif'; }) : st.tile ? base.filter(function (x) { return x.b[0] === st.tile; }) : base)
      .sort(function (a, b) { return String(a.y.dueDate).localeCompare(b.y.dueDate); });
    var units = DB.companies.filter(function (c) { return DB.cycles.some(function (y) { return !cycleDone(y) && (y.ownerId === c.id || y.companyId === c.id); }); });
    var unitName = st.unit ? (comp(st.unit) || {}).name || 'Unit' : 'Semua unit';
    var nInactive = all.length - base.length;
    v.innerHTML = '<div class="mn-head">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman monitoring"><button type="button" role="tab" data-t="list" aria-selected="' + (st.tab === 'list') + '">Daftar</button><button type="button" role="tab" data-t="month" aria-selected="' + (st.tab === 'month') + '">Per bulan</button>' +
      (units.length > 1 ? '<span class="tk-tools"><button class="btn mn-unit" type="button" id="unit"><span>' + esc(unitName) + '</span>' + ic('down', 'sm') + '</button></span>' : '') + '</div>' +
      '<div class="tk-bar"><label class="tk-search">' + ic('search') + '<input id="q" type="search" aria-label="Cari" placeholder="Cari klien, layanan, ID" value="' + esc(st.q) + '"></label>' +
      (st.special ? '<button class="btn tk-filter on" type="button" data-clear aria-label="Hapus filter Tidak Aktif">Tidak Aktif ' + ic('x', 'sm') + '</button>' : '<button class="btn tk-filter" type="button" data-filter>' + ic('filter', 'sm') + ' Filter</button>') + '</div>' +
      '<div class="tk-tiles" role="tablist" aria-label="Status">' + MON_TILES.map(function (t) {
        var n = base.filter(function (x) { return x.b[0] === t[0]; }).length, on = st.tile === t[0] && !st.special;
        return '<button type="button" role="tab" class="tk-tile ' + t[2] + (on ? ' on' : '') + '" data-tile="' + t[0] + '" aria-selected="' + on + '"><b>' + n + '</b><span>' + t[1] + '</span></button>';
      }).join('') + '</div></div>';
    var pager = el('div', { class: 'hp mn-pager' });
    // halaman 1: daftar
    var urgent = st.special || st.tile ? [] : list.filter(function (x) { return x.b[0] === 'late' || x.b[0] === 'soon'; });
    var rest = list.filter(function (x) { return urgent.indexOf(x) < 0; });
    var h = '';
    if (urgent.length) h += '<div class="tk-urg"><div class="tk-sec"><h2>Perlu diajukan</h2><span>' + urgent.length + '</span></div><div class="tk-stack">' + urgent.map(function (x) { return monCardHtml(x, true); }).join('') + '</div></div>';
    h += '<div class="tk-rest">';
    if (st.special) h += '<div class="tk-sec"><h2>Tidak Aktif</h2><span>' + list.length + '</span></div><div class="tk-list">' + list.map(function (x) { return monCardHtml(x); }).join('') + '</div>';
    else {
      var lastM = '', grp = '';
      rest.forEach(function (x) {
        var d = String(x.y.dueDate).split('-'), m = d.length > 1 ? BULAN_L[Number(d[1]) - 1] + ' ' + d[0] : '-';
        if (m !== lastM) { if (grp) h += grp + '</div>'; h += '<div class="tk-sec"><h2>' + m + '</h2></div>'; grp = '<div class="tk-list">'; lastM = m; }
        grp += monCardHtml(x);
      });
      if (grp) h += grp + '</div>';
    }
    if (!list.length) h += emptyHtml('activity', q || st.tile || st.special ? 'Tidak ada yang cocok' : 'Belum ada siklus yang dipantau');
    h += '</div>';
    var p1 = el('div', { class: 'hp-pane', role: 'tabpanel', 'aria-label': 'Daftar' });
    p1.innerHTML = '<div class="tk-body' + (urgent.length ? ' two' : '') + '">' + h + '</div>';
    // halaman 2: per bulan (12 bulan ke depan; yang sudah lewat masuk bulan pertama)
    var m0 = now.getFullYear() * 12 + now.getMonth(), rows = [];
    for (var i = 0; i < 12; i++) rows.push({ k: m0 + i, late: 0, soon: 0, aktif: 0, terjadwal: 0, items: [] });
    list.forEach(function (x) {
      var d = String(x.y.dueDate).split('-'); if (d.length < 2) return;
      var k = Number(d[0]) * 12 + Number(d[1]) - 1, row = rows[Math.max(0, k - m0)];
      if (!row) return;
      var kind = x.y.status === 'tidak_aktif' ? 'late' : x.b[0];
      row[kind] = (row[kind] || 0) + 1; row.items.push(x);
    });
    if (st.month < m0 || st.month > m0 + 11) st.month = m0;
    var mx = Math.max.apply(null, [1].concat(rows.map(function (r) { return r.items.length; })));
    var sel = rows[st.month - m0];
    var mName = function (k, short) { var n = BULAN_L[k % 12]; return (short ? n.slice(0, 3) : n) + ' ' + Math.floor(k / 12); };
    var p2 = el('div', { class: 'hp-pane', role: 'tabpanel', 'aria-label': 'Per bulan' });
    p2.innerHTML = '<div class="tk-body"><section class="dt-card"><div class="dt-h"><h2>Jatuh tempo 12 bulan ke depan</h2></div><div class="mn-chart">' + rows.map(function (r) {
      var segs = [['late', 'err'], ['soon', 'warn'], ['aktif', 'run'], ['terjadwal', 'sch']].filter(function (s) { return r[s[0]]; });
      return '<button type="button" class="mn-row' + (r.k === st.month ? ' on' : '') + '" data-month="' + r.k + '"><span>' + mName(r.k, true) + '</span><span class="mn-bars">' +
        segs.map(function (s) { return '<i class="' + s[1] + '" style="width:' + (r[s[0]] * 100 / mx).toFixed(1) + '%"></i>'; }).join('') + '</span><b>' + r.items.length + '</b></button>';
    }).join('') + '</div><div class="db-leg3 dt-pad"><span><i class="mn-err"></i>Lewat</span><span><i class="mn-warn"></i>Segera</span><span><i class="mn-run"></i>Aktif</span><span><i class="mn-sch"></i>Terjadwal</span></div></section>' +
      '<div class="tk-sec"><h2>' + mName(sel.k) + '</h2><span>' + sel.items.length + ' siklus</span></div>' +
      (sel.items.length ? '<div class="tk-list">' + sel.items.map(function (x) { return monCardHtml(x); }).join('') + '</div>' : '<p class="muted">Tidak ada siklus yang jatuh tempo di bulan ini.</p>') + '</div>';
    pager.append(p1, p2);
    var wrap = el('div'); wrap.append(pager);
    v.append(wrap);
    var head = v.firstElementChild;
    var pg = HPager(pager, function (i) {
      st.tab = i ? 'month' : 'list';
      Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.t === st.tab)); });
    });
    pg.go(st.tab === 'month' ? 1 : 0, false);
    window.scrollTo(0, keepY);
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageMonitoring.render(v); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    var re = function () { PageMonitoring.render(v); };
    if ($('#unit', v)) $('#unit', v).onclick = function () {
      var pick = st.unit;
      modal({ sheet: true, title: 'Unit', body: el('div', { class: 'tk-radio', role: 'radiogroup', 'aria-label': 'Unit' }, [['', 'Semua unit']].concat(units.map(function (c) { return [c.id, c.name]; })).map(function (o) {
        return el('label', null, el('input', { type: 'radio', name: 'mnu', checked: o[0] === st.unit, onchange: function () { pick = o[0]; } }), el('b', null, o[1]));
      })), actions: [{ label: 'Batal' }, { label: 'Terapkan', cls: 'primary', onClick: function (c) { st.unit = pick; c(); re(); } }] });
    };
    v.onclick = function (e) {
      var t = e.target.closest('[data-t],[data-tile],[data-filter],[data-clear],[data-month],[data-cycle],[data-go]'); if (!t) return;
      if (t.dataset.t) { st.tab = t.dataset.t; pg.go(st.tab === 'month' ? 1 : 0, true); Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (b) { b.setAttribute('aria-selected', String(b.dataset.t === st.tab)); }); }
      else if (t.dataset.tile) { st.tile = st.tile === t.dataset.tile && !st.special ? '' : t.dataset.tile; st.special = ''; re(); }
      else if (t.hasAttribute('data-filter')) {
        modal({ sheet: true, title: 'Filter', body: el('div', { class: 'tk-radio', role: 'radiogroup', 'aria-label': 'Tampilkan' }, el('label', null, el('input', { type: 'radio', name: 'mnf', checked: true }), el('b', null, 'Tidak Aktif'), el('span', null, String(nInactive)))),
          actions: [{ label: 'Reset', onClick: function (c) { st.special = ''; c(); re(); } }, { label: 'Tampilkan', cls: 'primary', onClick: function (c) { st.special = 'tidak_aktif'; st.tile = ''; c(); re(); } }] });
      }
      else if (t.hasAttribute('data-clear')) { st.special = ''; re(); }
      else if (t.dataset.month) { st.month = Number(t.dataset.month); re(); }
      else if (t.dataset.cycle) { e.stopPropagation(); Router.go('svc/' + t.dataset.svc + '/cycle/' + t.dataset.cycle); }
      else if (t.dataset.go) Router.go(t.dataset.go);
    };
  }
};

/* ================= Detail siklus (Monitoring) ================= */
var PageCycle = {
  render: function (v, params) {
    var y = DB.cycles.find(function (c) { return c.id === params[0]; });
    if (!y) { v.innerHTML = emptyHtml('activity', 'Siklus tidak ditemukan atau sudah tidak dipantau.'); return; }
    var b = cycleBadge(y), c = comp(y.ownerId) || {}, chain = cycleChain(y), r = DB.requests[y.requestId] || {};
    var tone = b[0] === 'late' || y.status === 'tidak_aktif' ? 'err' : b[0] === 'soon' ? 'warn' : b[0] === 'terjadwal' ? 'info' : 'ok';
    var done = chain.filter(function (x) { return !x.next; });
    var steps = done.slice(-3).map(function (x) { return [x.label, x.req.status === 'Selesai' ? 'ok' : 'done']; });
    steps.push([y.name, y.status === 'terjadwal' ? 'cur' : y.status === 'tidak_aktif' ? 'off' : 'curw']);
    var A = [];
    if (canSubmitCycle(y)) A.push({ key: 'submit', icon: 'plus', label: (y.status === 'tidak_aktif' ? 'Ajukan kembali ' : 'Ajukan ') + y.name, fn: function () { Router.go('svc/' + y.serviceId + '/cycle/' + y.id); } });
    var lastReq = y.nextRequestId || y.requestId;
    A.push({ key: 'open', icon: 'clipboard', label: y.nextRequestId ? 'Buka pengajuan ' + y.name : 'Buka pengajuan terakhir', fn: function () { Router.go('req/' + lastReq); } });
    var F = dtFrame(v, { back: 'mon', code: 'Monitoring', badges: '<span class="st mn-' + tone + '">' + esc(b[1]) + '</span>',
      title: y.clientName, sub: y.serviceName + (c.code ? ' · ' + c.code : ''), steps: steps, actions: A, menu: [] });
    var col = F.col;
    var days = Math.ceil((new Date(y.dueDate + 'T23:59:59') - Date.now()) / 864e5);
    var inf = dtCard('Informasi siklus');
    inf.append(dtKv([['Siklus berikutnya', y.name], ['Jatuh tempo', fmtIso(y.dueDate)], ['Berlaku hingga', fmtIso(y.validUntil)],
      ['Sisa waktu', y.status === 'terjadwal' ? 'Sudah diajukan' : days < 0 ? 'Lewat ' + (-days) + ' hari' : days === 0 ? 'Hari ini' : days + ' hari'],
      ['Pengaju', y.createdByName], ['Unit pengaju', (comp(y.companyId) || {}).name || '']]));
    col.append(inf);
    var used = cycleUsed(y);
    if (used !== null) {
      var last = done[done.length - 1] || { label: 'Pengajuan' };
      var mc = dtCard('Masa berlaku');
      mc.append(el('div', { class: 'mn-span', html: '<div class="mn-track"><i class="' + (used >= 100 ? 'err' : used >= 80 ? 'warn' : 'ok') + '" style="width:' + Math.min(used, 100) + '%"></i><em style="left:' + Math.min(used, 100) + '%"></em></div>' +
        '<div class="mn-lbl"><span>' + esc(last.label) + ' selesai<b>' + fmtDate(Number(r.finishedAt) || Number(r.updatedAt)) + '</b></span><span class="c">Hari ini<b>' + fmtDate(Date.now()) + '</b></span><span class="r">Jatuh tempo<b>' + fmtIso(y.dueDate) + '</b></span></div>' }));
      col.append(mc);
    }
    var rc = dtCard('Riwayat siklus', chain.length + ' pengajuan'), tl = el('div', { class: 'dt-tl' });
    if (!y.nextRequestId) tl.append(el('div', { class: 'dt-ev mn-next' }, el('i'), el('div', { class: 'grow' }, el('b', null, y.name), el('small', null, (y.status === 'tidak_aktif' ? 'Tidak aktif · ' : 'Belum diajukan · ') + 'jatuh tempo ' + fmtIso(y.dueDate)))));
    chain.slice().reverse().forEach(function (x) {
      var q = x.req, ok = q.status === 'Selesai';
      tl.append(el('button', { type: 'button', class: 'dt-ev mn-ev' + (ok ? ' good' : ''), onclick: function () { if (q.id) Router.go('req/' + q.id); } }, el('i'),
        el('div', { class: 'grow' }, el('b', null, x.label), el('small', null, ok ? 'Selesai ' + fmtDate(q.finishedAt) : (q.status || '-') + (q.createdAt ? ' · diajukan ' + fmtDate(q.createdAt) : ''))),
        el('span', { class: 'mn-code' }, (q.code || '') + ' ›')));
    });
    rc.append(tl); col.append(rc);
    var ids = chain.map(function (x) { return x.req.id; });
    var infos = (DB.infos || []).filter(function (i) { return i.target === 'request' && i.targetIds && ids.indexOf(i.targetIds[0]) >= 0; }).sort(function (a, z) { return Number(z.createdAt) - Number(a.createdAt); });
    if (infos.length) { var dc = dtCard('Dokumen hasil', String(infos.length)), box = el('div', { class: 'dt-docs' }); infos.forEach(function (i) { box.append(infoCard(i, { noTarget: true })); }); dc.append(box); col.append(dc); }
    F.prog.remove();
  }
};

var PageCheckout = { live: true, render: function (v) { return PageCart.render(v, ['direct']); } };

/** Ringkasan estimasi order support: ruas A (kantor Unit Support → jemput), ruas B (jemput → tujuan), total. */
function estHtml(e, live) {
  if (!e || (e.distA === '' && e.distB === '') || (e.distA == null && e.distB == null)) return '<div class="xs muted">' + ic('route', 'sm') + ' Estimasi jarak tidak tersedia (alamat tanpa titik lokasi).</div>';
  var n = function (x) { return x === '' || x == null ? null : Number(x); };
  var a = n(e.distA), b = n(e.distB), km = Math.round(((a || 0) + (b || 0)) * 10) / 10, min = (n(e.durA) || 0) + (n(e.durB) || 0);
  return '<div class="est"><div class="est-h">' + ic('route', 'sm') + ' Estimasi jarak' + (live ? ' <span class="xs muted">(terkunci saat dikirim)</span>' : '') + '</div>' +
    '<div class="est-g">' +
    '<div><span class="xs muted">Kantor Unit Support → jemput</span><b>' + GEO.km(a) + '</b><span class="xs muted">' + (a == null ? '' : GEO.min(e.durA)) + '</span></div>' +
    '<div><span class="xs muted">Jemput → tujuan</span><b>' + GEO.km(b) + '</b><span class="xs muted">' + (b == null ? '' : GEO.min(e.durB)) + '</span></div>' +
    '<div class="tot"><span class="xs muted">Total (tanpa kepulangan)</span><b>' + GEO.km(km) + '</b><span class="xs muted">' + GEO.min(min) + '</span></div>' +
    '</div></div>';
}

/** Estimasi seluruh perjalanan multi-titik (per ruas + total, tanpa kepulangan). */
function estLegsHtml(legs, live) {
  if (!legs || !legs.length) return '<div class="xs muted">' + ic('route', 'sm') + ' Estimasi jarak tidak tersedia (ada titik tanpa titik lokasi).</div>';
  var km = Math.round(legs.reduce(function (a, l) { return a + Number(l.km || 0); }, 0) * 10) / 10, min = legs.reduce(function (a, l) { return a + Number(l.min || 0); }, 0);
  return '<div class="est"><div class="est-h">' + ic('route', 'sm') + ' Estimasi seluruh perjalanan' + (live ? ' <span class="xs muted">(terkunci saat dikirim)</span>' : '') + '</div>' +
    '<div class="legs">' + legs.map(function (l) { return '<div class="leg"><span>' + esc(l.from) + ' → ' + esc(l.to) + '</span><b>' + GEO.km(l.km) + '</b><span class="xs muted">' + GEO.min(l.min) + '</span></div>'; }).join('') +
    '<div class="leg tot"><span>Total (tanpa kepulangan)</span><b>' + GEO.km(km) + '</b><span class="xs muted">' + GEO.min(min) + '</span></div></div>' +
    '</div>';
}
