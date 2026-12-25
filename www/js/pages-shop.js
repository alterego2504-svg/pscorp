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

function serviceCard(s, opts) {
  opts = opts || {};
  var c = comp(s.ownerId), fav = DB.favorites.indexOf(s.id) >= 0, cat = catName(s.categoryId);
  var media = opts.media ? SvcMedia.html(s) : '';
  return '<div class="pcard" data-id="' + esc(s.id) + '">' +
    '<div class="ptop g-' + esc(s.color || 'blue') + (media ? ' has-media' : '') + '">' + media + unitLogo(c, 'ulogo') +
    (opts.noFav ? '' : '<button class="fav' + (fav ? ' on' : '') + '" data-fav="' + esc(s.id) + '" type="button" aria-label="Favorit">' + ic('heart', 'sm') + '</button>') +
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
    var jenis = cycle ? cycle.name : (editItem ? editItem.jenis : (s.jenisDefault || (s.kind === 'support' ? '' : 'Pengajuan baru')));
    v.innerHTML = '';
    var left = el('div', { class: 'svc-left' }, el('div', { html: serviceCard(s, { noFav: false }) }).firstChild);
    var reqBtn = el('button', { class: 'btn soft block mt', type: 'button', html: ic('file', 'sm') + ' Data Persyaratan' });
    if (s.requirements && s.requirements.length) left.append(reqBtn);
    var mid = el('div', null, el('div', { class: 'card' },
      el('div', { class: 'xs b', style: 'color:var(--brand);letter-spacing:.08em' }, (c.code || '') + (cat ? ' · ' + cat.toUpperCase() : '')),
      el('h2', { style: 'margin:4px 0' }, s.name), s.subtitle ? el('div', { class: 'muted' }, s.subtitle) : null,
      el('hr', { style: 'border:0;border-top:1px solid var(--line2);margin:16px 0' }),
      jenis ? el('div', null, el('div', { class: 'muted sm' }, 'Jenis pengajuan'), el('div', { class: 'b', style: 'font-size:17px' }, jenis)) : null,
      s.description ? el('p', { class: 'sm', style: 'white-space:pre-line' }, s.description) : null,
      cycle ? el('div', { class: 'note mt' }, 'Pengajuan siklus berikutnya untuk ' + cycle.clientName + '. Data klien dikunci.') : null,
      !orderable ? el('div', { class: 'note mt' }, s.kind === 'support' ? 'Layanan support dipesan oleh Marketing, Admin Unit Usaha, atau Admin Unit Kerja.' : 'Pengajuan dibuat oleh Marketing atau Admin Unit Usaha.') : null));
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
    if (s.kind !== 'support') {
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
      /* alamat jemput & tujuan (isian lokasi) + estimasi jarak yang berubah selama mengisi, terkunci saat dikirim */
      var estBox = el('div', { class: 'est-box' }), estKey = '', estT;
      var multi = { on: false, stops: [] }, stopsBox = el('div', { hidden: true }), simpleBox = el('div');
      var est = function () {
        clearTimeout(estT);
        estT = setTimeout(function () {
          if (multi.on) return estMulti();
          var office = (comp(s.ownerId) || {}).location, f = route.fromLoc, t = route.toLoc;
          var n = [office, f, t].filter(GEO.has).length;
          if (n < 2 || !GEO.has(f)) { estKey = ''; estBox.innerHTML = '<div class="xs muted">' + ic('route', 'sm') + ' Estimasi jarak muncul bila alamat jemput & tujuan punya titik lokasi (cari di peta, link, lokasi HP, atau titik patokan).</div>'; return; }
          var key = [GEO.q(office), GEO.q(f), GEO.q(t)].join('|');
          if (key === estKey) return;
          estKey = key; estBox.innerHTML = '<div class="xs muted">Menghitung estimasi…</div>';
          API.call('geo.estimate', { supportId: s.ownerId, from: f, to: t }).then(function (e) {
            if (key !== estKey) return;
            estBox.innerHTML = estHtml(e, true);
          }).catch(function (er) { estKey = ''; estBox.innerHTML = '<div class="xs muted">' + esc(er.network ? 'Butuh sinyal untuk estimasi jarak.' : er.message) + '</div>'; });
        }, 500);
      };
      var fromL = locInput({ quick: true, placeholder: 'Alamat jemput', onChange: function (nv) { route.fromLoc = nv || ''; est(); } });
      var toL = locInput({ quick: true, placeholder: 'Alamat tujuan (mis. alamat klien)', onChange: function (nv) { route.toLoc = nv || ''; est(); } });
      var locFld = function (label, li) { return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), li.el); };
      /* ---- multi-titik: maks. 5 titik, urutan sesuai isian pemesan ---- */
      function estMulti() {
        var st = multi.stops, office = (comp(s.ownerId) || {}).location;
        if (st.length < 2 || !st.every(function (x) { return x.loc && GEO.has(x.loc); })) { estKey = ''; estBox.innerHTML = '<div class="xs muted">' + ic('route', 'sm') + ' Estimasi seluruh perjalanan muncul bila semua titik punya titik lokasi (cari di peta, link, lokasi HP, atau titik patokan).</div>'; return; }
        var key = 'm|' + GEO.q(office) + '|' + st.map(function (x) { return GEO.q(x.loc); }).join('|');
        if (key === estKey) return;
        estKey = key; estBox.innerHTML = '<div class="xs muted">Menghitung estimasi…</div>';
        API.call('geo.estimate', { supportId: s.ownerId, stops: st.map(function (x) { return { kind: x.kind, loc: x.loc }; }) }).then(function (e) {
          if (key === estKey) estBox.innerHTML = estLegsHtml(e.legs, true);
        }).catch(function (er) { estKey = ''; estBox.innerHTML = '<div class="xs muted">' + esc(er.network ? 'Butuh sinyal untuk estimasi jarak.' : er.message) + '</div>'; });
      }
      function drawStops() {
        stopsBox.innerHTML = '';
        multi.stops.forEach(function (x, i) {
          var li = locInput({ quick: true, value: x.loc, placeholder: 'Alamat titik ' + (i + 1), onChange: function (nv) { x.loc = nv || ''; est(); } });
          var kinds = el('div', { class: 'row', style: 'gap:6px' }, [['jemput', 'Jemput'], ['antar', 'Antar']].map(function (k) {
            return el('button', { type: 'button', class: 'chip' + (x.kind === k[0] ? ' on' : ''), onclick: function () { x.kind = k[0]; drawStops(); } }, k[1]);
          }));
          var mv = function (d) { var j = i + d; if (j < 0 || j >= multi.stops.length) return; var t = multi.stops[i]; multi.stops[i] = multi.stops[j]; multi.stops[j] = t; drawStops(); est(); };
          stopsBox.append(el('div', { class: 'stop-card' },
            el('div', { class: 'between' }, el('div', { class: 'row', style: 'gap:8px' }, el('span', { class: 'stop-no' }, String(i + 1)), kinds),
              el('div', { class: 'row', style: 'gap:2px' },
                el('button', { type: 'button', class: 'iconbtn', title: 'Naik', html: ic('up', 'sm'), disabled: i === 0, onclick: function () { mv(-1); } }),
                el('button', { type: 'button', class: 'iconbtn', title: 'Turun', html: ic('down', 'sm'), disabled: i === multi.stops.length - 1, onclick: function () { mv(1); } }),
                el('button', { type: 'button', class: 'iconbtn danger', title: 'Hapus titik', html: ic('trash', 'sm'), disabled: multi.stops.length <= 2, onclick: function () { multi.stops.splice(i, 1); drawStops(); est(); } }))),
            li.el,
            el('div', { class: 'grid2', style: 'margin-top:8px' },
              el('input', { placeholder: 'Nama kontak', value: x.name, oninput: function (e) { x.name = e.target.value; } }),
              el('input', { placeholder: 'Telepon', inputmode: 'tel', value: x.phone, oninput: function (e) { x.phone = e.target.value; } })),
            el('input', { placeholder: 'Catatan titik (opsional)', value: x.note, style: 'margin-top:8px', oninput: function (e) { x.note = e.target.value; } })));
        });
        stopsBox.append(el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          multi.stops.length < 5 ? el('button', { type: 'button', class: 'btn soft sm', onclick: function () { multi.stops.push({ kind: 'antar', loc: '', name: '', phone: '', note: '' }); drawStops(); est(); } }, icEl('plus', 'sm'), ' Tambah titik (' + multi.stops.length + '/5)') : el('span', { class: 'xs muted' }, 'Maksimal 5 titik'),
          el('button', { type: 'button', class: 'linkbtn xs', onclick: function () { setMulti(false); } }, 'Kembali ke 1 jemput & 1 tujuan')));
      }
      function setMulti(on) {
        multi.on = on;
        if (on) {
          multi.stops = [{ kind: 'jemput', loc: route.fromLoc || '', name: '', phone: '', note: '' }, { kind: 'antar', loc: route.toLoc || '', name: '', phone: '', note: '' }, { kind: 'antar', loc: '', name: '', phone: '', note: '' }];
          drawStops();
        } else {
          var st = multi.stops; fromL.set(st[0] && st[0].loc || ''); toL.set(st.length > 1 && st[st.length - 1].loc || '');
        }
        stopsBox.hidden = !on; simpleBox.hidden = on; addStopBtn.hidden = on;
        estKey = ''; est();
      }
      var addStopBtn = el('button', { type: 'button', class: 'btn soft sm', style: 'margin:-4px 0 10px', onclick: function () { setMulti(true); } }, icEl('plus', 'sm'), ' Tambah titik (lebih dari 1 alamat)');
      route._multi = multi;
      est();
      var rf = function (k, label, type, req, ph) {
        return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label, req ? el('span', { class: 'req' }, ' *') : null),
          el('input', { type: type || 'text', placeholder: ph || '', min: type === 'date' ? today : null, disabled: !orderable, oninput: function (e) { route[k] = e.target.value; } }), el('div', { class: 'emsg', 'data-k': k }));
      };
      right.append(el('div', { class: 'card' }, el('h3', null, 'Rute & jadwal'),
        el('div', { class: 'grid2' }, rf('fromArea', 'Area jemput', 'text', true, 'mis. Sudirman'), rf('toArea', 'Area tujuan', 'text', true, 'mis. Gatot Subroto')),
        simpleBox, addStopBtn, stopsBox, estBox,
        el('div', { class: 'grid2' }, rf('needDate', 'Tanggal', 'date', true), rf('needTime', 'Jam', 'time', true)),
        rf('item', 'Barang / keterangan', 'text', false, 'mis. Dokumen sertifikasi, 1 amplop'), rf('clientName', 'Klien terkait (opsional)')));
      simpleBox.append(locFld('Alamat jemput', fromL), locFld('Alamat tujuan', toL));
      if (orderable) fromL.useMine();   // lazimnya dijemput di kantor pemesan; bisa diganti
    }
    var formWrap = el('div', { class: 'mt' });
    right.append(formWrap, reqBox);
    form = renderForm(s.fields || [], formWrap, { cards: true, firstTitle: 'Rincian layanan', initial: editItem ? editItem.answers : {}, readonly: !orderable, onChange: updateReqs, uid: s.id });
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
    if (s.kind === 'support') {
      bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('send', 'sm') + ' Ajukan', onclick: function () {
        var miss = ['fromArea', 'toArea', 'needDate', 'needTime'].filter(function (k) { return !String(route[k] || '').trim(); });
        $$('.emsg[data-k]', v).forEach(function (m) { m.textContent = miss.indexOf(m.dataset.k) >= 0 ? 'Wajib diisi' : ''; });
        if (miss.length) return toast('Lengkapi rute dan jadwal', 'err');
        var ans = check(); if (!ans) return;
        var mul = route._multi;
        if (mul && mul.on) {
          var stp = mul.stops.filter(function (x) { return x.loc && x.loc.text; });
          if (stp.length < 2) return toast('Isi minimal 2 titik alamat', 'err');
          route.stops = stp.map(function (x) { return { kind: x.kind, loc: x.loc, name: x.name, phone: x.phone, note: x.note }; });
          route.fromLoc = stp[0].loc; route.toLoc = stp[stp.length - 1].loc;
        } else delete route.stops;
        route.fromAddr = route.fromLoc ? route.fromLoc.text : ''; route.toAddr = route.toLoc ? route.toLoc.text : '';
        var payload = {};
        Object.keys(route).forEach(function (k) { if (k !== '_multi') payload[k] = route[k]; });
        var tmp = 'tmp_' + Date.now();
        DB.orders[tmp] = Object.assign({ id: tmp, code: '…', serviceId: s.id, serviceName: s.name, supportId: s.ownerId, requesterId: DB.me.id, requesterName: DB.me.name,
          status: 'Menunggu', assigneeName: '', schedDate: route.needDate, schedTime: route.needTime, createdAt: Date.now(), updatedAt: Date.now(), pending: true }, payload);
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
    if (!items.length) { v.innerHTML = '<div class="head"><h2>Keranjang</h2></div>' + emptyHtml('cart', 'Keranjang kosong. Pilih layanan di Beranda.') + '<p style="text-align:center"><a class="btn primary" href="#/home">Lihat layanan</a></p>'; return; }
    v.append(el('div', { class: 'head' }, el('h2', null, direct ? (src.cycleId ? 'Ajukan siklus' : 'Checkout langsung') : items.length + ' layanan dipilih'), el('div', { class: 'grow' }),
      !direct ? el('a', { class: 'btn soft', href: '#/home', html: ic('plus', 'sm') + ' Layanan' }) : null));
    var lay = el('div', { class: 'layout2' }), colA = el('div'), colB = el('div');
    lay.append(colA, colB); v.append(lay);
    items.forEach(function (it) {
      var s = svcById(it.serviceId) || { name: '(layanan dihapus)', fields: [] }, c = comp(s.ownerId) || {};
      colA.append(el('div', { class: 'card' },
        el('div', { class: 'row', style: 'flex-wrap:nowrap;align-items:flex-start' },
          direct ? null : el('input', { type: 'checkbox', checked: it.checked !== false, onchange: function (e) { it.checked = e.target.checked; Cart.save(); } }),
          el('div', { class: 'grow' }, el('div', { class: 'b', style: 'font-size:17px' }, s.name), el('div', { class: 'muted' }, (c.code || '') + (s.subtitle ? ' · ' + s.subtitle : '')))),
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
    docCard.append(dlist, el('button', { class: 'btn soft block mt', type: 'button', html: ic('upload', 'sm') + ' Unggah dokumen', onclick: function () {
      pickFiles(true).then(function (list) {
        list.forEach(function (f) {
          if (used + f.size > maxMB * 1048576) return toast(f.name + ': melebihi batas ' + maxMB + ' MB', 'err');
          used += f.size;
          Outbox.upload(f, { type: 'cart' }).then(function (id) {
            docMap.push({ docId: id, keys: items.map(function (i) { return i.key; }) });
            if (!direct) Cart.save(); else changed();
            if (!navigator.onLine) toast(f.name + ' disimpan di perangkat — terunggah otomatis saat ada sinyal', 'ok');
          }).catch(function (e) { toast(f.name + ': ' + e.message, 'err'); });
        });
      }).catch(function (e) { toast(e.message, 'err'); });
    } }));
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
  if (days < 0) return ['late', 'Lewat waktu'];
  if (days <= (Number(DB.cfg.dueSoonDays) || 30)) return ['soon', days === 0 ? 'Hari ini' : days + ' hari lagi'];
  return ['aktif', 'Aktif'];
}

var PageMonitoring = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: 'all', q: '', unit: '' };
    var tabs = [['all', 'Semua'], ['soon', 'Segera berakhir'], ['terjadwal', 'Terjadwal'], ['late', 'Lewat waktu'], ['tidak_aktif', 'Tidak aktif']];
    var q = st.q.toLowerCase();
    var list = DB.cycles.map(function (y) { return { y: y, b: cycleBadge(y) }; }).filter(function (x) {
      var y = x.y;
      return (st.tab === 'all' || x.b[0] === st.tab) && (!st.unit || y.ownerId === st.unit) &&
        (!q || (y.clientName + ' ' + y.serviceName + ' ' + y.name + ' ' + y.requestId).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return String(a.y.dueDate).localeCompare(b.y.dueDate); });
    var units = DB.companies.filter(function (c) { return DB.cycles.some(function (y) { return y.ownerId === c.id; }); });
    v.innerHTML = '<div class="row mb"><div class="search">' + ic('search') + '<input id="q" type="search" placeholder="Cari klien, layanan atau ID" value="' + esc(st.q) + '"></div>' +
      (units.length > 1 ? '<select id="unit" style="width:auto;border-radius:999px;height:52px"><option value="">Semua unit</option>' + units.map(function (c) { return '<option value="' + c.id + '"' + (st.unit === c.id ? ' selected' : '') + '>' + esc(c.name) + '</option>'; }).join('') + '</select>' : '') + '</div>' +
      '<div class="chips">' + tabs.map(function (t) { return '<button class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="between mb"><h2 style="margin:0">Hasil layanan</h2><span class="muted">' + list.length + ' hasil</span></div>' +
      (list.length ? '<div class="mgrid">' + list.map(function (x) {
        var y = x.y, c = comp(y.ownerId) || {}, canSubmit = REQUESTERS.indexOf(role()) >= 0 && (y.status === 'aktif' || y.status === 'tidak_aktif') && (role() === 'admin_uu' || y.createdBy === DB.me.id);
        return '<div class="card mcard" data-req="' + esc(y.requestId) + '"><div class="between" style="align-items:flex-start"><div><div class="b" style="font-size:17px">' + esc(y.clientName) + '</div>' +
          '<div class="b">' + esc(y.serviceName) + '</div><div class="muted">' + esc(c.code || '') + ' · ' + esc(y.createdByName) + '</div></div>' + stChip(x.b[0], x.b[1]) + '</div>' +
          '<div class="row2 mt"><span class="muted">Berlaku hingga</span><b>' + fmtIso(y.validUntil) + '</b></div>' +
          '<div class="row2"><span class="muted">Siklus berikutnya</span><b>' + esc(y.name) + ' · ' + fmtIso(y.dueDate) + '</b></div>' +
          (canSubmit ? '<button class="btn primary block mt" data-cycle="' + esc(y.id) + '" data-svc="' + esc(y.serviceId) + '" type="button">' + (y.status === 'tidak_aktif' ? 'Ajukan kembali ' : 'Ajukan ') + esc(y.name) + '</button>' : '') + '</div>';
      }).join('') + '</div>' : emptyHtml('activity', 'Belum ada siklus yang dipantau'));
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageMonitoring.render(v); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    var us = $('#unit', v); if (us) us.onchange = function () { st.unit = us.value; PageMonitoring.render(v); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-tab],[data-cycle],[data-req]'); if (!t) return;
      if (t.dataset.tab) { st.tab = t.dataset.tab; PageMonitoring.render(v); }
      else if (t.dataset.cycle) { e.stopPropagation(); Router.go('svc/' + t.dataset.svc + '/cycle/' + t.dataset.cycle); }
      else if (t.dataset.req) Router.go('req/' + t.dataset.req);
    };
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
    '</div><div class="xs muted" style="margin-top:6px">Perkiraan rute mobil tanpa memperhitungkan macet.</div></div>';
}

/** Estimasi seluruh perjalanan multi-titik (per ruas + total, tanpa kepulangan). */
function estLegsHtml(legs, live) {
  if (!legs || !legs.length) return '<div class="xs muted">' + ic('route', 'sm') + ' Estimasi jarak tidak tersedia (ada titik tanpa titik lokasi).</div>';
  var km = Math.round(legs.reduce(function (a, l) { return a + Number(l.km || 0); }, 0) * 10) / 10, min = legs.reduce(function (a, l) { return a + Number(l.min || 0); }, 0);
  return '<div class="est"><div class="est-h">' + ic('route', 'sm') + ' Estimasi seluruh perjalanan' + (live ? ' <span class="xs muted">(terkunci saat dikirim)</span>' : '') + '</div>' +
    '<div class="legs">' + legs.map(function (l) { return '<div class="leg"><span>' + esc(l.from) + ' → ' + esc(l.to) + '</span><b>' + GEO.km(l.km) + '</b><span class="xs muted">' + GEO.min(l.min) + '</span></div>'; }).join('') +
    '<div class="leg tot"><span>Total (tanpa kepulangan)</span><b>' + GEO.km(km) + '</b><span class="xs muted">' + GEO.min(min) + '</span></div></div>' +
    '<div class="xs muted" style="margin-top:6px">Perkiraan rute mobil sesuai urutan titik, tanpa memperhitungkan macet.</div></div>';
}
