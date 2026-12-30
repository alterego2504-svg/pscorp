/* PSCorp — Inventaris per unit: Aset tetap (perawatan, label QR, stok opname) & Barang habis pakai (masuk/keluar, stok opname) + Rekap.
 * Pindai QR: semua akun (baca-saja di luar unit pemilik). */
'use strict';
var INV_ROLES = ['admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'admin_us', 'superadmin', 'dir_pst', 'fin_pst'];
var INV_COND = ['Baik', 'Rusak ringan', 'Rusak berat', 'Tidak terpakai'];
var INV_COND_CLS = { 'Baik': 'st-Selesai', 'Rusak ringan': 'st-Menunggu', 'Rusak berat': 'st-Ditolak', 'Tidak terpakai': 'st-TidakAktif' };
function invOp() { return 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function invToday() { return LV.todayLocal(); }
function invDayInput(n) { n = Number(n) || invToday(); return Math.floor(n / 10000) + '-' + ('0' + Math.floor(n / 100) % 100).slice(-2) + '-' + ('0' + n % 100).slice(-2); }
function invDayFrom(s) { return Number(String(s || '').replace(/-/g, '')) || 0; }
/** Alamat yang ditanam di QR: membuka halaman aset di PSCorp (web/aplikasi). */
function assetUrl(id) {
  var base = CFG.REPO ? 'https://' + CFG.REPO.split('/')[0].toLowerCase() + '.github.io/' + CFG.REPO.split('/')[1] + '/' : 'https://pscorp.app/';
  return base + '#/asset/' + id;
}
function assetIdFromScan(txt) {
  txt = String(txt || '').trim();
  var m = /#\/asset\/([A-Za-z0-9_-]+)/.exec(txt);
  return m ? m[1] : (/^[A-Za-z0-9_-]{3,60}$/.test(txt) ? txt : '');
}

var PageInv = {
  keep: true,
  render: function (v) {
    if (INV_ROLES.indexOf(role()) < 0) { v.innerHTML = emptyHtml('lock', 'Inventaris hanya untuk admin dan direktur unit.'); return; }
    var st = v._st = v._st || { tab: 'aset', q: '', cat: '', cid: LS.get('inv_unit', '') || '', ym: Math.floor(invToday() / 100) };
    var data = LS.get('inv_' + (st.cid || 'me'), null);
    if (data) PageInv.paint(v, data); else v.innerHTML = loadingHtml();
    API.call('inv.list', { companyId: st.cid }).then(function (d) {
      if (st.cid && d.companyId !== st.cid) { LS.del ? LS.del('inv_' + st.cid) : LS.set('inv_' + st.cid, null); st.cid = ''; LS.set('inv_unit', ''); }
      LS.set('inv_' + (st.cid || 'me'), d);
      if (v.isConnected) PageInv.paint(v, d);
    }).catch(function (e) { if (!data) v.innerHTML = emptyHtml('box', e.network ? 'Butuh sinyal untuk memuat inventaris pertama kali.' : e.message); });
  },
  reload: function (v) { PageInv.render(v); },
  paint: function (v, d) {
    var st = v._st;
    v.innerHTML = '';
    var head = el('div', { class: 'head' }, el('h2', null, 'Inventaris'), el('div', { class: 'grow' }));
    // tombol Pindai & Rekap sebaris dengan tab (pola sama dengan Tracking)
    var tools = el('span', { class: 'tk-tools' },
      el('a', { class: 'iconbtn', href: '#/scan', title: 'Pindai QR', html: ic('qr', 'sm') }),
      el('button', { class: 'iconbtn', type: 'button', title: 'Rekap Excel', html: ic('sheet', 'sm'), onclick: function (e) {
        var b = e.currentTarget; busy(b, true);
        API.call('inv.export', { companyId: d.companyId }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
          .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk ekspor' : er.message, 'err'); }).finally(function () { busy(b, false); });
      } }));
    v.append(head);
    if ((d.units || []).length > 1) {
      var sel = el('select', { onchange: function (e) { st.cid = e.target.value; LS.set('inv_unit', st.cid); PageInv.render(v); } },
        d.units.map(function (u) { return el('option', { value: u.id, selected: u.id === d.companyId }, u.name); }));
      v.append(el('div', { class: 'mb' }, sel));
    }
    // halaman geser: Aset | Habis pakai | Rekap (ketuk label atau geser)
    PageInv._root = v;
    var keys = ['aset', 'bhp', 'rekap'], keepY = window.scrollY;
    var tabs = el('div', { class: 'tk-tabs pg-tabs', role: 'tablist', 'aria-label': 'Halaman inventaris' }, [['aset', 'Aset'], ['bhp', 'Habis pakai'], ['rekap', 'Rekap']].map(function (t) {
      return el('button', { type: 'button', role: 'tab', 'data-t': t[0], 'aria-selected': String(st.tab === t[0]), onclick: function () { st.tab = t[0]; mark(); pg.go(keys.indexOf(st.tab), true); } }, t[1]);
    }));
    tabs.append(tools);
    head.append(tabs);
    var pager = el('div', { class: 'hp pg-pager' });
    keys.forEach(function (k) { var p = el('div', { class: 'hp-pane', role: 'tabpanel' }); p._st = st; pager.append(p); PageInv[k](p, d); });
    v.append(pager);
    var mark = function () { Array.prototype.forEach.call(tabs.children, function (x) { x.setAttribute('aria-selected', String(x.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
    pg.go(keys.indexOf(st.tab), false);
    window.scrollTo(0, keepY);
  },

  /* ---------- Aset tetap ---------- */
  aset: function (v, d) {
    var st = v._st, today = d.today || invToday();
    var next = {};
    (d.maint || []).forEach(function (m) { if (m.status === 'plan' && (!next[m.assetId] || m.planDay < next[m.assetId].planDay)) next[m.assetId] = m; });
    var cats = []; d.assets.forEach(function (a) { if (a.category && cats.indexOf(a.category) < 0) cats.push(a.category); }); cats.sort();
    var q = st.q.toLowerCase();
    var list = d.assets.filter(function (a) {
      return (!st.cat || a.category === st.cat) && (!q || (a.name + ' ' + a.code + ' ' + a.brand + ' ' + a.serial + ' ' + a.category).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return a.code < b.code ? -1 : 1; });
    var tools = el('div', { class: 'row mb', style: 'gap:8px;flex-wrap:wrap' },
      el('button', { class: 'btn primary sm', type: 'button', onclick: function () { assetForm(null, d, function () { PageInv.reload(PageInv._root || v); }); } }, icEl('plus', 'sm'), ' Aset'),
      el('button', { class: 'btn soft sm', type: 'button', disabled: !list.length, onclick: function () { printLabels(list, d); } }, icEl('printer', 'sm'), ' Label QR (' + list.length + ')'),
      el('button', { class: 'btn soft sm', type: 'button', disabled: !d.assets.length, onclick: function () { assetOpname(d, function () { PageInv.reload(PageInv._root || v); }); } }, icEl('list', 'sm'), ' Stok opname'));
    if (d.canEdit !== false) v.append(tools);
    var qi = el('input', { type: 'search', placeholder: 'Cari nama, kode, merek, no. seri…', value: st.q, oninput: function (e) {
      st.q = e.target.value; PageInv.paint(PageInv._root || v, d); var x = $('.search input', PageInv._root || v); x.focus(); x.setSelectionRange(x.value.length, x.value.length);
    } });
    v.append(el('div', { class: 'search mb', html: ic('search') }, qi));
    if (cats.length > 1) v.append(el('div', { class: 'chips' }, [''].concat(cats).map(function (c) {
      return el('button', { type: 'button', class: 'chip sm' + (st.cat === c ? ' on' : ''), onclick: function () { st.cat = c; PageInv.paint(PageInv._root || v, d); } }, c || 'Semua kategori');
    })));
    var card = el('div', { class: 'card' });
    if (!list.length) card.append(el('div', { html: emptyHtml('box', d.assets.length ? 'Tidak ada aset yang cocok' : d.canEdit === false ? 'Belum ada aset' : 'Belum ada aset. Ketuk "+ Aset" untuk mulai mencatat.') }));
    var ul = el('div', { class: 'list' });
    list.forEach(function (a) {
      var m = next[a.id];
      ul.append(el('a', { class: 'li', href: '#/asset/' + a.id },
        el('div', { class: 'ic', html: ic('box') }),
        el('div', { class: 'grow', style: 'min-width:0' }, el('div', { class: 't' }, a.name),
          el('div', { class: 's' }, a.code + (a.category ? ' · ' + a.category : '') + (a.brand ? ' · ' + a.brand : '')),
          m ? el('div', { class: 'xs ' + (m.planDay <= today ? 'inv-due' : 'muted') }, icEl('wrench', 'sm'), ' ' + m.kind + ' · ' + LV.label(m.planDay)) : null),
        el('span', { class: 'st ' + (INV_COND_CLS[a.condition] || '') }, a.condition)));
    });
    if (list.length) card.append(ul);
    v.append(card);
  },

  /* ---------- Barang habis pakai ---------- */
  bhp: function (v, d) {
    if (d.canEdit !== false) v.append(el('div', { class: 'row mb', style: 'gap:8px;flex-wrap:wrap' },
      el('button', { class: 'btn primary sm', type: 'button', onclick: function () {
        formDlg('Barang habis pakai', [{ key: 'name', label: 'Nama barang', required: true }, { key: 'unit', label: 'Satuan (mis. rim, pcs, box)', required: true }], 'Simpan').then(function (r) {
          if (!r) return;
          API.call('item.save', { companyId: d.companyId, name: r.name, unit: r.unit }).then(function () { toast('Barang ditambahkan', 'ok'); PageInv.reload(PageInv._root || v); })
            .catch(function (e) { toast(e.network ? 'Butuh sinyal' : e.message, 'err'); });
        });
      } }, icEl('plus', 'sm'), ' Barang'),
      el('button', { class: 'btn soft sm', type: 'button', disabled: !d.items.length, onclick: function () { itemOpname(d, function () { PageInv.reload(PageInv._root || v); }); } }, icEl('list', 'sm'), ' Stok opname')));
    var card = el('div', { class: 'card' });
    if (!d.items.length) card.append(el('div', { html: emptyHtml('box', 'Belum ada barang habis pakai.') }));
    var ul = el('div', { class: 'list' });
    d.items.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (i) {
      var mv = function (type) {
        formDlg((type === 'in' ? 'Barang masuk: ' : 'Barang keluar: ') + i.name, [{ key: 'qty', label: 'Jumlah (' + i.unit + ')', type: 'number', required: true }, { key: 'day', label: 'Tanggal', type: 'date', value: invDayInput() }], 'Simpan').then(function (r) {
          if (!r) return;
          API.call('stock.move', { type: type, itemId: i.id, qty: Number(r.qty), day: invDayFrom(r.day), opId: invOp() }).then(function () { toast('Stok diperbarui', 'ok'); PageInv.reload(PageInv._root || v); })
            .catch(function (e) { toast(e.network ? 'Butuh sinyal' : e.message, 'err'); });
        });
      };
      ul.append(el('div', { class: 'li', style: 'cursor:default' },
        el('div', { class: 'ic', html: ic('stack2') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, i.name), el('div', { class: 's' }, 'Stok: ', el('b', null, String(i.stock)), ' ' + i.unit)),
        d.canEdit === false ? null : el('button', { class: 'iconbtn', type: 'button', title: 'Keluar', html: ic('minus', 'sm'), onclick: function () { mv('out'); } }),
        d.canEdit === false ? null : el('button', { class: 'iconbtn', type: 'button', title: 'Masuk', html: ic('plus', 'sm'), onclick: function () { mv('in'); } }),
        d.canEdit === false ? null : el('button', { class: 'iconbtn', type: 'button', title: 'Ubah / hapus', html: ic('edit', 'sm'), onclick: function () {
          formDlg('Ubah barang', [{ key: 'name', label: 'Nama barang', value: i.name, required: true }, { key: 'unit', label: 'Satuan', value: i.unit, required: true }], 'Simpan').then(function (r) {
            if (!r) return;
            API.call('item.save', { id: i.id, name: r.name, unit: r.unit }).then(function () { PageInv.reload(PageInv._root || v); }).catch(function (e) { toast(e.message, 'err'); });
          });
        } })));
    });
    if (d.items.length) card.append(ul);
    v.append(card);
    var TY = { in: 'Masuk', out: 'Keluar', opname: 'Stok opname' };
    var names = {}; d.items.forEach(function (i) { names[i.id] = i; });
    var hist = el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 8px' }, 'Riwayat terbaru'));
    var moves = d.moves.slice().sort(function (a, b) { return b.at - a.at; }).slice(0, 40);
    if (!moves.length) hist.append(el('p', { class: 'muted', style: 'margin:0' }, 'Belum ada mutasi stok.'));
    var hl = el('div', { class: 'list' });
    moves.forEach(function (m) {
      var it = names[m.itemId] || { name: '(dihapus)', unit: '' };
      hl.append(el('div', { class: 'li', style: 'cursor:default' },
        el('div', { class: 'ic', html: ic(m.type === 'in' ? 'plus' : m.type === 'out' ? 'minus' : 'list') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, it.name + ' · ' + TY[m.type] + ' ' + (m.type === 'opname' ? (m.qty > 0 ? '+' : '') + m.qty : m.qty) + ' ' + it.unit),
          el('div', { class: 's' }, LV.label(m.day) + ' · ' + m.before + ' → ' + m.after + ' · ' + m.byName))));
    });
    if (moves.length) hist.append(hl);
    v.append(hist);
  },

  /* ---------- Rekap ---------- */
  rekap: function (v, d) {
    var st = v._st, today = d.today || invToday();
    // aset per kategori & kondisi
    var byCat = {};
    d.assets.forEach(function (a) { var k = a.category || 'Tanpa kategori'; byCat[k] = byCat[k] || { total: 0 }; byCat[k].total++; byCat[k][a.condition] = (byCat[k][a.condition] || 0) + 1; });
    var t1 = '<div class="scroll-x"><table class="tbl"><thead><tr><th>Kategori</th><th>Jumlah</th>' + INV_COND.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      (Object.keys(byCat).sort().map(function (k) { return '<tr><td class="b">' + esc(k) + '</td><td>' + byCat[k].total + '</td>' + INV_COND.map(function (c) { return '<td>' + (byCat[k][c] || 0) + '</td>'; }).join('') + '</tr>'; }).join('') ||
        '<tr><td colspan="6" class="muted" style="text-align:center">Belum ada aset</td></tr>') + '</tbody></table></div>';
    var an = {}; d.assets.forEach(function (a) { an[a.id] = a; });
    var plans = (d.maint || []).filter(function (m) { return m.status === 'plan' && an[m.assetId]; }).sort(function (a, b) { return a.planDay - b.planDay; });
    var t2 = plans.length ? '<div class="list">' + plans.map(function (m) {
      var a = an[m.assetId];
      return '<a class="li" href="#/asset/' + a.id + '"><div class="ic">' + ic('wrench') + '</div><div class="grow"><div class="t">' + esc(a.name) + ' · ' + esc(m.kind) + '</div><div class="s ' + (m.planDay <= today ? 'inv-due' : '') + '">' + LV.label(m.planDay) + ' · ' + esc(a.code) + '</div></div></a>';
    }).join('') + '</div>' : '<p class="muted" style="margin:0">Tidak ada jadwal perawatan.</p>';
    v.append(el('div', { class: 'card', html: '<h3 style="margin:0 0 8px">Aset per kategori & kondisi</h3>' + t1 }));
    v.append(el('div', { class: 'card mt', html: '<h3 style="margin:0 0 8px">Jadwal perawatan</h3>' + t2 }));
    // habis pakai per bulan
    var ym = st.ym, y = Math.floor(ym / 100), m = ym % 100;
    var go = function (k) { var mm = m + k, yy = y; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } st.ym = yy * 100 + mm; PageInv.paint(PageInv._root || v, d); };
    var rows = d.items.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; }).map(function (i) {
      var mv = d.moves.filter(function (x) { return x.itemId === i.id; }).sort(function (a, b) { return a.at - b.at; });
      var inM = mv.filter(function (x) { return Math.floor(x.day / 100) === ym; });
      var before = mv.filter(function (x) { return Math.floor(x.day / 100) < ym; });
      var start = before.length ? before[before.length - 1].after : (inM.length ? inM[0].before : (Math.floor(today / 100) >= ym ? i.stock : 0));
      var masuk = inM.filter(function (x) { return x.type === 'in'; }).reduce(function (s, x) { return s + x.qty; }, 0);
      var pakai = inM.filter(function (x) { return x.type === 'out'; }).reduce(function (s, x) { return s + x.qty; }, 0);
      var sisa = inM.length ? inM[inM.length - 1].after : start;
      if (ym === Math.floor(today / 100)) sisa = i.stock;
      return '<tr><td class="b">' + esc(i.name) + '</td><td>' + (start + masuk) + ' ' + esc(i.unit) + '</td><td>' + pakai + '</td><td>' + sisa + '</td></tr>';
    }).join('');
    var c3 = el('div', { class: 'card mt' },
      el('div', { class: 'between mb' }, el('h3', { style: 'margin:0' }, 'Barang habis pakai'),
        el('div', { class: 'row', style: 'gap:6px' }, el('button', { class: 'iconbtn', type: 'button', html: ic('left', 'sm'), onclick: function () { go(-1); } }),
          el('span', { class: 'b', style: 'min-width:92px;text-align:center' }, LV_BULAN[m - 1].slice(0, 3) + ' ' + y),
          el('button', { class: 'iconbtn', type: 'button', html: ic('right', 'sm'), onclick: function () { go(1); } }))),
      el('div', { class: 'scroll-x', html: '<table class="tbl"><thead><tr><th>Barang</th><th>Stok + masuk</th><th>Pemakaian</th><th>Sisa aktual</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4" class="muted" style="text-align:center">Belum ada barang</td></tr>') + '</tbody></table>' }));
    v.append(c3);
  }
};

/* ---------- form aset ---------- */
function assetForm(a, d, done) {
  var f = Object.assign({ name: '', category: '', brand: '', serial: '', condition: 'Baik', note: '' }, a || {});
  var photo; // undefined = tidak berubah
  var cats = []; ((d && d.assets) || []).forEach(function (x) { if (x.category && cats.indexOf(x.category) < 0) cats.push(x.category); });
  var dl = el('datalist', { id: 'invcats' }, cats.map(function (c) { return el('option', { value: c }); }));
  var inp = function (k, label, attrs) { return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), el('input', Object.assign({ value: f[k] || '', oninput: function (e) { f[k] = e.target.value; } }, attrs || {}))); };
  var prev = el('div', { class: 'inv-ph' }, a && a.photo ? el('img', { src: a.photo, alt: '' }) : el('span', { html: ic('camera') }));
  var body = el('div', null,
    el('div', { class: 'row', style: 'gap:12px;align-items:center;margin-bottom:10px' }, prev,
      el('div', null, el('button', { class: 'btn soft sm', type: 'button', onclick: function () {
        var fi = el('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: function () {
          var file = fi.files[0]; fi.remove(); if (!file) return;
          var tryAt = function (sz) { return compressImage(file, sz, 0.72, 'image/jpeg', '#fff').then(function (u) { return u.length > 46000 && sz > 160 ? tryAt(sz - 80) : u; }); };
          tryAt(480).then(function (u) { photo = u; prev.innerHTML = ''; prev.append(el('img', { src: u, alt: '' })); }).catch(function (e) { toast(e.message, 'err'); });
        } });
        document.body.append(fi); fi.click();
      } }, icEl('camera', 'sm'), ' Foto'), a && a.hasPhoto ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { photo = ''; prev.innerHTML = ic('camera'); } }, 'Hapus foto') : null)),
    inp('name', 'Nama aset *', { maxlength: 120, placeholder: 'mis. Laptop Lenovo Admin' }),
    inp('category', 'Kategori', { maxlength: 60, list: 'invcats', placeholder: 'mis. Elektronik, Furnitur, Kendaraan' }), dl,
    inp('brand', 'Merek / tipe', { maxlength: 80 }),
    inp('serial', 'Nomor seri', { maxlength: 80 }),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kondisi'), el('select', { onchange: function (e) { f.condition = e.target.value; } }, INV_COND.map(function (c) { return el('option', { value: c, selected: c === f.condition }, c); }))),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan'), el('textarea', { rows: 2, maxlength: 500, oninput: function (e) { f.note = e.target.value; } }, f.note || '')));
  modal({ title: a ? 'Ubah aset' : 'Aset baru', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c, ev) {
    if (!f.name.trim()) return toast('Nama aset wajib diisi', 'err');
    var b = ev.currentTarget; busy(b, true);
    var p = { opId: invOp(), companyId: d ? d.companyId : a.companyId, name: f.name, category: f.category, brand: f.brand, serial: f.serial, condition: f.condition, note: f.note };
    if (a) p.id = a.id;
    if (photo !== undefined) p.photo = photo;
    API.call('asset.save', p).then(function (r) { c(); toast(a ? 'Aset diperbarui' : 'Aset ' + r.code + ' tersimpan', 'ok'); if (done) done(r); })
      .catch(function (e) { busy(b, false); toast(e.network ? 'Butuh sinyal untuk menyimpan' : e.message, 'err'); });
  } }] });
}

