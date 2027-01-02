/* PSCorp — Service Builder, Organisasi (akun & perusahaan), Pengaturan. */
'use strict';
var ROLES = [['superadmin', 'Superadmin', ''], ['dir_uu', 'Direktur Unit Usaha', 'usaha'], ['marketing', 'Marketing', 'usaha'], ['marketing_uk', 'Marketing Unit Kerja', 'kerja'], ['admin_uu', 'Admin Finance Unit Usaha', 'usaha'],
  ['dir_uk', 'Direktur Unit Kerja', 'kerja'], ['admin_uk', 'Admin Unit Kerja', 'kerja'], ['fin_uk', 'Admin Finance Unit Kerja', 'kerja'], ['admin_us', 'Admin Unit Support', 'support'], ['team_us', 'Tim Support', 'support'], ['kreatif_us', 'Tim Kreatif', 'support'],
  ['ga_uk', 'GA Unit Kerja', 'kerja'], ['ga_uu', 'GA Unit Usaha', 'usaha'],
  ['dir_pst', 'Direktur Unit Pusat', 'pusat'], ['fin_pst', 'Admin Finance Unit Pusat', 'pusat']];
var SIGN_ROLES = ['fin_uk', 'admin_uk', 'dir_uk', 'dir_uu', 'dir_pst', 'fin_pst'];   // penanda tangan invoice (update-82)
var CTYPES = [['pusat', 'Unit Pusat'], ['usaha', 'Unit Usaha (pengaju)'], ['kerja', 'Unit Kerja (pemilik layanan)'], ['support', 'Unit Support (antar dokumen, driver)']];
var COMPANY_LABEL = { usaha: 'Unit Usaha', kerja: 'Unit Kerja', support: 'Unit Support', pusat: 'Unit Pusat' };
var COLORS = ['blue', 'purple', 'green', 'orange', 'red', 'teal', 'slate', 'maroon', 'indigo', 'gold'];

/* ================= Daftar layanan (builder) ================= */
var PageBuilderList = {
  keep: true,
  render: function (v) {
    var mine = DB.services.filter(function (s) { return role() === 'superadmin' || s.ownerId === DB.me.companyId; });
    var owners = DB.companies.filter(function (c) { return (c.type === 'kerja' || c.type === 'support') && (role() === 'superadmin' || c.id === DB.me.companyId); });
    v.innerHTML = '<div class="head"><h2>Layanan & Builder</h2><div class="grow"></div>' + (owners.length ? '<a class="btn primary" href="#/builder/new">' + ic('plus', 'sm') + ' Layanan baru</a>' : '') + '</div>' +
      (!owners.length ? '<div class="note warn">Belum ada Unit Kerja/Unit Support. Tambahkan dulu di menu Organisasi → Perusahaan.</div>' : '') +
      owners.map(function (c) {
        var list = mine.filter(function (s) { return s.ownerId === c.id; });
        return '<div class="card"><div class="between"><h3 style="margin:0">' + esc(c.name) + ' <span class="muted sm">' + (c.type === 'support' ? 'Unit Support' : 'Unit Kerja') + '</span></h3><span class="muted">' + list.length + ' layanan</span></div><div class="list">' +
          (list.length ? list.map(function (s) {
            return '<div class="li" data-id="' + esc(s.id) + '"><div class="ic">' + ic(s.kind === 'support' ? 'truck' : 'layers') + '</div><div class="grow"><div class="t">' + esc(s.name) + '</div>' +
              '<div class="s">' + esc(catName(s.categoryId) || 'Tanpa kategori') + ' · ' + s.fields.filter(function (f) { return NONINPUT.indexOf(f.type) < 0; }).length + ' isian · ' + (s.requirements || []).length + ' persyaratan</div></div>' +
              (s.active ? stChip('Selesai', 'Aktif') : stChip('Dibatalkan', 'Nonaktif')) + '</div>';
          }).join('') : '<p class="muted">Belum ada layanan.</p>') + '</div></div>';
      }).join('');
    v.onclick = function (e) { var t = e.target.closest('[data-id]'); if (t) Router.go('builder/' + t.dataset.id); };
  }
};

