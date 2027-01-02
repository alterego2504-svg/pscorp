/* PSCorp — Catatan keuangan internal unit (update-43). Hanya Admin & Direktur unit; data di spreadsheet unit sendiri. */
'use strict';
var FIN_PAYS = [['dp', 'DP'], ['t2', 'Termin 2'], ['lunas', 'Pelunasan']];
var FIN_ROLES = ['admin_uu', 'dir_uu', 'fin_uk', 'admin_uk', 'dir_uk', 'admin_us'];

function rp(n) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }
function rpShort(n) {
  n = Number(n) || 0;
  var f = function (x) { return (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10).toLocaleString('id-ID'); };
  if (n >= 1e12) return 'Rp ' + f(n / 1e12) + ' T';
  if (n >= 1e9) return 'Rp ' + f(n / 1e9) + ' M';
  if (n >= 1e6) return 'Rp ' + f(n / 1e6) + ' jt';
  if (n >= 1e3) return 'Rp ' + f(n / 1e3) + ' rb';
  return 'Rp ' + n;
}
/** Apakah pengguna ini (Admin/Direktur unit terkait) mencatat keuangan untuk pengajuan / pesanan ini. */
function finCan(kind, d) {
  var me = DB.me || {}, r = me.role;
  if (!d || FIN_ROLES.indexOf(r) < 0) return false;
  if (kind === 'so') return r === 'admin_us' && d.supportId === me.companyId;
  if ((r === 'fin_uk' || r === 'admin_uk' || r === 'dir_uk') && d.ownerId === me.companyId) return true;
  if (r !== 'admin_us' && d.companyId === me.companyId && d.ownerId !== me.companyId) return true;
  return (r === 'dir_uu' || r === 'admin_uu') && (comp(d.companyId) || {}).parentId === me.companyId;
}

/** Lembar isian catatan keuangan. cb(hasil) setelah tersimpan. */
function finForm(kind, id, fin, cb) {
  fin = fin || {};
  var money = function (v) { return v ? Math.round(Number(v)).toLocaleString('id-ID') : ''; };
  var num = function (s) { return Number(String(s || '').replace(/[^\d]/g, '')) || 0; };
  var inputs = {};
  var mInput = function (key, label) {
    var inp = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'off', placeholder: '0', value: money(fin[key]), 'aria-label': label, oninput: function (e) {
      var n = num(e.target.value); e.target.value = n ? n.toLocaleString('id-ID') : '';
    } });
    inputs[key] = inp;
    return el('div', { class: 'fld kf-money' }, el('label', { class: 'lbl' }, label), el('span', { class: 'kf-rp' }, 'Rp'), inp);
  };
  var dInput = function (key, label) {
    var inp = el('input', { type: 'date', value: fin[key] || '', 'aria-label': label });
    inputs[key] = inp;
    return el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tanggal diterima'), inp);
  };
  var note = el('textarea', { rows: 3, maxlength: 1000, placeholder: kind === 'so' ? 'Mis. BBM, tol, parkir, jasa Messenger' : '' }, fin.note || '');
  var body = el('div', { class: 'kf-form' }, mInput('fee', 'Biaya layanan'));
  if (kind !== 'so') FIN_PAYS.forEach(function (p) {
    body.append(el('div', { class: 'kf-pay' }, el('b', null, p[1]), el('div', { class: 'grid2' }, mInput(p[0], p[0] === 'lunas' ? 'Nominal (otomatis)' : 'Nominal'), dInput(p[0] + 'At', p[1]))));
  });
  // update-58: nominal Pelunasan = Biaya − DP − Termin 2, dihitung sistem (tidak bisa diubah); catatan tetap bisa diedit kapan saja
  var autoLunas = function () {
    if (!inputs.lunas) return;
    var v = Math.max(0, num(inputs.fee.value) - num(inputs.dp.value) - num(inputs.t2.value));
    inputs.lunas.value = v ? v.toLocaleString('id-ID') : '0';
  };
  if (inputs.lunas) {
    inputs.lunas.readOnly = true; inputs.lunas.tabIndex = -1; inputs.lunas.classList.add('kf-auto');
    ['fee', 'dp', 't2'].forEach(function (k) { inputs[k].addEventListener('input', autoLunas); });
    autoLunas();
  }
  body.append(el('div', { class: 'fld' }, el('label', { class: 'lbl' }, kind === 'so' ? 'Catatan rincian biaya' : 'Catatan'), note));
  modal({ title: 'Keuangan Internal', body: body, sticky: true, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (close, ev) {
    var p = { kind: kind, id: id, fee: num(inputs.fee.value), note: note.value.trim() };
    if (!p.fee) return toast('Biaya layanan wajib diisi', 'err');
    if (kind !== 'so') {
      var sum = 0;
      for (var i = 0; i < FIN_PAYS.length; i++) {
        var k = FIN_PAYS[i][0];
        p[k] = num(inputs[k].value); p[k + 'At'] = inputs[k + 'At'].value || '';
        if (k !== 'lunas' && p[k + 'At'] && !p[k]) return toast('Isi nominal ' + FIN_PAYS[i][1] + ' sebelum tanggal diterima', 'err');
        if (k !== 'lunas') sum += p[k];
      }
      if (sum > p.fee) return toast('Jumlah DP dan Termin 2 melebihi biaya layanan', 'err');
      p.lunas = p.fee - sum;
    }
    var b = ev.currentTarget; busy(b, true);
    API.call('fin.save', p).then(function (res) {
      LS.set('fin_' + kind + '_' + id, res);
      close(); toast('Catatan keuangan tersimpan', 'ok');
      if (cb) cb(res);
    }).catch(function (e) { toast(e.network ? 'Perlu koneksi internet untuk menyimpan catatan keuangan' : e.message, 'err'); }).finally(function () { busy(b, false); });
  } }] });
}