/* ---------- stok opname ---------- */
function assetOpname(d, done) {
  var checks = {};
  var body = el('div', null, el('p', { class: 'sm muted', style: 'margin-top:0' }, 'Centang aset yang ditemukan dan perbarui kondisinya bila berubah.'));
  var ul = el('div', { class: 'list inv-op' });
  d.assets.slice().sort(function (a, b) { return a.code < b.code ? -1 : 1; }).forEach(function (a) {
    checks[a.id] = { assetId: a.id, found: false, condition: a.condition };
    ul.append(el('label', { class: 'li', style: 'cursor:pointer' },
      el('input', { type: 'checkbox', style: 'width:20px;height:20px;flex:none', onchange: function (e) { checks[a.id].found = e.target.checked; } }),
      el('div', { class: 'grow', style: 'min-width:0' }, el('div', { class: 't' }, a.name), el('div', { class: 's' }, a.code),
        // pilihan kondisi di bawah nama aset (tidak menutupi teks)
        el('div', { class: 'inv-op-cond', onclick: function (e) { e.preventDefault(); } },
          el('select', { onchange: function (e) { checks[a.id].condition = e.target.value; } }, INV_COND.map(function (c) { return el('option', { value: c, selected: c === a.condition }, c); }))))));
  });
  body.append(ul);
  modal({ title: 'Stok opname aset', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan hasil', cls: 'primary', onClick: function (c, ev) {
    var b = ev.currentTarget; busy(b, true);
    API.call('asset.opname', { opId: invOp(), companyId: d.companyId, checks: Object.keys(checks).map(function (k) { return checks[k]; }) }).then(function (r) {
      c(); toast('Stok opname tersimpan: ' + r.found + ' dari ' + r.total + ' aset ditemukan', 'ok'); if (done) done();
    }).catch(function (e) { busy(b, false); toast(e.network ? 'Butuh sinyal' : e.message, 'err'); });
  } }] });
}