/* ================= Editor layanan ================= */
var PageBuilder = {
  keep: true, live: false,
  render: function (v, params) {
    var id = params[0];
    var owners = DB.companies.filter(function (c) { return (c.type === 'kerja' || c.type === 'support') && (role() === 'superadmin' || c.id === DB.me.companyId); });
    var svc = id === 'new' ? { id: '', ownerId: owners[0] ? owners[0].id : '', categoryId: '', name: '', subtitle: '', description: '', icon: 'certificate', color: 'blue', jenisDefault: 'Pengajuan baru', active: true, sort: 0, fields: [], requirements: [] }
      : clone(svcById(id) || {});
    if (id !== 'new' && !svc.id) { v.innerHTML = emptyHtml('alert', 'Layanan tidak ditemukan'); return; }
    svc.requirements = svc.requirements || [];
    var tab = 'info', sel = svc.fields[0] ? svc.fields[0].id : null, dirty = false, scrollEd = false;
    Router.guard = function () { return dirty && Router.cur && Router.cur.el === v; };
    var saveBtn = el('button', { class: 'btn primary', type: 'button', html: ic('check', 'sm') + ' Simpan', onclick: save });
    var tabs = el('div', { class: 'tabwrap' }), body = el('div');
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: '#/builder', html: ic('left') }), el('h2', null, id === 'new' ? 'Layanan baru' : svc.name), el('div', { class: 'grow' }),
      id !== 'new' ? el('button', { class: 'iconbtn', type: 'button', html: ic('copy', 'sm'), title: 'Duplikat layanan', onclick: duplicate }) : null,
      id !== 'new' ? el('button', { class: 'btn danger', type: 'button', html: ic('trash', 'sm'), title: 'Hapus layanan', onclick: del }) : null, saveBtn), tabs, body);
    v.addEventListener('input', function () { dirty = true; });
    v.addEventListener('click', function (e) { if (e.target.closest('.bld,.cond-box,.reqs')) dirty = true; });
    function draw() {
      tabs.innerHTML = '';
      tabs.innerHTML = tabBarHtml([['info', 'Info layanan'], ['form', 'Formulir & Logika'], ['req', 'Data Persyaratan'], ['preview', 'Pratinjau']], tab);
      tabs.firstChild.onclick = function (e) { var b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; draw(); } };
      tabSwipe(v, ['info', 'form', 'req', 'preview'], tab, function (k) { tab = k; draw(); });
      body.innerHTML = '';
      if (tab === 'form' || tab === 'req') body.append(el('div', { class: 'row', style: 'justify-content:flex-end;margin:-4px 0 10px' },
        el('button', { class: 'btn sm soft', type: 'button', html: ic('copy', 'sm') + ' Ambil dari layanan lain', onclick: importFrom })));
      ({ info: drawInfo, form: drawForm, req: drawReq, preview: drawPreview })[tab]();
    }
    function inp(label, key, attrs) {
      attrs = attrs || {};
      var tag = attrs.tag || 'input'; delete attrs.tag;
      return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), el(tag, Object.assign({ value: svc[key] == null ? '' : svc[key], oninput: function (e) { svc[key] = e.target.value; prev(); } }, attrs)));
    }
    var prevBox = el('div');
    function prev() { var c = clone(svc); c.kind = (comp(c.ownerId) || {}).type; prevBox.innerHTML = serviceCard(c, { noFav: true, media: true }); SvcMedia.mount(prevBox); }
    function mediaBox() {
      var st = el('div', { class: 'help' });
      var showSt = function () {
        st.textContent = svc.video ? 'Video terpasang (' + fmtSize(svc.video.size) + '). Diputar berulang tanpa suara di kartu Beranda.' :
          (svc.id ? 'Belum ada video. MP4, maksimal 2 MB, sekitar 6 detik.' : 'Simpan layanan dulu, lalu unggah video.');
      };
      var send = function (payload, btn) {
        busy(btn, true);
        return API.call('service.video', payload).then(function (r) {
          svc.video = r.video; var i = DB.services.findIndex(function (x) { return x.id === r.id; });
          if (i >= 0) { DB.services[i].video = r.video; changed('services'); }
          toast(r.video ? 'Video kartu terpasang' : 'Video kartu dihapus', 'ok'); draw();
        }).catch(function (e) { busy(btn, false); toast(e.network ? 'Butuh sinyal untuk mengunggah video' : e.message, 'err'); });
      };
      var up = el('button', { class: 'btn soft sm', type: 'button', disabled: !svc.id, onclick: function (ev) {
        var btn = ev.currentTarget;
        var fi = el('input', { type: 'file', accept: 'video/mp4,video/webm', style: 'display:none', onchange: function () {
          var f = fi.files[0]; fi.remove(); if (!f) return;
          if (['video/mp4', 'video/webm'].indexOf(f.type) < 0) return toast('Format video harus MP4 atau WebM', 'err');
          if (f.size > 2 * 1048576) return toast('Video maksimal 2 MB (file ini ' + fmtSize(f.size) + ')', 'err');
          var probe = document.createElement('video'); probe.preload = 'metadata';
          var url = URL.createObjectURL(f);
          probe.onloadedmetadata = function () {
            URL.revokeObjectURL(url);
            if (probe.duration > 10.5) return toast('Video terlalu panjang (' + Math.round(probe.duration) + ' detik). Maksimal sekitar 6–10 detik.', 'err');
            var rd = new FileReader();
            rd.onload = function () { send({ serviceId: svc.id, mime: f.type, data: String(rd.result).split(',')[1] }, btn); };
            rd.readAsDataURL(f);
          };
          probe.onerror = function () { URL.revokeObjectURL(url); toast('Video tidak bisa dibaca', 'err'); };
          probe.src = url;
        } });
        document.body.append(fi); fi.click();
      } }, icEl('upload', 'sm'), svc.video ? ' Ganti video' : ' Unggah video');
      var del = svc.video ? el('button', { class: 'btn ghost danger sm', type: 'button', onclick: function (ev) {
        var btn = ev.currentTarget;
        confirmDlg('Hapus video kartu layanan ini?', 'Hapus').then(function (ok) { if (ok) send({ serviceId: svc.id, remove: true }, btn); });
      } }, 'Hapus video') : null;
      showSt();
      return el('div', null,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Foto kartu (link)'),
          el('input', { value: svc.photoUrl || '', placeholder: 'Tempel link Google Drive atau link gambar (https://…)', oninput: function (e) { svc.photoUrl = e.target.value.trim(); dirty = true; prev(); } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Video pendek kartu'), el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, up, del), st));
    }
    function drawInfo() {
      var icons = el('div', { class: 'icons' }, Object.keys(BIG).map(function (k) {
        return el('button', { type: 'button', class: svc.icon === k ? 'on' : '', title: k, html: '<svg class="i" viewBox="0 0 256 256"><path d="' + BIG[k] + '"/></svg>', onclick: function () { svc.icon = k; dirty = true; draw(); } });
      }));
      var sw = el('div', { class: 'swatches' }, COLORS.map(function (k) { return el('button', { type: 'button', class: 'g-' + k + (svc.color === k ? ' on' : ''), title: k, onclick: function () { svc.color = k; dirty = true; draw(); } }); }));
      if ((comp(svc.ownerId) || {}).type === 'support' && ['messenger', 'driver', 'kreatif'].indexOf(svc.jenisDefault) < 0) svc.jenisDefault = soType(svc);
      prev();
      body.append(el('div', { class: 'svc-layout bld-info' }, el('div', null, prevBox),
        el('div', { class: 'card' }, el('div', { class: 'grid2' },
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Unit pemilik layanan'), el('select', { disabled: role() !== 'superadmin' || !!svc.id, onchange: function (e) { svc.ownerId = e.target.value; if ((comp(svc.ownerId) || {}).type === 'support') svc.jenisDefault = soType(svc); prev(); draw(); } },
            owners.map(function (c) { return el('option', { value: c.id, selected: c.id === svc.ownerId }, c.name + (c.type === 'support' ? ' (Support)' : '')); }))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kategori'), el('select', { onchange: function (e) { svc.categoryId = e.target.value; prev(); } }, el('option', { value: '' }, '— Tanpa kategori —'),
            DB.categories.map(function (c) { return el('option', { value: c.id, selected: c.id === svc.categoryId }, c.name); }))),
          inp('Nama layanan *', 'name', { placeholder: 'mis. ISO 9001:2015' }), inp('Keterangan singkat', 'subtitle', { placeholder: 'mis. Sistem Manajemen Mutu' }),
          (comp(svc.ownerId) || {}).type === 'support'
            ? el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tipe pesanan'), el('select', { onchange: function (e) { svc.jenisDefault = e.target.value; dirty = true; } },
                [['messenger', 'Messenger (antar dokumen / barang)'], ['driver', 'Driver (antar jemput orang)'], ['kreatif', 'Tim Kreatif (desain & promosi)']].map(function (o) { return el('option', { value: o[0], selected: soType(svc) === o[0] }, o[1]); })))
            : inp('Jenis pengajuan bawaan', 'jenisDefault', { placeholder: 'mis. Sertifikasi awal' }), inp('Urutan', 'sort', { type: 'number' })),
          inp('Deskripsi', 'description', { tag: 'textarea' }),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Ikon kartu'), icons),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Warna kartu'), sw),
          mediaBox(),
          el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: svc.active, onchange: function (e) { svc.active = e.target.checked; } }), 'Aktif & tampil di katalog'))));
    }
    function refsFor(idx) { return svc.fields.slice(0, idx).filter(function (x) { return NONINPUT.indexOf(x.type) < 0; }); }
    function hasRules(g) { return !!(g && g.rules && g.rules.length); }
    function usedBy(fid) {
      var hit = [];
      function scan(g) { return g && g.rules && g.rules.some(function (r) { return r.rules ? scan(r) : r.field === fid; }); }
      svc.fields.forEach(function (f) { if (scan(f.showIf) || (f.options || []).some(function (o) { return scan(o.showIf); })) hit.push(f.label || f.id); });
      svc.requirements.forEach(function (q) { if (scan(q.showIf)) hit.push('persyaratan "' + q.label + '"'); });
      return hit;
    }
    function addField(type) {
      var f = { id: rid(), type: type, label: type === 'section' ? 'Bagian baru' : (type === 'info' ? 'Informasi' : 'Pertanyaan baru') };
      if (OPT_TYPES.indexOf(type) >= 0) f.options = [{ value: 'opsi_1', label: 'Opsi 1', _auto: true }, { value: 'opsi_2', label: 'Opsi 2', _auto: true }];
      var idx = svc.fields.findIndex(function (x) { return x.id === sel; });
      svc.fields.splice(idx < 0 ? svc.fields.length : idx + 1, 0, f);
      sel = f.id; dirty = true; scrollEd = true; draw();
    }
    function pickType() {
      var c;
      c = modal({ title: 'Tambah isian', body: el('div', { class: 'typegrid' }, FIELD_TYPES.map(function (t) {
        return el('button', { type: 'button', html: ic(t[2], 'sm') + ' ' + t[1], onclick: function () { c(); addField(t[0]); } });
      })), actions: [{ label: 'Batal' }] });
    }
    function typeLabel(t) { var x = FIELD_TYPES.find(function (a) { return a[0] === t; }); return x ? x[1] : t; }
    function drawForm() {
      var list = el('div'), inSec = false;
      svc.fields.forEach(function (f) {
        if (f.type === 'section') inSec = true;
        var cond = hasRules(f.showIf) || (f.options || []).some(function (o) { return hasRules(o.showIf); });
        list.append(el('div', { class: 'bld-item' + (sel === f.id ? ' on' : '') + (f.type === 'section' ? ' sec' : (inSec ? ' child' : '')), onclick: function () { sel = f.id; scrollEd = true; draw(); } },
          el('span', { class: 'bi-type' }, typeLabel(f.type)), el('span', { class: 'bi-label' }, f.label || '(tanpa judul)', f.required ? el('b', { class: 'req' }, ' *') : null),
          cond ? el('span', { class: 'st st-Menunggu', title: 'Punya kondisi', html: ic('bolt', 'sm') }) : null));
      });
      if (!svc.fields.length) list.append(el('div', { class: 'card muted' }, 'Belum ada isian.'));
      var editor = el('div', { class: 'card' });
      var f = svc.fields.find(function (x) { return x.id === sel; });
      if (f) drawEditor(editor, f); 
      body.append(el('div', { class: 'bld' }, el('div', null, list, el('button', { class: 'btn soft block', type: 'button', html: ic('plus', 'sm') + ' Tambah isian', onclick: pickType })), editor));
      if (scrollEd && window.innerWidth < 1000) editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
      scrollEd = false;
    }
    function drawEditor(box, f) {
      var idx = svc.fields.indexOf(f), refs = refsFor(idx);
      function move(d) { var j = idx + d; if (j < 0 || j >= svc.fields.length) return; svc.fields.splice(idx, 1); svc.fields.splice(j, 0, f); dirty = true; draw(); }
      box.append(el('div', { class: 'row', style: 'justify-content:flex-end;margin-bottom:10px' },
        el('code', { class: 'k', style: 'margin-right:auto' }, 'ID: ' + f.id),
        el('button', { class: 'iconbtn', type: 'button', html: ic('up', 'sm'), onclick: function () { move(-1); } }),
        el('button', { class: 'iconbtn', type: 'button', html: ic('down', 'sm'), onclick: function () { move(1); } }),
        el('button', { class: 'iconbtn', type: 'button', title: 'Duplikat', html: ic('copy', 'sm'), onclick: function () { var c = clone(f); c.id = rid(); c.label = (f.label || '') + ' (salinan)'; svc.fields.splice(idx + 1, 0, c); sel = c.id; dirty = true; draw(); } }),
        el('button', { class: 'iconbtn danger', type: 'button', html: ic('trash', 'sm'), onclick: function () {
          var u = usedBy(f.id);
          confirmDlg(u.length ? 'Isian ini dipakai di kondisi: ' + u.join(', ') + '. Tetap hapus?' : 'Hapus isian “' + (f.label || f.id) + '”?', 'Hapus').then(function (ok) {
            if (!ok) return; svc.fields.splice(idx, 1); var p = svc.fields[Math.max(0, idx - 1)]; sel = p ? p.id : null; dirty = true; draw();
          });
        } })));
      box.append(el('div', { class: 'grid2' },
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tipe isian'), el('select', { onchange: function (e) {
          f.type = e.target.value;
          if (OPT_TYPES.indexOf(f.type) >= 0 && !f.options) f.options = [{ value: 'opsi_1', label: 'Opsi 1', _auto: true }];
          if (OPT_TYPES.indexOf(f.type) < 0) delete f.options;
          if (NONINPUT.indexOf(f.type) >= 0) delete f.required;
          draw();
        } }, FIELD_TYPES.map(function (t) { return el('option', { value: t[0], selected: t[0] === f.type }, t[1]); }))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, f.type === 'section' ? 'Judul bagian (kartu)' : 'Judul isian'), el('input', { value: f.label || '', oninput: function (e) { f.label = e.target.value; }, onchange: draw }))));
      box.append(el('div', { class: 'fld' }, el('label', { class: 'lbl' }, NONINPUT.indexOf(f.type) >= 0 ? 'Deskripsi' : 'Teks bantuan'), el('input', { value: f.help || '', oninput: function (e) { f.help = e.target.value; } })));
      if (NONINPUT.indexOf(f.type) < 0) {
        var ex = el('div', { class: 'grid2' }, el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: f.required, onchange: function (e) { f.required = e.target.checked; draw(); } }), 'Wajib diisi'));
        if (OPT_TYPES.indexOf(f.type) >= 0 && f.type !== 'checkbox') ex.append(el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: f.summary, onchange: function (e) { f.summary = e.target.checked; } }), 'Tampil di ringkasan (Tracking)'));
        if (f.type !== 'file') ex.append(el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: f.letter, onchange: function (e) { f.letter = e.target.checked; } }), 'Tampilkan di surat checklist'));
        if (['text', 'textarea', 'email', 'tel', 'number'].indexOf(f.type) >= 0) ex.append(el('input', { value: f.placeholder || '', placeholder: 'Placeholder', oninput: function (e) { f.placeholder = e.target.value; } }));
        if (f.type === 'number') ex.append(el('input', { type: 'number', value: f.min == null ? '' : f.min, placeholder: 'Nilai minimum', oninput: function (e) { f.min = e.target.value; } }), el('input', { type: 'number', value: f.max == null ? '' : f.max, placeholder: 'Nilai maksimum', oninput: function (e) { f.max = e.target.value; } }));
        if (f.type === 'text' || f.type === 'textarea') ex.append(el('input', { type: 'number', value: f.maxLength == null ? '' : f.maxLength, placeholder: 'Maks. karakter', oninput: function (e) { f.maxLength = e.target.value; } }));
        if (f.type === 'checkbox') ex.append(el('input', { type: 'number', value: f.minSelect == null ? '' : f.minSelect, placeholder: 'Minimal dipilih', oninput: function (e) { f.minSelect = e.target.value; } }), el('input', { type: 'number', value: f.maxSelect == null ? '' : f.maxSelect, placeholder: 'Maksimal dipilih (mis. 3)', oninput: function (e) { f.maxSelect = e.target.value; } }));
        box.append(ex);
      }
      if (f.options) box.append(el('h4', { style: 'margin:16px 0 8px' }, 'Pilihan isian'), optionsEditor(f, refs));
      var cb = el('div', { class: 'cond-box' }, el('div', { class: 'cond-title' }, f.type === 'section' ? 'Tampilkan bagian ini (beserta isiannya) jika…' : 'Tampilkan isian ini jika…'));
      if (!refs.length) { /* tidak ada isian di atasnya */ }
      else if (!f.showIf) cb.append(el('button', { class: 'btn sm', type: 'button', onclick: function () { f.showIf = { op: 'AND', rules: [{ field: refs[refs.length - 1].id, op: 'eq', value: '' }] }; draw(); } }, '+ Tambah kondisi tampil'));
      else cb.append(condEditor(f.showIf, refs), el('button', { class: 'btn sm danger', type: 'button', style: 'margin-top:6px', onclick: function () { delete f.showIf; draw(); } }, 'Hapus semua kondisi'));
      box.append(cb);
    }
    function optionsEditor(f, refs) {
      var box = el('div'), q = '', SHOW = 100;
      var qIn = el('input', { type: 'search', placeholder: 'Cari pilihan…', style: 'margin-bottom:8px', oninput: function (e) { q = e.target.value.toLowerCase().trim(); drawO(); } });
      function drawO() {
        box.innerHTML = '';
        var many = f.options.length > 12;
        if (many) box.append(qIn);
        var list = f.options.map(function (o, i) { return [o, i]; }).filter(function (x) { return !q || (x[0].label + ' ' + x[0].value).toLowerCase().indexOf(q) >= 0; });
        list.slice(0, SHOW).forEach(function (x) {
          var o = x[0], i = x[1];
          var vIn = el('input', { class: 'val', value: o.value, placeholder: 'nilai', oninput: function (e) { o.value = e.target.value.trim(); delete o._auto; } });
          box.append(el('div', { class: 'opt-row' },
            el('input', { value: o.label, placeholder: 'Label pilihan', oninput: function (e) { o.label = e.target.value; if (o._auto) { o.value = slug(o.label) || o.value; vIn.value = o.value; } } }), vIn,
            el('button', { class: 'iconbtn' + (hasRules(o.showIf) ? ' on' : ''), type: 'button', title: 'Kondisi pilihan', html: ic('bolt', 'sm'), onclick: function () { editOptCond(o, refs, drawO); } }),
            el('button', { class: 'iconbtn', type: 'button', html: ic('up', 'sm'), onclick: function () { if (i) { f.options.splice(i, 1); f.options.splice(i - 1, 0, o); drawO(); } } }),
            el('button', { class: 'iconbtn danger', type: 'button', html: ic('x', 'sm'), onclick: function () { f.options.splice(i, 1); drawO(); } })));
          if (hasRules(o.showIf)) box.append(el('div', { class: 'opt-cond' }, '↳ muncul jika ' + describeGroup(o.showIf, svc.fields)));
        });
        if (list.length > SHOW) box.append(el('p', { class: 'sm muted' }, 'Menampilkan ' + SHOW + ' dari ' + list.length + ' pilihan — gunakan kotak cari untuk menemukan pilihan lain.'));
        else if (q && !list.length) box.append(el('p', { class: 'sm muted' }, 'Tidak ada pilihan yang cocok.'));
        box.append(el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          el('button', { class: 'btn sm', type: 'button', onclick: function () { var n = f.options.length + 1; f.options.push({ value: 'opsi_' + n, label: 'Opsi ' + n, _auto: true }); q = ''; qIn.value = ''; drawO(); } }, '+ Pilihan'),
          el('button', { class: 'btn sm soft', type: 'button', html: ic('list', 'sm') + ' Tempel banyak pilihan', onclick: function () { pasteOptions(f, function () { q = ''; qIn.value = ''; dirty = true; drawO(); }); } }),
          el('span', { class: 'sm muted' }, f.options.length + ' pilihan')));
      }
      drawO(); return box;
    }
    /** Tempel dari Excel/Sheets: 1 kolom = label; 2 kolom = kode & nama (label "kode – nama", nilai = kode). */
    function pasteOptions(f, after) {
      var ta = el('textarea', { rows: 9, placeholder: 'Contoh (salin 2 kolom dari Excel):\n41011\tKonstruksi Gedung Hunian\n41012\tKonstruksi Gedung Perkantoran\n\natau 1 kolom:\nBG001 Konstruksi Gedung Hunian\nBG002 Konstruksi Gedung Perkantoran' });
      var mode = el('select', null, el('option', { value: 'add' }, 'Tambahkan di bawah pilihan yang ada'), el('option', { value: 'replace' }, 'Ganti semua pilihan'));
      var info = el('div', { class: 'sm muted mt' });
      function parse() {
        var used = {}, usedL = {}, out = [];
        if (mode.value === 'add') f.options.forEach(function (o) { used[String(o.value)] = 1; usedL['v:' + o.value] = 1; usedL['l:' + String(o.label).toLowerCase()] = 1; });
        ta.value.split(/\r?\n/).forEach(function (line) {
          var cols = line.split('\t').map(function (x) { return x.trim(); }).filter(Boolean);
          if (!cols.length) return;
          var label, value;
          if (cols.length >= 2) { value = cols[0].slice(0, 100); label = cols[0] + ' – ' + cols.slice(1).join(' '); }
          else { label = cols[0]; value = (slug(label) || 'opsi').slice(0, 90); }
          var key = cols.length >= 2 ? 'v:' + value : 'l:' + label.toLowerCase();
          if (usedL[key]) return;
          usedL[key] = 1;
          var v = value, n = 2;
          while (used[v]) v = value.slice(0, 90) + '_' + (n++);
          used[v] = 1; out.push({ value: v, label: label.slice(0, 200) });
        });
        return out;
      }
      ta.addEventListener('input', function () { var n = parse().length; info.textContent = n ? n + ' pilihan siap ditambahkan.' : 'Satu baris = satu pilihan. Baris kosong & duplikat dilewati.'; });
      modal({ title: 'Tempel banyak pilihan — ' + (f.label || 'isian'), body: el('div', null, ta, info, el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, 'Cara memasukkan'), mode)), sticky: true,
        actions: [{ label: 'Batal' }, { label: 'Masukkan', cls: 'primary', onClick: function (c) {
          var list = parse();
          if (!list.length) return toast('Belum ada pilihan yang ditempel', 'err');
          var doIt = function () { f.options = mode.value === 'replace' ? list : f.options.concat(list); c(); after(); toast(list.length + ' pilihan dimasukkan', 'ok'); };
          if (mode.value === 'replace' && f.options.length && usedOptionRules(f).length) confirmDlg('Pilihan lama dipakai di kondisi: ' + usedOptionRules(f).join(', ') + '. Kondisi itu perlu disesuaikan lagi. Tetap ganti?', 'Ganti semua').then(function (ok) { if (ok) doIt(); });
          else doIt();
        } }] });
    }
    function usedOptionRules(f) {
      var hit = [];
      function scan(g) { return g && g.rules && g.rules.some(function (r) { return r.rules ? scan(r) : r.field === f.id && r.value !== ''; }); }
      svc.fields.forEach(function (x) { if (scan(x.showIf) || (x.options || []).some(function (o) { return scan(o.showIf); })) hit.push(x.label || x.id); });
      svc.requirements.forEach(function (q) { if (scan(q.showIf)) hit.push('persyaratan "' + q.label + '"'); });
      return hit;
    }
    function editOptCond(o, refs, after) {
      if (!refs.length) return toast('Tambahkan isian di atas terlebih dahulu', 'err');
      if (!o.showIf) o.showIf = { op: 'AND', rules: [{ field: refs[refs.length - 1].id, op: 'eq', value: '' }] };
      modal({ title: 'Pilihan “' + (o.label || o.value) + '” muncul jika…', body: condEditor(o.showIf, refs), sticky: true,
        actions: [{ label: 'Hapus kondisi', cls: 'danger', onClick: function (c) { delete o.showIf; dirty = true; c(); after(); } }, { label: 'Selesai', cls: 'primary', onClick: function (c) { dirty = true; c(); after(); } }] });
    }
    function drawReq() {
      var refs = svc.fields.filter(function (x) { return NONINPUT.indexOf(x.type) < 0; });
      var box = el('div', { class: 'card reqs' }, el('p', { class: 'muted', style: 'margin-top:0' }, 'Daftar persyaratan tampil sebagai informasi bagi pengaju dan menjadi checklist pemeriksaan Admin Unit Kerja. Gunakan kondisi agar persyaratan mengikuti isian formulir.'));
      svc.requirements.forEach(function (q, i) {
        var row = el('div', { class: 'card', style: 'box-shadow:none;margin-bottom:10px' },
          el('div', { class: 'opt-row' }, el('input', { value: q.label, placeholder: 'Nama dokumen / syarat', oninput: function (e) { q.label = e.target.value; } }),
            el('button', { class: 'iconbtn' + (hasRules(q.showIf) ? ' on' : ''), type: 'button', title: 'Kondisi', html: ic('bolt', 'sm'), onclick: function () {
              if (!refs.length) return toast('Tambahkan isian formulir terlebih dahulu', 'err');
              if (!q.showIf) q.showIf = { op: 'AND', rules: [{ field: refs[0].id, op: 'eq', value: '' }] };
              modal({ title: 'Syarat “' + (q.label || '') + '” berlaku jika…', body: condEditor(q.showIf, refs), sticky: true,
                actions: [{ label: 'Hapus kondisi', cls: 'danger', onClick: function (c) { delete q.showIf; dirty = true; c(); draw(); } }, { label: 'Selesai', cls: 'primary', onClick: function (c) { dirty = true; c(); draw(); } }] });
            } }),
            el('button', { class: 'iconbtn', type: 'button', html: ic('up', 'sm'), onclick: function () { if (i) { svc.requirements.splice(i, 1); svc.requirements.splice(i - 1, 0, q); draw(); } } }),
            el('button', { class: 'iconbtn danger', type: 'button', html: ic('trash', 'sm'), onclick: function () { svc.requirements.splice(i, 1); draw(); } })),
          el('input', { value: q.note || '', placeholder: 'Keterangan (opsional)', oninput: function (e) { q.note = e.target.value; } }),
          hasRules(q.showIf) ? el('div', { class: 'opt-cond mt' }, '↳ berlaku jika ' + describeGroup(q.showIf, svc.fields)) : el('div', { class: 'xs muted mt' }, 'Selalu berlaku'));
        box.append(row);
      });
      box.append(el('button', { class: 'btn soft', type: 'button', html: ic('plus', 'sm') + ' Persyaratan', onclick: function () { svc.requirements.push({ id: rid('q_'), label: '' }); draw(); } }));
      body.append(box);
    }
    function drawPreview() {
      var phone = el('div', { class: 'phone' }), formBox = el('div'), out = el('pre', { class: 'sm', style: 'white-space:pre-wrap;background:var(--bg);padding:10px;border-radius:12px' });
      var reqBox = el('div', { class: 'reqbox mt' });
      var upd = function (vals) { var l = lgRequirements_(svc.requirements, svc.fields, vals); reqBox.innerHTML = '<h4>Daftar persyaratan</h4>' + (l.length ? '<ul>' + l.map(function (q) { return '<li>' + esc(q.label) + '</li>'; }).join('') + '</ul>' : '<div class="muted">Tidak ada</div>'); };
      phone.append(el('h3', { style: 'margin-top:0' }, svc.name || 'Layanan'), formBox, reqBox, el('button', { class: 'btn primary block mt', type: 'button', onclick: function () {
        var r = form.validate();
        out.textContent = (r.ok ? 'Valid. Nilai yang dikirim:\n' : 'Ada kesalahan:\n' + JSON.stringify(r.errors, null, 2) + '\n\nNilai efektif:\n') + JSON.stringify(r.values, null, 2);
      } }, 'Uji kirim'), out);
      var form = renderForm(svc.fields, formBox, { onChange: upd, uid: 'pv' });
      upd(form.values());
      body.append(el('p', { class: 'muted sm', style: 'text-align:center' }, 'Isian & pilihan muncul/hilang sesuai kondisi. Tidak ada data yang tersimpan.'), phone);
    }
    function save() {
      if (!String(svc.name || '').trim()) { tab = 'info'; draw(); return toast('Nama layanan wajib diisi', 'err'); }
      busy(saveBtn, true);
      API.call('service.save', { service: svc }).then(function (s) {
        dirty = false; Router.guard = null;
        var i = DB.services.findIndex(function (x) { return x.id === s.id; });
        if (i >= 0) DB.services[i] = s; else DB.services.push(s);
        changed('services'); toast('Layanan tersimpan', 'ok');
        if (id === 'new') { delete Router.views['builder/new']; v.remove(); Router.cur = null; location.replace('#/builder/' + s.id); }
        else { svc = clone(s); svc.requirements = svc.requirements || []; draw(); }
      }).catch(function (e) { toast(e.message, 'err'); }).finally(function () { busy(saveBtn, false); });
    }
    /** Layanan yang boleh dijadikan sumber salinan: Superadmin semua unit; Direktur UK unitnya sendiri. */
    function sources() {
      return DB.services.filter(function (x) { return x.id !== svc.id && (role() === 'superadmin' || x.ownerId === DB.me.companyId); })
        .sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    }
    function remapGroup(g, map) {
      if (!g || !g.rules) return { g: null, lost: 0 };
      var lost = 0;
      var rules = g.rules.map(function (r) {
        if (r.rules) { var x = remapGroup(r, map); lost += x.lost; return x.g; }
        if (!map[r.field]) { lost++; return null; }
        var o = clone(r); o.field = map[r.field]; return o;
      }).filter(Boolean);
      return { g: rules.length ? { op: g.op, rules: rules } : null, lost: lost };
    }
    function importFrom() {
      var list = sources();
      if (!list.length) return toast('Belum ada layanan lain yang bisa disalin', 'err');
      var label = function (x) { var c = comp(x.ownerId); return x.name + (role() === 'superadmin' && c ? ' — ' + c.name : '') + ' (' + x.fields.filter(function (f) { return NONINPUT.indexOf(f.type) < 0; }).length + ' isian, ' + (x.requirements || []).length + ' persyaratan)'; };
      formDlg('Ambil dari layanan lain', [
        { key: 'src', label: 'Layanan sumber', type: 'select', options: list.map(function (x) { return [x.id, label(x)]; }) },
        { key: 'what', label: 'Yang disalin', type: 'select', value: tab === 'req' ? 'req' : 'both', options: [['both', 'Formulir & data persyaratan'], ['form', 'Formulir saja'], ['req', 'Data persyaratan saja']] },
        { key: 'mode', label: 'Cara memasukkan', type: 'select', value: svc.fields.length || svc.requirements.length ? 'add' : 'replace', options: [['add', 'Tambahkan di bawah yang sudah ada'], ['replace', 'Ganti semua yang ada']] }
      ], 'Salin').then(function (r) {
        if (!r) return;
        var src = svcById(r.src); if (!src) return;
        var wantF = r.what !== 'req', wantR = r.what !== 'form', replace = r.mode === 'replace', lost = 0, map = {};
        var keepF = replace && wantF ? [] : svc.fields;
        var ids = {}; keepF.forEach(function (f) { ids[f.id] = 1; });
        // isian: id baru bila bentrok; kondisi dipetakan ke isian salinan
        var newF = [];
        if (wantF) clone(src.fields).forEach(function (f) {
          var nid = ids[f.id] ? rid() : f.id; ids[nid] = 1; map[f.id] = nid; f.id = nid;
          var g = remapGroup(f.showIf, map); lost += g.lost; if (g.g) f.showIf = g.g; else delete f.showIf;
          (f.options || []).forEach(function (o) { var h = remapGroup(o.showIf, map); lost += h.lost; if (h.g) o.showIf = h.g; else delete o.showIf; });
          newF.push(f);
        });
        // persyaratan: kondisi ke isian salinan, atau ke isian yang ada dengan judul sama
        var fieldsAfter = keepF.concat(newF);
        if (!wantF) src.fields.forEach(function (f) {
          var hit = fieldsAfter.find(function (x) { return String(x.label || '').trim().toLowerCase() === String(f.label || '').trim().toLowerCase() && x.type === f.type; });
          if (hit) map[f.id] = hit.id;
        });
        var keepR = replace && wantR ? [] : svc.requirements, rids = {}, newR = [];
        keepR.forEach(function (q) { rids[q.id] = 1; });
        if (wantR) clone(src.requirements || []).forEach(function (q) {
          if (rids[q.id]) q.id = rid('q_'); rids[q.id] = 1;
          var g = remapGroup(q.showIf, map); lost += g.lost; if (g.g) q.showIf = g.g; else delete q.showIf;
          newR.push(q);
        });
        var apply = function () {
          if (wantF) svc.fields = fieldsAfter;
          if (wantR) svc.requirements = keepR.concat(newR);
          if (wantF && !sel && svc.fields[0]) sel = svc.fields[0].id;
          dirty = true; draw();
          toast((wantF ? newF.length + ' isian' : '') + (wantF && wantR ? ' & ' : '') + (wantR ? newR.length + ' persyaratan' : '') + ' disalin dari "' + src.name + '"' + (lost ? ' — ' + lost + ' kondisi dilepas karena isiannya tidak ada' : '') + '. Jangan lupa Simpan.', 'ok');
        };
        if (replace && ((wantF && svc.fields.length) || (wantR && svc.requirements.length))) confirmDlg('Isi ' + (wantF && wantR ? 'formulir & persyaratan' : wantF ? 'formulir' : 'persyaratan') + ' yang ada akan diganti dengan salinan dari "' + src.name + '". Lanjutkan?', 'Ganti').then(function (ok) { if (ok) apply(); });
        else apply();
      });
    }
    function duplicate() {
      var go = function (ownerId) {
        var c = clone(svc); c.id = ''; c.name = ('Salinan – ' + svc.name).slice(0, 120); c.active = false; c.ownerId = ownerId;
        API.call('service.save', { service: c }).then(function (s) {
          DB.services.push(s); changed('services');
          dirty = false; Router.guard = null;
          toast('Layanan disalin (nonaktif). Sesuaikan lalu aktifkan di tab Info layanan.', 'ok');
          Router.go('builder/' + s.id);
        }).catch(function (e) { toast(e.message, 'err'); });
      };
      var msg = 'Buat salinan "' + svc.name + '" beserta formulir, logika, dan data persyaratannya? Salinan dibuat nonaktif agar belum tampil di katalog.' + (dirty ? ' Perubahan yang belum disimpan ikut tersalin; layanan ini sendiri tidak berubah.' : '');
      if (role() === 'superadmin' && owners.length > 1) {
        formDlg('Duplikat layanan', [{ key: 'owner', label: 'Unit pemilik salinan', type: 'select', value: svc.ownerId, options: owners.map(function (c) { return [c.id, c.name]; }) }], 'Duplikat')
          .then(function (r) { if (r) go(r.owner); });
      } else confirmDlg(msg, 'Duplikat', { title: 'Duplikat layanan', danger: false }).then(function (ok) { if (ok) go(svc.ownerId); });
    }
    function del() {
      confirmDlg('Hapus layanan "' + svc.name + '"? Pengajuan lama tetap tersimpan.', 'Hapus').then(function (ok) {
        if (!ok) return;
        API.call('service.delete', { id: svc.id }).then(function () {
          DB.services = DB.services.filter(function (x) { return x.id !== svc.id; }); dirty = false; changed('services');
          delete Router.views['builder/' + svc.id]; v.remove(); Router.cur = null; Router.go('builder');
        }).catch(function (e) { toast(e.message, 'err'); });
      });
    }
    draw();
  }
};

