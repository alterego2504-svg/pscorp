/* PSCorp — menu Informasi: posting dokumen dari Unit Kerja / Unit Support / Superadmin.
 * Penerima hanya melihat & mengunduh. Data tersimpan di perangkat (bisa dibuka offline). */
'use strict';
var INFO_POSTERS = ['superadmin', 'admin_uk', 'dir_uk', 'admin_us', 'admin_uu', 'dir_uu', 'dir_pst', 'fin_pst'];
var isPst = function () { return role() === 'dir_pst' || role() === 'fin_pst'; };   // akun Unit Pusat
var INFO_INTERNAL = ['admin_uu', 'dir_uu'];
var INFO_TARGET_LABEL = { all: 'Semua akun', company: 'Unit Usaha', users: 'Personal', request: 'Pengajuan' };
var INFO_TARGET_IC = { all: 'users', company: 'building', users: 'user', request: 'clipboard' };

function infoFileRow(f, pending) {
  return el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('file') }),
    el('div', { class: 'grow' }, el('div', { class: 't' }, f.name), el('div', { class: 's' }, fmtSize(f.size))),
    DocCache.has[f.id] ? el('span', { class: 'off-badge', title: 'Tersimpan di perangkat' }, 'offline') : null,
    pending ? null : Wa.btn(f),
    pending ? el('span', { class: 'st st-Menunggu' }, 'mengunggah') :
    el('button', { class: 'iconbtn', type: 'button', title: 'Unduh', html: ic('download', 'sm'), onclick: function (e) { downloadDoc(f, e.currentTarget); } }));
}

/** Kartu satu posting (dipakai di halaman Informasi & detail pengajuan). */
function infoCard(i, opt) {
  opt = opt || {};
  var card = el('div', { class: 'card info-card' + (i.pending ? ' pending' : '') });
  card.append(el('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap;gap:12px' },
    el('div', { class: 'info-ic', html: ic(INFO_TARGET_IC[i.target] || 'megaphone') }),
    el('div', { class: 'grow', style: 'min-width:0' },
      el('div', { class: 'b', style: 'font-size:var(--t-head)' }, i.title),
      el('div', { class: 'xs muted' }, (i.ownerName || 'PSCorp') + ' · ' + (i.createdByName || '') + ' · ' + fmtDate(i.createdAt, true) + (i.pending ? ' · menunggu sinyal' : '')),
      opt.noTarget ? null : el('span', { class: 'info-tg' }, (INFO_TARGET_LABEL[i.target] || '') + (i.target !== 'all' && i.targetLabel ? ': ' + i.targetLabel : ''))),
    i.canDelete && !i.pending ? el('button', { class: 'iconbtn danger', type: 'button', title: 'Hapus', html: ic('trash', 'sm'), onclick: function () {
      confirmDlg('Hapus informasi "' + i.title + '" beserta lampirannya? Penerima tidak bisa melihatnya lagi.', 'Hapus').then(function (ok) {
        if (!ok) return;
        API.call('info.delete', { id: i.id }).then(function () { DB.infos = (DB.infos || []).filter(function (x) { return x.id !== i.id; }); changed('infos'); toast('Informasi dihapus', 'ok'); if (opt.onChange) opt.onChange(); })
          .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
      });
    } }) : null));
  if (i.body) card.append(el('p', { class: 'info-body' }, i.body));
  if ((i.files || []).length) { var l = el('div', { class: 'list mt' }); i.files.forEach(function (f) { l.append(infoFileRow(f, i.pending)); }); card.append(l); }
  if (i.target === 'request' && !opt.noTarget && i.targetIds && i.targetIds[0]) card.append(el('a', { class: 'btn sm soft mt', href: '#/req/' + i.targetIds[0], html: ic('clipboard', 'sm') + ' Lihat pengajuan' }));
  return card;
}