/** Isi kotak "Catatan keuangan" pada detail. */
function finBody(kind, res, cancelled) {
  var f = res.fin, w = el('div', { class: 'kf-in' });
  if (!f) { w.append(el('p', { class: 'muted', style: 'margin:0' }, 'Belum dicatat')); return w; }
  w.append(el('small', { class: 'kf-lbl' }, 'Biaya layanan'), el('div', { class: 'kf-big' }, rp(f.fee)));
  if (kind !== 'so') {
    var pct = f.fee ? Math.min(100, Math.round(f.paid / f.fee * 100)) : 0;
    w.append(el('div', { class: 'kf-bar' }, el('i', { style: 'width:' + pct + '%' })),
      el('div', { class: 'kf-sum' }, el('b', { class: 'ok' }, 'Diterima ' + rp(f.paid)), cancelled ? el('b', { class: 'mut' }, 'Sisa tidak ditagih') : (f.lunasAt ? el('b', { class: 'ok' }, 'Lunas') : el('b', { class: 'warn' }, f.left ? 'Sisa ' + rp(f.left) : 'Belum lunas'))));
    var rows = el('div', { class: 'kf-rows' });
    FIN_PAYS.forEach(function (p) {
      if (!f[p[0]] && !f[p[0] + 'At']) return;
      var got = !!f[p[0] + 'At'];
      rows.append(el('div', { class: 'kf-r' }, el('div', null, el('b', null, p[1]), el('small', null, got ? 'diterima ' + fmtIso(f[p[0] + 'At']) : 'belum diterima')),
        el('b', { class: got ? 'ok' : 'warn' }, rp(f[p[0]]))));
    });
    if (rows.children.length) w.append(rows);
  }
  if (f.note) w.append(el('div', { class: 'kf-note' }, f.note));
  return w;
}

