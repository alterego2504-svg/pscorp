/* PSCorp — Pengajuan Keuangan (update-98): sewa, maintenance, pengadaan, kegiatan, dan lainnya.
 * Memakai kerangka modul Keuangan (Bill.kit). Data (DB.dana) dikirim server hanya untuk akun yang berhak. */
'use strict';
var Dana = (function () {
  var kit = Bill.kit, sec = kit.sec, quiet = function () {};
  var ROLES = { admin_uu: 'admin', fin_uk: 'admin', admin_us: 'admin', dir_uu: 'direktur', dir_uk: 'direktur', fin_pst: 'finpst', dir_pst: 'dirpst' };
  var MAX = 3, kinds = function () { return DB.danaKinds || []; };
  var who = function () { return ROLES[role()] || ''; }, pst = function () { return who() === 'finpst' || who() === 'dirpst'; };
  var on = function () { return !!(DB.me && DB.me.dana && who()); };
  var list = function () { return DB.dana || []; }, byId = function (id) { return list().find(function (d) { return d.id === id; }) || null; };
  var cn = function (id) { return (comp(id) || {}).name || '-'; };
  var isAdm = function (d) { return who() === 'admin' && d.companyId === DB.me.companyId; }, isDir = function (d) { return who() === 'direktur' && d.approverId && d.approverId === DB.me.companyId; };
  // status: [warna chip, label, label kotak, warna kotak]
  var ST = { direktur: ['Menunggu', 'Menunggu Direktur', 'Direktur', 'warn'], verifikasi: ['Menunggu', 'Menunggu verifikasi', 'Verifikasi', 'info'], pusat: ['Menunggu', 'Menunggu Direktur Pusat', 'Dir. Pusat', 'info'], revisi: ['Hold', 'Perlu revisi', 'Revisi', 'err'],
    revisidir: ['Hold', 'Direvisi Direktur', 'Revisi', 'err'], setuju: ['Selesai', 'Disetujui', 'Disetujui', 'ok'], tolak: ['Ditolak', 'Ditolak', 'Ditolak', 'err'], tarik: ['Dibatalkan', 'Ditarik', 'Ditarik', 'gray'] };
  var done = function (d) { return d.status === 'setuju' || d.status === 'tolak' || d.status === 'tarik'; };
  var badge = function (d) { return stChip(ST[d.status][0], ST[d.status][1]); };
  function steps(d) {
    var L = (d.approverId ? ['Direktur'] : []).concat(['Verifikasi', 'Dir. Pusat', 'Disetujui']), s = d.status, off = d.approverId ? 0 : -1;
    var i = s === 'direktur' || s === 'revisi' || s === 'revisidir' ? 0 : s === 'verifikasi' ? 1 + off : s === 'pusat' ? 2 + off : 9;
    return L.map(function (l, k) { return [l, s === 'setuju' ? 'ok' : s === 'tolak' || s === 'tarik' ? 'off' : k < i ? 'done' : k > i ? 'todo' : s === 'revisi' || s === 'revisidir' ? 'hold' : 'curw']; });
  }
  /** Yang ditunggu dari akun ini: label tombol di kartu. */
  function need(d) {
    var s = d.status;
    if (s === 'direktur') return isDir(d) ? 'Tinjau' : '';
    if (s === 'revisi') return isAdm(d) ? 'Revisi' : '';
    if (s === 'revisidir') return isDir(d) ? 'Revisi' : '';
    return s === 'verifikasi' && who() === 'finpst' ? 'Verifikasi' : s === 'pusat' && who() === 'dirpst' ? 'Tinjau' : '';
  }
  function card(d) {
    var a = need(d), far = d.companyId !== DB.me.companyId;
    return '<div class="tk-card' + (a ? ' urgent' : '') + '" data-go="dana/' + esc(d.id) + '"><div class="tk-top">' + tkMark(d.companyId) + '<div class="grow"><div class="tk-t">' + esc(d.purpose) + '</div><div class="tk-s">' + esc((far ? cn(d.companyId) + ' · ' : '') + d.kind) + '</div></div><div class="tk-bd">' + badge(d) + '</div></div>' + stepsHtml(steps(d)) +
      '<div class="tk-row"><b class="kf-amt grow">' + rp(d.amount) + '</b>' + (a ? '<button class="btn primary sm" type="button" data-act="' + esc(d.id) + '">' + a + '</button>' : '') + '</div>' +
      '<div class="tk-row"><span class="tk-meta">' + esc((d.no ? d.no + ' · ' : '') + fmtDate(d.createdAt) + ' · ' + d.createdByName + (d.files.length ? ' · ' + d.files.length + ' lampiran' : '')) + '</span></div></div>';
  }
  var guardOn = function (v) { if (on() && DB.dana) return true; v.innerHTML = on() ? loadingHtml() : emptyHtml('lock', 'Modul Keuangan belum diatur'); return false; };
  var back = function () { if (history.length > 1) history.back(); else Router.go('dana'); };

  /* ---------- daftar ---------- */
  var OpenAct = null, per = null;
  var PageList = {
    keep: true,
    render: function (v) {
      if (!guardOn(v)) return;
      var st = v._st = v._st || { q: '', tile: {} }, D = list();
      var T = [['tunggu', 'Perlu tindakan', need], ['jalan', 'Berjalan', function (d) { return !done(d) && !need(d); }], ['selesai', 'Selesai', done]];
      if (who() === 'admin') T = [['jalan', 'Berjalan', function (d) { return !done(d); }], T[2]];
      var TILE = { jalan: ['direktur', 'verifikasi', 'pusat', 'revisi'], selesai: ['setuju', 'tolak', 'tarik'] };
      if (pst() || (comp(DB.me.companyId) || {}).type === 'support') TILE.jalan = pst() ? ['verifikasi', 'pusat', 'revisi'] : ['verifikasi', 'pusat', 'revisi'];
      var tab = function (k) { return T.find(function (t) { return t[0] === k; }); }, same = function (d, s) { return d.status === s || (s === 'revisi' && d.status === 'revisidir'); };
      var draw = kit.listPage(v, { cur: 'dana', label: 'Pengajuan Keuangan', state: st, ph: 'Cari keperluan, unit, nomor', tabs: T.map(function (t) { return [t[0], t[1], t[0] === 'tunggu' ? D.filter(t[2]).length : 0]; }),
        tools: '<span class="tk-tools">' + (who() === 'finpst' ? '<a class="iconbtn" href="#/dana/jenis" title="Jenis pengajuan" aria-label="Jenis pengajuan">' + ic('settings', 'sm') + '</a>' : '') + '<button type="button" class="iconbtn" data-xls title="Unduh Excel" aria-label="Unduh Excel">' + ic('download', 'sm') + '</button></span>',
        panel: function (k) {
          if (!TILE[k]) return '';
          var all = D.filter(tab(k)[2]);
          return '<div class="tk-tiles" role="tablist" aria-label="Status" style="grid-template-columns:repeat(' + TILE[k].length + ',minmax(0,1fr))">' + TILE[k].map(function (s) {
            var f = st.tile[k] === s; return '<button type="button" role="tab" class="tk-tile ' + ST[s][3] + (f ? ' on' : '') + '" data-tile="' + s + '" data-k="' + k + '" aria-selected="' + f + '"><b>' + all.filter(function (d) { return same(d, s); }).length + '</b><span>' + ST[s][2] + '</span></button>';
          }).join('') + '</div>';
        },
        body: function (k) {
          var f = TILE[k] && st.tile[k], l = D.filter(function (d) { return tab(k)[2](d) && (!f || same(d, f)) && kit.hit(st.q, [d.purpose, d.kind, d.no, cn(d.companyId), d.createdByName]); });
          l.sort(function (a, b) { return !!need(b) - !!need(a) || b.updatedAt - a.updatedAt; });
          return l.length ? sec(f ? ST[f][1] : k === 'tunggu' ? 'Menunggu Anda' : 'Semua', l.length) + '<div class="tk-list">' + l.map(card).join('') + '</div>' : emptyHtml(st.q ? 'search' : k === 'tunggu' ? 'check' : 'file', st.q ? 'Tidak ada yang cocok' : k === 'tunggu' ? 'Tidak ada yang menunggu Anda' : k === 'selesai' ? 'Belum ada pengajuan yang selesai' : 'Belum ada pengajuan');
        } });
      if (who() === 'admin') v.append(el('div', { class: 'actions-bar bl-bar' }, el('button', { class: 'btn primary block', type: 'button', onclick: function () { Router.go('dana/new'); } }, icEl('plus', 'sm'), ' Buat pengajuan')));
      v.onclick = function (e) {
        var t = e.target.closest('[data-tile],[data-act],[data-go],[data-xls]'); if (!t) return;
        if (t.dataset.tile) { st.tile[t.dataset.k] = st.tile[t.dataset.k] === t.dataset.tile ? '' : t.dataset.tile; return draw(); }
        if (t.dataset.xls !== undefined) return excel(t);
        if (t.dataset.act) { OpenAct = t.dataset.act; var d = byId(t.dataset.act); return Router.go((need(d) === 'Revisi' ? 'dana/rev/' : 'dana/') + t.dataset.act); }
        Router.go(t.dataset.go);
      };
    }
  };
  function excel(btn) {
    var n = new Date(); per = per || { preset: 'month', from: isoDate(new Date(n.getFullYear(), n.getMonth(), 1)), to: isoDate(new Date(n.getFullYear(), n.getMonth() + 1, 0)) };
    dashPeriodSheet(per, function () {
      var d = function (s) { return Number(String(s).replace(/-/g, '')); };
      busy(btn, true); API.call('dana.export', per.preset === 'all' ? {} : { from: d(per.from), to: d(per.to) }).then(kit.save).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mengunduh' : e.message, 'err'); }).finally(function () { busy(btn, false); });
    });
  }

  /* ---------- formulir: baru & revisi ---------- */
  function form(v, d) {
    var st = v._st = v._st || { op: kit.opId(), kind: d ? d.kind : '', purpose: d ? d.purpose : '', amount: d ? d.amount : 0, keep: d ? d.files.slice() : [], add: [] };
    var opts = kinds().slice(); if (st.kind && opts.indexOf(st.kind) < 0) opts.unshift(st.kind);   // jenis lama yang sudah dihapus dari daftar
    var sel = el('select', { 'aria-label': 'Jenis', onchange: function (e) { st.kind = e.target.value; } }, [el('option', { value: '', disabled: true, selected: !st.kind }, 'Pilih jenis')].concat(opts.map(function (k) { return el('option', { value: k, selected: st.kind === k }, k); })));
    var docs = el('div', { class: 'dt-docs', style: 'padding:0' }), inp = el('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, hidden: true, onchange: function (e) { Array.prototype.slice.call(e.target.files || []).forEach(function (f) { if (st.keep.length + st.add.length < MAX) st.add.push(f); }); inp.value = ''; files(); } });
    var more = el('button', { class: 'btn soft block mt', type: 'button', onclick: function () { inp.click(); } }, icEl('camera', 'sm'), ' Foto atau pilih berkas');
    var files = function () {
      docs.innerHTML = ''; more.hidden = st.keep.length + st.add.length >= MAX;
      [st.keep, st.add].forEach(function (L) { L.forEach(function (f, i) { docs.append(el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic(/^image/.test(f.mime || f.type) ? 'image' : 'file', 'sm') }), el('div', { class: 'grow' }, el('b', null, f.name), f.size ? el('small', null, fmtSize(f.size)) : null), el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus ' + f.name, html: ic('trash', 'sm'), onclick: function () { L.splice(i, 1); files(); } }))); }); });
    };
    var send = function (e) {
      var btn = e.currentTarget;
      if (!st.kind) return toast('Pilih jenis pengajuan', 'err');
      if (!st.purpose.trim()) return toast('Isi keperluan', 'err');
      if (!(st.amount > 0)) return toast('Isi nominal', 'err');
      busy(btn, true);
      Promise.all(st.add.map(kit.proofFile)).then(function (l) {
        var p = { opId: st.op, kind: st.kind, purpose: st.purpose.trim(), amount: st.amount, files: l };
        if (d) Object.assign(p, { id: d.id, rev: d.rev, keep: st.keep.map(function (f) { return f.id; }) });
        return kit.run(btn, d ? 'dana.revise' : 'dana.create', p, d ? 'Revisi terkirim' : 'Pengajuan terkirim').then(function (r) { location.replace('#/dana/' + r.id); });
      }).catch(function (er) { if (!er.code && !er.network) toast(er.message, 'err'); }).finally(function () { busy(btn, false); });
    };
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left', 'sm'), onclick: back }), el('h2', null, d ? 'Revisi pengajuan' : 'Pengajuan baru')),
      el('div', { class: 'dt-col bl-form' },
        d && d.note ? el('div', { class: 'note warn' }, el('b', null, 'Catatan ' + d.noteBy), el('div', { class: 'sm', style: 'margin-top:4px;white-space:pre-line' }, d.note)) : null,
        el('div', { class: 'card' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jenis'), sel),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Keperluan'), el('textarea', { rows: 3, maxlength: 500, 'aria-label': 'Keperluan', oninput: function (e) { st.purpose = e.target.value; } }, st.purpose)),
          kit.money('Nominal', st.amount, function (n) { st.amount = n; })),
        el('div', { class: 'card' }, el('div', { class: 'between mb' }, el('h3', { style: 'margin:0' }, 'Lampiran'), el('span', { class: 'sm muted' }, 'Tidak wajib')), docs, more, inp),
        el('button', { class: 'btn primary block', type: 'button', onclick: send }, (d && d.status === 'revisidir') || (comp(DB.me.companyId) || {}).type === 'support' ? 'Kirim ke Unit Pusat' : 'Ajukan ke Direktur')));
    files();
  }
  var PageNew = { live: false, render: function (v) { if (guardOn(v)) form(v, null); } };
  var PageRev = { live: false, render: function (v, params) {
    if (!guardOn(v)) return;
    var d = byId(params[0]);
    if (!d || need(d) !== 'Revisi') { v.innerHTML = emptyHtml('file', 'Pengajuan ini tidak menunggu revisi Anda', { btn: { label: 'Kembali', href: '#/dana' } }); return; }
    form(v, d);
  } };

  /* ---------- jenis pengajuan (Admin Finance Unit Pusat) ---------- */
  var PageKinds = {
    render: function (v) {
      if (!guardOn(v)) return;
      var L = kinds(), ask = function (title, val, ok) { return formDlg(title, [{ key: 'name', label: 'Nama jenis', required: true, value: val }], ok); };
      var go = function (t, p, msg) { return kit.run(t, 'dana.kinds', p, msg).catch(quiet); };
      v.innerHTML = '';
      v.append(el('div', { class: 'head' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left', 'sm'), onclick: back }), el('h2', null, 'Jenis pengajuan')),
        el('div', { class: 'dt-col bl-form' }, el('section', { class: 'dt-card' }, el('div', { class: 'dt-docs' }, L.map(function (k) {
          return el('div', { class: 'dt-file' }, el('div', { class: 'grow' }, el('b', null, k)),
            el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Ubah ' + k, html: ic('edit', 'sm'), onclick: function () { ask('Ubah jenis', k, 'Simpan').then(function (r) { if (r && r.name.trim() !== k) go(null, { op: 'rename', old: k, name: r.name }, 'Jenis diubah'); }); } }),
            el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus ' + k, disabled: L.length === 1, html: ic('trash', 'sm'), onclick: function () { confirmDlg('Pengajuan yang sudah memakai jenis ini tidak berubah.', 'Hapus', { title: 'Hapus ' + k + '?' }).then(function (ok) { if (ok) go(null, { op: 'delete', old: k }, 'Jenis dihapus'); }); } }));
        }))), el('button', { class: 'btn primary block', type: 'button', onclick: function () { ask('Tambah jenis', '', 'Tambah').then(function (r) { if (r) go(null, { op: 'add', name: r.name }, 'Jenis ditambahkan'); }); } }, icEl('plus', 'sm'), ' Tambah jenis')));
    }
  };

  /* ---------- detail ---------- */
  var cache = {};
  function fileRun(e, p, fn) {
    var t = e.currentTarget, k = JSON.stringify(p); busy(t, true);
    (cache[k] ? Promise.resolve(cache[k]) : API.call('dana.file', p).then(function (f) { if (Object.keys(cache).length > 5) cache = {}; return (cache[k] = f); })).then(fn)
      .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk mengambil berkas' : er.message || 'Gagal menyiapkan berkas', 'err'); }).finally(function () { busy(t, false); });
  }
  function view(x) {
    if (!/^image\/(png|jpe?g|webp)$/.test(x.mime)) return kit.save(x);
    modal({ title: x.name, body: el('img', { src: 'data:' + x.mime + ';base64,' + x.data, alt: x.name, style: 'width:100%;border-radius:12px;display:block' }), actions: [{ label: 'Unduh', onClick: function () { kit.save(x); } }, { label: 'Tutup', cls: 'primary' }] });
  }
  var PageOne = {
    render: function (v, params) {
      if (!guardOn(v)) return;
      var d = byId(params[0]);
      if (!d) { v.innerHTML = emptyHtml('file', 'Pengajuan tidak ditemukan', { btn: { label: 'Lihat semua pengajuan', href: '#/dana' } }); return; }
      var s = d.status, a = need(d), A = [], M = [], was = $('.dt-pages', v) && v._id === d.id && v._s === s ? $('.dt-pages', v).dataset.p : ''; v._id = d.id; v._s = s;
      var go = function (t, act, note, msg) { return kit.run(t && t.nodeType ? t : null, 'dana.act', { opId: kit.opId(), id: d.id, rev: d.rev, act: act, note: note || '' }, msg).catch(quiet); };
      var ask = function (label, act, icon, title, msg) { return { icon: icon, label: label, fn: function (t) { formDlg(title, [{ key: 'note', label: 'Alasan', type: 'textarea', required: true }], title.split(' ')[0]).then(function (r) { if (r) go(t, act, r.note, msg); }); } }; };
      var yes = function (label, act, msg, text) { return { icon: 'check', label: label, fn: function (t) { confirmDlg(text, label.split(' ')[0], { danger: false }).then(function (ok) { if (ok) go(t, act, '', msg); }); } }; };
      var fix = ask(s === 'direktur' ? 'Kembalikan ke Admin' : 'Kembalikan untuk direvisi', 'return', 'refresh', 'Kembalikan pengajuan', 'Pengajuan dikembalikan'), no = ask('Tolak', 'reject', 'x', 'Tolak pengajuan', 'Pengajuan ditolak');
      if (a === 'Revisi') A.push({ icon: 'edit', label: 'Revisi pengajuan', fn: function () { Router.go('dana/rev/' + d.id); } });
      if (a === 'Verifikasi') A.push(yes('Verifikasi', 'verify', 'Pengajuan diteruskan ke Direktur Pusat', rp(d.amount) + ' diteruskan ke Direktur Unit Pusat.'));
      if (a === 'Tinjau') A.push(s === 'pusat' ? yes('Setujui', 'accept', 'Pengajuan disetujui', 'Setujui ' + rp(d.amount) + ' untuk ' + cn(d.companyId) + '? Surat Persetujuan langsung terbit.') : yes('Setujui', 'approve', 'Pengajuan diteruskan ke Unit Pusat', 'Setujui pengajuan ' + rp(d.amount) + '?'));
      if (a && a !== 'Revisi') A.push(fix, no);
      if (s === 'revisidir' && a) A.push(no);
      if (isAdm(d) && (s === 'revisi' || s === (d.approverId ? 'direktur' : 'verifikasi'))) M.push({ icon: 'trash', label: 'Tarik pengajuan', danger: true, fn: function (t) { confirmDlg('Pengajuan yang ditarik tidak diproses lagi.', 'Tarik pengajuan', { title: 'Tarik pengajuan?', danger: true, cancel: 'Tutup' }).then(function (ok) { if (ok) go(t, 'withdraw', '', 'Pengajuan ditarik'); }); } });
      var F = dtFrame(v, { back: 'dana', code: d.no || 'Pengajuan Keuangan', badges: badge(d) + stChip('Dibatalkan', d.kind), title: rp(d.amount), sub: d.purpose, steps: steps(d), actions: A, menu: M }), col = F.col;
      if (d.note && (s === 'revisi' || s === 'revisidir' || s === 'tolak')) col.append(el('div', { class: 'note ' + (s === 'tolak' ? 'err' : 'warn') }, el('b', null, (s === 'tolak' ? 'Ditolak ' : 'Catatan ') + d.noteBy), el('div', { class: 'sm', style: 'white-space:pre-line;margin-top:4px' }, d.note)));
      if (s === 'setuju') {
        var c = dtCard('Surat Persetujuan', null), p = { id: d.id, v: d.updatedAt };
        c.append(el('div', { class: 'dt-docs' }, el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }), el('div', { class: 'grow' }, el('b', null, 'Surat Persetujuan'), el('small', null, d.no)),
          el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, el('button', { class: 'btn sm soft', type: 'button', onclick: function (e) { fileRun(e, p, kit.save); } }, 'PDF'),
            Wa.can() ? el('button', { class: 'iconbtn wa-btn', type: 'button', title: 'Bagikan ke WhatsApp', 'aria-label': 'Bagikan surat ke WhatsApp', html: ic('whatsapp', 'sm'), onclick: function (e) { fileRun(e, p, kit.shareWa); } }) : null))));
        col.append(c);
      }
      var inf = dtCard('Pengajuan', null);
      inf.append(dtKv([['Keperluan', d.purpose, true], ['Unit pengaju', kvUnit(d.companyId), true], ['Diajukan oleh', d.createdByName], ['Tanggal pengajuan', fmtDate(d.createdAt)]]));
      col.append(inf);
      if (d.files.length) {
        var lc = dtCard('Lampiran', String(d.files.length));
        lc.append(el('div', { class: 'dt-docs' }, d.files.map(function (f) { return el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic(/^image/.test(f.mime) ? 'image' : 'file', 'sm') }), el('div', { class: 'grow' }, el('b', null, f.name)), el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Lihat ' + f.name, html: ic('eye', 'sm'), onclick: function (e) { fileRun(e, { id: d.id, fileId: f.id }, view); } })); })));
        col.append(lc);
      }
      var tl = dtTimeline(d.history.slice().reverse().map(function (h) { return { t: h.act, s: h.by + ' · ' + fmtDate(h.at, true), note: h.note, tone: /kembali|tolak|tarik/i.test(h.act) ? 'bad' : /setujui|verifikasi/i.test(h.act) ? 'good' : '' }; }), 'Belum ada aktivitas.');
      $('h2', tl).textContent = 'Riwayat'; F.prog.append(tl);
      if (A.length && (OpenAct === d.id || was === 'act')) requestAnimationFrame(function () { F.show('act', true); });
      OpenAct = null;
    }
  };

  /* ---------- menu ---------- */
  return {
    on: on,
    nav: function (r, items) {
      if (!items || r !== role() || !on() || items.some(function (n) { return n[0] === 'dana'; })) return items;
      var out = items.slice(), at = pst() ? 0 : out.findIndex(function (n) { return n[0] === (r === 'fin_uk' ? 'finrep' : 'inv'); });
      out.splice(at + 1, 0, ['dana', 'Pengajuan Keuangan', 'send']);
      return out;
    },
    pages: { list: PageList, make: PageNew, revise: PageRev, kinds: PageKinds, one: PageOne }, roles: Object.keys(ROLES)
  };
})();