/* ================= Organisasi ================= */
var PageOrg = {
  keep: true, live: false,
  render: function (v) {
    var st = v._st = v._st || { tab: 'users', q: '', users: null, comps: null };
    v.innerHTML = '<div class="head"><h2>Akun & Perusahaan</h2><div class="grow"></div><button class="btn primary" id="add" type="button">' + ic('plus', 'sm') + (st.tab === 'users' ? ' Akun' : ' Perusahaan') + '</button></div>' +
      tabBarHtml([['users', 'Daftar akun'], ['comps', 'Perusahaan & unit']], st.tab) + '<div id="body">' + loadingHtml() + '</div>';
    var bodyEl = $('#body', v);
    v.onclick = function (e) { var t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; PageOrg.render(v); } };
    tabSwipe(v, ['users', 'comps'], st.tab, function (k) { st.tab = k; PageOrg.render(v); });
    $('#add', v).onclick = function () { st.tab === 'users' ? editUser(null) : editCompany(null); };
    function load() {
      return Promise.all([API.call('user.list'), API.call('company.list')]).then(function (r) { st.users = r[0]; st.comps = r[1]; paint(); }).catch(function (e) { bodyEl.innerHTML = emptyHtml('alert', e.message); });
    }
    function cname(id) { var c = (st.comps || []).find(function (x) { return x.id === id; }); return c ? c.name : ''; }
    function paint() {
      if (st.tab === 'users') {
        var q = st.q.toLowerCase();
        var list = st.users.filter(function (u) { return !q || (u.name + ' ' + u.username + ' ' + u.roleLabel + ' ' + u.companyName).toLowerCase().indexOf(q) >= 0; });
        // Dikelompokkan per unit: Unit Usaha (induk lalu cabangnya) → Unit Kerja → Unit Support → Tanpa unit
        var comps = st.comps || [], order = [];
        CTYPES.forEach(function (t) {
          var ofType = comps.filter(function (c) { return c.type === t[0]; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
          var ids = ofType.map(function (c) { return c.id; });
          var put = function (c) { order.push(c); ofType.filter(function (x) { return x.parentId === c.id; }).forEach(put); };
          ofType.filter(function (c) { return !c.parentId || ids.indexOf(c.parentId) < 0; }).forEach(put);
        });
        var rank = function (r) { return r === 'superadmin' ? 0 : /^dir_/.test(r) ? 1 : /^(admin|fin)_/.test(r) ? 2 : /^marketing/.test(r) ? 3 : 4; };
        var byRole = function (a, b) { return rank(a.role) - rank(b.role) || a.name.localeCompare(b.name); };
        var known = {}; order.forEach(function (c) { known[c.id] = 1; });
        var groups = order.map(function (c) { return { id: c.id, c: c, users: list.filter(function (u) { return u.companyId === c.id; }).sort(byRole) }; })
          .concat([{ id: '_', c: null, users: list.filter(function (u) { return !known[u.companyId]; }).sort(byRole) }])
          .filter(function (g) { return g.users.length; });
        st.fold = st.fold || {};
        var row = function (u) {
          return '<div class="li" data-u="' + u.id + '"><div class="ic">' + ic('user') + '</div><div class="grow"><div class="t">' + esc(u.name) + (u.status !== 'active' ? ' <span class="st st-Dibatalkan">nonaktif</span>' : '') + '</div>' +
            '<div class="s">' + esc(u.roleLabel) + (u.subRole ? ' · ' + esc(u.subRole) : '') + ' · @' + esc(u.username) + (u.sessions ? ' · ' + u.sessions + ' sesi' : '') + '</div></div>' + ic('right', 'sm') + '</div>';
        };
        bodyEl.innerHTML = '<div class="card ak-search"><div class="search">' + ic('search') + '<input id="uq" type="search" placeholder="Cari nama atau username" value="' + esc(st.q) + '"></div></div>' +
          (groups.length ? groups.map(function (g) {
            var open = q || !st.fold[g.id], c = g.c;
            return '<section class="card ak-grp' + (open ? ' open' : '') + '"><button type="button" class="ak-h" data-g="' + g.id + '" aria-expanded="' + !!open + '">' +
              (c ? unitMark(c, 'ak-um') : '<span class="um ak-um" style="--uc:#5d6b7e">' + ic('user', 'sm') + '</span>') +
              '<span class="grow"><b>' + esc(c ? c.name : 'Tanpa unit') + '</b><small>' + esc(c ? (c.parentId && comp(c.parentId) ? 'Cabang ' + comp(c.parentId).name : COMPANY_LABEL[c.type] || '') : 'Superadmin') + '</small></span>' +
              '<span class="ak-n">' + g.users.length + '</span>' + ic('down', 'sm') + '</button>' +
              (open ? '<div class="list">' + g.users.map(row).join('') + '</div>' : '') + '</section>';
          }).join('') : '<div class="card"><p class="muted">Tidak ada akun yang cocok.</p></div>');
        var uq = $('#uq', bodyEl);
        uq.oninput = function () { st.q = uq.value; paint(); var x = $('#uq', bodyEl); x.focus(); x.setSelectionRange(x.value.length, x.value.length); };
        bodyEl.onclick = function (e) {
          var h = e.target.closest('[data-g]'); if (h) { if (!q) { st.fold[h.dataset.g] = !st.fold[h.dataset.g]; paint(); } return; }
          var t = e.target.closest('[data-u]'); if (t) editUser(st.users.find(function (u) { return u.id === t.dataset.u; }));
        };
      } else {
        bodyEl.innerHTML = CTYPES.map(function (t) {
          var list = st.comps.filter(function (c) { return c.type === t[0]; });
          return '<div class="card"><h3>' + t[1] + '</h3><div class="list">' + (list.length ? list.map(function (c) {
            return '<div class="li" data-c="' + c.id + '"><div class="unit" style="width:72px;height:50px;cursor:inherit">' + unitLogo(c, 'code') + '</div><div class="grow"><div class="t">' + esc(c.name) + ' <span class="muted sm">' + esc(c.code) + '</span>' + (c.status === 'disabled' ? ' <span class="st st-Dibatalkan">nonaktif</span>' : '') + '</div>' +
              '<div class="s">' + (c.parentId ? 'Anak dari ' + esc(cname(c.parentId)) : c.type === 'usaha' ? 'Induk' : (c.sheetId ? (c.type === 'pusat' ? 'Spreadsheet & folder keuangan terhubung' : 'Spreadsheet & folder unit terhubung') + (c.storeUrl ? ' · Penyimpan aktif' : ' · <span style="color:var(--err)">Penyimpan belum dipasang</span>') : '<span style="color:var(--err)">Belum ada ID Spreadsheet/Drive</span>')) + '</div></div>' + ic('right', 'sm') + '</div>';
          }).join('') : '<p class="muted">Belum ada.</p>') + '</div></div>';
        }).join('');
        bodyEl.onclick = function (e) { var t = e.target.closest('[data-c]'); if (t) editCompany(st.comps.find(function (c) { return c.id === t.dataset.c; })); };
      }
    }
    function editUser(u) {
      u = u ? clone(u) : { username: '', name: '', email: '', role: 'marketing', subRole: '', companyId: '', status: 'active', password: '' };
      var compSel = el('select', { onchange: function (e) { u.companyId = e.target.value; } });
      var subWrap = el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jabatan tim'), el('select', { onchange: function (e) { u.subRole = e.target.value; } }, ['Messenger', 'Driver', 'Tim Backup'].map(function (x) { return el('option', { value: x, selected: x === u.subRole }, x); })));
      function fillComps() {
        var type = (ROLES.find(function (r) { return r[0] === u.role; }) || [])[2];
        var list = st.comps.filter(function (c) { return c.type === type && c.status !== 'disabled' && !(u.role === 'dir_uu' && c.parentId); });
        compSel.innerHTML = '';
        if (!type) compSel.append(el('option', { value: '' }, '— Tidak terikat perusahaan —'));
        list.forEach(function (c) { compSel.append(el('option', { value: c.id, selected: c.id === u.companyId }, c.name + (c.parentId ? ' (anak)' : ''))); });
        if (type && !list.some(function (c) { return c.id === u.companyId; })) u.companyId = list[0] ? list[0].id : '';
        compSel.value = u.companyId; compSel.disabled = !type;
        subWrap.hidden = u.role !== 'team_us'; signDraw();
        if (u.role === 'team_us' && !u.subRole) u.subRole = 'Messenger';
      }
      // foto tanda tangan yang sudah distempel: tampil di invoice yang diproses akun ini
      var sign = { old: '', cur: '', ready: !u.id }, signWrap = el('div', { class: 'fld' });
      function signDraw() {
        signWrap.hidden = SIGN_ROLES.indexOf(u.role) < 0; signWrap.innerHTML = '';
        signWrap.append(el('label', { class: 'lbl' }, 'Tanda tangan & stempel (untuk invoice & surat)'), el('div', { class: 'sg-box' }, sign.cur ? el('img', { src: sign.cur, alt: 'Tanda tangan ' + u.name }) : el('span', { class: 'sm muted' }, sign.ready ? 'Belum ada' : 'Memuat…')),
          el('div', { class: 'row', style: 'gap:8px;margin-top:8px' }, el('label', { class: 'btn soft sm', style: 'position:relative' }, sign.cur ? 'Ganti foto' : 'Unggah foto', el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) {
            var fl = e.target.files[0]; if (fl) compressSign(fl).then(function (d) { sign.cur = d; sign.ready = true; signDraw(); }).catch(function (er) { toast(er.message, 'err'); });
          } })), sign.cur ? el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { sign.cur = ''; signDraw(); } }, 'Hapus') : null));
      }
      if (u.id && SIGN_ROLES.indexOf(u.role) >= 0) API.call('user.sign.get', { id: u.id }).then(function (r) { if (!sign.ready) { sign.old = sign.cur = r.data || ''; sign.ready = true; signDraw(); } }).catch(function () { sign.ready = true; signDraw(); });
      else sign.ready = true;
      var f = el('div', null, el('div', { class: 'grid2' },
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama'), el('input', { value: u.name, oninput: function (e) { u.name = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Username'), el('input', { value: u.username, autocapitalize: 'none', oninput: function (e) { u.username = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Peran'), el('select', { onchange: function (e) { u.role = e.target.value; fillComps(); } }, ROLES.map(function (r) { return el('option', { value: r[0], selected: r[0] === u.role }, r[1]); }))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Perusahaan'), compSel), subWrap,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Email (opsional)'), el('input', { type: 'email', value: u.email, oninput: function (e) { u.email = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Status'), el('select', { onchange: function (e) { u.status = e.target.value; } }, el('option', { value: 'active', selected: u.status === 'active' }, 'Aktif'), el('option', { value: 'disabled', selected: u.status === 'disabled' }, 'Nonaktif (blokir login)'))),
        !u.id ? el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Password awal (kosong = acak)'), el('input', { oninput: function (e) { u.password = e.target.value; } })) : null),
        signWrap);
      fillComps();
      var acts = [{ label: 'Batal' }];
      if (u.id) {
        acts.push({ label: 'Reset password', onClick: function (c) { c(); confirmDlg('Reset password ' + u.name + '? Semua sesinya akan dikeluarkan.', 'Reset').then(function (ok) { if (ok) API.call('user.resetPassword', { id: u.id }).then(function (r) { showPw(u.username, r.tempPassword); load(); }).catch(function (e) { toast(e.message, 'err'); }); }); } });
        if (['marketing', 'admin_uu', 'marketing_uk'].indexOf(u.role) >= 0) acts.push({ label: 'Pindahkan pekerjaan', onClick: function (c) {
          var grp = function (id) { var x = st.comps.find(function (k) { return k.id === id; }) || {}; return x.parentId || x.id; };
          var cands = st.users.filter(function (x) { return x.id !== u.id && x.status === 'active' && ['marketing', 'admin_uu', 'marketing_uk'].indexOf(x.role) >= 0 && grp(x.companyId) === grp(u.companyId); });
          if (!cands.length) return toast('Belum ada akun Marketing / Admin UU lain di perusahaan ini', 'err');
          c();
          formDlg('Pindahkan pekerjaan ' + u.name, [
            { key: 'to', label: 'Dialihkan ke', type: 'select', options: cands.map(function (x) { return [x.id, x.name + ' · ' + x.roleLabel + ' · ' + x.companyName]; }) },
            { key: 'deactivate', type: 'checkbox', label: 'Sekaligus nonaktifkan akun ' + u.name + ' (mis. karyawan keluar)', value: true }], 'Pindahkan').then(function (r) {
            if (!r) return;
            var dst = cands.find(function (x) { return x.id === r.to; });
            confirmDlg('Semua pengajuan & pesanan support milik ' + u.name + ' akan dialihkan ke ' + dst.name + (r.deactivate ? ', lalu akun ' + u.name + ' dinonaktifkan' : '') + '. Riwayat tetap mencatat siapa yang mengajukan semula. Lanjutkan?', 'Pindahkan', { danger: !!r.deactivate })
              .then(function (ok) {
                if (!ok) return;
                API.call('user.transfer', { fromId: u.id, toId: r.to, deactivate: !!r.deactivate }).then(function (x) {
                  toast(x.requests + ' pengajuan & ' + x.orders + ' pesanan dialihkan ke ' + dst.name, 'ok'); load(); Sync.run().catch(function () {});
                }).catch(function (e) { toast(e.message, 'err'); });
              });
          });
        } });
        if (u.sessions) acts.push({ label: 'Logout paksa', cls: 'danger', onClick: function (c) { c(); API.call('session.revoke', { userId: u.id }).then(function (r) { toast(r.revoked + ' sesi dikeluarkan', 'ok'); load(); }); } });
      }
      acts.push({ label: 'Simpan', cls: 'primary', onClick: function (c) {
        API.call('user.save', u).then(function (r) {
          return sign.cur !== sign.old && SIGN_ROLES.indexOf(u.role) >= 0 ? API.call('user.sign', { id: r.user.id, data: sign.cur }).then(function () { return r; }) : r;
        }).then(function (r) { c(); if (r.tempPassword) showPw(r.user.username, r.tempPassword); else toast('Akun tersimpan', 'ok'); load(); }).catch(function (e) { toast(e.message, 'err'); });
      } });
      modal({ title: u.id ? 'Ubah akun' : 'Akun baru', body: f, actions: acts });
    }
    function showPw(user, pw) { modal({ title: 'Password sementara', body: '<p>Berikan kepada <b>@' + esc(user) + '</b>:</p><p style="font-family:ui-monospace,monospace;font-weight:700;font-size:var(--t-title);background:var(--bg);padding:12px;border-radius:12px;text-align:center">' + esc(pw) + '</p><p class="sm muted">Hanya tampil sekali. Minta pengguna menggantinya di menu Akun.</p>', actions: [{ label: 'OK', cls: 'primary' }] }); }
    function editCompany(c) {
      c = c ? clone(c) : { name: '', code: '', type: 'kerja', parentId: '', color: '#8b2e2e', logo: '', status: 'active', driveFolderId: '', sheetId: '', storeUrl: '' };
      var storage = el('div'), parentWrap = el('div');
      function storeFld() {
        return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tautan Penyimpan Unit'),
          el('input', { value: c.storeUrl || '', placeholder: 'https://script.google.com/macros/s/…/exec', oninput: function (e) { c.storeUrl = e.target.value; } }),
          c.storeUrl && c.storeMail ? el('div', { class: 'sm muted', style: 'margin-top:6px' }, 'Berkas dimiliki ' + c.storeMail) : null);
      }
      function drawExtra() {
        parentWrap.innerHTML = ''; storage.innerHTML = '';
        if (c.type === 'usaha') parentWrap.append(el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Induk perusahaan'), el('select', { onchange: function (e) { c.parentId = e.target.value; } }, el('option', { value: '' }, '— Ini perusahaan induk —'),
          st.comps.filter(function (x) { return x.type === 'usaha' && !x.parentId && x.id !== c.id; }).map(function (x) { return el('option', { value: x.id, selected: x.id === c.parentId }, x.name); }))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Email perusahaan'),
            el('input', { type: 'email', value: c.email || '', placeholder: 'nama@perusahaan.co.id', oninput: function (e) { c.email = e.target.value; } })));
        else if (c.type === 'pusat') storage.append(
          el('h4', { style: 'margin:18px 0 4px' }, 'Penyimpanan keuangan'),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID / URL Spreadsheet keuangan'), el('input', { value: c.sheetId, placeholder: 'https://docs.google.com/spreadsheets/d/…', oninput: function (e) { c.sheetId = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID / URL folder Google Drive keuangan'), el('input', { value: c.driveFolderId, placeholder: 'https://drive.google.com/drive/folders/…', oninput: function (e) { c.driveFolderId = e.target.value; } })), storeFld());
        else storage.append(
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID / URL Spreadsheet unit', el('span', { class: 'req' }, ' *')), el('input', { value: c.sheetId, placeholder: 'https://docs.google.com/spreadsheets/d/…', oninput: function (e) { c.sheetId = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID / URL folder Google Drive unit', el('span', { class: 'req' }, ' *')), el('input', { value: c.driveFolderId, placeholder: 'https://drive.google.com/drive/folders/…', oninput: function (e) { c.driveFolderId = e.target.value; } })), storeFld(),
          el('h4', { style: 'margin:18px 0 4px' }, 'Kop surat'),
                    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Alamat'), el('textarea', { rows: 2, placeholder: 'Jl. …, Kel. …, Kec. …, Kota … Kode pos', oninput: function (e) { c.address = e.target.value; } }, c.address || '')),
          el('div', { class: 'grid2' },
            el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Telepon'), el('input', { value: c.phone || '', inputmode: 'tel', placeholder: '0251-…', oninput: function (e) { c.phone = e.target.value; } })),
            el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Email (juga penerima email pemberitahuan)'), el('input', { value: c.email || '', type: 'email', placeholder: 'nama@domain.com', oninput: function (e) { c.email = e.target.value; } }))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Website'), el('input', { value: c.website || '', placeholder: 'www.domain.co.id', oninput: function (e) { c.website = e.target.value; } })),
          c.logo && c.id && !c.hasLogoDoc && !c.logoDoc ? el('div', { class: 'note warn' }, 'Unggah ulang logo agar logo tampil di invoice, kuitansi, dan surat checklist.') : '');
      }
      var logoPrev = el('div', { class: 'unit', style: 'cursor:default', html: unitLogo(c, 'code') });
      var f = el('div', null,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jenis'), el('select', { disabled: !!c.id, onchange: function (e) { c.type = e.target.value; drawExtra(); } }, CTYPES.map(function (t) { return el('option', { value: t[0], selected: t[0] === c.type }, t[1]); }))),
        el('div', { class: 'grid2' },
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama'), el('input', { value: c.name, oninput: function (e) { c.name = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kode singkat'), el('input', { value: c.code, maxlength: 12, oninput: function (e) { c.code = e.target.value.toUpperCase(); logoPrev.innerHTML = unitLogo(c, 'code'); } }))),
        parentWrap,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Lokasi kantor (untuk estimasi jarak layanan support)'),
          locInput({ value: c.location || '', placeholder: 'Alamat kantor', onChange: function (nv) { c.location = nv || ''; } }).el),
        el('div', { class: 'row mb' }, logoPrev, el('div', { class: 'grow' },
          el('label', { class: 'btn soft sm', style: 'position:relative' }, 'Unggah logo', el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) {
            var fl = e.target.files[0]; if (!fl) return;
            Promise.all([compressLogo(fl), compressDocLogo(fl)]).then(function (u) { c.logo = u[0]; c.logoDoc = u[1]; logoPrev.innerHTML = unitLogo(c, 'code'); }).catch(function (er) { toast(er.message, 'err'); });
          } })), ' ', el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { c.logo = ''; c.logoDoc = ''; logoPrev.innerHTML = unitLogo(c, 'code'); } }, 'Hapus logo'),
          el('div', { class: 'row mt' }, el('span', { class: 'sm muted' }, 'Warna'), el('input', { type: 'color', value: c.color || '#8b2e2e', style: 'width:60px;height:36px;padding:2px', oninput: function (e) { c.color = e.target.value; logoPrev.innerHTML = unitLogo(c, 'code'); } })))),
        storage,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Status'), el('select', { onchange: function (e) { c.status = e.target.value; } }, el('option', { value: 'active', selected: c.status !== 'disabled' }, 'Aktif'), el('option', { value: 'disabled', selected: c.status === 'disabled' }, 'Nonaktif'))));
      drawExtra();
      var closeEd = null;
      if (c.id && c.sheetId && c.driveFolderId && c.type !== 'usaha') storage.after(el('button', { class: 'btn soft block mb', type: 'button', onclick: function () { if (closeEd) closeEd(); Router.go('pindah/' + c.id); } }, icEl('refresh', 'sm'), ' Pindah penyimpanan'));   // update-99
      closeEd = modal({ title: c.id ? 'Ubah perusahaan' : 'Perusahaan / unit baru', body: f, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (close, ev) {
        var b = ev.currentTarget; busy(b, true);
        API.call('company.save', c).then(function (r) {
          close(); toast(r.storage ? (c.type === 'pusat' ? 'Tersimpan. Penyimpanan keuangan terhubung.' : 'Tersimpan. Tab disiapkan di Spreadsheet unit.') : 'Tersimpan', 'ok'); load(); Sync.run(true).catch(function () {});
        }).catch(function (e) { busy(b, false); toast(e.message, 'err'); });
      } }] });
    }
    if (st.users) paint(); load();
  }
};

