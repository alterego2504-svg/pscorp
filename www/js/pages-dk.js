/* PSCorp — Dokumen Keluar (update-59): dokumen fisik hasil pengajuan Selesai dikirim ke pengaju. */
'use strict';
var DK_ST = { diminta: ['Menunggu', 'Diminta kirimkan'], sebagian: ['Proses', 'Sebagian'], lengkap: ['Selesai', 'Lengkap'] };
function dkChip(state) { var s = DK_ST[state]; return s ? stChip(s[0], s[1]) : stChip('Menunggu', 'Belum diminta'); }

/** Isian "Dokumen fisik" (dipakai di dialog Selesai & Catat dokumen fisik). Mengembalikan { el, value() }. */
function dkPhysBox(init) {
  init = init || {};
  var phys = init.phys || '', names = (init.docs || []).slice();
  var listBox = el('div', { class: 'dk-names' }), adder = el('input', { placeholder: 'Nama dokumen', maxlength: 150 });
  var add = function () {
    String(adder.value || '').split(/\n|;/).map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (n) { if (names.indexOf(n) < 0 && names.length < 40) names.push(n); });
    adder.value = ''; drawList(); adder.focus();
  };
  adder.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  var addBtn = el('button', { class: 'btn soft', type: 'button', onclick: add }, icEl('plus', 'sm'), ' Tambah');
  var docsWrap = el('div', { class: 'dk-docs-in' }, el('label', { class: 'lbl' }, 'Daftar dokumen yang akan dikirim', el('span', { class: 'req' }, ' *')),
    listBox, el('div', { class: 'dk-add' }, adder, addBtn));
  function drawList() {
    listBox.innerHTML = '';
    names.forEach(function (n, i) {
      listBox.append(el('div', { class: 'dk-name' }, el('span', { class: 'dk-no' }, String(i + 1)), el('span', { class: 'grow' }, n),
        el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Hapus ' + n, html: ic('x', 'sm'), onclick: function () { names.splice(i, 1); drawList(); } })));
    });
  }
  var radio = function (val, label) {
    return el('label', { class: 'opt' }, el('input', { type: 'radio', name: 'dkphys', value: val, checked: phys === val, onchange: function () { phys = val; docsWrap.hidden = phys !== 'ada'; } }), el('b', null, label));
  };
  drawList(); docsWrap.hidden = phys !== 'ada';
  var root = el('div', { class: 'dk-phys' }, el('div', { class: 'lbl' }, 'Dokumen fisik', el('span', { class: 'req' }, ' *')),
    radio('ada', 'Ada dokumen fisik'), radio('tidak', 'Tidak ada dokumen fisik'), docsWrap);
  return {
    el: root,
    value: function () {
      if (String(adder.value || '').trim()) add();
      if (!phys) { toast('Pilih: ada atau tidak ada dokumen fisik', 'err'); return null; }
      if (phys === 'ada' && !names.length) { toast('Isi daftar dokumen fisik yang akan dikirim', 'err'); adder.focus(); return null; }
      return { docPhys: phys, docs: phys === 'ada' ? names.slice() : [] };
    }
  };
}

/** Catat / ubah pilihan dokumen fisik untuk pengajuan yang sudah Selesai (sebelum pengaju meminta). */
function dkPhysDlg(d, act) {
  var dk = d.dk || {};
  var box = dkPhysBox({ phys: dk.phys || '', docs: (dk.items || []).map(function (i) { return i.name; }) });
  modal({ title: 'Dokumen fisik', body: box.el, sticky: true, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c) {
    var v = box.value(); if (!v) return;
    c(); act('docphys.set', v, { docPhys: v.docPhys }, v.docPhys === 'ada' ? 'Dokumen fisik dicatat' : 'Tidak ada dokumen fisik');
  } }] });
}

