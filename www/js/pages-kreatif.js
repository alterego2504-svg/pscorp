/* PSCorp — Tim Kreatif Unit Support (update-86): formulir permintaan, Tugas Saya, detail, hasil & revisi. */
'use strict';
function isKr(o) { return !!o && (o.jenis === 'kreatif' || !!o.kr); }
function isKrMe() { return (DB.me || {}).role === 'kreatif_us'; }
function krStage(o) { return o.status === 'Berjalan' ? (o.stage || 'Dikerjakan') : o.status; }
function krLate(o) { return o.status === 'Berjalan' && o.stage !== 'Ditinjau' && !!o.schedDate && o.schedDate < isoDate(); }
/** 1 hari kerja belum diambil → Admin boleh menunjuk (batasnya dihitung server). */
function krStale(o) { return isKr(o) && o.status === 'Menunggu' && !o.assigneeId && !!(o.kr && o.kr.assignAt) && Date.now() >= o.kr.assignAt; }
/** Label status pesanan support: tahap kerja Tim Kreatif, atau status biasa. */
function soChip(o) {
  if (!isKr(o)) return stChip(o.status, soLabel(o));
  if (krLate(o)) return '<span class="st mn-err">Terlambat</span>';
  var s = krStage(o);
  return s === 'Dikerjakan' || s === 'Ditinjau' ? '<span class="st mn-info">' + s + '</span>' : s === 'Revisi' ? '<span class="st mn-warn">Revisi' + (o.kr && o.kr.rev ? ' ' + o.kr.rev : '') + '</span>' : stChip(s);
}
function krSteps(o) {
  var L = ['Menunggu', 'Dikerjakan', 'Ditinjau', 'Selesai'], s = krStage(o), i = L.indexOf(s === 'Revisi' ? 'Dikerjakan' : s);
  return L.map(function (l, j) { return [l, s === 'Dibatalkan' ? 'off' : s === 'Selesai' ? 'ok' : j < i ? 'done' : j === i ? (i === 0 || s === 'Revisi' ? 'curw' : 'cur') : 'todo']; });
}
/** Baris keterangan kartu: kapan dibutuhkan, target, atau jumlah revisi. */
function krSub(o) {
  if (o.status === 'Menunggu') return 'Dibutuhkan ' + fmtIso(o.needDate);
  var r = o.kr && o.kr.rev ? ' · ' + o.kr.rev + ' revisi' : '';
  if (o.status === 'Berjalan') return 'Target ' + fmtIso(o.schedDate) + r;
  return (o.status === 'Selesai' ? 'Selesai ' : 'Dibatalkan ') + fmtDate(o.updatedAt) + r;
}
function krCard(o, opt) {
  opt = opt || {};
  return '<div class="tk-card' + (opt.urgent ? ' urgent' : '') + (o.pending ? ' pending' : '') + '" data-go="so/' + esc(o.id) + '">' +
    '<div class="tk-top"><div class="grow"><div class="tk-t">' + esc(o.serviceName) + '</div><div class="tk-s">' + esc(krSub(o)) + '</div></div><div class="tk-bd">' + soChip(o) + '</div></div>' +
    (opt.noBar ? '' : stepsHtml(krSteps(o))) +
    '<div class="tk-row"><span class="tk-meta">' + esc((o.code || '') + ' · ' + (opt.meta || '')) + '</span>' + (opt.btn || '') + '</div></div>';
}