/* ================= Pengaturan ================= */
var PageSettings = {
  keep: true, live: false,
  render: function (v) {
    var st = v._st = v._st || { tab: 'umum' };
    var tabs = [['umum', 'Umum'], ['tema', 'Tema'], ['libur', 'Hari libur'], ['kat', 'Kategori'], ['sesi', 'Sesi'], ['galat', 'Galat'], ['cadangan', 'Cadangan'], ['log', 'Log']];
    v.innerHTML = '<div class="head"><h2>Pengaturan</h2></div>' + tabBarHtml(tabs, st.tab) + '<div id="sb">' + loadingHtml() + '</div>';
    var sb = $('#sb', v);
    var on = $('.tk-tabs [aria-selected=true]', v); if (on) on.parentElement.scrollLeft = on.offsetLeft - (on.parentElement.clientWidth - on.offsetWidth) / 2;   // tab terpilih selalu terlihat
    v.onclick = function (e) { var t = e.target.closest('[data-tab]'); if (!t) return; if (t.dataset.tab === 'libur') return Router.go('holidays'); st.tab = t.dataset.tab; PageSettings.render(v); };
    tabSwipe(v, ['umum', 'tema', 'kat', 'sesi', 'galat', 'cadangan', 'log'], st.tab, function (k) { st.tab = k; PageSettings.render(v); });
    var fail = function (e) { sb.innerHTML = emptyHtml('alert', e.message); };
    if (st.tab === 'umum') API.call('settings.get').then(function (s) {
      var F = [['appName', 'Nama aplikasi', 'text'], ['sessionDays', 'Sesi login berakhir setelah tidak aktif (hari)', 'number'], ['maxSessions', 'Maks. perangkat login per akun (0 = bebas, 1 = satu perangkat)', 'number'],
        ['pollSeconds', 'Interval cek perubahan (detik, min. 20)', 'number'], ['uploadMaxMB', 'Batas dokumen per pengajuan (MB)', 'number'], ['dueSoonDays', 'Monitoring "Segera berakhir" (hari sebelum jatuh tempo)', 'number'], ['archiveYears', 'Arsip: pengajuan lebih tua dari … tahun layak dipindah ke harddisk', 'number'], ['slaDays', 'Penanda waktu tunggu: pemeriksaan / Persetujuan Direktur lebih dari … hari kerja', 'number']];
      var logo = s.appLogo || '';
      sb.innerHTML = '';
      var form = el('form', { class: 'card' }, el('div', { class: 'grid2' }, F.map(function (f) { return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, f[1]), el('input', { name: f[0], type: f[2], value: s[f[0]] })); })),
        el('div', { class: 'row mb' }, el('div', { class: 'brand' }, el('span', { class: 'logo', id: 'lgp', html: '<img src="' + esc(logo || 'img/logo.png') + '">' })),
          el('label', { class: 'btn soft sm', style: 'position:relative' }, 'Unggah logo aplikasi', el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) {
            var fl = e.target.files[0]; if (fl) compressLogo(fl).then(function (u) { logo = u; $('#lgp', sb).innerHTML = '<img src="' + u + '">'; }).catch(function (er) { toast(er.message, 'err'); });
          } })), el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { logo = ''; $('#lgp', sb).innerHTML = '<img src="img/logo.png">'; } }, 'Pakai logo bawaan')),
        el('dl', { class: 'kv', html: '<dt>Firebase (push Android)</dt><dd>' + (s.fcmConfigured ? 'Terkonfigurasi' : 'Belum — isi Script Property FCM_SERVICE_ACCOUNT') + '</dd><dt>Database pusat</dt><dd><a href="' + esc(s.dbUrl) + '" target="_blank" rel="noopener">Buka Spreadsheet</a></dd>' }),
        el('div', { class: 'row mt' }, el('button', { class: 'btn primary', type: 'submit' }, 'Simpan pengaturan'), el('button', { class: 'btn soft', type: 'button', onclick: function () { API.call('cron.run').then(function (r) { toast(r.expired + ' siklus diperbarui', 'ok'); }); } }, 'Periksa siklus jatuh tempo sekarang')));
      // spreadsheet modul (Cuti, Inventaris, modul berikutnya) — terpisah dari database proses kerja
      form.insertBefore(el('div', { class: 'fld mt' },
        el('label', { class: 'lbl' }, 'Spreadsheet modul (Cuti, Inventaris, dan modul berikutnya)'),
        el('input', { name: 'moduleDbId', value: s.moduleDbId || '', placeholder: 'https://docs.google.com/spreadsheets/d/…' }),
        s.moduleDbUrl ? el('div', { class: 'help' }, el('a', { href: s.moduleDbUrl, target: '_blank', rel: 'noopener' }, 'Buka spreadsheet modul')) :
          el('div', { class: 'help', style: 'color:var(--err)' }, s.moduleDbId ? 'Spreadsheet tidak bisa dibuka — periksa izin akses.' : 'Belum diatur — menu Cuti dan Inventaris belum bisa dipakai.')), form.lastChild);
      form.onsubmit = function (e) {
        e.preventDefault();
        var data = { appLogo: logo }; F.forEach(function (f) { data[f[0]] = form[f[0]].value; });
        if (form.moduleDbId.value.trim() !== (s.moduleDbId || '')) data.moduleDbId = form.moduleDbId.value.trim();
        API.call('settings.save', data).then(function (cfg) { DB.cfg = cfg; changed('cfg'); toast('Pengaturan tersimpan', 'ok'); if (data.moduleDbId !== undefined) PageSettings.render(v); }).catch(function (er) { toast(er.message, 'err'); });
      };
      sb.append(form);
    }).catch(fail);
    if (st.tab === 'tema') return ThemeAdmin.render(sb);
    if (st.tab === 'kat') {
      var cats = DB.categories;
      sb.innerHTML = '<div class="card"><div class="between mb"><h3 style="margin:0">Kategori layanan</h3><button class="btn primary sm" id="ak" type="button">' + ic('plus', 'sm') + ' Kategori</button></div><div class="list">' +
        (cats.length ? cats.map(function (c) { return '<div class="li" data-k="' + c.id + '"><div class="ic">' + ic('layers') + '</div><div class="grow"><div class="t">' + esc(c.name) + '</div><div class="s">Urutan ' + c.sort + '</div></div><button class="iconbtn danger" data-del="' + c.id + '" type="button">' + ic('trash', 'sm') + '</button></div>'; }).join('') : '<p class="muted">Belum ada kategori.</p>') + '</div></div>';
      var editK = function (c) {
        c = c || { name: '', sort: cats.length + 1 };
        formDlg(c.id ? 'Ubah kategori' : 'Kategori baru', [{ key: 'name', label: 'Nama', value: c.name, required: true }, { key: 'sort', label: 'Urutan', type: 'number', value: String(c.sort) }]).then(function (r) {
          if (r) API.call('category.save', Object.assign({ id: c.id }, r)).then(function () { return Sync.run(true); }).then(function () { PageSettings.render(v); }).catch(function (e) { toast(e.message, 'err'); });
        });
      };
      $('#ak', sb).onclick = function () { editK(); };
      sb.onclick = function (e) {
        var d = e.target.closest('[data-del]');
        if (d) { e.stopPropagation(); return confirmDlg('Hapus kategori?', 'Hapus').then(function (ok) { if (ok) API.call('category.delete', { id: d.dataset.del }).then(function () { return Sync.run(true); }).then(function () { PageSettings.render(v); }).catch(function (er) { toast(er.message, 'err'); }); }); }
        var k = e.target.closest('[data-k]'); if (k) editK(cats.find(function (c) { return c.id === k.dataset.k; }));
      };
    }
    if (st.tab === 'sesi') API.call('session.list').then(function (list) {
      var icn = { android: 'chat', windows: 'grid', web: 'search' };
      sb.innerHTML = '<div class="card"><div class="between mb"><h3 style="margin:0">' + list.length + ' sesi aktif</h3><button class="btn danger sm" id="all" type="button">Logout semua (kecuali saya)</button></div><div class="list">' +
        list.map(function (s) {
          return '<div class="li" style="cursor:default"><div class="ic">' + ic(s.platform === 'android' ? 'chat' : s.platform === 'windows' ? 'grid' : 'search') + '</div><div class="grow"><div class="t">' + esc(s.name || s.username) + ' <span class="muted sm">@' + esc(s.username) + ' · ' + esc(s.role) + '</span>' + (s.current ? ' <span class="st st-Selesai">sesi ini</span>' : '') + '</div>' +
            '<div class="s">' + esc(s.platform) + ' · aktif ' + ago(s.lastSeen) + ' · login ' + fmtDate(s.createdAt) + ' · berakhir ' + fmtDate(s.expiresAt) + '</div></div>' +
            (s.current ? '' : '<button class="btn danger sm" data-sid="' + esc(s.sid) + '" type="button">Cabut</button>') + '</div>';
        }).join('') + '</div></div>';
      $('#all', sb).onclick = function () { confirmDlg('Keluarkan semua pengguna lain dari semua perangkat?', 'Logout semua').then(function (ok) { if (ok) API.call('session.revoke', { all: true }).then(function (r) { toast(r.revoked + ' sesi dicabut', 'ok'); PageSettings.render(v); }); }); };
      sb.onclick = function (e) { var b = e.target.closest('[data-sid]'); if (b) API.call('session.revoke', { sid: b.dataset.sid }).then(function () { toast('Sesi dicabut', 'ok'); PageSettings.render(v); }); };
    }).catch(fail);
    if (st.tab === 'galat') return Health.errors(sb, fail);
    if (st.tab === 'cadangan') return Health.backups(sb, fail);
    if (st.tab === 'log') API.call('logs.list').then(function (list) {
      sb.innerHTML = '<div class="card scroll-x"><table class="tbl"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Detail</th></tr></thead><tbody>' +
        list.map(function (l) { return '<tr><td class="sm">' + fmtDate(l.ts, true) + '</td><td>' + esc(l.user) + '</td><td><code class="k">' + esc(l.action) + '</code></td><td class="sm">' + esc(l.detail) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }).catch(fail);
  }
};