/** Ubah daftar dokumen (Unit Kerja); dokumen yang sudah/sedang dikirim tidak bisa dihapus. */
function dkItemsDlg(d, done) {
  var items = (d.dk.items || []).map(function (i) { return { id: i.id, name: i.name, st: i.st }; });
  var list = el('div', { class: 'dk-names' }), adder = el('input', { placeholder: 'Tambah dokumen', maxlength: 150 });
  var draw = function () {
    list.innerHTML = '';
    items.forEach(function (it, i) {
      var locked = !!it.st;
      list.append(el('div', { class: 'dk-name' }, el('span', { class: 'dk-no' }, String(i + 1)),
        locked ? el('span', { class: 'grow' }, it.name, el('small', { class: 'muted' }, it.st === 'sent' ? ' · terkirim' : ' · dalam pengiriman'))
          : el('input', { class: 'grow', value: it.name, maxlength: 150, oninput: function (e) { it.name = e.target.value; } }),
        locked ? el('span', { style: 'width:34px' }) : el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Hapus', html: ic('x', 'sm'), onclick: function () { items.splice(i, 1); draw(); } })));
    });
  };
  var add = function () { var n = String(adder.value || '').trim(); if (n) { items.push({ name: n }); adder.value = ''; draw(); } };
  adder.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); add(); } };
  draw();
  modal({ title: 'Ubah daftar dokumen', sticky: true, body: el('div', null, list, el('div', { class: 'dk-add' }, adder, el('button', { class: 'btn soft', type: 'button', onclick: add }, icEl('plus', 'sm'), ' Tambah'))),
    actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c, ev) {
      add();
      var b = ev.currentTarget; busy(b, true);
      API.call('dk.items', { id: d.id, items: items.map(function (i) { return { id: i.id, name: i.name }; }) }).then(function () { c(); toast('Daftar dokumen disimpan', 'ok'); done(); })
        .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk menyimpan' : e.message, 'err'); }).finally(function () { busy(b, false); });
    } }] });
}

/** Pengaju: Minta kirim dokumen (Nama PIC, Nomor kontak, Alamat wajib; Catatan opsional). */
function dkAskDlg(d, done) {
  var dest = (d.dk && d.dk.dest) || {}, me = comp(DB.me.companyId) || {};
  var loc = dest.loc || (me.location && (me.location.text || GEO.has(me.location)) ? { text: me.location.text || me.name, lat: me.location.lat, lng: me.location.lng, src: 'unit', mark: me.location.mark || '', unitId: me.id } : '');
  var f = { pic: dest.pic || '', phone: dest.phone || '', note: dest.note || '', loc: loc };
  var li = locInput({ quick: true, value: f.loc, placeholder: 'Alamat tujuan', onChange: function (v) { f.loc = v || ''; } });
  var inp = function (k, ph, type) { return el('input', { value: f[k], placeholder: ph, inputmode: type || null, maxlength: k === 'note' ? 300 : 100, oninput: function (e) { f[k] = e.target.value; } }); };
  var body = el('div', null,
    el('div', { class: 'dk-docline' }, icEl('file', 'sm'), el('span', null, (d.dk.items || []).filter(function (i) { return i.st !== 'sent'; }).map(function (i) { return i.name; }).join(', '))),
    el('div', { class: 'grid2' },
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama PIC', el('span', { class: 'req' }, ' *')), inp('pic', 'Nama penerima')),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nomor kontak', el('span', { class: 'req' }, ' *')), inp('phone', 'No. HP / telepon', 'tel'))),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Alamat', el('span', { class: 'req' }, ' *')), li.el),
    el('div', { class: 'fld', style: 'margin:0' }, el('label', { class: 'lbl' }, 'Catatan'), inp('note', 'mis. Titip di resepsionis')));
  modal({ title: dest.pic ? 'Ubah tujuan kirim dokumen' : 'Minta kirim dokumen', body: body, sticky: true, actions: [{ label: 'Batal' }, { label: dest.pic ? 'Simpan' : 'Kirim permintaan', cls: 'primary', onClick: function (c, ev) {
    if (!String(f.pic).trim() || !String(f.phone).trim() || !(f.loc && String(f.loc.text || '').trim())) return toast('Lengkapi Nama PIC, Nomor kontak, dan Alamat', 'err');
    var b = ev.currentTarget; busy(b, true);
    API.call('dk.ask', { id: d.id, pic: f.pic, phone: f.phone, loc: f.loc, note: f.note }).then(function () { c(); toast(dest.pic ? 'Tujuan diperbarui' : 'Permintaan kirim dokumen terkirim', 'ok'); done(); })
      .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mengirim permintaan' : e.message, 'err'); }).finally(function () { busy(b, false); });
  } }] });
}