var PageInfo = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { tab: 'all', q: '' };
    var can = INFO_POSTERS.indexOf(role()) >= 0;
    var list = (DB.infos || []).slice().sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); });
    var tabs = role() === 'team_us' || isKrMe() || isPst() || isGA() ? [['all', 'Semua'], ['general', 'Pengumuman']] : [['all', 'Semua'], ['request', 'Dokumen pengajuan'], ['general', 'Pengumuman']];
    var q = st.q.toLowerCase();
    var shown = list.filter(function (i) {
      if (st.tab === 'request' && i.target !== 'request') return false;
      if (st.tab === 'general' && i.target === 'request') return false;
      return !q || (i.title + ' ' + (i.body || '') + ' ' + (i.targetLabel || '') + ' ' + (i.ownerName || '') + ' ' + (i.files || []).map(function (f) { return f.name; }).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('h2', null, 'Informasi'), el('div', { class: 'grow' }),
      el('a', { class: 'btn soft', href: '#/events', html: ic('calendar', 'sm') + ' Kegiatan' }),
      can || EVENT_CREATORS.indexOf(role()) >= 0 ? el('button', { class: 'btn primary', type: 'button', html: ic('plus', 'sm') + ' Buat informasi', onclick: infoCreateChoice }) : null));
    var qi = el('input', { type: 'search', placeholder: 'Cari judul, isi, atau nama file…', value: st.q, oninput: function (e) { st.q = e.target.value; PageInfo.render(v); var x = $('.search input', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); } });
    v.firstElementChild.append(el('div', { class: 'search pg-search', html: ic('search') }, qi));
    // halaman geser: Semua | Dokumen pengajuan | Pengumuman
    var keepY = window.scrollY, keys = tabs.map(function (t) { return t[0]; });
    var head = v.firstElementChild;
    var tb = el('div', { class: 'tk-tabs pg-tabs', role: 'tablist', 'aria-label': 'Halaman informasi' }, tabs.map(function (t) {
      return el('button', { type: 'button', role: 'tab', 'data-t': t[0], 'aria-selected': String(st.tab === t[0]), onclick: function () { st.tab = t[0]; mark(); pg.go(keys.indexOf(st.tab), true); } }, t[1]);
    }));
    head.append(tb);
    var pager = el('div', { class: 'hp pg-pager' });
    keys.forEach(function (k) {
      var items = list.filter(function (i) {
        if (k === 'request' && i.target !== 'request') return false;
        if (k === 'general' && i.target === 'request') return false;
        return !q || (i.title + ' ' + (i.body || '') + ' ' + (i.targetLabel || '') + ' ' + (i.ownerName || '') + ' ' + (i.files || []).map(function (f) { return f.name; }).join(' ')).toLowerCase().indexOf(q) >= 0;
      });
      var p = el('div', { class: 'hp-pane', role: 'tabpanel' });
      if (!items.length) {
        var mk = !list.length && (can || EVENT_CREATORS.indexOf(role()) >= 0);
        var em = el('div', { html: list.length ? emptyHtml('search', 'Tidak ada yang cocok') : emptyHtml('megaphone', 'Belum ada informasi', mk ? { btn: { label: 'Buat informasi', id: 'emInfo' } } : null) });
        if (mk) em.querySelector('#emInfo').onclick = infoCreateChoice;
        p.append(em);
      }
      var wrap = el('div', { class: 'info-list' });
      items.slice(0, 200).forEach(function (i) { wrap.append(infoCard(i, { onChange: function () { PageInfo.render(v); } })); });
      p.append(wrap); pager.append(p);
    });
    v.append(pager);
    var mark = function () { Array.prototype.forEach.call(tb.children, function (x) { x.setAttribute('aria-selected', String(x.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (n) { st.tab = keys[n]; mark(); });
    pg.go(keys.indexOf(st.tab), false);
    window.scrollTo(0, keepY);
  }
};

var PageInfoNew = {
  live: false,
  render: function (v, params) {
    if (INFO_POSTERS.indexOf(role()) < 0) { v.innerHTML = emptyHtml('lock', 'Anda tidak bisa membuat informasi.'); return; }
    var internal = INFO_INTERNAL.indexOf(role()) >= 0;
    var reqPre = params && params[0];
    if (internal) reqPre = '';
    var f = { title: '', body: '', target: reqPre ? 'request' : internal ? 'company' : 'all', ids: reqPre ? [reqPre] : [], files: [] };
    var T = LS.get('info_targets', null);
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: reqPre ? '#/req/' + reqPre : '#/info', html: ic('left', 'sm') }), el('h2', null, 'Buat informasi')));
    var card = el('div', { class: 'card' });
    var tIn = el('input', { maxlength: 150, placeholder: 'mis. Sertifikat ISO 9001 terbit / SOP Pemberkasan 2027', oninput: function (e) { f.title = e.target.value; } });
    var bIn = el('textarea', { rows: 4, maxlength: 3000, placeholder: 'Keterangan singkat (opsional)', oninput: function (e) { f.body = e.target.value; } });
    var tgSel = el('select', { onchange: function (e) { f.target = e.target.value; f.ids = []; drawTarget(); } },
      (internal ? [['company', 'Unit sendiri / induk / anak perusahaan (semua akunnya)'], ['users', 'Personal (akun tertentu)']] : [['all', 'Semua akun (pemberitahuan umum)'], ['company', (isPst() ? 'Unit' : 'Unit Usaha') + ' tertentu (semua akunnya)'], ['users', 'Personal (akun tertentu)']].concat(isPst() ? [] : [['request', 'Terkait pengajuan tertentu']])).map(function (o) { return el('option', { value: o[0], selected: o[0] === f.target }, o[1]); }));
    var tgBox = el('div');
    var hint = el('div', { class: 'help' });
    var fileList = el('div', { class: 'list' });
    card.append(
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Judul', el('span', { class: 'req' }, ' *')), tIn),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Keterangan'), bIn),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Sasaran penerima', el('span', { class: 'req' }, ' *')), tgSel, hint, tgBox),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Lampiran dokumen'), fileList,
        el('button', { class: 'btn soft block mt', type: 'button', html: ic('upload', 'sm') + ' Tambah dokumen', onclick: addFiles })),
      el('button', { class: 'btn primary block mt', type: 'button', html: ic('megaphone', 'sm') + ' Bagikan informasi', onclick: submit }));
    v.append(card);

    function loadTargets() {
      return API.call('info.targets').then(function (t) { T = t; LS.set('info_targets', t); drawTarget(); })
        .catch(function (e) { if (!T) hint.textContent = e.network ? 'Butuh sinyal sekali untuk memuat daftar penerima.' : e.message; });
    }
    function label(kind, id) {
      if (!T) return id;
      var x = (T[kind] || []).find(function (y) { return y.id === id; });
      if (!x) return id;
      return kind === 'companies' ? x.name + (x.rel ? ' · ' + x.rel : x.parent ? ' (anak ' + x.parent + ')' : '') : kind === 'users' ? x.name + ' · ' + x.role + (x.company ? ' · ' + x.company : '') : x.code + ' · ' + x.clientName + ' · ' + x.serviceName;
    }
    function drawTarget() {
      tgBox.innerHTML = '';
      hint.textContent = internal ? { company: 'Hanya internal: semua akun di unit yang dipilih (unit sendiri, induk, atau anak perusahaan).', users: 'Hanya internal: akun tertentu di unit sendiri, induk, atau anak perusahaan.' }[f.target] : { all: 'Semua akun aktif menerima notifikasi dan bisa mengunduh.', company: 'Semua akun di Unit Usaha yang dipilih (Marketing, Admin, Direktur).',
        users: 'Hanya akun yang dipilih.', request: 'Marketing pengaju, Admin Finance Unit Usaha, dan Direktur Unit Usaha pengajuan tersebut. Juga tampil di detail pengajuan (Tracking).' }[f.target];
      if (f.target === 'all') return;
      if (!T) { tgBox.append(el('p', { class: 'sm muted' }, 'Memuat daftar…')); return; }
      var kind = f.target === 'company' ? 'companies' : f.target === 'users' ? 'users' : 'requests';
      var btn = el('button', { type: 'button', class: 'psel' + (f.ids.length ? '' : ' ph') }, f.ids.length ? (f.target === 'request' ? label(kind, f.ids[0]) : f.ids.length + ' dipilih') : '— Pilih —');
      btn.onclick = function () {
        var items = (T[kind] || []).map(function (x) { return { value: x.id, label: label(kind, x.id) }; });
        var o = { anchor: btn, title: f.target === 'company' ? (internal || isPst() ? 'Pilih unit' : 'Pilih Unit Usaha') : f.target === 'users' ? 'Pilih akun' : 'Pilih pengajuan', items: items, selected: f.ids.slice(),
          done: function (vs) { f.ids = vs.filter(String); drawTarget(); } };
        if (f.target === 'request') Pick.single(o); else Pick.multi(o);
      };
      tgBox.append(el('div', { class: 'mt' }, btn));
      if (f.target !== 'request' && f.ids.length) tgBox.append(el('div', { class: 'pchips' }, f.ids.map(function (id) {
        return el('span', { class: 'pchip' }, label(kind, id), el('button', { type: 'button', onclick: function () { f.ids = f.ids.filter(function (x) { return x !== id; }); drawTarget(); } }, '✕'));
      })));
    }
    function drawFiles() {
      fileList.innerHTML = '';
      f.files.forEach(function (x) {
        var u = Outbox.items().find(function (q) { return q.opId === x.id; });
        fileList.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(u ? 'upload' : 'file') }),
          el('div', { class: 'grow' }, el('div', { class: 't' }, x.name), u ? el('div', { class: 'progress', 'data-up': x.id }, el('i', { style: 'width:' + Math.round((u.p || 0) * 100) + '%' })) : el('div', { class: 's' }, fmtSize(x.size) + ' · terunggah')),
          u ? el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(u)) : null,
          el('button', { class: 'iconbtn danger', type: 'button', html: ic('x', 'sm'), onclick: function () { if (u) Outbox.cancel(x.id); f.files = f.files.filter(function (y) { return y !== x; }); drawFiles(); } })));
      });
      if (!f.files.length) fileList.append(el('p', { class: 'sm muted', style: 'margin:0' }, 'Belum ada lampiran. Boleh lebih dari satu file.'));
    }
    function addList(list) {
      list.forEach(function (x) {
        Outbox.upload(x, { type: 'info' }, 'Lampiran ' + x.name).then(function (id) { f.files.push({ id: id, name: x.name, size: x.size }); drawFiles(); })
          .catch(function (e) { toast(x.name + ': ' + e.message, 'err'); });
      });
    }
    function addFiles() { pickFiles(true).then(addList).catch(function (e) { toast(e.message, 'err'); }); }
    dropZone(fileList.parentNode, addList, { label: 'Lepas untuk melampirkan' });
    function submit() {
      if (!f.title.trim()) return toast('Judul wajib diisi', 'err');
      if (f.target !== 'all' && !f.ids.length) return toast('Pilih penerima', 'err');
      var payload = { title: f.title.trim(), body: f.body.trim(), target: f.target, targetIds: f.ids, docIds: f.files.map(function (x) { return x.id; }) };
      var tmp = { id: 'tmp_' + Date.now().toString(36), title: payload.title, body: payload.body, target: f.target, targetIds: f.ids, targetLabel: f.target === 'request' ? label('requests', f.ids[0]) : f.target === 'all' ? '' : f.ids.length + ' penerima',
        ownerName: (comp(DB.me.companyId) || {}).name || 'PSCorp', createdByName: DB.me.name, createdAt: Date.now(), files: f.files.map(function (x) { return { id: x.id, name: x.name, size: x.size }; }), pending: true };
      DB.infos = [tmp].concat(DB.infos || []); changed('infos');
      Router.guard = null;
      toast(navigator.onLine ? 'Informasi dibagikan' : 'Disimpan di perangkat — dibagikan otomatis saat ada sinyal', 'ok');
      Router.go(reqPre ? 'req/' + reqPre : 'info');
      Outbox.push('info.create', payload, 'Informasi: ' + payload.title, function () { DB.infos = (DB.infos || []).filter(function (x) { return x.id !== tmp.id; }); changed('infos'); })
        .then(function (res) { DB.infos = [res].concat((DB.infos || []).filter(function (x) { return x.id !== tmp.id; })); changed('infos'); })
        .catch(function (e) { toast('Informasi gagal dibagikan: ' + e.message, 'err'); });
    }
    Router.guard = function () { return !!(f.title || f.body || f.files.length); };
    drawTarget(); drawFiles();
    loadTargets();
    // perbarui status lampiran saat antrean berubah (selesai unggah)
    var n0 = -1;
    var onQ = function () {
      if (!v.isConnected) return Bus.off ? Bus.off('outbox', onQ) : null;
      var n = f.files.filter(function (x) { return Outbox.items(function (q) { return q.opId === x.id; }).length; }).length;
      if (n !== n0) { n0 = n; drawFiles(); }
    };
    Bus.on('outbox', onQ);
  }
};