/* ================= Arsip (backup ke harddisk) — Superadmin ================= */
/* ================= Galat & Cadangan (update-95, Pengaturan) ================= */
var Health = {
  who: function (r) { var x = ROLES.find(function (k) { return k[0] === r; }); return x ? x[1] : r; },
  ver: function (v) { return /^\d{9,}$/.test(v) ? fmtDate(Number(v) * 1000, true) : v; },
  errors: function (sb, fail) {
    return API.call('err.list').then(function (list) {
      sb.innerHTML = '';
      var box = el('div', { class: 'tk-body' }); sb.append(box);
      if (!list.length) { box.innerHTML = emptyHtml('check', 'Tidak ada galat', { tone: 'ok', sub: 'Kerusakan di aplikasi tercatat otomatis di sini' }); return; }
      box.append(el('div', { class: 'tk-list' }, list.map(function (r) {
        var info = [r.src === 'server' ? 'Server' : 'Aplikasi', r.page, r.n + ' kali' + (r.users ? ', ' + r.users + ' orang' : '')].filter(Boolean).join(' · ');
        var text = ['Galat PSCorp: ' + r.msg, 'Sumber: ' + (r.src === 'server' ? 'server' : 'aplikasi') + ', ' + r.page, 'Letak: ' + (r.at || '-'), 'Jumlah: ' + r.n + ' kali, ' + r.users + ' orang', 'Pertama: ' + fmtDate(r.firstAt, true) + ', terakhir: ' + fmtDate(r.lastAt, true), 'Terakhir oleh: ' + (r.role ? Health.who(r.role) : '-'), 'Perangkat: ' + (r.device || '-'), 'Versi: ' + (r.ver ? Health.ver(r.ver) : '-')].join('\n');
        return el('div', { class: 'tk-card', style: 'cursor:default' }, el('div', { class: 'tk-t', style: 'overflow-wrap:anywhere' }, r.msg), el('div', { class: 'tk-s' }, info), (r.names || []).length ? el('div', { class: 'tk-s' }, 'Dialami ' + r.names.join(', ') + (r.users > r.names.length ? ', dan ' + (r.users - r.names.length) + ' lainnya' : '')) : null,
          el('div', { class: 'tk-meta' }, 'Terakhir ' + fmtDate(r.lastAt, true) + (r.device ? ' · ' + r.device : '')),
          el('div', { class: 'row', style: 'gap:8px' }, el('button', { class: 'btn soft sm', type: 'button', onclick: function () { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Rincian galat disalin', 'ok'); }).catch(function () { modal({ title: 'Rincian galat', body: el('textarea', { rows: 9, readonly: true }, text), actions: [{ label: 'Tutup' }] }); }); } }, 'Salin'),
            el('button', { class: 'btn sm', type: 'button', onclick: function (e) { var b = e.currentTarget; busy(b, true); API.call('err.delete', { ids: [r.id] }).then(function () { b.closest('.tk-card').remove(); if (!box.querySelector('.tk-card')) Health.errors(sb, fail); }).catch(function (x) { busy(b, false); toast(x.network ? 'Butuh sinyal' : x.message, 'err'); }); } }, 'Sudah diperbaiki')));
      })));
    }).catch(fail);
  },
  backups: function (sb, fail) {
    return API.call('backup.list').then(function (d) {
      sb.innerHTML = '';
      var box = el('div', { class: 'tk-body' }), st = el('div', { class: 'note', hidden: true }); sb.append(box);
      var go = function (start, b) {
        if (b) busy(b, true); st.hidden = false; st.textContent = 'Membuat cadangan…';
        var bad = 0, step = function (s) { return API.call('backup.run', s ? { start: 1 } : {}, 300000).then(function (r) { bad = 0; if (r.done) return; st.textContent = 'Membuat cadangan ' + Math.min(r.i + 1, r.n) + ' dari ' + r.n; return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { return step(); }); }, function (e) { if (e.network && ++bad < 5) return new Promise(function (ok) { setTimeout(ok, 5000); }).then(function () { return step(); }); throw e; }); };
        step(start).then(function () { toast('Cadangan selesai', 'ok'); }).catch(function (e) { toast(e.network ? 'Sinyal terputus. Cadangan dilanjutkan server.' : e.message, 'err'); }).finally(function () { if (document.body.contains(box)) Health.backups(sb, fail); });
      };
      box.append(el('button', { class: 'btn primary block', type: 'button', disabled: !!d.run, onclick: function (e) { go(true, e.currentTarget); } }, 'Cadangkan sekarang'), st);
      if (d.url) box.append(PageReset.link(d.url, 'Buka folder cadangan'));
      if (d.run) { st.hidden = false; st.textContent = 'Cadangan sedang dibuat, ' + d.run.i + ' dari ' + d.run.n + ' selesai.'; }
      if (!d.rows.length) { box.append(el('div', { html: emptyHtml('archive', 'Belum ada catatan cadangan', { sub: 'Cadangan otomatis berjalan setiap Minggu' }) })); return; }
      box.append(el('div', { class: 'tk-list' }, d.rows.map(function (r) {
        var bad = r.items.filter(function (x) { return x[1]; }), good = r.items.filter(function (x) { return !x[1]; }).map(function (x) { return x[0]; });
        return el('div', { class: 'tk-card', style: 'cursor:default' }, el('div', { class: 'tk-top' }, el('div', { class: 'grow' }, el('div', { class: 'tk-t' }, fmtDate(r.at, true)), el('div', { class: 'tk-s' }, r.ok + ' dari ' + r.total + ' berhasil · ' + (r.by || 'Otomatis'))), el('div', { class: 'tk-bd', html: bad.length ? stChip('Gagal', bad.length + ' gagal') : stChip('Selesai', 'Lengkap') })),
          bad.map(function (x) { return el('div', { class: 'note err' }, el('b', null, x[0]), el('div', { class: 'sm' }, x[1])); }), good.length ? el('div', { class: 'tk-meta' }, good.join(', ')) : null);
      })));
    }).catch(fail);
  }
};

/* ================= Bersihkan Data (update-93, Superadmin) ================= */
var WIPE_TYPES = [['req', 'Pengajuan'], ['so', 'Pesanan Support'], ['clean', 'Checklist GA'], ['dmg', 'Laporan kerusakan'], ['info', 'Informasi'], ['event', 'Kegiatan'], ['leave', 'Cuti & izin']];
var PageWipe = {
  live: false,
  st: { type: 'req', ym: 0, sel: {}, data: null },
  ymTxt: function (n) { return BULAN_L[n % 100 - 1] + ' ' + Math.floor(n / 100); },
  render: function (v) {
    var st = PageWipe.st;
    if (!v.firstElementChild) v.innerHTML = loadingHtml();
    var type = st.type;
    return API.call('wipe.list', { type: type, ym: st.ym }, 120000).then(function (d) { if (st.type !== type) return; st.data = d; st.ym = d.ym; st.sel = {}; PageWipe.draw(v); })
      .catch(function (e) { v.innerHTML = emptyHtml('alert', e.network ? 'Butuh sinyal untuk membuka menu ini' : e.message); });
  },
  draw: function (v) {
    var st = PageWipe.st, d = st.data, free = d.rows.filter(function (r) { return !r.lock; }), lock = d.rows.filter(function (r) { return r.lock; });
    var ids = function () { return free.filter(function (r) { return st.sel[r.id]; }).map(function (r) { return r.id; }); };
    var reload = function () { v.innerHTML = ''; PageWipe.render(v); };
    v.innerHTML = '';
    var typ = el('select', { 'aria-label': 'Jenis data', onchange: function (e) { st.type = e.target.value; st.ym = 0; reload(); } }, WIPE_TYPES.map(function (t) { return el('option', { value: t[0], selected: t[0] === st.type }, t[1]); }));
    var mon = el('select', { 'aria-label': 'Bulan', disabled: !d.months.length, onchange: function (e) { st.ym = Number(e.target.value); reload(); } }, d.months.length ? d.months.map(function (m) { return el('option', { value: m.ym, selected: m.ym === d.ym }, PageWipe.ymTxt(m.ym) + ' (' + m.n + ')'); }) : el('option', null, '-'));
    v.append(el('div', { class: 'card' }, el('div', { class: 'grid2' }, el('div', { class: 'fld', style: 'margin:0' }, el('label', { class: 'lbl' }, 'Jenis data'), typ), el('div', { class: 'fld', style: 'margin:0' }, el('label', { class: 'lbl' }, 'Bulan'), mon))));
    var body = el('div', { class: 'tk-body' }); v.append(body);
    var rs = el('a', { class: 'btn soft block', href: '#/reset' }, 'Reset semua data');
    if (!d.rows.length) { body.innerHTML = emptyHtml('trash', 'Belum ada data yang bisa dibersihkan', { sub: 'Hanya data sampai ' + PageWipe.ymTxt(d.limit) }); body.append(rs); return; }
    var all = el('input', { type: 'checkbox', onchange: function (e) { free.forEach(function (r) { st.sel[r.id] = e.target.checked && !r.warn; }); upd(); } }), btn = el('button', { class: 'btn danger block', type: 'button', onclick: function () { PageWipe.ask(v, ids()); } });
    var boxes = {};
    var upd = function () {
      var n = ids().length, auto = free.filter(function (r) { return !r.warn; }).length;
      free.forEach(function (r) { boxes[r.id].checked = !!st.sel[r.id]; });
      all.checked = auto > 0 && free.every(function (r) { return r.warn || st.sel[r.id]; });
      btn.textContent = n ? 'Hapus ' + n + ' data' : 'Hapus'; btn.disabled = !n;
    };
    var row = function (r, box) { return el(box ? 'label' : 'div', { class: 'tk-card', style: box ? '' : 'cursor:default' }, el('div', { class: 'tk-top' }, box, el('div', { class: 'grow' }, el('div', { class: 'tk-t' }, r.t), el('div', { class: 'tk-s' }, r.s), el('div', { class: 'tk-meta' }, r.d)), r.lock || r.warn ? el('div', { class: 'tk-bd', html: stChip(r.lock ? 'Dibatalkan' : 'Menunggu', r.lock || r.warn) }) : null)); };
    if (free.length) {
      body.append(el('div', { class: 'tk-sec' }, el('h2', null, 'Bisa dihapus'), el('span', null, String(free.length))));
      body.append(el('label', { class: 'opt', style: 'margin:0' }, all, el('span', null, 'Pilih semua')));
      body.append(el('div', { class: 'tk-list' }, free.map(function (r) { return row(r, boxes[r.id] = el('input', { type: 'checkbox', onchange: function (e) { st.sel[r.id] = e.target.checked; upd(); } })); })), btn);
      upd();
    }
    if (lock.length) body.append(el('div', { class: 'tk-sec' }, el('h2', null, 'Belum bisa dihapus'), el('span', null, String(lock.length))), el('div', { class: 'tk-list' }, lock.map(function (r) { return row(r, null); })));
    body.append(rs);
  },
  /** Tawaran Excel dulu; bila unduhan gagal, tidak ada yang dihapus. */
  ask: function (v, ids) {
    var st = PageWipe.st; if (!ids.length) return;
    modal({ title: 'Unduh Excel dulu sebelum dihapus?', body: el('p', { class: 'cmsg' }, 'Catatannya bisa disimpan dalam Excel. Foto dan berkas tidak ikut.'), actions: [{ label: 'Lewati', onClick: function (c) { c(); PageWipe.confirm(v, ids, false); } },
      { label: 'Unduh Excel', cls: 'primary', onClick: function (c, ev) {
        var b = ev.currentTarget; busy(b, true);
        API.call('wipe.export', { type: st.type, ids: ids, ym: st.ym }, 300000).then(function (f) { return saveB64Parts([f.data], f.name, f.mime); }).then(function () { c(); PageWipe.confirm(v, ids, true); })
          .catch(function (e) { busy(b, false); toast(e.network ? 'Unduhan gagal, tidak ada yang dihapus. Periksa sinyal.' : e.message, 'err'); });
      } }] });
  },
  confirm: function (v, ids, saved) {
    var st = PageWipe.st, word = st.data.word, name = WIPE_TYPES.find(function (t) { return t[0] === st.type; })[1];
    var inp = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'aria-label': 'Ketik ' + word });
    var also = { req: 'Dokumen, checklist, riwayat, chat, siklus, dan pesanan pengirimannya ikut terhapus. Tagihan tetap ada.', so: 'Foto, riwayat, dan chat pesanan ikut terhapus.', event: 'Daftar hadirnya ikut terhapus.', info: 'Lampirannya ikut terhapus.' }[st.type];
    var body = el('div', null, el('div', { class: 'note dz-note' }, icEl('alert', 'sm'), ' ', el('b', null, ids.length + ' data ' + name + ' (' + PageWipe.ymTxt(st.ym) + ')'), ' dihapus permanen dan hilang dari rekap semua unit.' + (also ? ' ' + also : '')),
      saved ? el('div', { class: 'note mt' }, 'Pastikan berkas Excel sudah bisa dibuka.') : null,
      el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, 'Ketik ', el('b', null, word), ' untuk konfirmasi'), inp));
    modal({ title: 'Hapus permanen?', body: body, actions: [{ label: 'Batal' }, { label: 'Hapus permanen', cls: 'btn-dz', onClick: function (c) { c(); PageWipe.run(v, ids, inp.value.trim()); } }] });
    var ok = $$('#modalRoot .mback:last-child .mact .btn').pop(), check = function () { ok.disabled = inp.value.trim().toUpperCase() !== word; };
    inp.oninput = check; check();
  },
  run: function (v, ids, word) {
    var st = PageWipe.st, max = st.data.max, type = st.type, left = ids.slice(), n = 0, t = el('p', { class: 'cmsg' }), close = function () {}, say = function () { t.textContent = n + ' dari ' + ids.length + ' data terhapus. Jangan tutup aplikasi.'; };
    say();
    var m = modal({ mini: true, sticky: true, title: 'Menghapus…', body: el('div', null, t, el('div', { html: loadingHtml() })) }); if (typeof m === 'function') close = m;
    var step = function () {
      if (!left.length) return Promise.resolve();
      var part = left.slice(0, max), op = 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
      // sinyal putus: perintah yang sama dikirim ulang (opId sama, tidak dobel)
      var send = function (k) { return API.call('wipe.run', { opId: op, type: type, ids: part, word: word }, 300000).catch(function (e) { if (k > 0 && (e.network || e.code === 'BUSY')) return new Promise(function (r) { setTimeout(r, 4000); }).then(function () { return send(k - 1); }); throw e; }); };
      return send(5).then(function (r) {
        left = left.slice(part.length); n += r.done.length; say();
        r.done.forEach(function (id) { if (type === 'req') { delete DB.requests[id]; LS.del('det_' + id); } if (type === 'so') { delete DB.orders[id]; LS.del('so_' + id); } });
        return step();
      });
    };
    Promise.resolve().then(step).then(function () { toast(n + ' data dihapus permanen' + (n < ids.length ? ', ' + (ids.length - n) + ' dilewati karena berubah' : ''), 'ok'); })
      .catch(function (e) { toast((n ? n + ' data terhapus, sisanya belum. ' : 'Belum ada yang terhapus. ') + (e.network ? 'Periksa sinyal.' : e.message), 'err'); })
      .finally(function () { close(); if (type === 'req') changed('requests'); if (type === 'so') changed('orders'); Sync.run().catch(function () {}); PageWipe.render(v); });
  }
};

