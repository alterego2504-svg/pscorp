/* PSCorp — Informasi Kegiatan: kalender kegiatan, QR kehadiran (khusus pembuat), scan, rekap & unduh Excel.
 * Pembuat: Admin Finance Unit Usaha & Admin Unit Kerja. Kalender hanya menampilkan kegiatan untuk yang diundang. */
'use strict';
var EVENT_CREATORS = ['admin_uu', 'admin_uk', 'dir_pst', 'fin_pst'];
var EV_TARGET = { all: 'Semua akun', company: 'Unit Usaha', users: 'Personal' };

var EV = {
  scans: {},
  time: function (n) { n = Number(n); return ('0' + Math.floor(n / 100)).slice(-2) + '.' + ('0' + (n % 100)).slice(-2); },
  when: function (e) { return (e.startDay === e.endDay ? LV.label(e.startDay) : LV.label(e.startDay) + ' – ' + LV.label(e.endDay)) + ' · ' + EV.time(e.startTime) + '–' + EV.time(e.endTime); },
  days: function (e) { var out = []; for (var d = e.startDay; d <= e.endDay && out.length < 31; d = LV.add(d, 1)) out.push(d); return out; },
  iso: function (n) { n = String(n); return n.slice(0, 4) + '-' + n.slice(4, 6) + '-' + n.slice(6, 8); },
  fromIso: function (s) { return Number(String(s || '').replace(/-/g, '')) || 0; },
  hm: function (n) { n = Number(n); return ('0' + Math.floor(n / 100)).slice(-2) + ':' + ('0' + (n % 100)).slice(-2); },
  fromHm: function (s) { var m = /^(\d{1,2}):(\d{2})/.exec(s || ''); return m ? Number(m[1]) * 100 + Number(m[2]) : -1; },
  clock: function (ms) { var d = new Date(Number(ms) + 7 * 3600e3); return ('0' + d.getUTCHours()).slice(-2) + '.' + ('0' + d.getUTCMinutes()).slice(-2); },
  code: function (t) { t = String(t || ''); return t.slice(0, 4) + '-' + t.slice(4); },
  url: function (token) {
    var base = CFG.REPO ? 'https://' + CFG.REPO.split('/')[0].toLowerCase() + '.github.io/' + CFG.REPO.split('/')[1] + '/' : 'https://pscorp.app/';
    return base + '#/hadir/' + token;
  },
  /** Kode kegiatan dari hasil scan / ketikan: URL …#/hadir/KXXXXXXX atau KXXX-XXXX. */
  fromScan: function (txt) {
    txt = String(txt || '').trim();
    var m = /#\/hadir\/([A-Za-z0-9-]+)/.exec(txt);
    var c = (m ? m[1] : txt).toUpperCase().replace(/[^A-Z0-9]/g, '');
    return /^K[A-Z0-9]{7}$/.test(c) ? c : '';
  },
  load: function (year, force) {
    var key = 'events_' + year;
    if (force) LS.del(key);
    return API.call('event.list', { year: year }).then(function (d) { LS.set(key, d); return d; });
  },
  find: function (id) {
    var y = Math.floor(LV.todayLocal() / 10000), hit = null;
    [y, y + 1, y - 1].forEach(function (yr) {
      var d = hit ? null : LS.get('events_' + yr, null);
      if (d && d.items) hit = d.items.find(function (e) { return e.id === id; }) || null;
    });
    return hit;
  }
};