/* ================= Berkas (referensi & hasil) ================= */
/** Kotak pilih berkas: langsung diunggah ke Drive Unit Support, tanpa pengecilan gambar supaya mutu desain tetap. */
function krFiles(supportId, label) {
  var files = [], list = el('div', { class: 'list' }), box = el('div', { class: 'kr-files' }, list,
    el('button', { class: 'btn soft block', type: 'button', onclick: function () { pickFilesRaw(true).then(add).catch(function (e) { toast(e.message, 'err'); }); } }, icEl('upload', 'sm'), ' ' + label));
  var srv = function (x) { return Outbox.map[x.id] || (Outbox.isLocal(x.id) ? '' : x.id); };
  var queued = function (x) { return Outbox.items(function (q) { return q.opId === x.id; })[0]; };
  function draw() {
    files = files.filter(function (x) { return queued(x) || srv(x); });
    list.innerHTML = '';
    files.forEach(function (x) {
      var u = queued(x);
      list.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(u ? 'upload' : 'file') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, x.name), u ? el('div', { class: 'progress', 'data-up': x.id }, el('i', { style: 'width:' + Math.round((u.p || 0) * 100) + '%' })) : null, el('div', { class: 's' }, fmtSize(x.size))),
        u ? el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(u)) : null,
        el('button', { class: 'iconbtn danger', type: 'button', 'aria-label': 'Hapus ' + x.name, html: ic('trash', 'sm'), onclick: function () {
          var id = srv(x);
          if (id) API.call('doc.delete', { id: id }).catch(function () {});
          else { Outbox.cancel(x.id); if (queued(x)) return; }
          files = files.filter(function (y) { return y !== x; }); draw();
        } })));
    });
    list.hidden = !files.length;
  }
  function add(l) {
    var max = (Number(DB.cfg.uploadMaxMB) || 200) * 1048576, used = files.reduce(function (a, x) { return a + x.size; }, 0);
    l.forEach(function (f) {
      if (files.length >= 20) return toast('Maksimal 20 berkas sekali kirim', 'err');
      if (used + f.size > max) return toast(f.name + ': melebihi batas ' + Math.round(max / 1048576) + ' MB', 'err');
      used += f.size;
      var x = { id: '', name: f.name, size: f.size };
      Outbox.upload(f, { type: 'so', supportId: supportId }, 'Berkas ' + f.name).then(function (id) { x.id = id; files.push(x); draw(); }).catch(function (e) { toast(f.name + ': ' + e.message, 'err'); });
    });
  }
  var on = false, sub = function () { if (box.isConnected) { on = true; draw(); } else if (on && Bus.off) Bus.off('outbox', sub); };
  Bus.on('outbox', sub);
  draw();
  return { el: box, ids: function () { return files.map(function (x) { return x.id; }); }, count: function () { return files.length; } };
}

/** Bagian tetap formulir permintaan: tanggal dibutuhkan & berkas referensi (tanpa klien dan alamat). */
function krFormTop(s, right, orderable) {
  var f = { needDate: '', files: krFiles(s.ownerId, 'Tambah berkas') }, msg = el('div', { class: 'emsg' });
  right.append(el('div', { class: 'card' }, el('h3', null, 'Jadwal'),
    el('div', { class: 'fld', style: 'margin:0' }, el('label', { class: 'lbl' }, 'Dibutuhkan tanggal', el('span', { class: 'req' }, ' *')),
      el('input', { type: 'date', min: isoDate(), disabled: !orderable, 'data-k': 'needDate', oninput: function (e) { f.needDate = e.target.value; msg.textContent = ''; } }), msg)));
  f.bottom = function () { if (orderable) right.append(el('div', { class: 'card kr-ref' }, el('h3', null, 'Berkas referensi (opsional)'), f.files.el)); };
  f.ok = function () { msg.textContent = !f.needDate ? 'Wajib diisi' : f.needDate < isoDate() ? 'Tanggal sudah lewat' : ''; if (msg.textContent) toast('Isi tanggal dibutuhkan', 'err'); return !msg.textContent; };
  return f;
}
function krSubmit(s, f, ans) {
  var tmp = 'tmp_' + Date.now(), me = DB.me;
  DB.orders[tmp] = { id: tmp, code: '…', serviceId: s.id, serviceName: s.name, supportId: s.ownerId, requesterId: me.id, requesterName: me.name, requesterCompanyId: me.companyId, jenis: 'kreatif', kr: { rev: 0 },
    status: 'Menunggu', assigneeId: '', assigneeName: '', needDate: f.needDate, schedDate: f.needDate, schedTime: '', createdAt: Date.now(), updatedAt: Date.now(), pending: true };
  changed('orders');
  toast(navigator.onLine ? 'Permintaan dikirim' : 'Disimpan di perangkat — terkirim otomatis saat ada sinyal', 'ok');
  Router.go('track/support');
  Outbox.push('so.create', { serviceId: s.id, answers: ans, needDate: f.needDate, docIds: f.files.ids() }, 'Pesan ' + s.name, function () { delete DB.orders[tmp]; changed(); }, { tmp: { orders: [tmp] } })
    .then(function (o) { delete DB.orders[tmp]; DB.orders[o.id] = o; changed('orders'); })
    .catch(function (e) { toast('Permintaan gagal: ' + e.message, 'err'); });
}