/* ================= Reset Data (update-94, Superadmin) ================= */
var PageReset = {
  live: false,
  render: function (v) {
    v.innerHTML = loadingHtml();
    return API.call('reset.info', {}, 120000).then(function (d) { PageReset.draw(v, d); }).catch(function (e) { v.innerHTML = emptyHtml('alert', e.network ? 'Butuh sinyal untuk membuka menu ini' : e.message); });
  },
  draw: function (v, d) {
    var list = function (t, l) { var c = dtCard(t, null); c.append(el('div', { class: 'dt-pad' }, el('div', { class: 'sm', style: 'white-space:pre-line;line-height:1.7;padding-top:10px' }, l.join('\n')))); return c; };
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left', 'sm'), onclick: function () { Router.go('wipe'); } }), el('h2', null, 'Reset data')));
    var col = el('div', { class: 'tk-body' }); v.append(col);
    if (d.phase) col.append(el('div', { class: 'note warn' }, 'Reset sebelumnya belum selesai.'));
    col.append(list('Dihapus', ['Pengajuan, riwayat, checklist, siklus, dokumen keluar', 'Pesanan Support dan perjalanan', 'Chat, notifikasi, informasi, kegiatan, kehadiran', 'Cuti, laporan GA, laporan kerusakan', 'Tagihan, nomor invoice, Keuangan Internal', 'Daftar klien, keranjang, log']),
      list('Tetap', ['Organisasi, akun, password, tanda tangan', 'Layanan beserta isian dan syaratnya', 'Pengaturan, tema, hari libur, rekening', 'Kendaraan, form area GA, Inventaris', 'Dokumen dan file di Drive']));
    if (d.last) { var c = dtCard('Reset terakhir', null); c.append(dtKv([['Waktu', fmtDate(d.last.at, true)], ['Salinan', d.last.n + ' spreadsheet']])); col.append(c, PageReset.link(d.last.url)); }
    col.append(el('button', { class: 'btn danger block', type: 'button', onclick: function () { if (d.phase) PageReset.run(v, d); else PageReset.ask(v, d); } }, d.phase ? 'Lanjutkan reset' : 'Reset semua data'));
  },
  link: function (url, label) { return el('a', { class: 'btn soft block', href: url, target: '_blank', rel: 'noopener', onclick: function (e) { if (Native.available) { e.preventDefault(); Native.call('openExternal', { url: url }); } } }, label || 'Buka folder salinan'); },
  ask: function (v, d) {
    var pw = el('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Password Superadmin' }), w = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false, 'aria-label': 'Ketik ' + d.word });
    modal({ title: 'Reset semua data?', body: el('div', null, el('div', { class: 'note dz-note' }, icEl('alert', 'sm'), ' Data pekerjaan ', el('b', null, 'semua unit'), ' dihapus permanen. Aplikasi terkunci selama proses. ' + d.sheets + ' spreadsheet disalin dulu, dan reset batal bila ada salinan yang gagal.'),
      el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, 'Password Superadmin'), pw), el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Ketik ', el('b', null, d.word), ' untuk konfirmasi'), w)),
    actions: [{ label: 'Batal' }, { label: 'Reset', cls: 'btn-dz', onClick: function (c, ev) {
      var b = ev.currentTarget; busy(b, true);
      API.call('reset.start', { password: pw.value, word: w.value }, 120000).then(function (s) { c(); PageReset.run(v, s); }).catch(function (e) { busy(b, false); check(); toast(e.network ? 'Butuh sinyal untuk mereset' : e.message, 'err'); });
    } }] });
    var ok = $$('#modalRoot .mback:last-child .mact .btn').pop(), check = function () { ok.disabled = !pw.value || w.value.trim().toUpperCase() !== d.word; };
    pw.oninput = w.oninput = check; check();
  },
  run: function (v, s) {
    var t = el('p', { class: 'cmsg' }), close = modal({ mini: true, sticky: true, title: 'Mereset data…', body: el('div', null, t, el('div', { html: loadingHtml() })) });
    var say = function (x) { t.textContent = (x.phase === 'hapus' ? 'Menghapus data ' : 'Membuat salinan ') + Math.min(x.i + 1, x.n) + ' dari ' + x.n + '. Jangan tutup aplikasi.'; };
    say(s);
    var bad = 0, step = function () {
      return API.call('reset.step', {}, 300000).then(function (x) { bad = 0; if (x.phase === 'selesai') return x; say(x); return step(); }, function (e) {
        if ((e.network || e.code === 'BUSY') && ++bad < 8) return new Promise(function (r) { setTimeout(r, 5000); }).then(step);   // posisi terakhir tersimpan di server
        // sinyal putus tepat di langkah terakhir: server sudah selesai
        if (e.code === 'STATE') return API.call('reset.info').then(function (i) { if (i.last && Date.now() - i.last.at < 36e5) return { last: i.last }; throw e; });
        throw e;
      });
    };
    Promise.resolve().then(step).then(function (x) {
      close(); toast('Reset selesai', 'ok'); Sync.run(true).catch(function () {}); PageReset.render(v);
      modal({ title: 'Reset selesai', body: el('div', null, el('p', { class: 'cmsg' }, x.last.n + ' spreadsheet sudah disalin. Data mulai dari awal.'), PageReset.link(x.last.url)), actions: [{ label: 'Tutup', cls: 'primary' }] });
    }).catch(function (e) { close(); PageReset.render(v); modal({ title: 'Reset belum berhasil', body: el('p', { class: 'cmsg' }, e.network ? 'Sinyal terputus. Buka halaman ini lagi lalu tekan Lanjutkan.' : e.message), actions: [{ label: 'Tutup', cls: 'primary' }] }); });
  }
};