/** Unit Kerja: Kirim dokumen — Sebagian (centang) / Lengkap (semua sisa), lewat Unit Support atau Kirim mandiri. */
function dkShipDlg(d, done) {
  var free = (d.dk.items || []).filter(function (i) { return !i.st; }), dest = d.dk.dest || {};
  if (!free.length) return toast('Semua dokumen sudah terkirim atau sedang dikirim', 'err');
  var mode = 'lengkap', how = '', pick = {};
  var noteIn = el('textarea', { maxlength: 500, placeholder: 'mis. Diantar oleh Budi, diterima resepsionis', style: 'min-height:70px' });
  var noteBox = el('div', { class: 'fld', style: 'margin:10px 0 0', hidden: true }, el('label', { class: 'lbl' }, 'Catatan pengiriman'), noteIn);
  free.forEach(function (i) { pick[i.id] = true; });
  var list = el('div', { class: 'dk-checks' });
  var draw = function () {
    list.innerHTML = '';
    free.forEach(function (i) {
      list.append(el('label', { class: 'dk-check' + (mode === 'lengkap' ? ' lock' : '') }, el('input', { type: 'checkbox', checked: mode === 'lengkap' || !!pick[i.id], disabled: mode === 'lengkap', onchange: function (e) { pick[i.id] = e.target.checked; } }), el('span', null, i.name)));
    });
  };
  var seg = function (name, opts, cur, on) {
    return el('div', { class: 'dk-seg' }, opts.map(function (o) {
      return el('label', { class: 'opt' }, el('input', { type: 'radio', name: name, value: o[0], checked: cur === o[0], onchange: function () { on(o[0]); } }), el('b', null, o[1]));
    }));
  };
  draw();
  var body = el('div', null,
    el('div', { class: 'lbl' }, 'Dokumen yang dikirim'),
    seg('dkmode', [['lengkap', 'Lengkap'], ['sebagian', 'Sebagian']], mode, function (v) { mode = v; if (v === 'sebagian') free.forEach(function (i) { pick[i.id] = false; }); draw(); }),
    list,
    el('div', { class: 'lbl', style: 'margin-top:12px' }, 'Tujuan'),
    el('div', { class: 'dk-dest' }, dkDestEl(dest)),
    el('div', { class: 'lbl', style: 'margin-top:12px' }, 'Cara kirim'),
    seg('dkhow', [['support', 'Lewat Unit Support'], ['mandiri', 'Kirim mandiri']], how, function (v) { how = v; noteBox.hidden = v !== 'mandiri'; okBtn().textContent = v === 'mandiri' ? 'Catat terkirim' : 'Pesan Messenger'; }),
    noteBox);
  var okBtn = function () { return body.closest('.modal').querySelector('.mact .btn.primary'); };
  modal({ title: 'Kirim dokumen', body: body, sticky: true, actions: [{ label: 'Batal' }, { label: 'Kirim', cls: 'primary', onClick: function (c, ev) {
    var ids = mode === 'lengkap' ? free.map(function (i) { return i.id; }) : free.filter(function (i) { return pick[i.id]; }).map(function (i) { return i.id; });
    if (!ids.length) return toast('Centang dokumen yang dikirim', 'err');
    if (!how) return toast('Pilih cara kirim', 'err');
    var all = mode === 'lengkap' || ids.length === free.length;
    var names = free.filter(function (i) { return ids.indexOf(i.id) >= 0; }).map(function (i) { return i.name; });
    if (how === 'support') {
      var svcs = (DB.services || []).filter(function (s) { return s.kind === 'support' && s.active !== false && soType(s) === 'messenger'; });
      if (!svcs.length) return toast('Belum ada layanan Messenger di katalog Unit Support', 'err');
      var go = function (s) {
        c();
        LS.set('dkShip', { reqId: d.id, code: d.code, client: d.clientName, all: all, itemIds: ids, names: names, dest: dest, ownerId: d.ownerId, at: Date.now() });
        Router.go('svc/' + s.id + '/dk/' + d.id);
      };
      if (svcs.length === 1) return go(svcs[0]);
      var close2 = modal({ title: 'Pilih layanan Messenger', body: el('div', { class: 'dt-menu' }, svcs.map(function (s) {
        return el('button', { class: 'btn', type: 'button', onclick: function () { close2(); go(s); } }, icEl('truck', 'sm'), ' ' + s.name + ' · ' + ((comp(s.ownerId) || {}).name || ''));
      })), actions: [{ label: 'Batal' }] });
      return;
    }
    var b = ev.currentTarget;
    confirmDlg('Catat ' + names.length + ' dokumen terkirim (kirim mandiri) ke ' + dest.pic + '?', 'Catat terkirim', { danger: false }).then(function (ok) {
      if (!ok) return;
      busy(b, true);
      API.call('dk.ship', { id: d.id, itemIds: ids, all: all, note: noteIn.value }).then(function () { c(); toast('Pengiriman dicatat', 'ok'); done(); })
        .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mencatat' : e.message, 'err'); }).finally(function () { busy(b, false); });
    });
  } }] });
}