function itemOpname(d, done) {
  var counts = {};
  var body = el('div', null, el('p', { class: 'sm muted', style: 'margin-top:0' }, 'Isi jumlah fisik hasil hitung. Selisih akan disesuaikan dan tercatat di riwayat.'));
  var ul = el('div', { class: 'list' });
  d.items.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; }).forEach(function (i) {
    var diff = el('span', { class: 'xs muted', style: 'min-width:40px;text-align:right;flex:none' }, '');
    ul.append(el('div', { class: 'li', style: 'cursor:default' },
      el('div', { class: 'grow' }, el('div', { class: 't' }, i.name), el('div', { class: 's' }, 'Sistem: ' + i.stock + ' ' + i.unit)),
      diff,
      el('input', { type: 'number', min: 0, inputmode: 'decimal', placeholder: String(i.stock), style: 'width:84px;padding:8px', oninput: function (e) {
        var val = e.target.value;
        if (val === '') { delete counts[i.id]; diff.textContent = ''; return; }
        counts[i.id] = Number(val); var df = Number(val) - i.stock;
        diff.textContent = df === 0 ? 'sesuai' : (df > 0 ? '+' : '') + df; diff.className = 'xs ' + (df === 0 ? 'muted' : df > 0 ? 'inv-plus' : 'inv-due');
      } })));
  });
  body.append(ul);
  modal({ title: 'Stok opname barang', body: body, actions: [{ label: 'Batal' }, { label: 'Sesuaikan stok', cls: 'primary', onClick: function (c, ev) {
    var list = Object.keys(counts).map(function (k) { return { itemId: k, qty: counts[k] }; });
    if (!list.length) return toast('Isi minimal satu jumlah', 'err');
    var b = ev.currentTarget; busy(b, true);
    API.call('stock.move', { type: 'opname', counts: list, opId: invOp() }).then(function (r) {
      c(); var ch = r.filter(function (x) { return x.diff; }).length;
      toast(ch ? ch + ' barang disesuaikan' : 'Semua stok sesuai', 'ok'); if (done) done();
    }).catch(function (e) { busy(b, false); toast(e.network ? 'Butuh sinyal' : e.message, 'err'); });
  } }] });
}