/** Pilihan saat menekan + di Informasi. */
function infoCreateChoice() {
  var umum = INFO_POSTERS.indexOf(role()) >= 0, keg = EVENT_CREATORS.indexOf(role()) >= 0;
  if (umum && !keg) return Router.go('info/new');
  if (keg && !umum) return Router.go('events/new');
  var close = modal({ mini: true, title: 'Buat informasi', body: el('div', { class: 'list ev-choice' },
    el('div', { class: 'li', onclick: function () { close(); Router.go('info/new'); } }, el('div', { class: 'ic', html: ic('megaphone') }),
      el('div', { class: 'grow' }, el('div', { class: 't' }, 'Informasi Umum'), el('div', { class: 's' }, 'Pengumuman & dokumen, seperti biasa'))),
    el('div', { class: 'li', onclick: function () { close(); Router.go('events/new'); } }, el('div', { class: 'ic', html: ic('calendar') }),
      el('div', { class: 'grow' }, el('div', { class: 't' }, 'Informasi Kegiatan'), el('div', { class: 's' }, 'Acara dengan QR kehadiran & rekap'))))
  });
}

/* ================= Kalender kegiatan ================= */
var PageEvents = {
  keep: true,
  render: function (v) {
    var st = v._st = v._st || { ym: Math.floor(LV.todayLocal() / 100), sel: 0 };
    var year = Math.floor(st.ym / 100), data = LS.get('events_' + year, null);
    if (data) PageEvents.paint(v, data); else v.innerHTML = loadingHtml();
    if (st.loading === year) return;
    st.loading = year;
    EV.load(year).then(function (d) {
      st.loading = null;
      if (v.isConnected && Math.floor(st.ym / 100) === year) PageEvents.paint(v, d);
    }).catch(function (e) {
      st.loading = null;
      if (!data) v.innerHTML = emptyHtml('calendar', e.network ? 'Butuh sinyal untuk memuat kalender kegiatan pertama kali.' : e.message);
    });
  },
  paint: function (v, d) {
    var st = v._st, today = d.today || LV.todayLocal();
    var byDay = {};
    (d.items || []).forEach(function (e) { EV.days(e).forEach(function (n) { (byDay[n] = byDay[n] || []).push(e); }); });
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: '#/info', title: 'Informasi', html: ic('left', 'sm') }), el('h2', null, 'Kegiatan'), el('div', { class: 'grow' }),
      el('a', { class: 'iconbtn', href: '#/scan', title: 'Scan kehadiran', html: ic('qr', 'sm') }),
      d.canCreate ? el('a', { class: 'btn primary', href: '#/events/new', html: ic('plus', 'sm') + ' Kegiatan' }) : null));

    var cal = el('div', { class: 'card lv-cal' });
    var y = Math.floor(st.ym / 100), m = st.ym % 100;
    var go = function (k) { var mm = m + k, yy = y; if (mm < 1) { mm = 12; yy--; } if (mm > 12) { mm = 1; yy++; } st.ym = yy * 100 + mm; st.sel = 0; PageEvents.render(v); };
    cal.append(el('div', { class: 'between mb' },
      el('button', { class: 'iconbtn', type: 'button', title: 'Bulan sebelumnya', html: ic('left', 'sm'), onclick: function () { go(-1); } }),
      el('div', { class: 'b', style: 'font-size:calc(15px*var(--fs))' }, LV_BULAN[m - 1] + ' ' + y),
      el('button', { class: 'iconbtn', type: 'button', title: 'Bulan berikutnya', html: ic('right', 'sm'), onclick: function () { go(1); } })));
    var grid = el('div', { class: 'lv-grid' });
    ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].forEach(function (h, i) { grid.append(el('div', { class: 'lv-h' + (i > 4 ? ' we' : '') }, h)); });
    var first = y * 10000 + m * 100 + 1, lead = (LV.d(first).getUTCDay() + 6) % 7;
    for (var i = 0; i < lead; i++) grid.append(el('div', { class: 'lv-c pad' }));
    for (var n = first; Math.floor(n / 100) === st.ym; n = LV.add(n, 1)) grid.append(cell(n));
    cal.append(grid);
    v.append(cal);

    function cell(n) {
      var list = byDay[n] || [], hn = HOL.map(DB.me && DB.me.companyId)[n];
      var c = el('button', { type: 'button', class: 'lv-c ev-c' + (hn ? ' hol' : '') + (n === today ? ' today' : '') + (st.sel === n ? ' sel' : '') + (list.length ? ' has-ev' : ''), 'aria-label': LV.label(n) });
      c.append(el('span', { class: 'dn' }, String(n % 100)));
      if (list.length) c.append(el('span', { class: 'ev-n' }, list.length > 1 ? list.length + ' kegiatan' : 'kegiatan'));
      else if (hn) { c.title = hn; c.append(el('span', { class: 'hol-n' }, hn)); }
      c.onclick = function () { st.sel = st.sel === n ? 0 : n; PageEvents.paint(v, d); };
      return c;
    }

    var items = st.sel ? (byDay[st.sel] || []) : (d.items || []).filter(function (e) { return Math.floor(e.endDay / 100) >= st.ym && Math.floor(e.startDay / 100) <= st.ym; });
    var lc = el('div', { class: 'card mt' }, el('h3', { style: 'margin:0 0 8px' }, st.sel ? LV.label(st.sel) : 'Bulan ini'));
    var hm = HOL.map(DB.me && DB.me.companyId), hols = Object.keys(hm).map(Number).filter(function (n) { return st.sel ? n === st.sel : Math.floor(n / 100) === st.ym; }).sort();
    if (hols.length) lc.append(el('div', { class: 'xs', style: 'color:#b42318;margin:-2px 0 8px' }, 'Libur: ' + hols.map(function (n) { return (n % 100) + ' ' + LV_BULAN[Math.floor(n / 100) % 100 - 1].slice(0, 3) + ' ' + hm[n]; }).join(' · ')));
    if (!items.length) lc.append(el('p', { class: 'muted', style: 'margin:0' }, st.sel ? 'Tidak ada kegiatan di tanggal ini.' : 'Tidak ada kegiatan di bulan ini.'));
    var ul = el('div', { class: 'list' });
    items.forEach(function (e) { ul.append(evRow(e, today)); });
    lc.append(ul);
    v.append(lc);
  }
};