function dkDestEl(dest) {
  return dtKv([['Nama PIC', dest.pic], ['Nomor kontak', dest.phone], ['Alamat', dest.loc ? el('span', { html: GEO.html(dest.loc) }) : '-', true], dest.note ? ['Catatan', dest.note, true] : null]);
}

/** Bukti terima kirim mandiri: foto tanda terima / resi (maks. 3), diunggah Unit Kerja setelah Selesai.
 *  Tampil seperti baris berkas di kotak Dokumen (ikon, nama, ukuran · pengunggah · waktu, bagikan WA, unduh). */
function dkProofRow(d, s, canEdit, reload) {
  var proof = s.proof || [], wrap = el('div', { class: 'dt-docs dk-proofs' });
  proof.forEach(function (p, i) {
    var doc = { id: p.id, name: p.name, mime: 'image/jpeg' };
    wrap.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('image', 'sm') }),
      el('div', { class: 'grow' }, el('b', null, 'Bukti terima ' + (i + 1)), el('small', null, [p.size ? fmtSize(p.size) : '', p.byName || '', p.at ? fmtDate(p.at, true) : ''].filter(String).join(' · '))),
      DocCache.has[p.id] ? el('span', { class: 'off-badge', title: 'Tersimpan di perangkat, bisa dibuka tanpa sinyal' }, 'offline') : null,
      Wa.btn(doc),
      el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Unduh bukti terima ' + (i + 1), html: ic('download', 'sm'), onclick: function (e) { downloadDoc(doc, e.currentTarget); } }),
      canEdit ? el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus bukti terima ' + (i + 1), html: ic('trash', 'sm'), onclick: function (e) {
        var b = e.currentTarget;
        confirmDlg('Hapus foto bukti terima ' + (i + 1) + '?', 'Hapus').then(function (ok) {
          if (!ok) return;
          busy(b, true);
          API.call('dk.proof', { id: d.id, shipId: s.id, delId: p.id }).then(function () { toast('Bukti terima dihapus', 'ok'); reload(); })
            .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk menghapus' : er.message, 'err'); busy(b, false); });
        });
      } }) : null));
  });
  if (canEdit && proof.length < 3) {
    var inp = el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: function (e) {
      var fl = e.target.files[0]; if (!fl) return;
      busy(addBtn, true);
      compressImage(fl, 1600, 0.78).then(function (url) { return API.call('dk.proof', { id: d.id, shipId: s.id, photo: url.split(',')[1] }); })
        .then(function () { toast('Bukti terima diunggah', 'ok'); reload(); })
        .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk mengunggah' : er.message, 'err'); }).finally(function () { busy(addBtn, false); inp.value = ''; });
    } });
    var addBtn = el('button', { class: 'btn sm soft', type: 'button', onclick: function () { inp.click(); } }, icEl('upload', 'sm'), ' Unggah bukti terima' + (proof.length ? ' (' + proof.length + '/3)' : ''));
    wrap.append(inp, el('div', null, addBtn));
  }
  return wrap.children.length ? wrap : null;
}