/* ---------- halaman aset (dibuka dari daftar / QR) ---------- */
var PageAsset = {
  render: function (v, params) {
    var id = params[0];
    v.innerHTML = loadingHtml();
    API.call('asset.get', { id: id }).then(function (a) { PageAsset.paint(v, a); })
      .catch(function (e) { v.innerHTML = emptyHtml('box', e.network ? 'Butuh sinyal untuk membuka data aset.' : e.message); });
  },
  paint: function (v, a) {
    var reload = function () { PageAsset.render(v, [a.id]); };
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', title: 'Kembali', html: ic('left', 'sm'), onclick: function () {
      // mundur (bukan menambah riwayat baru), agar tombol kembali HP tidak berputar ke Pindai QR
      var before = location.hash; history.back();
      setTimeout(function () { if (location.hash === before) Router.go(a.canEdit || isPst() ? 'inv' : App.home()); }, 300);
    } }), el('h2', null, a.name), el('div', { class: 'grow' }),
      a.canEdit ? el('button', { class: 'iconbtn', type: 'button', title: 'Cetak label QR', html: ic('printer', 'sm'), onclick: function () { printLabels([a], { companyId: a.companyId, unitName: a.unitName }); } }) : null,
      a.canEdit ? el('button', { class: 'iconbtn', type: 'button', title: 'Ubah', html: ic('edit', 'sm'), onclick: function () { assetForm(a, null, reload); } }) : null));
    var info = el('div', { class: 'card inv-asset' },
      el('div', { class: 'inv-ph lg' }, a.photo ? el('img', { src: a.photo, alt: '' }) : el('span', { html: ic('box') })),
      el('div', { class: 'grow' },
        el('div', { class: 'sm muted' }, a.unitName),
        el('div', { class: 'b', style: 'font-size:calc(16px*var(--fs))' }, a.name),
        el('div', { class: 'sm' }, a.code),
        el('div', { class: 'row mt', style: 'gap:6px;flex-wrap:wrap' }, el('span', { class: 'st ' + (INV_COND_CLS[a.condition] || '') }, a.condition), a.category ? el('span', { class: 'st st-Proses' }, a.category) : null),
        a.brand ? el('div', { class: 'sm mt' }, 'Merek/tipe: ' + a.brand) : null,
        a.serial ? el('div', { class: 'sm' }, 'No. seri: ' + a.serial) : null,
        a.note ? el('div', { class: 'sm' }, 'Catatan: ' + a.note) : null));
    v.append(info);
    if (!a.canEdit) v.append(el('div', { class: 'note mt' }, icEl('eye', 'sm'), ' Informasi baca-saja. Pengelolaan aset ada di admin ' + a.unitName + '.'));
    var plans = a.maint.filter(function (m) { return m.status === 'plan'; }).sort(function (x, y) { return x.planDay - y.planDay; });
    var done = a.maint.filter(function (m) { return m.status === 'done'; });
    var today = invToday();
    var mc = el('div', { class: 'card mt' }, el('div', { class: 'between mb' }, el('h3', { style: 'margin:0' }, 'Perawatan'),
      a.canEdit ? el('button', { class: 'btn soft sm', type: 'button', onclick: function () {
        formDlg('Jadwalkan perawatan', [{ key: 'kind', label: 'Jenis (mis. Service berkala)', required: true }, { key: 'day', label: 'Tanggal rencana', type: 'date', required: true, value: invDayInput(LV.add(today, 7)) }], 'Jadwalkan').then(function (r) {
          if (!r) return;
          API.call('maint.save', { assetId: a.id, kind: r.kind, planDay: invDayFrom(r.day) }).then(function () { toast('Perawatan dijadwalkan', 'ok'); reload(); }).catch(function (e) { toast(e.message, 'err'); });
        });
      } }, icEl('plus', 'sm'), ' Jadwal') : null));
    var ul = el('div', { class: 'list' });
    plans.forEach(function (m) {
      ul.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('clock') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, m.kind), el('div', { class: 's ' + (m.planDay <= today ? 'inv-due' : '') }, 'Rencana ' + LV.label(m.planDay))),
        a.canEdit ? el('button', { class: 'btn primary sm', type: 'button', onclick: function () {
          formDlg('Perawatan selesai: ' + m.kind, [{ key: 'day', label: 'Tanggal selesai', type: 'date', value: invDayInput(today) }, { key: 'note', label: 'Catatan (mis. ganti oli, bersih kipas)', type: 'textarea' }], 'Simpan').then(function (r) {
            if (!r) return;
            API.call('maint.save', { id: m.id, done: true, doneDay: invDayFrom(r.day), note: r.note }).then(function () { toast('Tercatat di riwayat perawatan', 'ok'); reload(); }).catch(function (e) { toast(e.message, 'err'); });
          });
        } }, icEl('check', 'sm'), ' Selesai') : null,
        a.canEdit ? el('button', { class: 'iconbtn danger', type: 'button', title: 'Hapus jadwal', html: ic('trash', 'sm'), onclick: function () {
          confirmDlg('Hapus jadwal "' + m.kind + '"?', 'Hapus').then(function (ok) { if (ok) API.call('maint.save', { id: m.id, remove: true }).then(reload).catch(function (e) { toast(e.message, 'err'); }); });
        } }) : null));
    });
    done.forEach(function (m) {
      ul.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('check') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, m.kind), el('div', { class: 's' }, 'Selesai ' + LV.label(m.doneDay) + (m.doneByName ? ' · ' + m.doneByName : '')), m.note ? el('div', { class: 'sm' }, m.note) : null)));
    });
    if (!plans.length && !done.length) ul.append(el('p', { class: 'muted', style: 'margin:0' }, 'Belum ada riwayat perawatan.'));
    mc.append(ul);
    v.append(mc);
    if (a.canEdit) v.append(el('p', { class: 'mt' }, el('button', { class: 'btn ghost danger sm', type: 'button', onclick: function () {
      confirmDlg('Hapus aset ' + a.code + ' · ' + a.name + '? Label QR-nya tidak bisa dibuka lagi.', 'Hapus').then(function (ok) {
        if (ok) API.call('asset.delete', { id: a.id }).then(function () { toast('Aset dihapus', 'ok'); Router.go('inv'); }).catch(function (e) { toast(e.message, 'err'); });
      });
    } }, icEl('trash', 'sm'), ' Hapus aset')));
  }
};