function evRow(e, today) {
  var hadir = (e.myDays || []).length;
  var badge = e.manage ? el('span', { class: 'st st-Proses' }, (e.perDay || []).reduce(function (a, b) { return a + b; }, 0) + ' scan') :
    hadir ? el('span', { class: 'st st-Selesai' }, 'Hadir') : e.endDay < (today || LV.todayLocal()) ? el('span', { class: 'st st-Dibatalkan' }, 'Lewat') : null;
  return el('div', { class: 'li', onclick: function () { Router.go('event/' + e.id); } }, el('div', { class: 'ic', html: ic('calendar') }),
    el('div', { class: 'grow' }, el('div', { class: 't' }, e.title), el('div', { class: 's' }, EV.when(e) + ' · ' + e.location),
      el('div', { class: 'xs muted' }, (e.ownerName ? e.ownerName + ' · ' : '') + e.createdByName + (e.manage ? ' · ' + (EV_TARGET[e.target] || '') + (e.target !== 'all' ? ': ' + e.targetLabel : '') : ''))),
    badge);
}

/* ================= Form kegiatan (buat / ubah) ================= */
var PageEventForm = {
  live: false,
  render: function (v, params) {
    if (EVENT_CREATORS.indexOf(role()) < 0) { v.innerHTML = emptyHtml('lock', 'Hanya Admin Finance Unit Usaha, Admin Unit Kerja, dan Unit Pusat yang bisa membuat kegiatan.'); return; }
    var editId = params && params[0], old = editId ? EV.find(editId) : null;
    if (editId && !(old && old.mine)) { v.innerHTML = emptyHtml('alert', 'Kegiatan tidak ditemukan. Buka lagi dari kalender.'); return; }
    var t0 = LV.todayLocal();
    var f = old ? { title: old.title, location: old.location, startDay: old.startDay, endDay: old.endDay, startTime: old.startTime, endTime: old.endTime, target: old.target, ids: (old.targetIds || []).slice(), print: false }
      : { title: '', location: '', startDay: t0, endDay: t0, startTime: 900, endTime: 1600, target: 'all', ids: [], print: true };
    var T = LS.get('ev_targets', null);
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: old ? '#/event/' + old.id : '#/events', html: ic('left', 'sm') }), el('h2', null, old ? 'Ubah kegiatan' : 'Informasi kegiatan')));
    var card = el('div', { class: 'card' });
    var inp = function (k, attrs) { return el('input', Object.assign({ value: f[k], oninput: function (e) { f[k] = e.target.value; } }, attrs || {})); };
    var sd = el('input', { type: 'date', value: EV.iso(f.startDay), onchange: function (e) { f.startDay = EV.fromIso(e.target.value); if (f.endDay < f.startDay) { f.endDay = f.startDay; ed.value = e.target.value; } } });
    var ed = el('input', { type: 'date', value: EV.iso(f.endDay), onchange: function (e) { f.endDay = EV.fromIso(e.target.value); } });
    var stI = el('input', { type: 'time', value: EV.hm(f.startTime), onchange: function (e) { f.startTime = EV.fromHm(e.target.value); } });
    var etI = el('input', { type: 'time', value: EV.hm(f.endTime), onchange: function (e) { f.endTime = EV.fromHm(e.target.value); } });
    var tgSel = el('select', { onchange: function (e) { f.target = e.target.value; f.ids = []; drawTarget(); } },
      [['all', 'Semua akun'], ['company', (isPst() ? 'Unit' : 'Unit Usaha') + ' tertentu (semua akunnya)'], ['users', 'Personal (akun tertentu)']].map(function (o) { return el('option', { value: o[0], selected: o[0] === f.target }, o[1]); }));
    var tgBox = el('div'), hint = el('div', { class: 'help' });
    var lbl = function (t, req) { return el('label', { class: 'lbl' }, t, req ? el('span', { class: 'req' }, ' *') : null); };
    card.append(
      el('div', { class: 'fld' }, lbl('Nama acara / kegiatan', 1), inp('title', { maxlength: 150, placeholder: 'mis. Pelatihan ISO 9001 internal' })),
      el('div', { class: 'fld' }, lbl('Lokasi', 1), inp('location', { maxlength: 200, placeholder: 'mis. Ruang rapat lt. 2' })),
      el('div', { class: 'grid2' }, el('div', { class: 'fld' }, lbl('Tanggal mulai', 1), sd), el('div', { class: 'fld' }, lbl('Tanggal selesai', 1), ed)),
      el('div', { class: 'grid2' }, el('div', { class: 'fld' }, lbl('Jam mulai', 1), stI), el('div', { class: 'fld' }, lbl('Jam selesai', 1), etI)),
      el('div', { class: 'fld' }, lbl('Sasaran undangan', 1), tgSel, hint, tgBox),
      old ? el('div', { class: 'note warn', style: 'padding:10px 12px' }, 'Jika tanggal atau jam diubah, QR otomatis dibuat ulang (QR lama tidak berlaku, cetak yang baru). Kehadiran yang tanggalnya di luar jadwal baru tidak dihitung.') :
        el('label', { class: 'opt' }, el('input', { type: 'checkbox', checked: f.print, onchange: function (e) { f.print = e.target.checked; } }), el('span', null, 'Cetak QR Code setelah disimpan (opsional)')),
      el('button', { class: 'btn primary block mt', type: 'button', html: ic('calendar', 'sm') + (old ? ' Simpan perubahan' : ' Simpan & kirim undangan'), onclick: submit }));
    v.append(card);

    function label(kind, id) {
      var x = T && (T[kind] || []).find(function (y) { return y.id === id; });
      if (!x) return id;
      return kind === 'companies' ? x.name + (x.parent ? ' (anak ' + x.parent + ')' : '') : x.name + ' · ' + x.role + (x.company ? ' · ' + x.company : '');
    }
    function drawTarget() {
      tgBox.innerHTML = '';
      hint.textContent = { all: 'Semua akun aktif diundang dan melihat kegiatan ini di kalender.', company: 'Semua akun di Unit Usaha yang dipilih.', users: 'Hanya akun yang dipilih.' }[f.target];
      if (f.target === 'all') return;
      if (!T) { tgBox.append(el('p', { class: 'sm muted' }, 'Memuat daftar…')); return; }
      var kind = f.target === 'company' ? 'companies' : 'users';
      var btn = el('button', { type: 'button', class: 'psel' + (f.ids.length ? '' : ' ph') }, f.ids.length ? f.ids.length + ' dipilih' : '— Pilih —');
      btn.onclick = function () {
        Pick.multi({ anchor: btn, title: f.target === 'company' ? (isPst() ? 'Pilih unit' : 'Pilih Unit Usaha') : 'Pilih akun', selected: f.ids.slice(),
          items: (T[kind] || []).map(function (x) { return { value: x.id, label: label(kind, x.id) }; }), done: function (vs) { f.ids = vs.filter(String); drawTarget(); } });
      };
      tgBox.append(el('div', { class: 'mt' }, btn));
      if (f.ids.length) tgBox.append(el('div', { class: 'pchips' }, f.ids.map(function (id) {
        return el('span', { class: 'pchip' }, label(kind, id), el('button', { type: 'button', onclick: function () { f.ids = f.ids.filter(function (x) { return x !== id; }); drawTarget(); } }, '✕'));
      })));
    }
    function submit(ev) {
      if (!f.title.trim()) return toast('Nama acara / kegiatan wajib diisi', 'err');
      if (!f.location.trim()) return toast('Lokasi wajib diisi', 'err');
      if (!f.startDay || !f.endDay || f.endDay < f.startDay) return toast('Periksa tanggal kegiatan', 'err');
      if (f.startTime < 0 || f.endTime <= f.startTime) return toast('Jam selesai harus setelah jam mulai', 'err');
      if (f.target !== 'all' && !f.ids.length) return toast('Pilih penerima undangan', 'err');
      var b = ev.currentTarget; busy(b, true);
      var payload = { title: f.title.trim(), location: f.location.trim(), startDay: f.startDay, endDay: f.endDay, startTime: f.startTime, endTime: f.endTime, target: f.target, targetIds: f.ids };
      if (old) payload.id = old.id;
      API.call('event.save', payload).then(function (e) {
        Router.guard = null;
        LS.del('events_' + Math.floor(e.startDay / 10000));
        if (old) LS.del('events_' + Math.floor(old.startDay / 10000));
        toast(old ? 'Kegiatan diperbarui' : 'Kegiatan dibuat & undangan dikirim', 'ok');
        if (!old && f.print) printEventQr(e.id);
        Router.go('event/' + e.id);
      }).catch(function (e) { busy(b, false); toast(e.network ? 'Butuh sinyal untuk menyimpan kegiatan' : e.message, 'err'); });
    }
    Router.guard = function () { return !old && !!(f.title || f.location); };
    drawTarget();
    API.call('event.targets').then(function (t) { T = t; LS.set('ev_targets', t); drawTarget(); })
      .catch(function (e) { if (!T) hint.textContent = e.network ? 'Butuh sinyal sekali untuk memuat daftar penerima.' : e.message; });
  }
};

