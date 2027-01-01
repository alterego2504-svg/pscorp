/* PSCorp — Izin & Cuti: kalender bulanan, pilih satu/beberapa tanggal → Cuti / Sakit / Izin khusus.
 * Cuti perlu persetujuan (Direktur / Admin US), Sakit & Izin khusus cukup tercatat + notifikasi. */
'use strict';
function lvOp() { return 'op' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
var LV_TYPES = { cuti: 'Cuti', sakit: 'Sakit', khusus: 'Izin khusus' };
var LV_ST = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak', recorded: 'Tercatat', expired: 'Terlewat' };
var LV_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
var LV = {
  d: function (n) { n = Number(n); return new Date(Date.UTC(Math.floor(n / 10000), Math.floor(n / 100) % 100 - 1, n % 100, 12)); },
  n: function (d) { return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); },
  add: function (n, k) { var d = LV.d(n); d.setUTCDate(d.getUTCDate() + k); return LV.n(d); },
  wk: function (n) { var w = LV.d(n).getUTCDay(); return w >= 1 && w <= 5; },
  label: function (n) { n = Number(n); return (n % 100) + ' ' + LV_BULAN[Math.floor(n / 100) % 100 - 1].slice(0, 3) + ' ' + Math.floor(n / 10000); },
  labels: function (days) {
    days = days.slice().sort();
    return days.length <= 3 ? days.map(LV.label).join(', ') : LV.label(days[0]) + ' – ' + LV.label(days[days.length - 1]) + ' (' + days.length + ' hari)';
  },
  ini: function (name) { return String(name || '?').split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(); },
  todayLocal: function () { var d = new Date(Date.now() + 7 * 3600e3); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
};

var PageLeave = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { ym: Math.floor(LV.todayLocal() / 100), sel: [] };
    var year = Math.floor(st.ym / 100);
    var data = LS.get('leave_' + year, null);
    if (data) PageLeave.paint(v, data); else v.innerHTML = loadingHtml();
    if (st.loading === year) return;
    st.loading = year;
    API.call('leave.list', { year: year }).then(function (d) {
      st.loading = null; LS.set('leave_' + year, d);
      if (v.isConnected && Math.floor(st.ym / 100) === year) PageLeave.paint(v, d);
    }).catch(function (e) {
      st.loading = null;
      if (!data) v.innerHTML = emptyHtml('calendar', e.network ? 'Butuh sinyal untuk memuat kalender cuti pertama kali.' : e.message);
    });
  },
  reload: function (v) { LS.del('leave_' + Math.floor(v._st.ym / 100)); v._st.loading = null; PageLeave.render(v); },
  paint: function (v, d) {
    var st = v._st, today = d.today || LV.todayLocal();
    var byDay = {};
    (d.items || []).forEach(function (l) { if (l.status !== 'rejected' && l.status !== 'expired') (byDay[l.day] = byDay[l.day] || []).push(l); });
    v.innerHTML = '';
    // kepala + saldo
    var head = el('div', { class: 'head' }, el('h2', null, 'Cuti'), el('div', { class: 'grow' }));
    // sisa cuti (karyawan) di tempat yang sama dengan tombol Rekap (direktur): kepala kalender
    var saldo = d.saldo ? el('span', { class: 'lv-saldo', title: 'Saldo cuti ' + d.year }, 'Sisa cuti ', el('b', null, String(d.saldo.left)), ' / ' + d.saldo.quota) : null;
    // tombol Rekap Excel ada di kepala kalender, di kanan panah bulan berikutnya
    var xls = d.canExport ? el('button', { class: 'iconbtn', type: 'button', title: 'Rekap Excel ' + d.year, html: ic('sheet', 'sm'), onclick: function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('leave.export', { year: d.year }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
        .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk ekspor' : er.message, 'err'); }).finally(function () { busy(b, false); });
    } }) : null;
    v.append(head);

    // antrean persetujuan
    if ((d.pending || []).length) {
      var groups = {};
      d.pending.forEach(function (l) { (groups[l.batchId] = groups[l.batchId] || []).push(l); });
      var pc = el('div', { class: 'card mb' }, el('div', { class: 'between mb' }, el('h3', { style: 'margin:0' }, 'Menunggu persetujuan'), el('span', { class: 'st st-Menunggu' }, Object.keys(groups).length + ' pengajuan')));
      Object.keys(groups).forEach(function (k) {
        var g = groups[k], days = g.map(function (l) { return l.day; });
        // pengingat: cuti lain orang ini di bulan yang sama (disetujui/menunggu)
        var months = {};
        days.forEach(function (x) { months[Math.floor(x / 100)] = 1; });
        var other = (d.items || []).filter(function (l) { return l.userId === g[0].userId && l.type === 'cuti' && (l.status === 'approved' || l.status === 'pending') && months[Math.floor(l.day / 100)] && days.indexOf(l.day) < 0; }).length;
        var perMonth = {}; days.forEach(function (x) { perMonth[Math.floor(x / 100)] = (perMonth[Math.floor(x / 100)] || 0) + 1; });
        var many = other > 0 || Object.keys(perMonth).some(function (m) { return perMonth[m] > 1; });
        pc.append(el('div', { class: 'lv-req' },
          el('div', { class: 'row', style: 'gap:10px;align-items:flex-start;flex-wrap:nowrap' },
            el('div', { class: 'lv-av' }, LV.ini(g[0].userName)),
            el('div', { class: 'grow', style: 'min-width:0' },
              el('div', { class: 'b' }, g[0].userName),
              el('div', { class: 'sm' }, LV.labels(days)),
              g[0].note ? el('div', { class: 'sm muted' }, '“' + g[0].note + '”') : null,
              many ? el('div', { class: 'note warn mt', style: 'padding:6px 10px' }, icEl('alert', 'sm'), ' Lebih dari 1 hari cuti dalam sebulan' + (other ? ' (sudah ada ' + other + ' hari lain)' : '')) : null)),
          el('div', { class: 'row mt', style: 'justify-content:flex-end;gap:8px' },
            el('button', { class: 'btn soft danger sm', type: 'button', onclick: function () {
              formDlg('Tolak cuti ' + g[0].userName, [{ key: 'note', label: 'Alasan penolakan', type: 'textarea', required: true }], 'Tolak').then(function (r) { if (r) decide(k, false, r.note); });
            } }, 'Tolak'),
            el('button', { class: 'btn primary sm', type: 'button', onclick: function () { decide(k, true, ''); } }, icEl('check', 'sm'), ' Setujui'))));
      });
      v.append(pc);
    }
    function decide(batchId, ok, note) {
      API.call('leave.decide', { batchId: batchId, approve: ok, note: note, opId: lvOp() }).then(function () {
        toast(ok ? 'Cuti disetujui' : 'Cuti ditolak', 'ok'); PageLeave.reload(v); Sync.run().catch(function () {});
      }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk memutuskan' : e.message, 'err'); });
    }

    // kalender
    var cal = el('div', { class: 'card lv-cal' });
    var y = Math.floor(st.ym / 100), m = st.ym % 100;
    var go = function (k) { var mm = m + k, yy = y; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } st.ym = yy * 100 + mm; st.sel = []; PageLeave.render(v); };
    cal.append(el('div', { class: 'between mb' },
      el('button', { class: 'iconbtn', type: 'button', title: 'Bulan sebelumnya', html: ic('left', 'sm'), onclick: function () { go(-1); } }),
      el('div', { class: 'b', style: 'font-size:var(--t-head)' }, LV_BULAN[m - 1] + ' ' + y),
      el('span', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' },
        el('button', { class: 'iconbtn', type: 'button', title: 'Bulan berikutnya', html: ic('right', 'sm'), onclick: function () { go(1); } }), saldo, xls)));
    var grid = el('div', { class: 'lv-grid' });
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(function (h, i) { grid.append(el('div', { class: 'lv-h' + (i > 4 ? ' we' : '') }, h)); });
    var first = y * 10000 + m * 100 + 1, lead = (LV.d(first).getUTCDay() + 6) % 7;
    for (var i = 0; i < lead; i++) grid.append(el('div', { class: 'lv-c pad' }));
    for (var n = first; Math.floor(n / 100) === st.ym; n = LV.add(n, 1)) grid.append(cell(n));
    cal.append(grid);
    cal.append(el('div', { class: 'lv-leg' },
      el('span', null, el('i', { class: 't-cuti' }), 'Cuti'), el('span', null, el('i', { class: 't-sakit' }), 'Sakit'), el('span', null, el('i', { class: 't-khusus' }), 'Izin khusus'),
      el('span', null, el('i', { class: 'pend' }), 'Menunggu')));
    v.append(cal);

    function cell(n) {
      var hn = HOL.map(DB.me && DB.me.companyId)[n];
      var we = !LV.wk(n) || !!hn, list = byDay[n] || [], mine = list.filter(function (l) { return l.mine; });
      var c = el('button', { type: 'button', class: 'lv-c' + (we ? ' we' : '') + (hn ? ' hol' : '') + (n === today ? ' today' : '') + (st.sel.indexOf(n) >= 0 ? ' sel' : '') + (mine.length ? ' has t-' + mine[0].type + (mine[0].status === 'pending' ? ' pend' : '') : ''),
        disabled: we, 'aria-label': LV.label(n) });
      c.append(el('span', { class: 'dn' }, String(n % 100)));
      if (hn) { c.title = hn; c.append(el('span', { class: 'hol-n' }, hn)); }
      var others = list.filter(function (l) { return !l.mine; });
      if (others.length) {
        var dots = el('span', { class: 'lv-dots' });
        others.slice(0, 3).forEach(function (l) { dots.append(el('i', { class: 't-' + l.type + (l.status === 'pending' ? ' pend' : ''), title: l.userName + ' · ' + LV_TYPES[l.type] }, LV.ini(l.userName))); });
        if (others.length > 3) dots.append(el('i', { class: 'more' }, '+' + (others.length - 3)));
        c.append(dots);
      }
      c.onclick = function () {
        if (mine.length || !d.canApply) { if (list.length) dayInfo(n, list); return; }
        var k = st.sel.indexOf(n);
        if (k >= 0) st.sel.splice(k, 1); else st.sel.push(n);
        PageLeave.paint(v, d);
      };
      return c;
    }

    // daftar bulan ini (siapa tidak masuk)
    var monthItems = (d.items || []).filter(function (l) { return Math.floor(l.day / 100) === st.ym && l.status !== 'rejected'; }).sort(function (a, b) { return a.day - b.day; });
    var lc = el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 8px' }, 'Bulan ini'));
    if (!monthItems.length) lc.append(el('p', { class: 'muted', style: 'margin:0' }, 'Tidak ada cuti atau izin di bulan ini.'));
    var ul = el('div', { class: 'list' });
    monthItems.forEach(function (l) {
      ul.append(el('div', { class: 'li', style: 'cursor:pointer', onclick: function () { dayInfo(l.day, byDay[l.day] || [l]); } },
        el('div', { class: 'lv-av sm t-' + l.type }, LV.ini(l.userName)),
        el('div', { class: 'grow' }, el('div', { class: 't' }, (l.mine ? 'Anda' : l.userName) + ' · ' + LV_TYPES[l.type]), el('div', { class: 's' }, LV.label(l.day) + (l.note ? ' · ' + l.note : ''))),
        el('span', { class: 'st ' + (l.status === 'approved' ? 'st-Selesai' : l.status === 'pending' ? 'st-Menunggu' : l.status === 'expired' ? 'st-Dibatalkan' : 'st-Proses') }, LV_ST[l.status] || l.status)));
    });
    if (monthItems.length) lc.append(ul);
    v.append(lc);

    // bilah pilihan
    if (st.sel.length) {
      var bar = el('div', { class: 'lv-bar' },
        el('div', { class: 'grow' }, el('b', null, st.sel.length + ' tanggal dipilih'), el('div', { class: 'xs muted' }, LV.labels(st.sel))),
        el('button', { class: 'btn ghost sm', type: 'button', onclick: function () { st.sel = []; PageLeave.paint(v, d); } }, 'Batal'),
        el('button', { class: 'btn primary sm', type: 'button', onclick: apply }, 'Ajukan'));
      v.append(bar);
    }

    function dayInfo(n, list) {
      var body = el('div', { class: 'list' });
      list.forEach(function (l) {
        var row = el('div', { class: 'li', style: 'cursor:default;align-items:flex-start' },
          el('div', { class: 'lv-av sm t-' + l.type }, LV.ini(l.userName)),
          el('div', { class: 'grow' },
            el('div', { class: 't' }, (l.mine ? 'Anda' : l.userName) + ' · ' + LV_TYPES[l.type]),
            el('div', { class: 's' }, LV_ST[l.status] + (l.decidedByName ? ' · ' + l.decidedByName : '')),
            l.note ? el('div', { class: 'sm' }, 'Catatan: ' + l.note) : null,
            l.decisionNote ? el('div', { class: 'sm' }, 'Keputusan: ' + l.decisionNote) : null));
        var canCancel = l.mine && (l.status === 'pending' || l.status === 'recorded' || (l.status === 'approved' && l.day > today));
        if (canCancel) row.append(el('button', { class: 'btn soft danger sm', type: 'button', onclick: function () {
          confirmDlg('Batalkan ' + LV_TYPES[l.type].toLowerCase() + ' tanggal ' + LV.label(l.day) + '?', 'Batalkan').then(function (ok) {
            if (!ok) return;
            close();
            API.call('leave.cancel', { ids: [l.id] }).then(function () { toast('Dibatalkan', 'ok'); PageLeave.reload(v); })
              .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk membatalkan' : e.message, 'err'); });
          });
        } }, 'Batalkan'));
        if (l.canRevoke) row.append(el('button', { class: 'btn soft danger sm', type: 'button', onclick: function () {   // update-92
          close();
          formDlg('Batalkan persetujuan cuti ' + l.userName, [{ key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Batalkan persetujuan').then(function (r) {
            if (!r) return;
            API.call('leave.revoke', { ids: [l.id], note: r.note, opId: lvOp() }).then(function () { toast('Persetujuan cuti dibatalkan', 'ok'); PageLeave.reload(v); })
              .catch(function (e) { toast(e.network ? 'Butuh sinyal untuk membatalkan' : e.message, 'err'); });
          });
        } }, 'Batalkan'));
        body.append(row);
      });
      var close = modal({ title: LV.label(n), body: body, actions: [{ label: 'Tutup' }] });
    }

    function apply() {
      var days = st.sel.slice().sort();
      var minCuti = LV.add(today, 3);
      var body = el('div');
      var type = 'cuti';
      var seg = el('div', { class: 'seg lv-seg' });
      var hint = el('div', { class: 'note mt', style: 'padding:8px 12px' });
      var noteIn = el('textarea', { rows: 3, maxlength: 500, placeholder: 'Catatan (opsional)' });
      ['cuti', 'sakit', 'khusus'].forEach(function (t) {
        seg.append(el('button', { type: 'button', class: t === type ? 'on' : '', onclick: function () { type = t; $$('button', seg).forEach(function (b) { b.classList.toggle('on', b.textContent === LV_TYPES[t]); }); check(); } }, LV_TYPES[t]));
      });
      function check() {
        var bad = '', warn = '';
        if (type === 'cuti') {
          var early = days.filter(function (x) { return x < minCuti; });
          if (early.length) bad = 'Cuti diajukan paling lambat 3 hari sebelumnya. Tanggal paling cepat: ' + LV.label(minCuti) + '.';
          else if (d.saldo && days.length > d.saldo.left) bad = d.saldo.left <= 0 ? 'Saldo cuti habis. Saldo kembali menjadi ' + d.saldo.quota + ' hari pada 1 Januari.' : 'Saldo cuti tidak cukup: sisa ' + d.saldo.left + ' hari.';
          else {
            var months = {};
            (d.items || []).forEach(function (l) { if (l.mine && l.type === 'cuti' && (l.status === 'approved' || l.status === 'pending')) months[Math.floor(l.day / 100)] = (months[Math.floor(l.day / 100)] || 0) + 1; });
            days.forEach(function (x) { months[Math.floor(x / 100)] = (months[Math.floor(x / 100)] || 0) + 1; });
            if (Object.keys(months).some(function (k) { return months[k] > 1 && days.some(function (x) { return Math.floor(x / 100) === Number(k); }); }))
              warn = 'Pengingat: lebih dari 1 hari cuti dalam sebulan. Pengajuan tetap bisa dikirim, keputusan ada di direktur.';
          }
          if (!bad) hint.innerHTML = '';
        }
        if (type === 'sakit' && days.some(function (x) { return x > today; })) bad = 'Izin sakit dicatat untuk hari ini atau hari yang sudah lewat.';
        if (type === 'khusus' && days.some(function (x) { return x < today; })) bad = 'Izin khusus diajukan untuk hari ini atau ke depan.';
        var info = type === 'cuti' ? 'Perlu persetujuan. Memotong saldo cuti saat disetujui.' : 'Langsung tercatat, penyetuju menerima notifikasi.';
        hint.className = 'note mt ' + (bad ? 'err' : warn ? 'warn' : '');
        hint.textContent = bad || warn || info;
        okBtn.disabled = !!bad;
      }
      body.append(el('div', { class: 'sm muted mb' }, LV.labels(days)), seg, hint, el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, type === 'khusus' ? 'Catatan' : 'Catatan'), noteIn));
      var close = modal({ title: 'Ajukan', body: body, actions: [{ label: 'Batal' }, { label: 'Kirim', cls: 'primary', onClick: function (c, ev) {
        var b = ev.currentTarget; busy(b, true);
        API.call('leave.create', { type: type, days: days, note: noteIn.value.trim(), opId: lvOp() }).then(function (r) {
          c(); st.sel = [];
          toast(type === 'cuti' ? 'Cuti diajukan, menunggu persetujuan' : LV_TYPES[type] + ' tercatat', 'ok');
          PageLeave.reload(v);
        }).catch(function (e) { busy(b, false); toast(e.network ? 'Butuh sinyal untuk mengajukan' : e.message, 'err'); });
      } }] });
      var okBtn = $('#modalRoot .mback:last-child .mact .btn.primary');
      check();
    }
  }
};