/* ---------- pemindai QR ---------- */
var PageScan = {
  render: function (v) {
    v.innerHTML = '';
    var go = function (txt) {
      var ev = typeof EV !== 'undefined' ? EV.fromScan(txt) : '';
      // Halaman Pindai QR diganti (bukan ditumpuk) oleh hasilnya, jadi tidak muncul lagi saat menekan kembali
      var swap = function (p) { location.replace(location.href.split('#')[0] + '#/' + p); };
      if (ev) return swap('hadir/' + ev);
      var id = assetIdFromScan(txt); if (!id) return toast('QR bukan label aset atau kegiatan PSCorp', 'err'); swap('asset/' + id);
    };
    var box = el('div', { class: 'card inv-scan' },
      el('div', { class: 'inv-scan-ic', html: ic('qr') }),
      el('h3', { style: 'margin:10px 0 4px' }, 'Pindai QR'),
      el('p', { class: 'sm muted', style: 'margin:0 0 14px' }, 'Arahkan kamera ke QR kegiatan untuk mencatat kehadiran, atau ke label aset untuk melihat datanya.'));
    var cam = el('div', { class: 'inv-cam', hidden: true });
    var start = el('button', { class: 'btn primary block', type: 'button', onclick: scan }, icEl('camera', 'sm'), ' Buka kamera');
    var code = el('input', { placeholder: 'atau ketik kode kegiatan / kode aset unit Anda' });
    box.append(start, cam, el('div', { class: 'row mt', style: 'gap:8px;flex-wrap:nowrap' }, code, el('button', { class: 'btn soft', type: 'button', onclick: function () { if (code.value.trim()) go(code.value.trim()); } }, 'Buka')));
    v.append(el('div', { class: 'head' }, el('h2', null, 'Pindai QR')), box);
    var stream = null;
    function stop() { if (stream) { stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; } cam.hidden = true; cam.innerHTML = ''; }
    function scan() {
      if (Native.kind === 'android') {
        Native.call('scan').then(function (txt) { if (txt) go(txt); }).catch(function (e) { toast(e.message || 'Pemindai tidak tersedia', 'err'); });
        return;
      }
      if (!('BarcodeDetector' in window) || !navigator.mediaDevices) { toast('Pemindai kamera belum didukung di perangkat ini. Ketik kode aset di bawah.', 'err'); return; }
      var det = new window.BarcodeDetector({ formats: ['qr_code'] });
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (s) {
        stream = s; cam.hidden = false;
        var vid = el('video', { autoplay: true, playsinline: true, muted: true }); vid.srcObject = s; cam.append(vid, el('div', { class: 'inv-cam-frame' }));
        var tick = function () {
          if (!stream || !v.isConnected) return stop();
          det.detect(vid).then(function (r) { if (r && r[0]) { stop(); go(r[0].rawValue); } else setTimeout(tick, 250); }).catch(function () { setTimeout(tick, 400); });
        };
        tick();
      }).catch(function () { toast('Izin kamera ditolak', 'err'); });
    }
    if (Native.kind === 'android') setTimeout(scan, 250);
  }
};

