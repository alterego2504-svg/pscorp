/* PSCorp — Catatan keuangan internal unit (update-43). Hanya Admin & Direktur unit; data di spreadsheet unit sendiri. */
'use strict';
var FIN_PAYS = [['dp', 'DP'], ['t2', 'Termin 2'], ['lunas', 'Pelunasan']];
var FIN_ROLES = ['admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'admin_us'];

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
  if ((r === 'admin_uk' || r === 'dir_uk') && d.ownerId === me.companyId) return true;
  if (r !== 'admin_us' && d.companyId === me.companyId && d.ownerId !== me.companyId) return true;
  return r === 'dir_uu' && (comp(d.companyId) || {}).parentId === me.companyId;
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
    body.append(el('div', { class: 'kf-pay' }, el('b', null, p[1]), el('div', { class: 'grid2' }, mInput(p[0], 'Nominal'), dInput(p[0] + 'At', p[1]))));
  });
  body.append(el('div', { class: 'fld' }, el('label', { class: 'lbl' }, kind === 'so' ? 'Catatan rincian biaya' : 'Catatan'), note));
  modal({ title: 'Catatan keuangan', body: body, sticky: true, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (close, ev) {
    var p = { kind: kind, id: id, fee: num(inputs.fee.value), note: note.value.trim() };
    if (!p.fee) return toast('Biaya layanan wajib diisi', 'err');
    if (kind !== 'so') {
      var sum = 0;
      for (var i = 0; i < FIN_PAYS.length; i++) {
        var k = FIN_PAYS[i][0];
        p[k] = num(inputs[k].value); p[k + 'At'] = inputs[k + 'At'].value || '';
        if (p[k + 'At'] && !p[k]) return toast('Isi nominal ' + FIN_PAYS[i][1] + ' sebelum tanggal diterima', 'err');
        sum += p[k];
      }
      if (sum > p.fee) return toast('Jumlah DP, Termin 2 dan Pelunasan melebihi biaya layanan', 'err');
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
      el('div', { class: 'kf-sum' }, el('b', { class: 'ok' }, 'Diterima ' + rp(f.paid)), cancelled ? el('b', { class: 'mut' }, 'Sisa tidak ditagih') : el('b', { class: f.left ? 'warn' : 'ok' }, f.left ? 'Sisa ' + rp(f.left) : 'Lunas')));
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
  var card = dtCard('Catatan keuangan', null), box = el('div');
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
    var noted = rows.filter(function (x) { return x.fin; }), none = rows.filter(function (x) { return !x.fin; });
    var tabs, panes;
    if (sup) {
      tabs = ['Tercatat', 'Belum dicatat'];
      panes = [noted, none];
    } else {
      var open = noted.filter(function (x) { return x.cancelled || x.fin.left > 0; }), paid = noted.filter(function (x) { return !x.cancelled && !x.fin.left; });
      tabs = ['Belum lunas', 'Lunas', 'Belum dicatat'];
      panes = [open, paid, none];
    }
    st.tab = Math.min(st.tab || 0, tabs.length - 1);
    var tiles = sup ? [['Biaya layanan', rpShort(T.fee), 'info'], ['Tercatat', String(noted.length), 'ok'], ['Belum dicatat', String(none.length), 'warn']]
      : [['Biaya layanan', rpShort(T.fee), 'info'], ['Diterima', rpShort(T.paid), 'ok'], ['Sisa', rpShort(T.left), 'warn']];
    var keepY = window.scrollY;
    v.innerHTML = '<div class="kf-head"><div class="kf-tools"><button class="btn db-per" type="button" id="per">' + ic('calendar', 'sm') + '<span>' + esc(dashPeriodLabel(st)) + '</span>' + ic('down', 'sm') + '</button>' +
      '<button class="btn kf-xls" type="button" id="xls" aria-label="Ekspor Excel" title="Ekspor Excel">' + ic('download', 'sm') + '</button></div>' +
      '<div class="kf-tiles">' + tiles.map(function (t) { return '<div class="kf-tile ' + t[2] + '"><b>' + esc(t[1]) + '</b><span>' + t[0] + '</span></div>'; }).join('') + '</div>' +
      '<div class="tk-tabs" role="tablist" aria-label="Halaman keuangan">' + tabs.map(function (t, i) {
        return '<button type="button" role="tab" data-t="' + i + '" aria-selected="' + (i === st.tab) + '">' + t + (i === tabs.length - 1 && none.length ? ' <span class="dt-n">' + none.length + '</span>' : '') + '</button>';
      }).join('') + '</div></div>';
    var pager = el('div', { class: 'hp tk-pager' });
    panes.forEach(function (list, i) {
      var p = el('div', { class: 'hp-pane', role: 'tabpanel' }), h = '';
      var last = i === tabs.length - 1;
      if (i === 0 && none.length && !sup) h += '<button type="button" class="note warn kf-warn" data-t="' + (tabs.length - 1) + '">' + ic('alert', 'sm') + ' <b>' + none.length + (sup ? ' pesanan' : ' pengajuan') + ' belum dicatat</b></button>';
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
      if (c) { finForm(c.dataset.k, c.dataset.catat, null, function () { PageKeu.render(v); }); return; }
      var g = e.target.closest('[data-go]'); if (g) Router.go(g.dataset.go);
    };
  },
  card: function (x, sup) {
    var f = x.fin, go = (x.kind === 'so' ? 'so/' : 'req/') + x.id;
    var meta = esc(x.code || '') + (x.unitName ? ' · ' + esc(x.unitName) : '') + (!sup && (DB.me.role === 'admin_uk' || DB.me.role === 'dir_uk') ? ' · ' + (x.side === 'penerima' ? 'Masuk' : 'Diajukan unit') : '');
    var h = '<div class="tk-card kf-card" data-go="' + esc(go) + '"><div class="tk-top"><div class="grow" style="min-width:0"><div class="tk-t">' + esc(x.title || '-') + '</div><div class="tk-s">' + esc(x.sub || '') + (x.sub ? ' · ' : '') + meta + '</div></div>';
    if (!f) return h + stChip(x.status) + '</div><div class="tk-row"><span class="tk-meta">' + fmtDate(x.createdAt) + '</span><button class="btn sm primary" type="button" data-catat="' + esc(x.id) + '" data-k="' + x.kind + '">Catat</button></div></div>';
    h += '<b class="kf-amt">' + rp(f.fee) + '</b></div>';
    if (sup) return h + (f.note ? '<div class="tk-s kf-n">' + esc(f.note) + '</div>' : '') + '</div>';
    var pct = f.fee ? Math.min(100, Math.round(f.paid / f.fee * 100)) : 0;
    h += '<div class="kf-bar"><i style="width:' + pct + '%"></i></div><div class="tk-row"><span class="kf-chips">' + FIN_PAYS.filter(function (p) { return f[p[0]] || f[p[0] + 'At']; }).map(function (p) {
      return '<span class="kf-chip' + (f[p[0] + 'At'] ? ' on' : '') + '">' + (f[p[0] + 'At'] ? ic('check', 'sm') : '') + p[1] + '</span>';
    }).join('') + (x.cancelled ? '<span class="kf-chip bad">Dibatalkan</span>' : '') + '</span>' +
      (x.cancelled ? '<span class="kf-left mut">Sisa tidak ditagih</span>' : f.left ? '<span class="kf-left warn">Sisa ' + rp(f.left) + '</span>' : '<span class="kf-left ok">Lunas</span>') + '</div></div>';
    return h;
  }
};