/* ================= Kalender hari libur (Superadmin) =================
 * Libur nasional (semua unit) & libur internal (semua unit atau unit tertentu).
 * Dipakai untuk hitungan hari kerja: penanda SLA, rekap Dashboard, dan pengajuan cuti. */
var HOL_TYPES = { nasional: 'Libur nasional', internal: 'Libur internal' };
var PageHolidays = {
  keep: true,
  render: function (v) {
    if (role() !== 'superadmin') { v.innerHTML = emptyHtml('lock', 'Hanya Superadmin yang mengatur hari libur.'); return; }
    var st = v._st = v._st || { ym: Math.floor(LV.todayLocal() / 100), sel: [] };
    var today = LV.todayLocal(), hol = {};
    (DB.holidays || []).forEach(function (h) { (hol[h.day] = hol[h.day] || []).push(h); });
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: '#/settings', html: ic('left', 'sm') }), el('h2', null, 'Kalender hari libur')));
    v.append(el('p', { class: 'sm muted', style: 'margin:0 0 10px' }, 'Hari libur tidak dihitung sebagai hari kerja (penanda SLA, rekap Dashboard, cuti) dan tampil di kalender Cuti & Kegiatan. Ketuk tanggal untuk memilih, lalu tekan Tambah libur.'));
    var cal = el('div', { class: 'card lv-cal' });
    var y = Math.floor(st.ym / 100), m = st.ym % 100;
    var go = function (k) { var mm = m + k, yy = y; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } st.ym = yy * 100 + mm; PageHolidays.render(v); };
    cal.append(el('div', { class: 'between mb' },
      el('button', { class: 'iconbtn', type: 'button', html: ic('left', 'sm'), onclick: function () { go(-1); } }),
      el('div', { class: 'b', style: 'font-size:var(--t-head)' }, LV_BULAN[m - 1] + ' ' + y),
      el('button', { class: 'iconbtn', type: 'button', html: ic('right', 'sm'), onclick: function () { go(1); } })));
    var grid = el('div', { class: 'lv-grid' });
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(function (h, i) { grid.append(el('div', { class: 'lv-h' + (i > 4 ? ' we' : '') }, h)); });
    var first = y * 10000 + m * 100 + 1, lead = (LV.d(first).getUTCDay() + 6) % 7;
    for (var i = 0; i < lead; i++) grid.append(el('div', { class: 'lv-c pad' }));
    for (var n = first; Math.floor(n / 100) === st.ym; n = LV.add(n, 1)) grid.append(cell(n));
    cal.append(grid);
    v.append(cal);
    function cell(n) {
      var list = hol[n] || [], we = !LV.wk(n);
      var c = el('button', { type: 'button', class: 'lv-c' + (we ? ' we' : '') + (n === today ? ' today' : '') + (list.length ? ' hol' : '') + (st.sel.indexOf(n) >= 0 ? ' sel' : ''), 'aria-label': LV.label(n) });
      c.append(el('span', { class: 'dn' }, String(n % 100)));
      if (list.length) c.append(el('span', { class: 'hol-n' }, list[0].name));
      c.onclick = function () {
        if (list.length) return holInfo(list);
        var k = st.sel.indexOf(n);
        if (k >= 0) st.sel.splice(k, 1); else st.sel.push(n);
        PageHolidays.render(v);
      };
      return c;
    }
    if (st.sel.length) v.append(el('div', { class: 'card mt between' },
      el('span', { class: 'b' }, st.sel.length + ' tanggal dipilih'),
      el('div', { class: 'row', style: 'gap:8px' },
        el('button', { class: 'btn sm', type: 'button', onclick: function () { st.sel = []; PageHolidays.render(v); } }, 'Batal'),
        el('button', { class: 'btn primary sm', type: 'button', onclick: function () { holForm(st.sel.slice().sort(), null); } }, icEl('plus', 'sm'), ' Tambah libur'))));
    var month = (DB.holidays || []).filter(function (h) { return Math.floor(h.day / 100) === st.ym; }).sort(function (a, b) { return a.day - b.day; });
    var lc = el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 8px' }, 'Libur bulan ini'));
    if (!month.length) lc.append(el('p', { class: 'muted', style: 'margin:0' }, 'Belum ada hari libur di bulan ini.'));
    var ul = el('div', { class: 'list' });
    month.forEach(function (h) { ul.append(holRow(h)); });
    lc.append(ul);
    v.append(lc);

    function unitLabel(h) {
      if (h.type !== 'internal') return 'Semua unit';
      if (!h.unitIds.length) return 'Semua unit';
      return h.unitIds.map(function (id) { return (comp(id) || {}).name || '?'; }).join(', ');
    }
    function holRow(h) {
      return el('div', { class: 'li', onclick: function () { holInfo([h]); } }, el('div', { class: 'ic', html: ic('calendar') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, h.name), el('div', { class: 's' }, LV.label(h.day) + ' · ' + HOL_TYPES[h.type] + ' · ' + unitLabel(h))));
    }
    function holInfo(list) {
      var close = modal({ title: LV.label(list[0].day), body: el('div', { class: 'list' }, list.map(function (h) {
        return el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'grow' }, el('div', { class: 't' }, h.name), el('div', { class: 's' }, HOL_TYPES[h.type] + ' · ' + unitLabel(h))),
          el('button', { class: 'iconbtn', type: 'button', title: 'Ubah', html: ic('edit', 'sm'), onclick: function () { close(); holForm([h.day], h); } }),
          el('button', { class: 'iconbtn danger', type: 'button', title: 'Hapus', html: ic('trash', 'sm'), onclick: function () {
            confirmDlg('Hapus hari libur "' + h.name + '" (' + LV.label(h.day) + ')?', 'Hapus').then(function (ok) {
              if (!ok) return;
              API.call('holiday.delete', { id: h.id }).then(function (r) { DB.holidays = r; changed('holidays'); close(); toast('Hari libur dihapus', 'ok'); PageHolidays.render(v); })
                .catch(function (e) { toast(e.network ? 'Butuh sinyal' : e.message, 'err'); });
            });
          } }));
      })) });
    }
    function holForm(days, h) {
      var f = { name: h ? h.name : '', type: h ? h.type : 'nasional', units: h ? h.unitIds.slice() : [] };
      var unitBox = el('div');
      var drawUnits = function () {
        unitBox.innerHTML = '';
        if (f.type !== 'internal') return;
        var btn = el('button', { type: 'button', class: 'psel' + (f.units.length ? '' : ' ph') }, f.units.length ? f.units.length + ' unit dipilih' : 'Semua unit (bawaan)');
        btn.onclick = function () {
          Pick.multi({ anchor: btn, title: 'Berlaku untuk unit', selected: f.units.slice(),
            items: DB.companies.map(function (c) { return { value: c.id, label: c.name + ' · ' + (c.typeLabel || '') }; }), done: function (vs) { f.units = vs.filter(String); drawUnits(); } });
        };
        unitBox.append(el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Berlaku untuk'), el('div', { class: 'help' }, 'Kosongkan untuk semua unit.'), btn));
      };
      var body = el('div', null,
        el('p', { class: 'sm muted', style: 'margin-top:0' }, days.map(LV.label).join(', ')),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama hari libur', el('span', { class: 'req' }, ' *')),
          el('input', { value: f.name, maxlength: 100, placeholder: 'mis. Tahun Baru Imlek', oninput: function (e) { f.name = e.target.value; } })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jenis'),
          el('select', { onchange: function (e) { f.type = e.target.value; drawUnits(); } }, Object.keys(HOL_TYPES).map(function (k) { return el('option', { value: k, selected: k === f.type }, HOL_TYPES[k]); }))),
        unitBox);
      drawUnits();
      modal({ title: h ? 'Ubah hari libur' : 'Tambah hari libur', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c, ev) {
        if (!f.name.trim()) return toast('Nama hari libur wajib diisi', 'err');
        var b = ev.currentTarget; busy(b, true);
        API.call('holiday.save', { id: h ? h.id : '', days: days, name: f.name.trim(), type: f.type, unitIds: f.units }).then(function (r) {
          DB.holidays = r; changed('holidays'); c(); st.sel = []; toast('Hari libur disimpan', 'ok'); PageHolidays.render(v);
        }).catch(function (e) { busy(b, false); toast(e.network ? 'Butuh sinyal' : e.message, 'err'); });
      } }] });
    }
  }
};