/* ================= Pindah penyimpanan unit (update-99, khusus Superadmin) ================= */
var PageMove = {
  live: false,
  render: function (v, params) {
    var id = params[0]; v.innerHTML = loadingHtml();
    return API.call('pindah.info', { id: id }, 120000).then(function (d) { PageMove.draw(v, d); }).catch(function (e) { v.innerHTML = emptyHtml('alert', e.network ? 'Butuh sinyal untuk membuka menu ini' : e.message); });
  },
  draw: function (v, d) {
    var j = d.job, mine = j.unit === d.id, col = el('div', { class: 'dt-col bl-form' });
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left', 'sm'), onclick: function () { Router.go('org'); } }), el('h2', null, 'Pindah penyimpanan')), col);
    if (mine && j.phase) { var box = el('div', { class: 'dt-col' }); col.append(box); PageMove.status(v, box, d, j); if (j.phase === 'berkas') return; }
    if (j.phase === 'berkas') return col.append(el('div', { class: 'note warn' }, 'Dokumen ' + j.name + ' masih disalin. Unit lain bisa dipindah setelah selesai.'));
    if (j.phase === 'gagal') { if (!mine) col.append(el('div', { class: 'note warn' }, 'Masih ada dokumen ' + j.name + ' yang gagal disalin. Selesaikan dulu di unit itu.')); return; }
    var src = (d.old ? [['lama', 'Spreadsheet lama']] : []).concat(d.backups.map(function (b) { return [b.id, 'Cadangan ' + fmtDate(new Date(b.day + 'T00:00:00').getTime())]; }));
    if (!src.length) src = [['server', d.type === 'pusat' ? 'Mulai dari kosong' : 'Data di server']];
    if (!d.old) col.append(el('div', { class: 'note warn' }, 'Spreadsheet lama tidak bisa dibuka.' + (src[0][0] === 'server' ? (d.type === 'pusat' ? ' Cadangannya juga tidak ada, jadi data keuangan mulai dari kosong.' : ' Belum ada cadangan, jadi isian dan riwayatnya tidak ikut.') : ' Perubahan setelah tanggal cadangan bisa tidak lengkap.')));
    var val = { id: d.id, src: d.old ? '' : src[0][0] }, inp = function (k, label, ph) { return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), el('input', { type: 'url', autocomplete: 'off', placeholder: ph, 'aria-label': label, oninput: function (e) { val[k] = e.target.value.trim(); } })); };
    col.append(el('div', { class: 'card' }, el('div', { class: 'between mb' }, el('h3', { style: 'margin:0' }, d.name), el('span', { class: 'sm muted' }, d.mail || '')),
      inp('sheetId', 'Spreadsheet baru (kosong)', 'https://docs.google.com/spreadsheets/d/…'), inp('driveFolderId', 'Folder Google Drive baru', 'https://drive.google.com/drive/folders/…'), inp('storeUrl', 'Tautan Penyimpan Unit baru', 'https://script.google.com/macros/s/…/exec'),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Salin data dari'), el('select', { 'aria-label': 'Salin data dari', onchange: function (e) { val.src = e.target.value === 'lama' ? '' : e.target.value; } }, src.map(function (x) { return el('option', { value: x[0] }, x[1]); }))),
      el('div', { class: 'help' }, 'Bagikan Spreadsheet dan folder baru sebagai Editor ke ' + d.owner + '.')),
      el('button', { class: 'btn primary block', type: 'button', onclick: function () {
        if (!val.sheetId || !val.driveFolderId || (d.store && !val.storeUrl)) return toast('Isi tautan yang baru', 'err');
        PageMove.ask(v, d, val);
      } }, 'Pindahkan'));
  },
  ask: function (v, d, val) {
    var pw = el('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Password Superadmin' });
    modal({ title: 'Pindahkan ' + d.name + '?', body: el('div', null, el('p', { class: 'cmsg', style: 'margin-top:0' }, (!val.src ? '' : val.src !== 'server' ? 'Data unit kembali ke isi cadangan' + (d.type === 'pusat' ? '. ' : ', lalu dilengkapi dari data server. ') : d.type === 'pusat' ? 'Data keuangan mulai dari kosong. ' : 'Data unit disusun dari data server. ') + 'Aplikasi terkunci sebentar selama Spreadsheet disalin. Dokumennya menyusul di belakang layar. Yang lama tidak dihapus.'), el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Password Superadmin'), pw)),
      actions: [{ label: 'Batal' }, { label: 'Pindahkan', cls: 'primary', onClick: function (c) {
        if (!pw.value) return toast('Isi password', 'err');
        val.password = pw.value; c(); PageMove.start(v, d, val);
      } }] });
  },
  start: function (v, d, val) {
    var close = modal({ mini: true, sticky: true, title: 'Menyalin Spreadsheet…', body: el('div', null, el('p', { class: 'cmsg' }, 'Jangan tutup aplikasi.'), el('div', { html: loadingHtml() })) });
    API.call('pindah.start', val, 360000).then(function () { toast('Spreadsheet sudah dipindah', 'ok'); }, function (e) {
      if (!e.network) throw e;   // sinyal putus: server tetap bekerja, periksa hasilnya
      return new Promise(function (r) { setTimeout(r, 5000); }).then(function () { return API.call('pindah.info', { id: d.id }, 120000); }).then(function (x) { if (x.job.unit !== d.id || Date.now() - x.job.at > 6e5) throw e; });
    }).then(function () { close(); PageMove.render(v, [d.id]); Sync.run(true).catch(function () {}); })
      .catch(function (e) { close(); modal({ title: 'Belum dipindahkan', body: el('p', { class: 'cmsg' }, e.network ? 'Sinyal terputus. Buka halaman ini lagi untuk melihat hasilnya.' : e.message), actions: [{ label: 'Tutup', cls: 'primary' }] }); });
  },
  status: function (v, box, d, j) {
    var n = j.n, done = j.total - n.antre, run = j.phase === 'berkas', c = dtCard(run ? 'Menyalin dokumen' : 'Pemindahan terakhir', done + ' dari ' + j.total), safe = j.phase === 'selesai' && !n.hilang;
    box.innerHTML = '';
    c.append(el('div', { class: 'dt-pad', style: 'padding-top:10px' }, el('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': j.total, 'aria-valuenow': done }, el('i', { style: 'width:' + (j.total ? Math.round(done * 100 / j.total) : 100) + '%' }))),
      dtKv([['Mulai', fmtDate(j.at, true)], ['Selesai', j.doneAt && !run ? fmtDate(j.doneAt, true) : '-'], ['Data dari', !j.src ? 'Spreadsheet lama' : j.src === 'server' ? (d.type === 'pusat' ? 'Mulai dari kosong' : 'Data di server') : 'Cadangan ' + fmtDate(new Date(j.src + 'T00:00:00').getTime())], ['Baris Spreadsheet', String(j.rows)], ['Dokumen tersalin', String(n.ok)], ['Akun lama', j.mail || '-'], ['Akun baru', j.newMail || '-']]));
    box.append(c);
    if (run) box.append(el('div', { class: 'note' + (j.warn ? ' warn' : '') }, j.warn ? 'Tertahan: ' + String(j.warn).replace(/\.\s*$/, '') + '. Dicoba lagi otomatis.' : 'Halaman ini boleh ditutup. Penyalinan berlanjut sendiri. Jangan tutup akun lama dulu.'));
    else box.append(el('div', { class: 'note ' + (safe ? 'ok' : 'warn') }, safe ? 'Semua dokumen sudah tersalin. Akun lama aman ditutup.' : n.gagal ? 'Jangan tutup akun lama. Ada dokumen yang gagal disalin.' : n.hilang + ' dokumen tidak ikut tersalin. Periksa dulu sebelum menutup akun lama.'));
    if (j.bad.length) { var b = dtCard('Perlu diperiksa', String(n.gagal + n.hilang)); b.append(el('div', { class: 'dt-docs' }, j.bad.map(function (x) { return el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }), el('div', { class: 'grow' }, el('b', null, x.name), el('small', null, x.err))); }))); box.append(b); }
    if (!run && j.bad.length) box.append(el('button', { class: 'btn soft block', type: 'button', onclick: function (e) { var t = e.currentTarget; busy(t, true); API.call('pindah.retry').then(function () { return PageMove.render(v, [d.id]); }).catch(function (er) { busy(t, false); toast(er.message, 'err'); }); } }, icEl('refresh', 'sm'), ' Ulangi yang gagal'));
    if (run ? j.warn : n.gagal) box.append(el('button', { class: 'btn ghost block', type: 'button', onclick: function () {
      modal({ title: 'Lewati sisanya?', body: el('p', { class: 'cmsg' }, (n.antre + n.gagal) + ' dokumen tidak disalin dan hanya ada di akun lama. Unit ini bisa dipindah lagi setelahnya.'), actions: [{ label: 'Batal' }, { label: 'Lewati', cls: 'danger', onClick: function (c) {
        c(); API.call('pindah.skip').then(function () { return PageMove.render(v, [d.id]); }).catch(function (e) { toast(e.message, 'err'); });
      } }] });
    } }, 'Lewati sisanya'));
    if (!run) return;
    setTimeout(function next() {
      if (!box.isConnected || v.hidden) return;
      if (document.hidden) return setTimeout(next, 5000);
      API.call('pindah.step', {}, 300000).then(function (x) { if (!box.isConnected) return; if (x.phase === 'berkas') PageMove.status(v, box, d, x); else PageMove.render(v, [d.id]); })
        .catch(function (e) { if (box.isConnected && (e.network || e.code === 'BUSY')) PageMove.status(v, box, d, j); });
    }, j.warn ? 20000 : 1500);
  }
};