/** Kotak "Dokumen fisik" di detail pengajuan. */
function dkCard(d, reload) {
  var dk = d.dk, can = d.can || {};
  if (!dk || dk.phys !== 'ada' || d.pending) return null;
  var items = dk.items || [], sent = items.filter(function (i) { return i.st === 'sent'; }).length;
  var card = dtCard('Dokumen fisik', items.length ? sent + '/' + items.length + ' terkirim' : null);
  var body = el('div', { class: 'dt-pad dk-card' });
  body.append(el('div', { class: 'dk-state', html: dkChip(dk.state) + (dk.state === 'lengkap' && dk.doneAt ? ' <small class="muted">' + esc(fmtDate(dk.doneAt)) + '</small>' : '') }));
  var ck = el('div', { class: 'dt-ck' });
  items.forEach(function (i) {
    var k = i.st === 'sent' ? 'ok' : i.st === 'onway' ? 'warn' : 'wait';
    ck.append(el('div', { class: 'dt-cki ' + k }, el('span', { class: 'dt-cko', html: ic(k === 'ok' ? 'check' : k === 'warn' ? 'truck' : 'minus', 'sm') }),
      el('div', { class: 'grow' }, i.name), el('em', null, i.st === 'sent' ? 'Terkirim' : i.st === 'onway' ? 'Dalam pengiriman' : 'Belum dikirim')));
  });
  body.append(ck);
  if (dk.dest) body.append(el('div', { class: 'dk-sub' }, 'Tujuan · diminta ' + (dk.dest.askedByName ? dk.dest.askedByName + ', ' : '') + fmtDate(dk.dest.askedAt)), dkDestEl(dk.dest));
  if ((dk.ships || []).length) {
    body.append(el('div', { class: 'dk-sub' }, 'Pengiriman'));
    dk.ships.forEach(function (s) {
      var row = el('div', { class: 'dk-ship' }, el('span', { class: 'dt-fi', html: ic(s.mode === 'support' ? 'truck' : 'send', 'sm') }),
        el('div', { class: 'grow' }, el('b', null, s.mode === 'support' ? 'Lewat Unit Support' + (s.orderCode ? ' · ' + s.orderCode : '') : 'Kirim mandiri'),
          el('small', null, s.docs.join(', ')), s.note ? el('small', { class: 'dk-note' }, s.note) : null, el('small', null, (s.byName || '') + ' · ' + fmtDate(s.at, true))),
        el('span', { html: stChip(s.status, s.status === 'Gagal' ? 'Gagal Dikirimkan' : s.status) }));
      if (s.mode === 'support' && s.orderId && s.status !== 'Dibatalkan') { row.classList.add('tap'); row.onclick = function () { Router.go('so/' + s.orderId); }; }
      body.append(row);
      var pr = s.mode === 'mandiri' ? dkProofRow(d, s, !!can.dkItems, reload) : null; if (pr) body.append(pr);
    });
  }
  var btns = el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;margin-top:12px' });
  var lockDest = !!(dk.dest && dk.onway);   // Messenger sedang berjalan: tujuan dikunci
  if (can.dkAsk) btns.append(el('button', { class: 'btn ' + (dk.dest ? 'soft' : 'primary'), type: 'button', disabled: lockDest, onclick: function () { dkAskDlg(d, reload); } }, icEl(lockDest ? 'lock' : 'send', 'sm'), dk.dest ? ' Ubah tujuan' : ' Minta kirim dokumen'));
  if (can.dkShip) btns.append(el('button', { class: 'btn primary', type: 'button', onclick: function () { dkShipDlg(d, reload); } }, icEl('truck', 'sm'), ' Kirim dokumen'));
  if (can.dkItems) btns.append(el('button', { class: 'btn soft', type: 'button', onclick: function () { dkItemsDlg(d, reload); } }, icEl('edit', 'sm'), ' Ubah daftar'));
  if (btns.children.length) body.append(btns);
  card.append(body);
  return card;
}