/** Kotak "Catatan keuangan" untuk halaman detail pengajuan (kind 'req') atau pesanan (kind 'so'). */
function finCard(kind, d) {
  if (!finCan(kind, d) || d.pending) return null;
  var key = 'fin_' + kind + '_' + d.id, cached = LS.get(key, null);
  var card = dtCard('Keuangan Internal', null), box = el('div');
  card.querySelector('.dt-h').append(el('span', { class: 'kf-lock', html: ic('lock', 'sm') + ' hanya unit Anda' }));
  card.append(box);
  var cancelled = d.status === 'Dibatalkan';
  var paint = function (res) {
    box.innerHTML = '';
    box.append(finBody(kind, res, cancelled));
    box.append(el('div', { class: 'dt-pad' }, el('button', { class: 'btn kf-edit', type: 'button', onclick: function () {
      finForm(kind, d.id, res.fin, function (r2) { paint(r2); });
    } }, res.fin ? 'Ubah catatan' : 'Catat keuangan')));
  };
  if (cached) paint(cached); else box.innerHTML = '<div class="dt-pad">' + loadingHtml() + '</div>';
  API.call('fin.get', { kind: kind, id: d.id }).then(function (res) { LS.set(key, res); if (card.isConnected || !cached) paint(res); })
    .catch(function (e) { if (e.network) { if (!cached) box.innerHTML = '<p class="dt-pad muted">Offline — catatan keuangan belum tersedia.</p>'; } else { LS.del(key); card.remove(); } });
  return card;
}