var PageArchive = {
  st: { tab: 'eligible', sel: {}, data: null, q: '' },
  render: function (v) {
    var st = PageArchive.st;
    v.innerHTML = '<div class="head"><h2>Arsip</h2></div>' + loadingHtml();
    API.call('archive.list').then(function (d) { st.data = d; PageArchive.draw(v); }).catch(function (e) { v.innerHTML = emptyHtml('alert', e.network ? 'Menu Arsip butuh sinyal.' : e.message); });
  },
  draw: function (v) {
    var st = PageArchive.st, d = st.data;
    var tabs = [['eligible', 'Layak diarsip', d.eligible], ['ready', 'Siap backup', d.ready], ['archived', 'Sudah diarsip', d.archived]];
    var list = (tabs.find(function (t) { return t[0] === st.tab; }) || tabs[0])[2];
    var q = st.q.toLowerCase();
    var rows = list.filter(function (r) { return !q || (r.code + ' ' + r.clientName + ' ' + r.serviceName + ' ' + r.unit + ' ' + r.archiveLabel).toLowerCase().indexOf(q) >= 0; });
    var selIds = function () { return rows.filter(function (r) { return st.sel[r.id]; }).map(function (r) { return r.id; }); };
    var selSize = function () { return rows.filter(function (r) { return st.sel[r.id]; }).reduce(function (a, r) { return a + r.size; }, 0); };
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('h2', null, 'Arsip'), el('div', { class: 'grow' }), el('button', { class: 'btn soft sm', type: 'button', html: ic('refresh', 'sm') + ' Muat ulang', onclick: function () { st.sel = {}; PageArchive.render(v); } })));
    var tb = el('div', { html: tabBarHtml(tabs.map(function (t) { return [t[0], t[1], t[2].length]; }), st.tab) }).firstChild;
    tb.onclick = function (e) { var b = e.target.closest('[data-tab]'); if (b) { st.tab = b.dataset.tab; st.sel = {}; PageArchive.draw(v); } };
    v.append(tb);
    tabSwipe(v, ['eligible', 'ready', 'archived'], st.tab, function (k) { st.tab = k; st.sel = {}; PageArchive.draw(v); });
    var info = {
      eligible: 'Pengajuan Tidak Aktif / Ditolak / Dibatalkan (lebih dari 30 hari), atau yang lebih dari ' + d.years + ' tahun dan sudah tidak berjalan. Pilih lalu pindahkan ke folder "Siap Backup".',
      ready: 'File sudah dipindah ke folder "PSCorp - Siap Backup" (per unit / tahun / klien / kode, lengkap dengan INFO.txt). Unduh folder itu ke harddisk lewat Google Drive, lalu tandai "Sudah dibackup" agar ruang Drive kembali.',
      archived: 'File sudah ada di harddisk dan dihapus dari Drive. Data pengajuan, riwayat, dan surat checklist tetap ada di aplikasi.'
    }[st.tab];
    var card = el('div', { class: 'card' });
    if (st.tab === 'ready' && d.folderUrl) card.append(el('a', { class: 'btn soft sm mb', href: d.folderUrl, target: '_blank', rel: 'noopener', html: ic('folder', 'sm') + ' Buka folder Siap Backup di Google Drive',
      onclick: function (e) { if (Native.available) { e.preventDefault(); Native.call('openExternal', { url: d.folderUrl }); } } }));
    card.append(el('input', { type: 'search', placeholder: 'Cari kode, klien, layanan, unit…', value: st.q, style: 'margin:4px 0 10px', oninput: function (e) { st.q = e.target.value; PageArchive.draw(v); var x = $('input[type=search]', v); if (x) { x.focus(); x.setSelectionRange(x.value.length, x.value.length); } } }));
    var bar = el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;margin-bottom:6px' });
    var cnt = el('span', { class: 'muted sm grow' });
    var upd = function () { var n = selIds().length; cnt.textContent = n ? n + ' dipilih · ' + fmtSize(selSize()) : rows.length + ' pengajuan · ' + fmtSize(rows.reduce(function (a, r) { return a + r.size; }, 0)); };
    if (st.tab !== 'archived' && rows.length) bar.append(el('label', { class: 'opt', style: 'margin:0' }, el('input', { type: 'checkbox', onchange: function (e) { rows.forEach(function (r) { st.sel[r.id] = e.target.checked; }); PageArchive.draw(v); } }), 'Pilih semua'));
    bar.append(cnt);
    var run = function (action, extra, okMsg) {
      var ids = selIds(); if (!ids.length) return toast('Pilih pengajuan dulu', 'err');
      var total = ids.length, doneN = 0;
      var prog = el('div', { class: 'note mt' }, 'Memproses 0 / ' + total + '…');
      card.append(prog);
      var step = function (left) {
        return API.call(action, Object.assign({ ids: left }, extra || {})).then(function (r) {
          doneN += (r.done || []).length; prog.textContent = 'Memproses ' + doneN + ' / ' + total + '…';
          if (r.left && r.left.length) return step(r.left);
        });
      };
      step(ids).then(function () { toast(okMsg + ' (' + doneN + ')', 'ok'); st.sel = {}; PageArchive.render(v); })
        .catch(function (e) { prog.remove(); toast(e.network ? 'Butuh sinyal untuk memproses arsip' : e.message, 'err'); });
    };
    if (st.tab === 'eligible' && rows.length) bar.append(el('button', { class: 'btn primary sm', type: 'button', html: ic('archive', 'sm') + ' Pindahkan ke Siap Backup', onclick: function () {
      if (!selIds().length) return toast('Pilih pengajuan dulu', 'err');
      confirmDlg('Pindahkan file ' + selIds().length + ' pengajuan (' + fmtSize(selSize()) + ') ke folder "Siap Backup"? Selama di sana, dokumen masih bisa diunduh dari aplikasi.', 'Pindahkan', { danger: false })
        .then(function (ok) { if (ok) run('archive.prepare', null, 'Dipindah ke Siap Backup'); });
    } }));
    if (st.tab === 'ready' && rows.length) {
      bar.append(el('button', { class: 'btn sm', type: 'button', onclick: function () {
        if (!selIds().length) return toast('Pilih pengajuan dulu', 'err');
        confirmDlg('Kembalikan file ' + selIds().length + ' pengajuan ke folder unit masing-masing?', 'Kembalikan', { danger: false }).then(function (ok) { if (ok) run('archive.undo', null, 'Dikembalikan'); });
      } }, 'Kembalikan'));
      bar.append(el('button', { class: 'btn primary sm', type: 'button', html: ic('hdd', 'sm') + ' Tandai sudah dibackup', onclick: function () {
        if (!selIds().length) return toast('Pilih pengajuan dulu', 'err');
        formDlg('Tandai sudah dibackup', [{ key: 'label', label: 'Label harddisk (ditempel di fisik harddisk)', placeholder: 'mis. HDD-01', required: true },
          { key: 'ok', type: 'checkbox', label: 'Saya sudah memastikan folder Siap Backup tersalin utuh ke harddisk' }], 'Tandai & hapus dari Drive').then(function (r) {
          if (!r) return;
          if (!r.ok) return toast('Centang konfirmasi bahwa file sudah tersalin ke harddisk', 'err');
          confirmDlg('File ' + selIds().length + ' pengajuan (' + fmtSize(selSize()) + ') akan DIHAPUS dari Google Drive (masuk Sampah Drive, terhapus permanen setelah 30 hari). Data & riwayat tetap ada dengan label "' + r.label + '". Lanjutkan?', 'Hapus dari Drive')
            .then(function (ok) { if (ok) run('archive.done', { label: r.label }, 'Ditandai sudah dibackup'); });
        });
      } }));
    }
    card.append(bar);
    var box = el('div', { class: 'list' });
    rows.slice(0, 300).forEach(function (r) {
      box.append(el('label', { class: 'li', style: 'cursor:' + (st.tab === 'archived' ? 'default' : 'pointer') },
        st.tab !== 'archived' ? el('input', { type: 'checkbox', checked: !!st.sel[r.id], style: 'width:20px;height:20px;flex:none', onchange: function (e) { st.sel[r.id] = e.target.checked; upd(); } }) : el('div', { class: 'ic', html: ic('hdd') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, r.clientName + ' · ' + r.serviceName),
          el('div', { class: 's' }, r.code + ' · ' + r.unit + ' · ' + r.status + ' · ' + fmtDate(r.createdAt) + (st.tab === 'archived' ? ' · ' + r.archiveLabel + ' (' + fmtDate(r.archivedAt) + ')' : ' · ' + r.docs + ' dok · ' + fmtSize(r.size)))),
        el('a', { class: 'iconbtn', href: '#/req/' + r.id, title: 'Lihat pengajuan', html: ic('right', 'sm'), onclick: function (e) { e.stopPropagation(); } })));
    });
    if (!rows.length) box.append(el('p', { class: 'muted' }, 'Tidak ada data.'));
    if (rows.length > 300) box.append(el('p', { class: 'sm muted' }, 'Menampilkan 300 dari ' + rows.length + ' — gunakan pencarian.'));
    card.append(box);
    v.append(card);
    upd();
  }
};


/* ---------- Tema latar header Beranda (Superadmin) ---------- */
var ThemeAdmin = {
  dayIso: function (n) { n = String(n || ''); return n.length === 8 ? n.slice(0, 4) + '-' + n.slice(4, 6) + '-' + n.slice(6) : ''; },
  dayTxt: function (n) { n = Number(n); var d = new Date(Date.UTC(Math.floor(n / 1e4), Math.floor(n / 100) % 100 - 1, n % 100)); return d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'][d.getUTCMonth()] + ' ' + d.getUTCFullYear(); },
  scopeTxt: function (s) { if (!s || s === 'all') return 'Seluruh perusahaan'; var c = comp(s); return c ? c.name : 'Unit Usaha'; },
  render: function (sb) {
    sb.innerHTML = loadingHtml();
    API.call('theme.list').then(function (l) { ThemeAdmin.draw(sb, l); }).catch(function (e) { sb.innerHTML = emptyHtml('alert', e.network ? 'Butuh sinyal untuk memuat tema' : e.message); });
  },
  draw: function (sb, list) {
    var t = Theme.today();
    sb.innerHTML = '';
    sb.append(ThemeAdmin.colorCard());
    var card = el('div', { class: 'card mt' }, el('div', { class: 'between mb' }, el('b', null, 'Tema header Beranda'),
      el('button', { class: 'btn primary sm', type: 'button', html: ic('plus', 'sm') + ' Tema', onclick: function () { ThemeAdmin.form(sb, null); } })));
    if (!list.length) card.append(el('div', { html: emptyHtml('image', 'Belum ada tema. Header Beranda tampil polos.') }));
    list.forEach(function (x) {
      var stt = x.end < t ? ['end', 'Selesai'] : x.start > t ? ['wait', 'Terjadwal'] : ['on', 'Berlaku'];
      card.append(el('button', { class: 'th-row', type: 'button', onclick: function () { ThemeAdmin.form(sb, x); } },
        el('span', { class: 'th-img', style: 'background-image:url("' + x.image + '")' }),
        el('span', { class: 'grow' }, el('b', null, x.name), el('small', null, ThemeAdmin.dayTxt(x.start) + ' – ' + ThemeAdmin.dayTxt(x.end) + ' · ' + ThemeAdmin.scopeTxt(x.scope) + (x.color ? ' · warna ' + Pal.name(x.color) : ''))),
        el('span', { class: 'th-tag ' + stt[0] }, stt[1])));
    });
    card.append(el('p', { class: 'help', style: 'margin:10px 0 0' }, 'Tampil di header Beranda pada HP. Tema Unit Usaha mengalahkan tema seluruh perusahaan; tanpa tema berlaku, header polos.'));
    sb.append(card);
  },
  /** Kotak pilihan paket warna. onPick(kunci). withNone = tambah pilihan "Tidak diubah". */
  swatches: function (cur, onPick, withNone) {
    var g = el('div', { class: 'pal-grid' });
    (withNone ? [['', 'Tidak diubah', '', '', '']] : []).concat(Pal.list).forEach(function (p) {
      g.append(el('button', { type: 'button', class: 'pal' + (p[0] === cur ? ' on' : ''), 'data-k': p[0], 'aria-pressed': p[0] === cur ? 'true' : 'false', onclick: function () { g.pick(p[0]); onPick(p[0]); } },
        el('span', { class: 'pal-s' + (p[0] ? '' : ' none'), style: p[0] ? 'background:' + p[2] : '' }, p[0] ? [el('i', { style: 'background:' + p[3] }), el('i', { style: 'background:' + p[4] })] : null), el('span', { class: 'pal-n' }, p[1])));
    });
    g.pick = function (k) { $$('.pal', g).forEach(function (b) { var on = b.dataset.k === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }); };
    return g;
  },
  /** Warna aplikasi untuk semua pengguna: ketuk = contoh langsung di layar ini, simpan = berlaku untuk semua. */
  colorCard: function () {
    var base = Pal.base(), pick = base, act = el('div', { class: 'row mt', hidden: true });
    var g = ThemeAdmin.swatches(base, function (k) { pick = k; Pal.set(k); act.hidden = pick === base; });
    var themed = Pal.now() !== base ? Pal.name(Pal.now()) : '';
    act.append(el('button', { class: 'btn', type: 'button', onclick: function () { pick = base; g.pick(base); act.hidden = true; Pal.apply(); } }, 'Batal'),
      el('button', { class: 'btn primary', type: 'button', onclick: function (e) {
        var b = e.currentTarget; busy(b, true);
        API.call('settings.save', { appColor: pick }).then(function (cfg) { DB.cfg = cfg; base = pick; act.hidden = true; saveDb(); Pal.apply(); toast('Warna aplikasi disimpan', 'ok'); })
          .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk menyimpan' : er.message, 'err'); }).finally(function () { busy(b, false); });
      } }, 'Pakai untuk semua'));
    return el('div', { class: 'card' }, el('b', { style: 'display:block;margin-bottom:10px' }, 'Warna aplikasi'), g, act,
      themed ? el('p', { class: 'help', style: 'margin:10px 0 0' }, 'Sedang memakai warna ' + themed + ' dari tema yang berlaku.') : null);
  },
  /** Momen umum: mengisi nama & saran warna. Tanggal tetap diisi sendiri (hari raya mengikuti ketetapan pemerintah). */
  moments: [['Tahun Baru', 'tahun-baru'], ['Imlek', 'imlek'], ['Ramadan', 'ramadan'], ['Idul Fitri', 'ramadan'], ['Idul Adha', 'idul-adha'], ['HUT RI', 'hut-ri'], ['Natal', 'natal']],
  form: function (sb, x) {
    x = x || {};
    var img = x.image || '', text = x.text || 'light', color = x.color || '';
    var units = DB.companies.filter(function (c) { return c.type === 'usaha'; });
    var prev = el('label', { class: 'th-prev' + (img ? '' : ' empty'), style: img ? 'background-image:url("' + img + '")' : '' },
      el('span', null, img ? 'Ketuk untuk ganti gambar' : 'Ketuk untuk pilih gambar (otomatis dikompres)'),
      el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) {
        var fl = e.target.files[0]; if (!fl) return;
        ThemeAdmin.compress(fl).then(function (u) { img = u; prev.style.backgroundImage = 'url("' + u + '")'; prev.classList.remove('empty'); prev.firstChild.textContent = 'Ketuk untuk ganti gambar'; })
          .catch(function (er) { toast(er.message, 'err'); });
      } }));
    var nm = el('input', { value: x.name || '', maxlength: 80, placeholder: 'Mis. Akhir Tahun 2026' });
    var d1 = el('input', { type: 'date', value: ThemeAdmin.dayIso(x.start) }), d2 = el('input', { type: 'date', value: ThemeAdmin.dayIso(x.end) });
    var sc = el('select', null, el('option', { value: 'all' }, 'Seluruh perusahaan'), units.map(function (c) { return el('option', { value: c.id }, c.name); }));
    sc.value = x.scope || 'all';
    var tx = el('div', { class: 'chips' }, [['light', 'Teks terang'], ['dark', 'Teks gelap']].map(function (o) {
      return el('button', { type: 'button', class: 'chip' + (text === o[0] ? ' on' : ''), onclick: function (e) { text = o[0]; $$('.chip', tx).forEach(function (c) { c.classList.toggle('on', c === e.currentTarget); }); } }, o[1]);
    }));
    var cg = ThemeAdmin.swatches(color, function (k) { color = k; }, true);
    var cf = el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Warna aplikasi selama tema ini'), cg);
    var sync = function () { cf.hidden = sc.value !== 'all'; }; sc.onchange = sync; sync();
    var mo = x.id ? null : el('div', { class: 'fld' }, el('div', { class: 'chips' }, ThemeAdmin.moments.map(function (m) {
      return el('button', { type: 'button', class: 'chip', onclick: function (e) { nm.value = m[0]; color = m[1]; cg.pick(color); $$('.chip', mo).forEach(function (c) { c.classList.toggle('on', c === e.currentTarget); }); } }, m[0]);
    })));
    var body = el('div', null, mo,
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama tema'), nm),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Gambar latar'), prev),
      el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Mulai'), d1), el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Selesai'), d2)),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Berlaku untuk'), sc), cf,
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Warna teks di header'), tx, el('div', { class: 'help' }, 'Terang untuk gambar gelap, gelap untuk gambar terang.')));
    var num = function (v) { return Number(String(v || '').replace(/-/g, '')); };
    var acts = [{ label: 'Batal' }];
    if (x.id) acts.unshift({ label: 'Hapus', cls: 'danger', onClick: function (close) {
      confirmDlg('Hapus tema "' + x.name + '"?', 'Hapus tema').then(function (yes) { if (!yes) return;
        API.call('theme.delete', { id: x.id }).then(function (l) { close(); toast('Tema dihapus', 'ok'); ThemeAdmin.draw(sb, l); Sync.run(); }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); }); });
    } });
    acts.push({ label: 'Simpan tema', cls: 'primary', onClick: function (close, ev) {
      var b = ev.currentTarget, p = { id: x.id || '', name: nm.value.trim(), start: num(d1.value), end: num(d2.value), scope: sc.value, text: text, color: sc.value === 'all' ? color : '', opId: 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) };
      if (img !== x.image) p.image = img;
      if (!p.name) return toast('Nama tema wajib diisi', 'err');
      if (!img) return toast('Pilih gambar latar', 'err');
      if (!p.start || !p.end) return toast('Isi tanggal mulai dan selesai', 'err');
      if (p.end < p.start) return toast('Tanggal selesai tidak boleh sebelum tanggal mulai', 'err');
      busy(b, true);
      API.call('theme.save', p).then(function (l) { close(); toast('Tema disimpan', 'ok'); ThemeAdmin.draw(sb, l); Sync.run(); })
        .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk menyimpan' : e.message, 'err'); }).finally(function () { busy(b, false); });
    } });
    modal({ title: x.id ? 'Ubah tema' : 'Tema baru', body: body, actions: acts });
  },
  /** Gambar header: WebP lebar, dikecilkan bertahap sampai muat di satu sel Spreadsheet. */
  compress: function (file) {
    var steps = [[1080, 0.75], [960, 0.7], [820, 0.65], [720, 0.6], [600, 0.55]];
    function attempt(i) {
      if (i >= steps.length) return Promise.reject(new Error('Gambar terlalu besar, coba gambar yang lebih sederhana'));
      return compressImage(file, steps[i][0], steps[i][1], 'image/webp').then(function (u) {
        if (!/^data:image\/webp/.test(u)) return compressImage(file, steps[i][0], steps[i][1], 'image/jpeg', '#ffffff');
        return u;
      }).then(function (u) { return u.length <= 47000 ? u : attempt(i + 1); });
    }
    return attempt(0);
  }
};