/* ================= Detail kegiatan: QR (pembuat), rekap (pembuat + Superadmin) ================= */
var PageEvent = {
  render: function (v, params) {
    var id = params[0], e = EV.find(id);
    if (e) PageEvent.paint(v, e); else v.innerHTML = loadingHtml();
    var year = e ? Math.floor(e.startDay / 10000) : Math.floor(LV.todayLocal() / 10000);
    EV.load(year).then(function (d) {
      var x = (d.items || []).find(function (i) { return i.id === id; });
      if (!x) x = EV.find(id);
      if (!v.isConnected) return;
      if (x) PageEvent.paint(v, x); else v.innerHTML = emptyHtml('calendar', 'Kegiatan tidak ditemukan atau sudah dihapus.');
    }).catch(function (er) { if (!e) v.innerHTML = emptyHtml('calendar', er.network ? 'Butuh sinyal untuk membuka kegiatan ini.' : er.message); });
  },
  paint: function (v, e) {
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: '#/events', html: ic('left', 'sm') }), el('h2', null, 'Kegiatan'), el('div', { class: 'grow' }),
      e.mine ? el('a', { class: 'iconbtn', href: '#/events/edit/' + e.id, title: 'Ubah', html: ic('edit', 'sm') }) : null,
      e.mine ? el('button', { class: 'iconbtn danger', type: 'button', title: 'Hapus', html: ic('trash', 'sm'), onclick: function () {
        confirmDlg('Hapus kegiatan "' + e.title + '"? Kegiatan hilang dari kalender dan QR-nya tidak berlaku lagi.', 'Hapus').then(function (ok) {
          if (!ok) return;
          API.call('event.delete', { id: e.id }).then(function () { LS.del('events_' + Math.floor(e.startDay / 10000)); toast('Kegiatan dihapus', 'ok'); Router.go('events'); })
            .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk menghapus' : er.message, 'err'); });
        });
      } }) : null));
    v.append(el('div', { class: 'card' },
      el('div', { class: 'b', style: 'font-size:calc(18px*var(--fs))' }, e.title),
      el('dl', { class: 'kv mt', html: '<dt>Waktu</dt><dd>' + esc(EV.when(e)) + '</dd><dt>Lokasi</dt><dd>' + esc(e.location) + '</dd><dt>Dari</dt><dd>' + esc((e.ownerName ? e.ownerName + ' · ' : '') + e.createdByName) + '</dd>' +
        (e.manage ? '<dt>Undangan</dt><dd>' + esc((EV_TARGET[e.target] || '') + (e.target !== 'all' ? ': ' + e.targetLabel : '')) + '</dd>' : '') }),
      (e.myDays || []).length ? el('div', { class: 'note ok mt' }, 'Kehadiran Anda tercatat: ' + e.myDays.map(LV.label).join(', ')) :
        null));
    if (e.mine) v.append(qrCard(e));
    if (e.manage) v.append(rekapCard(e));
  }
};