/* ================= Menu Dokumen Keluar (Admin & Direktur Unit Kerja) ================= */
var PageDK = {
  render: function (v) {
    var n = new Date();
    var st = v._st = v._st || { preset: 'month', from: isoDate(new Date(n.getFullYear(), n.getMonth(), 1)), to: isoDate(new Date(n.getFullYear(), n.getMonth() + 1, 0)), tab: 0, f: '' };
    var q = { from: st.preset === 'all' ? '' : st.from, to: st.preset === 'all' ? '' : st.to };
    var key = 'dk_list_' + q.from + '_' + q.to, cached = LS.get(key, null);
    if (cached) PageDK.paint(v, st, cached); else v.innerHTML = loadingHtml();
    return API.call('dk.list', q).then(function (res) {
      LS.set(key, res);
      if (Router.cur && Router.cur.el === v) PageDK.paint(v, st, res);
    }).catch(function (e) {
      if (!cached) v.innerHTML = emptyHtml('alert', e.network ? 'Offline — buka kembali saat terhubung.' : e.message);
      else if (e.network) toast('Offline — menampilkan data tersimpan');
    });
  },
  paint: function (v, st, res) {
    var rows = res.rows || [];
    var tiles = [['diminta', 'Diminta kirimkan', 'warn'], ['sebagian', 'Sebagian', 'info'], ['lengkap', 'Lengkap', 'ok']];
    var list = st.f ? rows.filter(function (x) { return x.state === st.f; }) : rows;
    var keepY = window.scrollY;
    var cnt = { diminta: 0, sebagian: 0, lengkap: 0 }; rows.forEach(function (x) { cnt[x.state] = (cnt[x.state] || 0) + 1; });
    v.innerHTML = '<div class="kf-head">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman">' + ['Daftar', 'Rekap'].map(function (t, i) { return '<button type="button" role="tab" data-t="' + i + '" aria-selected="' + (i === st.tab) + '">' + t + '</button>'; }).join('') + '</div>' +
      '<div class="kf-tools"><button class="btn db-per" type="button" id="per">' + ic('calendar', 'sm') + '<span>' + esc(dashPeriodLabel(st)) + '</span>' + ic('down', 'sm') + '</button>' +
      '<button class="btn kf-xls" type="button" id="xls" aria-label="Ekspor Excel" title="Ekspor Excel">' + ic('download', 'sm') + '</button></div>' +
      '<div class="tk-tiles dk-tiles" role="tablist" aria-label="Status">' + tiles.map(function (t) {
        var on = st.f === t[0];
        return '<button type="button" role="tab" class="tk-tile ' + t[2] + (on ? ' on' : '') + '" data-f="' + t[0] + '" aria-selected="' + on + '"><b>' + (cnt[t[0]] || 0) + '</b><span>' + t[1] + '</span></button>';
      }).join('') + '</div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    var p0 = el('div', { class: 'hp-pane', role: 'tabpanel' }), p1 = el('div', { class: 'hp-pane', role: 'tabpanel' });
    p0.innerHTML = '<div class="tk-body">' + (list.length ? '<div class="tk-list">' + list.map(PageDK.card).join('') + '</div>'
      : emptyHtml(st.f ? 'check' : 'send', st.f ? 'Tidak ada yang berstatus ' + DK_ST[st.f][1] : 'Belum ada permintaan kirim dokumen')) + '</div>';
    p1.innerHTML = '<div class="tk-body">' + PageDK.recap(res.recap || {}) + '</div>';
    pager.append(p0, p1); v.append(pager);
    var head = v.firstElementChild;
    var mark = function () { Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (x) { x.setAttribute('aria-selected', String(Number(x.dataset.t) === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = i; mark(); });
    pg.go(st.tab, false);
    window.scrollTo(0, keepY);
    $('#per', v).onclick = function () { dashPeriodSheet(st, function () { PageDK.render(v); }); };
    $('#xls', v).onclick = function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('dk.export', { from: st.preset === 'all' ? '' : st.from, to: st.preset === 'all' ? '' : st.to }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
        .catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
    };
    v.onclick = function (e) {
      var f = e.target.closest('[data-f]');
      if (f) { st.f = st.f === f.dataset.f ? '' : f.dataset.f; st.tab = 0; PageDK.paint(v, st, res); return; }
      var t = e.target.closest('[data-t]');
      if (t) { st.tab = Number(t.dataset.t); pg.go(st.tab, true); mark(); return; }
      var g = e.target.closest('[data-go]'); if (g) Router.go(g.dataset.go);
    };
  },
  card: function (x) {
    var pct = x.total ? Math.round(x.sent * 100 / x.total) : 0, c = comp((DB.requests[x.id] || {}).companyId);
    return '<div class="tk-card dk-row" data-go="req/' + esc(x.id) + '"><div class="tk-top"><div class="grow" style="min-width:0"><div class="tk-t">' + esc(x.client || '-') + '</div>' +
      '<div class="tk-s">' + esc(x.svc) + ' · ' + esc(x.code) + '</div></div>' + dkChip(x.state) + '</div>' +
      '<div class="kf-bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="tk-row dk-meta"><span class="dk-u">' + (c ? unitMark(c, 'sm') : '') + '<span>' + esc(x.unit) + '</span></span><b>' + x.sent + '/' + x.total + ' terkirim</b></div>' +
      '<div class="dk-when">Diminta ' + esc(fmtDate(x.askedAt)) + (x.onway ? ' · ' + x.onway + ' dalam pengiriman' : '') + '</div></div>';
  },
  /** Rekap: per bulan & status, per unit pengaju, per layanan, cara kirim. */
  recap: function (rc) {
    if (!(rc.month || []).length) return emptyHtml('sheet', 'Belum ada data di periode ini');
    var bars = function (list, title, sub) {
      if (!list || !list.length) return '';
      var mx = Math.max.apply(null, list.map(function (o) { return o.n; }).concat([1]));
      return '<section class="dt-card kr-card"><div class="dt-h"><h2>' + title + '</h2><span>' + sub + '</span></div><div class="kr-list">' + list.map(function (o) {
        return '<div class="kr-row"><div class="kr-t"><span>' + esc(o.name) + '</span><b>' + o.n + '</b></div>' +
          '<div class="db-stack" style="width:' + Math.max(4, Math.round(o.n * 100 / mx)) + '%">' + ['lengkap', 'sebagian', 'diminta'].map(function (k) { return o[k] ? '<i class="dk-' + k + '" style="flex:' + o[k] + '"></i>' : ''; }).join('') + '</div>' +
          '<div class="kr-s">' + [['diminta', 'Diminta kirimkan'], ['sebagian', 'Sebagian'], ['lengkap', 'Lengkap']].filter(function (k) { return o[k[0]]; }).map(function (k) { return '<span class="dk-t-' + k[0] + '">' + k[1] + ' ' + o[k[0]] + '</span>'; }).join('') + '</div></div>';
      }).join('') + '</div></section>';
    };
    var h = '<div class="kr-leg"><span><i class="dk-diminta"></i>Diminta kirimkan</span><span><i class="dk-sebagian"></i>Sebagian</span><span><i class="dk-lengkap"></i>Lengkap</span></div>';
    h += bars(rc.month, 'Per bulan', rc.month.length + ' bulan');
    h += bars(rc.who, 'Per unit pengaju', rc.who.length + ' unit');
    h += bars(rc.svc, 'Per layanan', rc.svc.length + ' layanan');
    var how = rc.how || [], mx = Math.max.apply(null, how.map(function (o) { return o.n; }).concat([1]));
    h += '<section class="dt-card kr-card"><div class="dt-h"><h2>Cara kirim</h2><span>pengiriman</span></div><div class="kr-list">' + how.map(function (o) {
      return '<div class="kr-row"><div class="kr-t"><span>' + esc(o.name) + ' <small>· ' + o.docs + ' dokumen</small></span><b>' + o.n + '</b></div>' +
        '<div class="db-track1"><i class="dk-how ' + o.key + '" style="width:' + Math.round(o.n * 100 / mx) + '%"></i></div>' +
        '<div class="kr-s"><span class="ok">Selesai ' + o.done + '</span>' + (o.run ? '<span class="warn">Dalam pengiriman ' + o.run + '</span>' : '') + (o.cancel ? '<span class="mut">Batal / gagal ' + o.cancel + '</span>' : '') + '</div></div>';
    }).join('') + '</div></section>';
    return h;
  }
};
