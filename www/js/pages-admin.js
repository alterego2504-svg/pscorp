/* PSCorp — Service Builder, Organisasi (akun & perusahaan), Pengaturan. */
'use strict';
var ROLES = [['superadmin', 'Superadmin', ''], ['dir_uu', 'Direktur Unit Usaha', 'usaha'], ['marketing', 'Marketing', 'usaha'], ['admin_uu', 'Admin Unit Usaha', 'usaha'],
  ['dir_uk', 'Direktur Unit Kerja', 'kerja'], ['admin_uk', 'Admin Unit Kerja', 'kerja'], ['admin_us', 'Admin Unit Support', 'support'], ['team_us', 'Tim Support', 'support']];
var CTYPES = [['usaha', 'Unit Usaha (pengaju)'], ['kerja', 'Unit Kerja (pemilik layanan)'], ['support', 'Unit Support (antar dokumen, driver)']];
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
    var tabs = el('div', { class: 'chips' }), body = el('div');
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: '#/builder', html: ic('left') }), el('h2', null, id === 'new' ? 'Layanan baru' : svc.name), el('div', { class: 'grow' }),
      id !== 'new' ? el('button', { class: 'btn danger', type: 'button', html: ic('trash', 'sm'), title: 'Hapus layanan', onclick: del }) : null, saveBtn), tabs, body);
    v.addEventListener('input', function () { dirty = true; });
    v.addEventListener('click', function (e) { if (e.target.closest('.bld,.cond-box,.reqs')) dirty = true; });
    function draw() {
      tabs.innerHTML = '';
      [['info', 'Info layanan'], ['form', 'Formulir & Logika'], ['req', 'Data Persyaratan'], ['preview', 'Pratinjau']].forEach(function (t) {
        tabs.append(el('button', { class: 'chip' + (tab === t[0] ? ' on' : ''), type: 'button', onclick: function () { tab = t[0]; draw(); } }, t[1]));
      });
      body.innerHTML = '';
      ({ info: drawInfo, form: drawForm, req: drawReq, preview: drawPreview })[tab]();
    }
    function inp(label, key, attrs) {
      attrs = attrs || {};
      var tag = attrs.tag || 'input'; delete attrs.tag;
      return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, label), el(tag, Object.assign({ value: svc[key] == null ? '' : svc[key], oninput: function (e) { svc[key] = e.target.value; prev(); } }, attrs)));
    }
    var prevBox = el('div');
    function prev() { var c = clone(svc); c.kind = (comp(c.ownerId) || {}).type; prevBox.innerHTML = serviceCard(c, { noFav: true }); }
    function drawInfo() {
      var icons = el('div', { class: 'icons' }, Object.keys(BIG).map(function (k) {
        return el('button', { type: 'button', class: svc.icon === k ? 'on' : '', title: k, html: '<svg class="i" viewBox="0 0 24 24"><path d="' + BIG[k] + '"/></svg>', onclick: function () { svc.icon = k; dirty = true; draw(); } });
      }));
      var sw = el('div', { class: 'swatches' }, COLORS.map(function (k) { return el('button', { type: 'button', class: 'g-' + k + (svc.color === k ? ' on' : ''), title: k, onclick: function () { svc.color = k; dirty = true; draw(); } }); }));
      prev();
      body.append(el('div', { class: 'svc-layout', style: 'grid-template-columns:minmax(0,300px) 1fr' }, el('div', null, prevBox),
        el('div', { class: 'card' }, el('div', { class: 'grid2' },
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Unit pemilik layanan'), el('select', { disabled: role() !== 'superadmin' || !!svc.id, onchange: function (e) { svc.ownerId = e.target.value; prev(); } },
            owners.map(function (c) { return el('option', { value: c.id, selected: c.id === svc.ownerId }, c.name + (c.type === 'support' ? ' (Support)' : '')); }))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kategori'), el('select', { onchange: function (e) { svc.categoryId = e.target.value; prev(); } }, el('option', { value: '' }, '— Tanpa kategori —'),
            DB.categories.map(function (c) { return el('option', { value: c.id, selected: c.id === svc.categoryId }, c.name); }))),
          inp('Nama layanan *', 'name', { placeholder: 'mis. ISO 9001:2015' }), inp('Keterangan singkat', 'subtitle', { placeholder: 'mis. Sistem Manajemen Mutu' }),
          inp('Jenis pengajuan bawaan', 'jenisDefault', { placeholder: 'mis. Sertifikasi awal' }), inp('Urutan', 'sort', { type: 'number' })),
          inp('Deskripsi', 'description', { tag: 'textarea' }),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Ikon kartu'), icons),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Warna kartu'), sw),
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
      if (!svc.fields.length) list.append(el('div', { class: 'card muted' }, 'Belum ada isian. Bagian "Identitas perusahaan" (nama & alamat klien) sudah otomatis ada untuk layanan Unit Kerja.'));
      var editor = el('div', { class: 'card' });
      var f = svc.fields.find(function (x) { return x.id === sel; });
      if (f) drawEditor(editor, f); else editor.append(el('p', { class: 'muted' }, 'Pilih isian untuk mengatur judul, pilihan, dan kondisi logikanya.'));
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
        if (['text', 'textarea', 'email', 'tel', 'number'].indexOf(f.type) >= 0) ex.append(el('input', { value: f.placeholder || '', placeholder: 'Placeholder', oninput: function (e) { f.placeholder = e.target.value; } }));
        if (f.type === 'number') ex.append(el('input', { type: 'number', value: f.min == null ? '' : f.min, placeholder: 'Nilai minimum', oninput: function (e) { f.min = e.target.value; } }), el('input', { type: 'number', value: f.max == null ? '' : f.max, placeholder: 'Nilai maksimum', oninput: function (e) { f.max = e.target.value; } }));
        if (f.type === 'text' || f.type === 'textarea') ex.append(el('input', { type: 'number', value: f.maxLength == null ? '' : f.maxLength, placeholder: 'Maks. karakter', oninput: function (e) { f.maxLength = e.target.value; } }));
        if (f.type === 'checkbox') ex.append(el('input', { type: 'number', value: f.minSelect == null ? '' : f.minSelect, placeholder: 'Minimal dipilih', oninput: function (e) { f.minSelect = e.target.value; } }), el('input', { type: 'number', value: f.maxSelect == null ? '' : f.maxSelect, placeholder: 'Maksimal dipilih (mis. 3)', oninput: function (e) { f.maxSelect = e.target.value; } }));
        box.append(ex);
      }
      if (f.options) box.append(el('h4', { style: 'margin:16px 0 8px' }, 'Pilihan isian'), optionsEditor(f, refs));
      var cb = el('div', { class: 'cond-box' }, el('div', { class: 'cond-title' }, f.type === 'section' ? 'Tampilkan bagian ini (beserta isiannya) jika…' : 'Tampilkan isian ini jika…'));
      if (!refs.length) cb.append(el('div', { class: 'sm muted' }, 'Kondisi hanya bisa merujuk isian di ATAS isian ini.'));
      else if (!f.showIf) cb.append(el('button', { class: 'btn sm', type: 'button', onclick: function () { f.showIf = { op: 'AND', rules: [{ field: refs[refs.length - 1].id, op: 'eq', value: '' }] }; draw(); } }, '+ Tambah kondisi tampil'));
      else cb.append(condEditor(f.showIf, refs), el('button', { class: 'btn sm danger', type: 'button', style: 'margin-top:6px', onclick: function () { delete f.showIf; draw(); } }, 'Hapus semua kondisi'));
      box.append(cb);
    }
    function optionsEditor(f, refs) {
      var box = el('div');
      function drawO() {
        box.innerHTML = '';
        f.options.forEach(function (o, i) {
          var vIn = el('input', { class: 'val', value: o.value, placeholder: 'nilai', oninput: function (e) { o.value = e.target.value.trim(); delete o._auto; } });
          box.append(el('div', { class: 'opt-row' },
            el('input', { value: o.label, placeholder: 'Label pilihan', oninput: function (e) { o.label = e.target.value; if (o._auto) { o.value = slug(o.label) || o.value; vIn.value = o.value; } } }), vIn,
            el('button', { class: 'iconbtn' + (hasRules(o.showIf) ? ' on' : ''), type: 'button', title: 'Kondisi pilihan', html: ic('bolt', 'sm'), onclick: function () { editOptCond(o, refs, drawO); } }),
            el('button', { class: 'iconbtn', type: 'button', html: ic('up', 'sm'), onclick: function () { if (i) { f.options.splice(i, 1); f.options.splice(i - 1, 0, o); drawO(); } } }),
            el('button', { class: 'iconbtn danger', type: 'button', html: ic('x', 'sm'), onclick: function () { f.options.splice(i, 1); drawO(); } })));
          if (hasRules(o.showIf)) box.append(el('div', { class: 'opt-cond' }, '↳ muncul jika ' + describeGroup(o.showIf, svc.fields)));
        });
        box.append(el('button', { class: 'btn sm', type: 'button', onclick: function () { var n = f.options.length + 1; f.options.push({ value: 'opsi_' + n, label: 'Opsi ' + n, _auto: true }); drawO(); } }, '+ Pilihan'));
      }
      drawO(); return box;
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
      var phone = el('div', { class: 'phone' }), formBox = el('div'), out = el('pre', { class: 'sm', style: 'white-space:pre-wrap;background:var(--bg);padding:10px;border-radius:10px' });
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
      '<div class="chips"><button class="chip' + (st.tab === 'users' ? ' on' : '') + '" data-tab="users" type="button">Daftar akun</button><button class="chip' + (st.tab === 'comps' ? ' on' : '') + '" data-tab="comps" type="button">Perusahaan & unit</button></div><div id="body">' + loadingHtml() + '</div>';
    var bodyEl = $('#body', v);
    v.onclick = function (e) { var t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; PageOrg.render(v); } };
    $('#add', v).onclick = function () { st.tab === 'users' ? editUser(null) : editCompany(null); };
    function load() {
      return Promise.all([API.call('user.list'), API.call('company.list')]).then(function (r) { st.users = r[0]; st.comps = r[1]; paint(); }).catch(function (e) { bodyEl.innerHTML = emptyHtml('alert', e.message); });
    }
    function cname(id) { var c = (st.comps || []).find(function (x) { return x.id === id; }); return c ? c.name : ''; }
    function paint() {
      if (st.tab === 'users') {
        var q = st.q.toLowerCase();
        var list = st.users.filter(function (u) { return !q || (u.name + ' ' + u.username + ' ' + u.roleLabel + ' ' + u.companyName).toLowerCase().indexOf(q) >= 0; });
        bodyEl.innerHTML = '<div class="card"><div class="search mb">' + ic('search') + '<input id="uq" type="search" placeholder="Cari nama atau username" value="' + esc(st.q) + '"></div><div class="list">' +
          list.map(function (u) {
            return '<div class="li" data-u="' + u.id + '"><div class="ic">' + ic('user') + '</div><div class="grow"><div class="t">' + esc(u.name) + (u.status !== 'active' ? ' <span class="st st-Dibatalkan">nonaktif</span>' : '') + '</div>' +
              '<div class="s">' + esc(u.roleLabel) + (u.subRole ? ' · ' + esc(u.subRole) : '') + (u.companyName ? ' · ' + esc(u.companyName) : '') + ' · @' + esc(u.username) + (u.sessions ? ' · ' + u.sessions + ' sesi' : '') + '</div></div>' + ic('right', 'sm') + '</div>';
          }).join('') + '</div></div>';
        var uq = $('#uq', bodyEl);
        uq.oninput = function () { st.q = uq.value; paint(); var x = $('#uq', bodyEl); x.focus(); x.setSelectionRange(x.value.length, x.value.length); };
        bodyEl.onclick = function (e) { var t = e.target.closest('[data-u]'); if (t) editUser(st.users.find(function (u) { return u.id === t.dataset.u; })); };
      } else {
        bodyEl.innerHTML = CTYPES.map(function (t) {
          var list = st.comps.filter(function (c) { return c.type === t[0]; });
          return '<div class="card"><h3>' + t[1] + '</h3><div class="list">' + (list.length ? list.map(function (c) {
            return '<div class="li" data-c="' + c.id + '"><div class="unit" style="width:72px;height:50px;cursor:inherit">' + unitLogo(c, 'code') + '</div><div class="grow"><div class="t">' + esc(c.name) + ' <span class="muted sm">' + esc(c.code) + '</span>' + (c.status === 'disabled' ? ' <span class="st st-Dibatalkan">nonaktif</span>' : '') + '</div>' +
              '<div class="s">' + (c.parentId ? 'Anak dari ' + esc(cname(c.parentId)) : c.type === 'usaha' ? 'Induk' : (c.sheetId ? 'Spreadsheet & folder unit terhubung' : '<span style="color:var(--err)">Belum ada ID Spreadsheet/Drive</span>')) + '</div></div>' + ic('right', 'sm') + '</div>';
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
        subWrap.hidden = u.role !== 'team_us';
        if (u.role === 'team_us' && !u.subRole) u.subRole = 'Messenger';
      }
      var f = el('div', null, el('div', { class: 'grid2' },
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama'), el('input', { value: u.name, oninput: function (e) { u.name = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Username'), el('input', { value: u.username, autocapitalize: 'none', oninput: function (e) { u.username = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Peran'), el('select', { onchange: function (e) { u.role = e.target.value; fillComps(); } }, ROLES.map(function (r) { return el('option', { value: r[0], selected: r[0] === u.role }, r[1]); }))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Perusahaan'), compSel), subWrap,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Email (opsional)'), el('input', { type: 'email', value: u.email, oninput: function (e) { u.email = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Status'), el('select', { onchange: function (e) { u.status = e.target.value; } }, el('option', { value: 'active', selected: u.status === 'active' }, 'Aktif'), el('option', { value: 'disabled', selected: u.status === 'disabled' }, 'Nonaktif (blokir login)'))),
        !u.id ? el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Password awal (kosong = acak)'), el('input', { oninput: function (e) { u.password = e.target.value; } })) : null),
        u.role === 'dir_uu' ? null : el('p', { class: 'xs muted' }, 'Anak perusahaan Unit Usaha tidak memiliki Direktur; izin proses diberikan Direktur induk.'));
      fillComps();
      var acts = [{ label: 'Batal' }];
      if (u.id) {
        acts.push({ label: 'Reset password', onClick: function (c) { c(); confirmDlg('Reset password ' + u.name + '? Semua sesinya akan dikeluarkan.', 'Reset').then(function (ok) { if (ok) API.call('user.resetPassword', { id: u.id }).then(function (r) { showPw(u.username, r.tempPassword); load(); }).catch(function (e) { toast(e.message, 'err'); }); }); } });
        if (u.sessions) acts.push({ label: 'Logout paksa', cls: 'danger', onClick: function (c) { c(); API.call('session.revoke', { userId: u.id }).then(function (r) { toast(r.revoked + ' sesi dikeluarkan', 'ok'); load(); }); } });
      }
      acts.push({ label: 'Simpan', cls: 'primary', onClick: function (c) {
        API.call('user.save', u).then(function (r) { c(); if (r.tempPassword) showPw(r.user.username, r.tempPassword); else toast('Akun tersimpan', 'ok'); load(); }).catch(function (e) { toast(e.message, 'err'); });
      } });
      modal({ title: u.id ? 'Ubah akun' : 'Akun baru', body: f, actions: acts });
    }
    function showPw(user, pw) { modal({ title: 'Password sementara', body: '<p>Berikan kepada <b>@' + esc(user) + '</b>:</p><p style="font:700 22px ui-monospace,monospace;background:var(--bg);padding:12px;border-radius:12px;text-align:center">' + esc(pw) + '</p><p class="sm muted">Hanya tampil sekali. Minta pengguna menggantinya di menu Akun.</p>', actions: [{ label: 'OK', cls: 'primary' }] }); }
    function editCompany(c) {
      c = c ? clone(c) : { name: '', code: '', type: 'kerja', parentId: '', color: '#8b2e2e', logo: '', status: 'active', driveFolderId: '', sheetId: '' };
      var storage = el('div'), parentWrap = el('div');
      function drawExtra() {
        parentWrap.innerHTML = ''; storage.innerHTML = '';
        if (c.type === 'usaha') parentWrap.append(el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Induk perusahaan'), el('select', { onchange: function (e) { c.parentId = e.target.value; } }, el('option', { value: '' }, '— Ini perusahaan induk —'),
          st.comps.filter(function (x) { return x.type === 'usaha' && !x.parentId && x.id !== c.id; }).map(function (x) { return el('option', { value: x.id, selected: x.id === c.parentId }, x.name); }))));
        else storage.append(el('div', { class: 'note mb' }, 'Wajib: data & dokumen unit ini disimpan di Spreadsheet dan folder Google Drive milik unit. Bagikan keduanya sebagai Editor ke akun Google pemilik skrip, lalu tempel ID atau URL-nya.'),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID / URL Spreadsheet unit', el('span', { class: 'req' }, ' *')), el('input', { value: c.sheetId, placeholder: 'https://docs.google.com/spreadsheets/d/…', oninput: function (e) { c.sheetId = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'ID / URL folder Google Drive unit', el('span', { class: 'req' }, ' *')), el('input', { value: c.driveFolderId, placeholder: 'https://drive.google.com/drive/folders/…', oninput: function (e) { c.driveFolderId = e.target.value; } })));
      }
      var logoPrev = el('div', { class: 'unit', style: 'cursor:default', html: unitLogo(c, 'code') });
      var f = el('div', null,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jenis'), el('select', { disabled: !!c.id, onchange: function (e) { c.type = e.target.value; drawExtra(); } }, CTYPES.map(function (t) { return el('option', { value: t[0], selected: t[0] === c.type }, t[1]); }))),
        el('div', { class: 'grid2' },
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama'), el('input', { value: c.name, oninput: function (e) { c.name = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kode singkat'), el('input', { value: c.code, maxlength: 12, oninput: function (e) { c.code = e.target.value.toUpperCase(); logoPrev.innerHTML = unitLogo(c, 'code'); } }))),
        parentWrap,
        el('div', { class: 'row mb' }, logoPrev, el('div', { class: 'grow' },
          el('label', { class: 'btn soft sm', style: 'position:relative' }, 'Unggah logo', el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) {
            var fl = e.target.files[0]; if (!fl) return;
            compressLogo(fl).then(function (url) { c.logo = url; logoPrev.innerHTML = unitLogo(c, 'code'); }).catch(function (er) { toast(er.message, 'err'); });
          } })), ' ', el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { c.logo = ''; logoPrev.innerHTML = unitLogo(c, 'code'); } }, 'Hapus logo'),
          el('div', { class: 'row mt' }, el('span', { class: 'sm muted' }, 'Warna'), el('input', { type: 'color', value: c.color || '#8b2e2e', style: 'width:60px;height:36px;padding:2px', oninput: function (e) { c.color = e.target.value; logoPrev.innerHTML = unitLogo(c, 'code'); } })))),
        storage,
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Status'), el('select', { onchange: function (e) { c.status = e.target.value; } }, el('option', { value: 'active', selected: c.status !== 'disabled' }, 'Aktif'), el('option', { value: 'disabled', selected: c.status === 'disabled' }, 'Nonaktif'))));
      drawExtra();
      modal({ title: c.id ? 'Ubah perusahaan' : 'Perusahaan / unit baru', body: f, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (close, ev) {
        var b = ev.currentTarget; busy(b, true);
        API.call('company.save', c).then(function (r) {
          close(); toast(r.storage ? 'Tersimpan. Tab disiapkan di Spreadsheet unit.' : 'Tersimpan', 'ok'); load(); Sync.run(true).catch(function () {});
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
    var tabs = [['umum', 'Umum'], ['kat', 'Kategori'], ['sesi', 'Sesi login'], ['log', 'Log aktivitas']];
    v.innerHTML = '<div class="head"><h2>Pengaturan</h2></div><div class="chips">' + tabs.map(function (t) { return '<button class="chip' + (st.tab === t[0] ? ' on' : '') + '" data-tab="' + t[0] + '" type="button">' + t[1] + '</button>'; }).join('') + '</div><div id="sb">' + loadingHtml() + '</div>';
    var sb = $('#sb', v);
    v.onclick = function (e) { var t = e.target.closest('[data-tab]'); if (t) { st.tab = t.dataset.tab; PageSettings.render(v); } };
    var fail = function (e) { sb.innerHTML = emptyHtml('alert', e.message); };
    if (st.tab === 'umum') API.call('settings.get').then(function (s) {
      var F = [['appName', 'Nama aplikasi', 'text'], ['sessionDays', 'Sesi login berakhir setelah tidak aktif (hari)', 'number'], ['maxSessions', 'Maks. perangkat login per akun (0 = bebas, 1 = satu perangkat)', 'number'],
        ['pollSeconds', 'Interval cek perubahan (detik, min. 20)', 'number'], ['uploadMaxMB', 'Batas dokumen per pengajuan (MB)', 'number'], ['dueSoonDays', 'Monitoring "Segera berakhir" (hari sebelum jatuh tempo)', 'number']];
      var logo = s.appLogo || '';
      sb.innerHTML = '';
      var form = el('form', { class: 'card' }, el('div', { class: 'grid2' }, F.map(function (f) { return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, f[1]), el('input', { name: f[0], type: f[2], value: s[f[0]] })); })),
        el('div', { class: 'row mb' }, el('div', { class: 'brand' }, el('span', { class: 'logo', id: 'lgp', html: '<img src="' + esc(logo || 'img/logo.png') + '">' })),
          el('label', { class: 'btn soft sm', style: 'position:relative' }, 'Unggah logo aplikasi', el('input', { type: 'file', accept: 'image/*', style: 'position:absolute;inset:0;opacity:0', onchange: function (e) {
            var fl = e.target.files[0]; if (fl) compressLogo(fl).then(function (u) { logo = u; $('#lgp', sb).innerHTML = '<img src="' + u + '">'; }).catch(function (er) { toast(er.message, 'err'); });
          } })), el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { logo = ''; $('#lgp', sb).innerHTML = '<img src="img/logo.png">'; } }, 'Pakai logo bawaan')),
        el('dl', { class: 'kv', html: '<dt>Firebase (push Android)</dt><dd>' + (s.fcmConfigured ? 'Terkonfigurasi' : 'Belum — isi Script Property FCM_SERVICE_ACCOUNT') + '</dd><dt>Database pusat</dt><dd><a href="' + esc(s.dbUrl) + '" target="_blank" rel="noopener">Buka Spreadsheet</a></dd>' }),
        el('div', { class: 'row mt' }, el('button', { class: 'btn primary', type: 'submit' }, 'Simpan pengaturan'), el('button', { class: 'btn soft', type: 'button', onclick: function () { API.call('cron.run').then(function (r) { toast(r.expired + ' siklus diperbarui', 'ok'); }); } }, 'Periksa siklus jatuh tempo sekarang')));
      form.onsubmit = function (e) {
        e.preventDefault();
        var data = { appLogo: logo }; F.forEach(function (f) { data[f[0]] = form[f[0]].value; });
        API.call('settings.save', data).then(function (cfg) { DB.cfg = cfg; changed('cfg'); toast('Pengaturan tersimpan', 'ok'); }).catch(function (er) { toast(er.message, 'err'); });
      };
      sb.append(form);
    }).catch(fail);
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
    if (st.tab === 'log') API.call('logs.list').then(function (list) {
      sb.innerHTML = '<div class="card scroll-x"><table class="tbl"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Detail</th></tr></thead><tbody>' +
        list.map(function (l) { return '<tr><td class="sm">' + fmtDate(l.ts, true) + '</td><td>' + esc(l.user) + '</td><td><code class="k">' + esc(l.action) + '</code></td><td class="sm">' + esc(l.detail) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    }).catch(fail);
  }
};