function qrCard(e) {
  var box = el('div', { class: 'card mt ev-qr' }, el('h3', null, 'QR kehadiran'), el('p', { class: 'sm muted', style: 'margin:-6px 0 10px' }, 'Hanya Anda yang bisa melihat QR ini. Jaga QR cetaknya. QR hanya mencatat kehadiran pada hari kegiatan (sepanjang hari), sampai dibuat ulang.'));
  var area = el('div', { class: 'ev-qr-area' }, el('p', { class: 'muted' }, 'Memuat QR…'));
  box.append(area);
  var load = function (regen) {
    return API.call('event.qr', { id: e.id, regen: !!regen }).then(function (q) {
      area.innerHTML = '';
      area.append(qrCanvas(EV.url(q.token), 200), el('div', { class: 'ev-code' }, EV.code(q.token)),
        el('div', { class: 'row', style: 'justify-content:center;gap:8px;margin-top:10px' },
          el('button', { class: 'btn soft sm', type: 'button', onclick: function () { printEventQr(e.id, q); } }, icEl('printer', 'sm'), ' Cetak'),
          el('button', { class: 'btn sm', type: 'button', onclick: function () {
            confirmDlg('Buat ulang QR? QR lama (termasuk yang sudah dicetak) langsung tidak berlaku.', 'Buat ulang', { danger: false }).then(function (ok) {
              if (ok) load(true).then(function () { toast('QR baru dibuat — cetak ulang', 'ok'); });
            });
          } }, icEl('refresh', 'sm'), ' Buat ulang QR')));
    }).catch(function (er) { area.innerHTML = ''; area.append(el('p', { class: 'muted' }, er.network ? 'Butuh sinyal untuk menampilkan QR.' : er.message)); });
  };
  load();
  return box;
}