/* ================= Dialog ================= */
/** Mengambil perlu sinyal: siapa cepat dia dapat, diputuskan server. */
function krTake(o) {
  formDlg('Ambil permintaan', [{ key: 'target', label: 'Target selesai', type: 'date', value: o.needDate >= isoDate() ? o.needDate : isoDate(), required: true }], 'Ambil').then(function (r) {
    if (!r) return;
    API.call('so.act', { id: o.id, act: 'take', target: r.target, opId: 'take_' + o.id + '_' + Date.now() }).then(function (res) {
      DB.orders[o.id] = Object.assign(DB.orders[o.id] || {}, res); LS.del('so_' + o.id); changed('orders'); toast('Permintaan diambil', 'ok');
      if (Router.cur && Router.cur.key === 'so/' + o.id) Router.paint(Router.cur);
    }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mengambil permintaan' : e.message, 'err'); if (!e.network) Sync.run().catch(function () {}); });
  });
}
function krSendDlg(d, act) {
  var f = krFiles(d.supportId, 'Pilih berkas hasil'), note = '';
  modal({ title: 'Kirim hasil versi ' + (((d.kr || {}).ver || 0) + 1), sticky: true, body: el('div', null, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Berkas hasil'), f.el),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan atau tautan'), el('textarea', { placeholder: 'mis. tautan video bila berkasnya besar', oninput: function (e) { note = e.target.value; } }))),
    actions: [{ label: 'Batal' }, { label: 'Kirim hasil', cls: 'primary', onClick: function (c) {
      if (!f.count() && !/https?:\/\//i.test(note)) return toast('Pilih berkas hasil, atau tulis tautannya', 'err');
      c(); act('send', { docIds: f.ids(), note: note }, { stage: 'Ditinjau' }, navigator.onLine ? 'Hasil dikirim' : 'Hasil terkirim saat ada sinyal');
    } }] });
}
function krMates(d) { return (DB.staff || []).filter(function (s) { return s.subRole === 'Tim Kreatif' && s.id !== d.assigneeId; }); }
function krPickDlg(d, act, kind) {
  var L = krMates(d), as = kind === 'assign';
  if (!L.length) return toast(as ? 'Belum ada akun Tim Kreatif' : 'Tidak ada rekan lain untuk dialihkan', 'err');
  formDlg(as ? 'Tunjuk Tim Kreatif' : 'Alihkan pekerjaan', [{ key: as ? 'assigneeId' : 'toUserId', label: as ? 'Anggota' : 'Alihkan ke', type: 'select', options: L.map(function (s) { return [s.id, s.name]; }) },
    as ? { key: 'target', label: 'Target selesai', type: 'date', value: d.needDate >= isoDate() ? d.needDate : isoDate(), required: true } : { key: 'note', label: 'Alasan', type: 'textarea', required: true }], as ? 'Tunjuk' : 'Alihkan').then(function (r) {
    if (!r) return;
    var s = L.find(function (x) { return x.id === (r.assigneeId || r.toUserId); }) || {};
    act(kind, r, as ? { status: 'Berjalan', stage: 'Dikerjakan', assigneeId: s.id, assigneeName: s.name, schedDate: r.target } : { assigneeId: s.id, assigneeName: s.name }, (as ? 'Ditugaskan ke ' : 'Dialihkan ke ') + s.name);
    if (!as && isKrMe()) Router.go('today');
  });
}