/* ================= Menu Keuangan unit ================= */
var PageKeu = {
  render: function (v) {
    var n = new Date();
    var st = v._st = v._st || { preset: 'month', from: isoDate(new Date(n.getFullYear(), n.getMonth(), 1)), to: isoDate(new Date(n.getFullYear(), n.getMonth() + 1, 0)), tab: 0 };
    var key = 'fin_list_' + st.from + '_' + st.to, cached = LS.get(key, null);
    if (cached) PageKeu.paint(v, st, cached); else v.innerHTML = loadingHtml();
    return API.call('fin.list', { from: st.preset === 'all' ? '' : st.from, to: st.preset === 'all' ? '' : st.to }).then(function (res) {
      LS.set(key, res);
      if (Router.cur && Router.cur.el === v) PageKeu.paint(v, st, res);
    }).catch(function (e) {
      if (!cached) v.innerHTML = emptyHtml('alert', e.network ? 'Offline — buka kembali saat terhubung.' : e.message);
      else if (e.network) toast('Offline — menampilkan data tersimpan');
    });
  },
  paint: function (v, st, res) {
    var sup = !!res.support, rows = res.rows || [], T = res.totals || {};
    var noted = rows.filter(function (x) { return x.fin; }), none = rows.filter(function (x) { return !x.fin && !x.carry; });
    var tabs, panes;
    if (sup) {
      tabs = ['Tercatat', 'Belum dicatat', 'Rekap'];
      panes = [noted, none, null];
    } else {
      var open = noted.filter(function (x) { return x.cancelled || !x.fin.lunasAt; }), paid = noted.filter(function (x) { return !x.cancelled && !!x.fin.lunasAt; });
      tabs = ['Belum lunas', 'Lunas', 'Belum dicatat', 'Rekap'];
      panes = [open, paid, none, null];
    }
    st.tab = Math.min(st.tab || 0, tabs.length - 1);
    var tiles = sup ? [['Biaya layanan', rpShort(T.fee), 'info'], ['Tercatat', String(noted.length), 'ok'], ['Belum dicatat', String(none.length), 'warn']]
      : [['Biaya layanan', rpShort(T.fee), 'info'], ['Diterima', rpShort(T.paid), 'ok'], ['Sisa', rpShort(T.left), 'warn']];
    var keepY = window.scrollY;
    v.innerHTML = '<div class="kf-head">' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman keuangan">' + tabs.map(function (t, i) {
        return '<button type="button" role="tab" data-t="' + i + '" aria-selected="' + (i === st.tab) + '">' + t + (tabs[i] === 'Belum dicatat' && none.length ? ' <span class="dt-n">' + none.length + '</span>' : '') + '</button>';
      }).join('') + '</div>' +
      '<div class="kf-tools"><button class="btn db-per" type="button" id="per">' + ic('calendar', 'sm') + '<span>' + esc(dashPeriodLabel(st)) + '</span>' + ic('down', 'sm') + '</button>' +
      '<button class="btn kf-xls" type="button" id="xls" aria-label="Ekspor Excel" title="Ekspor Excel">' + ic('download', 'sm') + '</button></div>' +
      '<div class="kf-tiles">' + tiles.map(function (t) { return '<div class="kf-tile ' + t[2] + '"><b>' + esc(t[1]) + '</b><span>' + t[0] + '</span></div>'; }).join('') + '</div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    panes.forEach(function (list, i) {
      var p = el('div', { class: 'hp-pane', role: 'tabpanel' }), h = '';
      if (list === null) { p.innerHTML = '<div class="tk-body">' + PageKeu.recap(res.recap || {}, sup) + '</div>'; pager.append(p); return; }
      var last = tabs[i] === 'Belum dicatat';
      if (i === 0 && none.length && !sup) h += '<button type="button" class="note warn kf-warn" data-t="' + tabs.indexOf('Belum dicatat') + '">' + ic('alert', 'sm') + ' <b>' + none.length + (sup ? ' pesanan' : ' pengajuan') + ' belum dicatat</b></button>';
      if (list.length) h += '<div class="tk-sec"><h2>' + tabs[i] + '</h2><span>' + list.length + '</span></div><div class="tk-list">' + list.map(function (x) { return PageKeu.card(x, sup); }).join('') + '</div>';
      else h += emptyHtml(last ? 'check' : 'sheet', last ? 'Semua sudah dicatat' : 'Belum ada data');
      p.innerHTML = '<div class="tk-body">' + h + '</div>';
      pager.append(p);
    });
    v.append(pager);
    var head = v.firstElementChild;
    var mark = function () { Array.prototype.forEach.call(head.querySelectorAll('[data-t]'), function (x) { x.setAttribute('aria-selected', String(Number(x.dataset.t) === st.tab)); }); };
    var pg = HPager(pager, function (i) { st.tab = i; mark(); });
    pg.go(st.tab, false);
    window.scrollTo(0, keepY);
    $('#per', v).onclick = function () { dashPeriodSheet(st, function () { PageKeu.render(v); }); };
    $('#xls', v).onclick = function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('fin.export', { from: st.preset === 'all' ? '' : st.from, to: st.preset === 'all' ? '' : st.to }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
        .catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
    };
    v.onclick = function (e) {
      var t = e.target.closest('[data-t]');
      if (t) { st.tab = Number(t.dataset.t); pg.go(st.tab, true); mark(); return; }
      var c = e.target.closest('[data-catat]');
      if (c) { var cx = rows.find(function (x) { return x.id === c.dataset.catat && x.kind === c.dataset.k; }); finForm(c.dataset.k, c.dataset.catat, cx && cx.fin, function () { PageKeu.render(v); }); return; }
      var g = e.target.closest('[data-go]'); if (g) Router.go(g.dataset.go);
    };
  },
  /** update-58: tab Rekap — per bulan, per layanan, per klien / unit pengaju, umur piutang. */
  recap: function (rc, sup) {
    var money = function (n) { return rpShort(n); };
    var bars = function (list, title, sub) {
      if (!list || !list.length) return '';
      var mx = Math.max.apply(null, list.map(function (o) { return o.fee || 0; }).concat([1]));
      return '<section class="dt-card kr-card"><div class="dt-h"><h2>' + title + '</h2><span>' + (sub || list.length) + '</span></div><div class="kr-list">' + list.map(function (o) {
        var w = Math.max(2, Math.round((o.fee || 0) * 100 / mx));
        return '<div class="kr-row"><div class="kr-t"><span>' + esc(o.name) + ' <small>· ' + o.n + '</small></span><b>' + money(o.fee) + '</b></div>' +
          '<div class="db-stack" style="width:' + w + '%">' + (sup ? '<i class="run" style="flex:1"></i>' : (o.paid ? '<i class="ok" style="flex:' + o.paid + '"></i>' : '') + (o.left ? '<i class="kr-left" style="flex:' + o.left + '"></i>' : '') + (!o.paid && !o.left ? '<i class="no" style="flex:1"></i>' : '')) + '</div>' +
          (sup ? '' : '<div class="kr-s"><span class="ok">Diterima ' + money(o.paid) + '</span>' + (o.left ? '<span class="warn">Sisa ' + money(o.left) + '</span>' : '<span class="mut">Lunas</span>') + '</div>') + '</div>';
      }).join('') + '</div></section>';
    };
    var h = '';
    if (!(rc.month || []).length) return emptyHtml('sheet', 'Belum ada catatan keuangan di periode ini');
    if (!sup) h += '<div class="kr-leg"><span><i class="ok"></i>Diterima</span><span><i class="kr-left"></i>Sisa</span></div>';
    h += bars(rc.month, 'Per bulan', rc.month.length + ' bulan');
    h += bars(rc.svc, 'Per layanan', rc.svc.length + ' layanan');
    h += bars(rc.who, sup ? 'Per unit pemesan' : 'Per klien / unit pengaju', rc.who.length);
    if (!sup && rc.age) {
      var tot = rc.age.reduce(function (a, b) { return a + b.left; }, 0) || 1;
      h += '<section class="dt-card kr-card"><div class="dt-h"><h2>Umur piutang</h2><span>sejak diajukan</span></div><div class="kr-list">' + rc.age.map(function (a, i) {
        return '<div class="kr-row"><div class="kr-t"><span>' + a.name + ' <small>· ' + a.n + '</small></span><b>' + money(a.left) + '</b></div><div class="db-track1"><i class="kr-age a' + i + '" style="width:' + Math.round(a.left * 100 / tot) + '%"></i></div></div>';
      }).join('') + '</div></section>';
    }
    return h;
  },
  card: function (x, sup) {
    var f = x.fin, go = (x.kind === 'so' ? 'so/' : 'req/') + x.id;
    var meta = esc(x.code || '') + (x.unitName ? ' · ' + esc(x.unitName) : '') + (!sup && (DB.me.role === 'fin_uk' || DB.me.role === 'admin_uk' || DB.me.role === 'dir_uk') ? ' · ' + (x.side === 'penerima' ? 'Masuk' : 'Diajukan unit') : '');
    var h = '<div class="tk-card kf-card" ' + (x.noOpen ? 'data-catat="' + esc(x.id) + '" data-k="' + x.kind + '"' : 'data-go="' + esc(go) + '"') + '><div class="tk-top"><div class="grow" style="min-width:0"><div class="tk-t">' + esc(x.title || '-') + '</div><div class="tk-s">' + esc(x.sub || '') + (x.sub ? ' · ' : '') + meta + '</div></div>';
    if (!f) return h + stChip(x.status) + '</div><div class="tk-row"><span class="tk-meta">' + fmtDate(x.createdAt) + '</span><button class="btn sm primary" type="button" data-catat="' + esc(x.id) + '" data-k="' + x.kind + '">Catat</button></div></div>';
    h += '<b class="kf-amt">' + rp(f.fee) + '</b></div>';
    if (sup) return h + (f.note ? '<div class="tk-s kf-n">' + esc(f.note) + '</div>' : '') + '</div>';
    var pct = f.fee ? Math.min(100, Math.round(f.paid / f.fee * 100)) : 0;
    h += '<div class="kf-bar"><i style="width:' + pct + '%"></i></div><div class="tk-row"><span class="kf-chips">' + FIN_PAYS.filter(function (p) { return f[p[0]] || f[p[0] + 'At']; }).map(function (p) {
      return '<span class="kf-chip' + (f[p[0] + 'At'] ? ' on' : '') + '">' + (f[p[0] + 'At'] ? ic('check', 'sm') : '') + p[1] + '</span>';
    }).join('') + (x.cancelled ? '<span class="kf-chip bad">Dibatalkan</span>' : '') + '</span>' +
      (x.cancelled ? '<span class="kf-left mut">Sisa tidak ditagih</span>' : f.lunasAt ? '<span class="kf-left ok">Lunas</span>' : '<span class="kf-left warn">' + (f.left ? 'Sisa ' + rp(f.left) : 'Belum lunas') + '</span>') + '</div></div>';
    return h;
  }
};