function qrCanvas(text, size) {
  var m = PSQR.matrix(text, 'M'), n = m.length, mod = Math.floor(size / (n + 4)), s = mod * (n + 4);
  var cv = el('canvas', { width: s, height: s, class: 'ev-qr-cv' }), g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, s, s); g.fillStyle = '#000';
  for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (m[r][c]) g.fillRect((c + 2) * mod, (r + 2) * mod, mod, mod);
  return cv;
}

/** Poster A4 berisi QR kegiatan → PDF. */
function printEventQr(id, q) {
  var go = function (q) {
    var W = 1240, H = 1754, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    var center = function (t, y, font, color) { g.font = font; g.fillStyle = color; var s = String(t || ''); while (s && g.measureText(s).width > W - 160) s = s.slice(0, -2) + '…'; g.fillText(s, (W - g.measureText(s).width) / 2, y); };
    center(q.ownerName || 'PSCorp', 150, '600 30px sans-serif', '#6b7280');
    center('Scan kehadiran', 220, '700 44px sans-serif', '#8b2e2e');
    center(q.title, 300, '800 56px sans-serif', '#111827');
    center(q.when, 370, '500 32px sans-serif', '#374151');
    center(q.location, 420, '500 32px sans-serif', '#374151');
    var m = PSQR.matrix(EV.url(q.token), 'M'), n = m.length, size = 860, mod = size / (n + 2), x0 = (W - size) / 2, y0 = 490;
    g.fillStyle = '#000';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (m[r][c]) g.fillRect(x0 + (c + 1) * mod, y0 + (r + 1) * mod, Math.ceil(mod), Math.ceil(mod));
    center('Kode: ' + EV.code(q.token), y0 + size + 90, '800 48px monospace', '#111827');
    center('Buka aplikasi PSCorp → menu Pindai QR. Tanpa kamera? Ketik kode di atas.', y0 + size + 160, '500 28px sans-serif', '#6b7280');
    var pdf = jpegPdf([cv.toDataURL('image/jpeg', 0.92)], W, H);
    saveB64Parts([pdf], 'QR-Kegiatan-' + String(q.title).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) + '.pdf', 'application/pdf');
  };
  if (q) return go(q);
  API.call('event.qr', { id: id }).then(go).catch(function (er) { toast(er.network ? 'Butuh sinyal untuk mencetak QR' : er.message, 'err'); });
}