/* ================= Tugas Saya (Tim Kreatif) ================= */
var KR_TILES = [['pool', 'Tersedia', 'warn'], ['Dikerjakan', 'Dikerjakan', 'info'], ['Revisi', 'Revisi', 'warn'], ['Ditinjau', 'Ditinjau', 'gray']];
var KrToday = {
  render: function (v) {
    var st = v._st = v._st || { tab: v._initTab || 'pool', f: '' }, keepY = window.scrollY, me = (DB.me || {}).id;
    var all = orderList().filter(isKr), mine = all.filter(function (o) { return o.assigneeId === me; });
    var pool = all.filter(function (o) { return o.status === 'Menunggu' && !o.assigneeId; }).sort(function (a, b) { return String(a.needDate).localeCompare(b.needDate); });
    var run = mine.filter(function (o) { return o.status === 'Berjalan'; }).sort(function (a, b) { return String(a.schedDate).localeCompare(b.schedDate); });
    var hist = mine.filter(function (o) { return o.status === 'Selesai' || o.status === 'Dibatalkan'; }).sort(function (a, b) { return Number(b.updatedAt) - Number(a.updatedAt); });
    var tabs = [['pool', 'Tersedia'], ['run', 'Pekerjaan saya'], ['hist', 'Riwayat']], keys = tabs.map(function (t) { return t[0]; });
    var n = function (k) { return k === 'pool' ? pool.length : run.filter(function (o) { return krStage(o) === k; }).length; };
    v.innerHTML = '<div class="tk-head has-tabs td-head"><div class="tk-tabs" role="tablist" aria-label="Halaman tugas">' + tabs.map(function (t) { return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="tk-tiles td-tiles">' + KR_TILES.map(function (t) { var on = !!st.f && st.f === t[0]; return '<button type="button" class="tk-tile ' + t[2] + (on ? ' on' : '') + '" data-f="' + t[0] + '" aria-pressed="' + on + '"><b>' + n(t[0]) + '</b><span>' + t[1] + '</span></button>'; }).join('') + '</div></div>';
    var sec = function (t, c) { return '<div class="tk-sec"><h2>' + t + '</h2><span>' + (c || '') + '</span></div>'; };
    var wrap = function (L, opt) { return '<div class="tk-list">' + L.map(function (o) { return krCard(o, opt(o)); }).join('') + '</div>'; };
    var h0 = pool.length ? sec('Permintaan baru', pool.length) + wrap(pool, function (o) { return { noBar: true, meta: o.requesterName, btn: '<button class="btn primary sm" type="button" data-take="' + esc(o.id) + '">Ambil</button>' }; }) : emptyHtml('check', 'Tidak ada permintaan baru');
    var meta = function (o) {
      var s = krStage(o);
      return { meta: o.requesterName, btn: s === 'Ditinjau' ? '' : '<button class="btn primary sm" type="button" data-send="' + esc(o.id) + '">Kirim hasil</button>' };
    };
    var act = run.filter(function (o) { return krStage(o) !== 'Ditinjau'; }), wait = run.filter(function (o) { return krStage(o) === 'Ditinjau'; }), pick = run.filter(function (o) { return krStage(o) === st.f; }), h1 = '';
    if (st.f && st.f !== 'pool') h1 = pick.length ? sec(st.f, pick.length) + wrap(pick, meta) : emptyHtml('check', 'Tidak ada pekerjaan dengan status ini');
    else {
      if (act.length) h1 += sec('Perlu dikerjakan', act.length) + wrap(act, meta);
      if (wait.length) h1 += sec('Menunggu ditinjau pemesan', wait.length) + wrap(wait, meta);
      if (!h1) h1 = emptyHtml('check', 'Belum ada pekerjaan');
    }
    var hs = hist.slice(0, st.lim || 40);
    var h2 = hs.length ? soGroups(hs, function (o) { return isoDate(new Date(Number(o.updatedAt) || Date.now())); }, function (o) { return krCard(o, { noBar: true, meta: o.requesterName }); }) + (hist.length > hs.length ? '<button class="btn tk-more" type="button" data-more>Tampilkan lebih banyak</button>' : '') : emptyHtml('history', 'Belum ada riwayat');
    var pager = el('div', { class: 'hp tk-pager td-pager' });
    [h0, h1, h2].forEach(function (h, i) { var p = el('div', { class: 'hp-pane', 'data-pane': keys[i], role: 'tabpanel' }); p.innerHTML = '<div class="tk-body">' + h + '</div>'; pager.append(p); });
    v.append(pager);
    var head = v.firstElementChild, mark = function () { $$('[data-t]', head).forEach(function (x) { x.setAttribute('aria-selected', String(x.dataset.t === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
    pg.go(keys.indexOf(st.tab), false);
    window.scrollTo(0, keepY);
    v.onclick = function (e) {
      var t = e.target.closest('[data-t],[data-f],[data-take],[data-send],[data-more],[data-go]'); if (!t) return;
      if (t.dataset.t) { st.tab = t.dataset.t; pg.go(keys.indexOf(st.tab), true); mark(); return; }
      if (t.dataset.f) { var k = t.dataset.f; st.f = st.f === k ? '' : k; if (st.f) st.tab = k === 'pool' ? 'pool' : 'run'; KrToday.render(v); return; }
      if (t.hasAttribute('data-more')) { st.lim = (st.lim || 40) + 40; KrToday.render(v); return; }
      if (t.dataset.take) { e.stopPropagation(); return krTake(DB.orders[t.dataset.take]); }
      if (t.dataset.send) { e.stopPropagation(); PendingDo = { id: t.dataset.send, act: 'send' }; return Router.go('so/' + t.dataset.send); }
      if (t.dataset.go.indexOf('tmp_') < 0) Router.go(t.dataset.go);
    };
  }
};

/* ================= Detail ================= */
var krThumbs = {};   // gambar hasil yang sudah dimuat (selama aplikasi terbuka)
function krIsImg(x) { return /^image\/(jpe?g|png|webp|gif)$/i.test(x.mime || '') && x.size <= 8 * 1048576; }
function krFileRow(x) {
  return el('div', { class: 'dt-file' }, el('span', { class: 'dt-fi', html: ic('file', 'sm') }), el('div', { class: 'grow' }, el('b', null, x.name), el('small', null, fmtSize(x.size) + ' · ' + x.uploadedByName)),
    x.archived ? null : Wa.btn(x), x.archived ? el('span', { class: 'st st-Menunggu' }, x.archived) : el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Unduh ' + x.name, html: ic('download', 'sm'), onclick: function (e) { downloadDoc(x, e.currentTarget); } }));
}
function krThumb(x) {
  var img = el('img', { alt: x.name, hidden: true }), b = el('button', { type: 'button', class: 'kr-th', 'aria-label': 'Lihat ' + x.name, onclick: function () {
    if (krThumbs[x.id]) modal({ title: x.name, body: el('img', { class: 'kr-full', src: krThumbs[x.id], alt: x.name }), actions: [{ label: 'Tutup' }, { label: 'Unduh', cls: 'primary', onClick: function (c, e) { downloadDoc(x, e.currentTarget); } }] });
  } }, img, el('span', { html: ic('file') }));
  var put = function (u) { img.src = u; img.hidden = false; b.classList.add('on'); };
  if (krThumbs[x.id]) put(krThumbs[x.id]);
  else fetchDoc(x).then(function (f) {
    var bytes = f.parts.map(function (p) { var s = atob(p), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; });
    put(krThumbs[x.id] = URL.createObjectURL(new Blob(bytes, { type: f.mime || 'image/jpeg' })));
  }).catch(function () { /* tetap bisa diunduh dari daftar */ });
  return b;
}
/** Teks catatan; tautan bisa diketuk. */
function krText(t) {
  return el('span', null, String(t || '').split(/(https?:\/\/[^\s<>"']+)/).map(function (p, i) { return i % 2 ? el('a', { href: p, target: '_blank', rel: 'noopener noreferrer', class: 'maplink' }, p) : p; }));
}
function krResults(d) {
  var vers = [], logs = (d.logs || []).slice().reverse();
  logs.forEach(function (l) {
    var m = /^Hasil versi (\d+) dikirim/.exec(l.action), r = /^Revisi \d+ diminta/.test(l.action);
    if (m) vers.unshift({ n: Number(m[1]), at: l.at, note: l.note, files: (d.results || []).filter(function (x) { return x.docRequestId === 'v' + m[1]; }) });
    else if (r && vers[0]) vers[0].rev = { t: l.action.replace(' diminta', ''), note: l.note };
  });
  if (!vers.length) return null;
  var one = function (x, top) {
    var im = top ? x.files.filter(krIsImg).slice(0, 6) : [], box = el('div', null);
    if (im.length) box.append(el('div', { class: 'kr-grid' }, im.map(krThumb)));
    if (x.files.length) box.append(el('div', { class: 'dt-docs' }, x.files.map(krFileRow)));
    if (x.note) box.append(el('div', { class: 'dt-pad kr-note' }, krText(x.note)));
    if (x.rev) box.append(el('div', { class: 'dt-pad' }, el('div', { class: 'note warn' }, el('b', null, x.rev.t), el('div', null, x.rev.note))));
    return box;
  };
  var c = dtCard('Hasil', 'Versi ' + vers[0].n + ' · ' + fmtDate(vers[0].at)); c.append(one(vers[0], true));
  var out = [c];
  if (vers.length > 1) out.push(el('details', { class: 'dt-card dt-more' }, el('summary', null, el('span', null, 'Versi sebelumnya'), el('small', null, String(vers.length - 1)), icEl('down', 'sm')),
    vers.slice(1).map(function (x) { return el('div', null, el('div', { class: 'dt-pad kr-ver' }, 'Versi ' + x.n + ' · ' + fmtDate(x.at)), one(x, false)); })));
  return out;
}
function krPaint(v, d, act) {
  var can = d.can || {}, A = [], M = [], k = d.kr || {}, ro = role(), s = krStage(d);
  var ask = function (title, label, ok, cb) { formDlg(title, [{ key: 'note', label: label, type: 'textarea', required: true }], ok).then(function (r) { if (r) cb(r); }); };
  if (can.take) A.push({ key: 'take', icon: 'check', label: 'Ambil permintaan', fn: function () { krTake(d); } });
  if (can.send) A.push({ key: 'send', icon: 'send', label: 'Kirim hasil', fn: function () { krSendDlg(d, act); } });
  if (can.approve) A.push({ key: 'approve', icon: 'check', label: 'Setujui hasil', fn: function () {
    confirmDlg('Hasil versi ' + (k.ver || 1) + ' disetujui dan pekerjaan dinyatakan selesai.', 'Setujui', { title: 'Setujui hasil', danger: false }).then(function (ok) { if (ok) act('approve', {}, { status: 'Selesai', stage: '' }, 'Hasil disetujui'); });
  } });
  if (can.revise) A.push({ key: 'revise', icon: 'refresh', label: 'Minta revisi', fn: function () { ask('Minta revisi', 'Yang perlu diubah', 'Kirim', function (r) { act('revise', r, { stage: 'Revisi' }, 'Revisi diminta'); }); } });
  if (can.assign) A.push({ key: 'assign', icon: 'user', label: 'Tunjuk Tim Kreatif', fn: function () { krPickDlg(d, act, 'assign'); } });
  if (can.target) A.push({ key: 'target', icon: 'calendar', label: 'Ubah target', fn: function () {
    formDlg('Ubah target selesai', [{ key: 'target', label: 'Target selesai', type: 'date', value: d.schedDate, required: true }, { key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Simpan').then(function (r) { if (r) act('target', r, { schedDate: r.target }, 'Target diubah'); });
  } });
  if (can.transfer) A.push({ key: 'transfer', icon: 'swap', label: 'Alihkan', fn: function () { krPickDlg(d, act, 'transfer'); } });
  if (can.reject) (can.take ? A : M).push({ key: 'reject', icon: 'x', danger: true, label: can.take ? 'Tolak' : 'Batalkan pekerjaan', fn: function () { ask(can.take ? 'Tolak permintaan' : 'Batalkan pekerjaan', 'Alasan', can.take ? 'Tolak' : 'Batalkan', function (r) { act('cancel', r, { status: 'Dibatalkan', stage: '' }, can.take ? 'Permintaan ditolak' : 'Pekerjaan dibatalkan'); }); } });
  if (can.cancel) M.push({ icon: 'trash', danger: true, label: 'Batalkan permintaan', fn: function () { ask('Batalkan permintaan', 'Alasan', 'Batalkan', function (r) { act('cancel', r, { status: 'Dibatalkan', stage: '' }, 'Permintaan dibatalkan'); }); } });
  if (ro === 'superadmin' && !(DB.me && DB.me.remote) && !d.loading) {
    soFixButtons(d).forEach(function (b) { M.push(b); });
    if (d.status !== 'Selesai') M.push({ label: 'Hapus permanen…', icon: 'trash', danger: true, fn: function (ev) { soPurgeDialog(d, ev && ev.currentTarget); } });
  }
  var note = d.loading ? 'Memuat detail…' : ro === 'admin_us' && s === 'Menunggu' && !can.assign && k.assignAt ? 'Menunggu diambil Tim Kreatif · bisa ditunjuk langsung mulai ' + fmtDate(k.assignAt, true) : '';
  var F = dtFrame(v, { back: ro === 'admin_us' ? 'ops' : ro === 'kreatif_us' ? 'today' : 'track/support', code: d.code, badges: soChip(d), title: d.serviceName, sub: krSub(d), steps: krSteps(d), actions: A, menu: M,
    note: note ? el('div', { class: 'xs muted' }, note) : null, chat: { kind: 'so', refId: d.id, n: d.chatN || 0, ready: !d.loading && !d._cached } });
  var col = F.col, res = krResults(d);
  if (res) res.forEach(function (x) { col.append(x); });
  var inf = dtCard('Permintaan');
  inf.append(dtKv([['Pemesan', d.requesterName], ['Unit pemesan', kvUnit(d.requesterCompanyId)], ['Dibutuhkan', fmtIso(d.needDate)], ['Target selesai', d.assigneeId ? fmtIso(d.schedDate) : 'Belum ditetapkan'],
    ['Dikerjakan', d.assigneeName || 'Menunggu diambil'], ['Revisi', String(k.rev || 0)]].concat((d.answers || []).filter(function (a) { return a.type !== 'section' && a.type !== 'file'; }).map(function (a) {
      return [a.label, a.type === 'location' ? el('span', { html: GEO.html(a.value) }) : krText(a.display), a.type === 'textarea' || a.type === 'checkbox' || String(a.display || '').length > 26]; }))));
  col.append(inf);
  if ((d.refs || []).length) { var rc = dtCard('Berkas referensi', String(d.refs.length)); rc.append(el('div', { class: 'dt-docs' }, d.refs.map(krFileRow))); col.append(rc); }
  var fc = finCard('so', d); if (fc) col.append(fc);
  F.prog.append(dtTimeline((d.logs || []).map(function (l) {
    return { t: l.action, s: (l.byName || '') + ' · ' + fmtDate(l.at, true), note: l.note ? krText(l.note) : null, tone: /Selesai/.test(l.action) ? 'good' : /Dibatalkan|Ditolak/.test(l.action) ? 'bad' : '' };
  }), d.loading ? 'Memuat…' : 'Belum ada aktivitas.'));
  dtRunPending(d, F);
}