/* ---------- cetak label QR → PDF A4 (24 label, 3 × 8) ---------- */
function printLabels(list, d) {
  if (!list.length) return;
  toast('Menyiapkan label…');
  var unitName = (d && d.unitName) || ((d && d.units) ? (d.units.find(function (u) { return u.id === d.companyId; }) || {}).name : '') || '';
  var W = 1240, H = 1754, cols = 3, rows = 8, mx = 40, my = 60;
  var cw = (W - mx * 2) / cols, ch = (H - my * 2) / rows;
  var pages = [];
  for (var p = 0; p < list.length; p += cols * rows) {
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    list.slice(p, p + cols * rows).forEach(function (a, k) {
      var x = mx + (k % cols) * cw, y = my + Math.floor(k / cols) * ch;
      g.strokeStyle = '#d6dbe3'; g.lineWidth = 1; g.setLineDash([6, 6]); g.strokeRect(x + 4, y + 4, cw - 8, ch - 8); g.setLineDash([]);
      var m = PSQR.matrix(assetUrl(a.id), 'M'), n = m.length, qs = ch - 36, mod = qs / (n + 2), qx = x + 16, qy = y + 18;
      g.fillStyle = '#000';
      for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (m[r][c]) g.fillRect(qx + (c + 1) * mod, qy + (r + 1) * mod, Math.ceil(mod), Math.ceil(mod));
      var tx = qx + qs + 12, tw = x + cw - tx - 14;
      g.fillStyle = '#6b7280'; g.font = '600 15px sans-serif'; g.fillText(fit(g, unitName || 'PSCorp', tw), tx, y + 46);
      g.fillStyle = '#111827'; g.font = '700 20px sans-serif';
      var words = String(a.name).split(' '), line = '', ly = y + 80, lines = 0;
      words.forEach(function (w) { var t = line ? line + ' ' + w : w; if (g.measureText(t).width > tw && line && lines < 1) { g.fillText(line, tx, ly); ly += 24; lines++; line = w; } else line = t; });
      g.fillText(fit(g, line, tw), tx, ly);
      g.fillStyle = '#8b2e2e'; g.font = '800 18px sans-serif'; g.fillText(fit(g, a.code, tw), tx, y + ch - 34);
    });
    pages.push(cv.toDataURL('image/jpeg', 0.92));
  }
  function fit(g, t, w) { t = String(t || ''); while (t && g.measureText(t).width > w) t = t.slice(0, -2) + '…'; return t; }
  var pdf = jpegPdf(pages, W, H);
  saveB64Parts([pdf], 'Label-QR-' + (unitName || 'aset').replace(/[^A-Za-z0-9]+/g, '-') + '.pdf', 'application/pdf');
}
/** PDF minimal berisi gambar JPEG per halaman A4. Mengembalikan base64. */
function jpegPdf(jpegs, W, H) {
  var PW = 595.28, PH = 841.89, objs = [], n = jpegs.length;
  var kids = []; for (var i = 0; i < n; i++) kids.push((3 + i * 3) + ' 0 R');
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>');
  var bin = [];
  jpegs.forEach(function (u, i) {
    var img = atob(u.split(',')[1]), cs = 'q ' + PW + ' 0 0 ' + PH + ' 0 0 cm /Im' + i + ' Do Q';
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /XObject << /Im' + i + ' ' + (5 + i * 3) + ' 0 R >> >> /Contents ' + (4 + i * 3) + ' 0 R >>');
    objs.push('<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream');
    objs.push({ head: '<< /Type /XObject /Subtype /Image /Width ' + W + ' /Height ' + H + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + img.length + ' >>\nstream\n', data: img });
  });
  var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offs = [];
  objs.forEach(function (o, i) {
    offs.push(out.length);
    out += (i + 1) + ' 0 obj\n' + (typeof o === 'string' ? o : o.head + o.data + '\nendstream') + '\nendobj\n';
  });
  var xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(function (o) { return ('0000000000' + o).slice(-10) + ' 00000 n \n'; }).join('') +
    'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return btoa(out);
}