function rekapCard(e) {
  var box = el('div', { class: 'card mt' }, el('div', { class: 'between' }, el('h3', { style: 'margin:0' }, 'Rekap kehadiran'),
    el('button', { class: 'btn soft sm', type: 'button', onclick: function (ev) {
      var b = ev.currentTarget; busy(b, true);
      API.call('event.export', { id: e.id }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
        .catch(function (er) { toast(er.network ? 'Butuh sinyal untuk mengunduh' : er.message, 'err'); }).finally(function () { busy(b, false); });
    } }, icEl('sheet', 'sm'), ' Unduh Excel')));
  var area = el('div', { class: 'mt' }, el('p', { class: 'muted' }, 'Memuat rekap…'));
  box.append(area);
  API.call('event.rekap', { id: e.id }).then(function (r) {
    area.innerHTML = '';
    var inv = r.people.filter(function (p) { return !p.guest; }).length, guests = r.people.length - inv;
    area.append(el('div', { class: 'ev-sum' }, r.days.map(function (d) {
      var n = r.people.filter(function (p) { return !p.guest && p.days[d]; }).length, g = r.people.filter(function (p) { return p.guest && p.days[d]; }).length;
      return el('div', { class: 'ev-sum-i' }, el('div', { class: 'xs muted' }, LV.label(d)), el('div', { class: 'b' }, n + ' / ' + inv), g ? el('div', { class: 'xs muted' }, '+' + g + ' tamu') : null);
    })), el('p', { class: 'xs muted', style: 'margin:8px 0' }, inv + ' diundang' + (guests ? ' · ' + guests + ' tamu (tidak diundang)' : '') + ' · kosong = belum scan'));
    var tb = el('table', { class: 'ev-tbl' });
    tb.append(el('tr', null, el('th', null, 'Nama'), r.days.map(function (d) { return el('th', null, String(d % 100) + ' ' + LV_BULAN[Math.floor(d / 100) % 100 - 1].slice(0, 3)); })));
    r.people.forEach(function (p) {
      tb.append(el('tr', null, el('td', null, el('div', null, p.name, p.guest ? el('span', { class: 'ev-guest' }, 'tamu') : null), el('div', { class: 'xs muted' }, p.unit)),
        r.days.map(function (d) { return el('td', { class: p.days[d] ? 'ok' : '' }, p.days[d] ? EV.clock(p.days[d]) : ''); })));
    });
    if (!r.people.length) area.append(el('p', { class: 'muted' }, 'Belum ada undangan atau kehadiran.'));
    else area.append(el('div', { class: 'ev-tbl-wrap' }, tb));
  }).catch(function (er) { area.innerHTML = ''; area.append(el('p', { class: 'muted' }, er.network ? 'Butuh sinyal untuk memuat rekap.' : er.message)); });
  return box;
}

/* ================= Hasil scan kehadiran ================= */
var PageHadir = {
  render: function (v, params) {
    var code = EV.fromScan(params[0]);
    v.innerHTML = '';
    v.append(el('div', { class: 'head' }, el('a', { class: 'iconbtn', href: '#/scan', html: ic('left', 'sm') }), el('h2', null, 'Kehadiran')));
    var box = el('div', { class: 'card ev-hadir' }, el('div', { class: 'inv-scan-ic', html: ic('clock') }), el('h3', null, 'Mencatat kehadiran…'));
    v.append(box);
    if (!code) { box.innerHTML = ''; box.append(el('div', { class: 'inv-scan-ic err', html: ic('alert') }), el('h3', null, 'Kode kegiatan tidak dikenal')); return; }
    var done = false;
    var wait = setTimeout(function () {
      if (done || !v.isConnected) return;
      box.innerHTML = '';
      box.append(el('div', { class: 'inv-scan-ic', html: ic('clock') }), el('h3', null, 'Tersimpan di perangkat'),
        el('p', { class: 'muted' }, 'Belum ada sinyal. Kehadiran dikirim otomatis (dengan jam scan sekarang) begitu ada sinyal.'));
    }, 3000);
    // halaman bisa dirender ulang (mis. navigasi) → pakai hasil scan yang sama selama 2 menit
    var prev = EV.scans[code];
    if (!prev || Date.now() - prev.t > 120000) prev = EV.scans[code] = { t: Date.now(), p: Outbox.push('event.scan', { code: code, at: Date.now() }, 'Kehadiran kegiatan') };
    prev.p.then(function (r) {
      done = true; clearTimeout(wait);
      LS.del('events_' + Math.floor(r.day / 10000));
      if (!v.isConnected) return toast(r.already ? 'Kehadiran sudah tercatat' : 'Kehadiran tercatat: ' + r.title, 'ok');
      box.innerHTML = '';
      box.append(el('div', { class: 'inv-scan-ic ok', html: ic('check') }),
        el('h3', null, r.already ? 'Kehadiran sudah tercatat' : 'Kehadiran tercatat'),
        el('div', { class: 'b', style: 'font-size:calc(17px*var(--fs))' }, r.title),
        el('p', { class: 'muted', style: 'margin:4px 0 0' }, LV.label(r.day) + ' · ' + EV.clock(r.at) + ' · ' + r.location),
        !r.invited ? el('div', { class: 'note mt' }, 'Anda tidak ada di daftar undangan; nama Anda ditambahkan ke rekap.') : '');
    }).catch(function (er) {
      done = true; clearTimeout(wait);
      if (!v.isConnected) return toast(er.message, 'err');
      box.innerHTML = '';
      box.append(el('div', { class: 'inv-scan-ic err', html: ic('alert') }), el('h3', null, 'Kehadiran tidak tercatat'), el('p', { class: 'muted' }, er.message));
    });
  }
};
