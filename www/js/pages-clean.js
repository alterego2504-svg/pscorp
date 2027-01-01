/* PSCorp — GA / Kebersihan (update-84): tugas harian + form checklist + foto kamera, laporan kerusakan, pantauan & rekap Admin unit. */
'use strict';
function isGA() { return /^ga_/.test(role() || ''); }

/** Foto hanya dari kamera (tidak dari galeri). Hasil: { d: jpeg base64, t: gambar kecil, at }. */
var Cam = {
  why: function () {
    if (Native.kind === 'android') return (LS.get('nativeCaps', []) || []).indexOf('camera') >= 0 ? '' : 'Perbarui aplikasi PSCorp dulu untuk memakai kamera (Akun › Periksa pembaruan)';
    if (!Native.available && navigator.maxTouchPoints > 0 && /Android|iPhone|iPad|iPod|Macintosh/i.test(navigator.userAgent)) return '';
    return 'Foto diambil langsung dengan kamera HP. Buka PSCorp di HP Anda.';
  },
  stamp: function (ms) { var d = new Date(ms), p = function (n) { return String(n).padStart(2, '0'); }; return d.getDate() + ' ' + BULAN_L[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear() + ' ' + p(d.getHours()) + '.' + p(d.getMinutes()); },
  read: function (file, label) {
    if (Native.kind !== 'android' && file.lastModified && Date.now() - file.lastModified > 10 * 60000) return Promise.reject(new Error('Ambil foto baru dengan kamera, bukan dari galeri'));
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file), at = Date.now();
      img.onload = function () {
        var draw = function (max) { var s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c; };
        var c = draw(1280), g = c.getContext('2d'), fs = Math.max(16, Math.round(c.width / 32)), h = Math.round(fs * 1.9);
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, c.height - h, c.width, h);
        g.fillStyle = '#fff'; g.font = '600 ' + fs + 'px "Plus Jakarta Sans",sans-serif'; g.textBaseline = 'middle';
        g.fillText(Cam.stamp(at) + (label ? ' · ' + label : ''), Math.round(fs * .7), c.height - h / 2, c.width - fs * 1.4);
        var t = draw(150).toDataURL('image/jpeg', .5);
        URL.revokeObjectURL(url);
        res({ d: c.toDataURL('image/jpeg', .7).split(',')[1], t: t.length < 7000 ? t : draw(100).toDataURL('image/jpeg', .4), at: at });
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('Foto tidak terbaca, ambil ulang')); };
      img.src = url;
    });
  },
  /** Kotak foto: daftar foto + tombol Ambil foto. list diubah langsung; on() dipanggil tiap berubah. */
  box: function (list, max, label, on) {
    var g = el('div', { class: 'cl-ph' });
    var draw = function () {
      g.innerHTML = '';
      list.forEach(function (x, i) {
        g.append(el('div', { class: 'cl-p', html: '<img src="' + esc(x.t) + '" alt="Foto ' + (i + 1) + '"><span>' + esc(Cam.stamp(x.at)) + '</span>' },
          el('button', { class: 'iconbtn cl-x', type: 'button', 'aria-label': 'Hapus foto ' + (i + 1), html: ic('x', 'sm'), onclick: function () { list.splice(i, 1); draw(); on(); } })));
      });
      if (list.length >= max) return;
      var inp = el('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: function (e) {
        var f = e.target.files[0]; if (!f) return; busy(b, true);
        Cam.read(f, label()).then(function (p) { list.push(p); draw(); on(); }).catch(function (er) { busy(b, false); inp.value = ''; toast(er.message, 'err'); });
      } });
      var b = el('button', { class: 'btn cl-add', type: 'button', onclick: function () { var w = Cam.why(); if (w) return toast(w, 'err'); inp.click(); } }, icEl('camera'), el('span', null, 'Ambil foto'));
      g.append(inp, b);
    };
    draw();
    return g;
  }
};

var Clean = (function () {
  var ST = { belum: ['Menunggu', 'Belum'], selesai: ['Selesai', 'Selesai'], ulang: ['Proses', 'Diulang'], terlewat: ['Dibatalkan', 'Terlewat'], kosong: ['Hold', 'Tanpa petugas'], baru: ['Menunggu', 'Baru'], proses: ['Proses', 'Ditangani'], ditolak: ['Dibatalkan', 'Ditolak'] };
  var DAY = ['', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum'], DAYL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  var full = {};   // foto besar yang sudah dibuka
  var chip = function (s) { return stChip(ST[s][0], ST[s][1]); };
  var dot = function (t) { return String(t || '').replace(':', '.'); };
  var hm = function (ms) { var d = new Date(ms); return String(d.getHours()).padStart(2, '0') + '.' + String(d.getMinutes()).padStart(2, '0'); };
  var dayName = function (n) { var d = LV.d(n); return DAYL[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' + BULAN_L[d.getUTCMonth()]; };
  var sec = function (t, r) { return '<div class="tk-sec"><h2>' + esc(t) + '</h2><span>' + esc(r == null ? '' : r) + '</span></div>'; };
  var tiles = function (list, cur) {
    return '<div class="tk-tiles" style="grid-template-columns:repeat(' + list.length + ',minmax(0,1fr))">' + list.map(function (t) {
      return '<button type="button" class="tk-tile ' + t[2] + (cur === t[3] ? ' on' : '') + '" data-tile="' + t[3] + '" aria-pressed="' + (cur === t[3]) + '"><b>' + t[0] + '</b><span>' + t[1] + '</span></button>';
    }).join('') + '</div>';
  };
  var card = function (o) {
    return '<div class="tk-card mt-card"' + (o.go ? ' data-go="' + esc(o.go) + '"' : '') + '><div class="tk-row" style="align-items:flex-start"><span class="mt-ic ' + o.tone + '">' + ic(o.icon, 'sm') + '</span><div class="grow" style="min-width:0"><div class="tk-t">' + esc(o.t) + '</div><div class="tk-s">' + esc(o.s) + '</div>' +
      (o.m ? '<div class="tk-meta">' + esc(o.m) + '</div>' : '') + '</div>' + (o.r || '') + '</div>' + (o.ph && o.ph.length ? '<div class="cl-mini">' + o.ph.map(function (p) { return p.t ? '<img src="' + esc(p.t) + '" alt="" loading="lazy">' : ''; }).join('') + '</div>' : '') + '</div>';
  };
  var KEY = function () { return 'clean_' + (DB.me || {}).id; };
  var data = function () { return LS.get(KEY(), null); };
  var fail = function (v, had, e) { if (!had) v.innerHTML = emptyHtml('broom', e.network ? 'Butuh sinyal untuk memuat pertama kali' : e.message); };
  /** Muat data lalu gambar; data tersimpan tampil lebih dulu. */
  function load(v, paint) {
    var d = data(), st = v._st;
    if (d && d.today === LV.todayLocal()) paint(v, d); else { d = null; if (!v.firstElementChild) v.innerHTML = loadingHtml(); }
    if (st.busy) return; st.busy = true;
    return API.call('clean.list').then(function (x) { st.busy = false; LS.set(KEY(), x); if (v.isConnected && !(d && JSON.stringify(d) === JSON.stringify(x))) paint(v, x); }).catch(function (e) { st.busy = false; fail(v, d, e); });
  }
  var reload = function () { return API.call('clean.list', {}, 60000).then(function (x) { LS.set(KEY(), x); }).catch(function () {}); };
  var refresh = function () { return Promise.all([reload(), Sync.run()]).catch(function () {}); };
  /** Penyegaran sesudah aksi: ditunggu sebentar saja, sisanya berjalan di belakang layar. */
  var settle = function () { return Promise.race([refresh(), new Promise(function (ok) { setTimeout(ok, 6000); })]); };
  /** Pasang jawaban server ke data tersimpan, supaya layar langsung benar tanpa menunggu muat ulang. */
  var patch = function (k, r) { var d = data(); if (!d || !d[k] || !r || !r.id) return; d[k] = d[k].map(function (x) { return x.id === r.id ? Object.assign({}, x, r) : x; }); LS.set(KEY(), d); };
  var PATCH = { 'damage.act': 'damages', 'clean.redo': 'logs' };
  var act = function (b, action, p, msg) {
    if (b) busy(b, true);
    return API.call(action, Object.assign({ opId: 'cl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }, p), 60000).then(function (r) { toast(msg, 'ok'); if (PATCH[action]) { patch(PATCH[action], r); refresh(); return r; } return settle().then(function () { return r; }); })
      .catch(function (e) { if (b) busy(b, false); toast(e.network ? 'Butuh sinyal untuk mengirim' : e.message, 'err'); throw e; });
  };
  var quiet = function () {};
  /** Halaman bertab yang bisa digeser. T: [[kunci, label, html(d), jumlah]] */
  function paged(v, st, T, head) {
    var y = window.scrollY, keys = T.map(function (t) { return t[0]; }); if (keys.indexOf(st.tab) < 0) st.tab = keys[0];
    v.innerHTML = '<div class="tk-head has-tabs td-head"><div class="tk-tabs" role="tablist">' + T.map(function (t) { return '<button type="button" role="tab" data-t="' + t[0] + '" aria-selected="' + (st.tab === t[0]) + '">' + t[1] + (t[3] ? ' <span class="dt-n">' + t[3] + '</span>' : '') + '</button>'; }).join('') + '</div><div class="cl-top"></div></div>';
    var pager = el('div', { class: 'hp tk-pager' }), top = $('.cl-top', v), panes = {};
    T.forEach(function (t) { var p = el('div', { class: 'hp-pane', role: 'tabpanel' }); panes[t[0]] = p; t[2](p); pager.append(p); });
    v.append(pager);
    var mark = function () { $$('.tk-tabs [data-t]', v).forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.t === st.tab)); }); var h = head(st.tab); top.innerHTML = h || ''; top.hidden = !h; if (panes[st.tab]._show) panes[st.tab]._show(); };
    var pg = HPager(pager, function (i) { st.tab = keys[i]; mark(); });
    mark(); pg.go(keys.indexOf(st.tab), false); window.scrollTo(0, y);
    $$('.tk-tabs [data-t]', v).forEach(function (b) { b.onclick = function () { st.tab = b.dataset.t; mark(); pg.go(keys.indexOf(st.tab), true); }; });
    return { panes: panes, fit: pg.fit, mark: mark };
  }
  var pick = function (s) { return function (x) { return !s || x.status === s; }; };
  var count = function (l, s) { return l.filter(function (x) { return x.status === s; }).length; };

  /* ---------- daftar kerusakan (GA & Admin) ---------- */
  function dmgHtml(d, st, ga) {
    var l = d.damages.filter(pick(st.dt));
    var h = l.length ? '<div class="tk-list">' + l.map(function (x) {
      return card({ go: 'damage/' + x.id, icon: x.status === 'selesai' ? 'check' : x.status === 'ditolak' ? 'x' : 'wrench', tone: x.status === 'baru' ? 'warn' : x.status === 'proses' ? 'info' : x.status === 'ditolak' ? 'gray' : 'ok', t: x.title, s: x.place + (ga ? '' : ' · ' + x.by), m: x.status === 'ditolak' ? 'Ditolak ' + agoText(x.doneAt) + ' · ' + x.doneNote : x.status === 'selesai' ? 'Selesai ' + agoText(x.doneAt) + ' · ' + x.doneNote : x.status === 'proses' ? (ga ? 'Perlu ditangani · ' : 'Ditugaskan ke GA ') + agoText(x.takenAt) : agoText(x.createdAt), r: chip(x.status), ph: x.photos });
    }).join('') + '</div>' : emptyHtml('wrench', d.damages.length ? 'Tidak ada laporan dengan status ini' : 'Belum ada laporan kerusakan');
    return h;
  }
  var dmgTiles = function (d, st) { return d.damages.length ? tiles([[count(d.damages, 'baru'), 'Baru', 'warn', 'baru'], [count(d.damages, 'proses'), 'Ditangani', 'info', 'proses'], [count(d.damages, 'selesai'), 'Selesai', 'ok', 'selesai']].concat(count(d.damages, 'ditolak') ? [[count(d.damages, 'ditolak'), 'Ditolak', 'gray', 'ditolak']] : []), st.dt) : ''; };

  /* ---------- MyTask untuk GA ---------- */
  var PageGA = {
    render: function (v) { v._st = v._st || { tab: 'day', tl: '', dt: '' }; return load(v, PageGA.paint); },
    paint: function (v, d) {
      var st = v._st, L = d.logs, off = d.away || '', open = off ? 0 : L.filter(function (x) { return x.status !== 'selesai'; }).length, dOpen = d.damages.filter(function (x) { return x.status !== 'selesai' && x.status !== 'ditolak'; }).length;
      var row = function (x) {
        var re = x.status === 'ulang', ok = x.status === 'selesai';
        return card({ go: 'clean/' + x.id, icon: ok ? 'check' : re ? 'refresh' : 'clipboard', tone: ok ? 'ok' : re ? 'info' : 'warn', t: x.area, s: re ? x.note : x.items.length + ' pekerjaan' + (ok ? ' · ' + x.photoN + ' foto' : ' · foto wajib'),
          m: ok ? 'Dikirim ' + hm(x.sentAt) : re ? 'Diminta ulang ' + hm(x.redoAt) : x.due ? 'Sebelum ' + dot(x.due) : '', r: ok ? chip('selesai') : '<button class="btn sm primary" type="button">' + (re ? 'Ulangi' : 'Kerjakan') + '</button>' });
      };
      paged(v, st, [
        ['day', 'Tugas harian', function (p) {
          var l = L.filter(pick(st.tl)), todo = l.filter(function (x) { return x.status !== 'selesai'; }).sort(function (a, b) { return (a.status === 'ulang' ? 0 : 1) - (b.status === 'ulang' ? 0 : 1); }), ok = l.filter(function (x) { return x.status === 'selesai'; });
          if (off) {   // update-92: petugas yang tidak masuk tidak ditagih tugas
            p.innerHTML = '<div class="tk-body">' + emptyHtml('calendar', off === 'Cuti' ? 'Anda sedang cuti hari ini' : off === 'Sakit' ? 'Anda sedang izin sakit hari ini' : 'Anda sedang izin khusus hari ini', { sub: 'Tugas muncul lagi saat Anda masuk kerja' }) + '</div>'; return;
          }
          p.innerHTML = '<div class="tk-body">' + (L.length ? sec(dayName(d.today), L.length + ' area') + (todo.length ? '<div class="tk-list">' + todo.map(row).join('') + '</div>' : ok.length ? '' : emptyHtml('broom', 'Tidak ada tugas dengan status ini')) + (ok.length ? sec('Selesai', ok.length) + '<div class="tk-list">' + ok.map(row).join('') + '</div>' : '')
            : emptyHtml('broom', d.workday ? 'Belum ada tugas hari ini' : 'Hari ini libur', { sub: d.workday ? 'Tugas muncul setelah Admin unit membuat form' : 'Tugas muncul lagi di hari kerja berikutnya' })) + '</div>';
        }, open],
        ['dmg', 'Kerusakan', function (p) { p.innerHTML = '<div class="tk-body"><button class="btn primary block" type="button" data-go="damage/new">' + ic('camera', 'sm') + ' Lapor kerusakan</button>' + dmgHtml(d, st, true) + '</div>'; }, dOpen]
      ], function (t) { return t === 'dmg' ? dmgTiles(d, st) : L.length && !off ? tiles([[count(L, 'belum'), 'Belum', 'warn', 'belum'], [count(L, 'ulang'), 'Diulang', 'info', 'ulang'], [count(L, 'selesai'), 'Selesai', 'ok', 'selesai']], st.tl) : ''; });
      clicks(v, d, PageGA);
    }
  };
  function clicks(v, d, page) {
    var st = v._st;
    v.onclick = function (e) {
      var t = e.target.closest('[data-tile]');
      if (t) { var k = st.tab === 'dmg' ? 'dt' : 'tl'; st[k] = st[k] === t.dataset.tile ? '' : t.dataset.tile; return page.paint(v, d); }
      var s = e.target.closest('[data-as]'); if (s) { e.stopPropagation(); return assign(d, s.dataset.as.split(','), s.dataset.c, s.dataset.s, function () { page.render(v); }); }
      var g = e.target.closest('[data-go]'); if (g) Router.go(g.dataset.go);
    };
  }
  /** Alihkan area ke GA lain untuk hari ini. */
  function assign(d, ids, companyId, staffId, done) {
    var u = (d.units || []).find(function (x) { return x.id === companyId; }) || { staff: [] }, l = u.staff.filter(function (s) { return s.id !== staffId && !s.away; });
    if (!l.length) return toast('Tidak ada petugas GA lain yang masuk hari ini', 'err');
    formDlg('Alihkan ' + (ids.length > 1 ? ids.length + ' area' : 'area') + ' hari ini', [{ key: 'to', label: 'Petugas', type: 'select', options: l.map(function (s) { return [s.id, s.name]; }) }], 'Alihkan').then(function (r) {
      if (r) act(null, 'clean.assign', { ids: ids, staffId: r.to }, 'Area dialihkan').then(done).catch(quiet);
    });
  }

  /* ---------- menu Kebersihan (Admin & Direktur) ---------- */
  var PageClean = {
    render: function (v) {
      var n = new Date();
      v._st = v._st || { tab: 'day', tl: '', dt: '', per: { preset: 'month', from: isoDate(new Date(n.getFullYear(), n.getMonth(), 1)), to: isoDate(new Date(n.getFullYear(), n.getMonth() + 1, 0)) }, unit: '' };
      return load(v, PageClean.paint);
    },
    paint: function (v, d) {
      var st = v._st, L = d.logs, multi = d.units.length > 1, un = function (id) { return multi ? ((d.units.find(function (x) { return x.id === id; }) || {}).name || '') : ''; };
      var T = [
        ['day', 'Hari ini', function (p) {
          var by = {}, order = [];
          L.filter(pick(st.tl)).forEach(function (x) { var k = x.staffId + '|' + x.companyId; if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x); });
          var h = order.map(function (k) {
            var l = by[k], f = l[0], all = L.filter(function (x) { return x.staffId === f.staffId && x.companyId === f.companyId; }), away = all.filter(function (x) { return x.away; });
            return sec(f.staff || 'Tanpa petugas', away.length ? away[0].away : count(all, 'selesai') + ' dari ' + all.length + ' area') + '<div class="tk-list">' +
              (away.length && !st.tl ? card({ icon: 'users', tone: 'gray', t: away.length + ' area belum ada petugas', s: un(f.companyId) || 'Alihkan ke petugas lain', m: 'Hanya hari ini', r: d.edit ? '<button class="btn sm primary" type="button" data-as="' + away.map(function (x) { return x.id; }).join(',') + '" data-c="' + esc(f.companyId) + '" data-s="' + esc(f.staffId) + '">Alihkan</button>' : '' }) : '') +
              l.map(function (x) {
                var ok = x.status === 'selesai', re = x.status === 'ulang';
                return card({ go: 'clean/' + x.id, icon: ok ? 'check' : re ? 'refresh' : 'clipboard', tone: ok ? 'ok' : re ? 'info' : 'warn', t: x.area, s: x.items.length + ' pekerjaan' + (un(x.companyId) ? ' · ' + un(x.companyId) : ''), m: ok ? 'Dikirim ' + hm(x.sentAt) + (x.late ? ' · terlambat' : '') : re ? 'Diminta ulang ' + hm(x.redoAt) : x.due ? 'Sebelum ' + dot(x.due) : '', r: chip(x.status), ph: ok ? x.photos : [] });
              }).join('') + '</div>';
          }).join('');
          p.innerHTML = '<div class="tk-body">' + (h || emptyHtml('broom', L.length ? 'Tidak ada tugas dengan status ini' : !d.areas.length ? 'Belum ada form checklist' : d.workday ? 'Tidak ada tugas hari ini' : 'Hari ini libur', !L.length && !d.areas.length && d.edit ? { sub: 'Buat form untuk tiap area di tab Form' } : null)) + '</div>';
        }, 0],
        ['dmg', 'Kerusakan', function (p) { p.innerHTML = '<div class="tk-body">' + dmgHtml(d, st, false) + '</div>'; }, count(d.damages, 'baru')],
        ['rec', 'Rekap', function (p) { recap(p, st, d); }, 0]];
      if (d.edit) T.push(['form', 'Form', function (p) {
        p.innerHTML = '<div class="tk-body"><button class="btn primary block" type="button" data-go="cleanarea/new">' + ic('plus', 'sm') + ' Form checklist</button>' + (d.areas.length ? d.units.map(function (u) {
          var l = d.areas.filter(function (a) { return a.companyId === u.id; }); if (!l.length) return '';
          return sec(multi ? u.name : 'Area', l.length) + '<div class="tk-list">' + l.map(function (a) {
            return card({ go: 'cleanarea/' + a.id, icon: 'broom', tone: a.staff ? 'info' : 'err', t: a.name, s: (a.staff || 'Petugas tidak aktif') + ' · ' + a.items.length + ' pekerjaan', m: (a.days.length === 5 ? 'Senin–Jumat' : a.days.map(function (x) { return DAY[x]; }).join(', ')) + (a.due ? ' · sebelum ' + dot(a.due) : ''), r: '<span class="iconbtn">' + ic('edit', 'sm') + '</span>' });
          }).join('') + '</div>';
        }).join('') : emptyHtml('clipboard', 'Belum ada form checklist')) + '</div>';
      }, 0]);
      var P = paged(v, st, T, function (t) {
        return t === 'dmg' ? dmgTiles(d, st) : t === 'day' && L.length ? tiles([[count(L, 'selesai'), 'Selesai', 'ok', 'selesai'], [count(L, 'belum'), 'Belum', 'warn', 'belum'], [count(L, 'ulang'), 'Diulang', 'info', 'ulang']], st.tl) : '';
      });
      v._fit = P.fit;
      clicks(v, d, PageClean);
    }
  };

  /* ---------- rekap ---------- */
  function recap(p, st, d) {
    var num = function (s) { return Number(String(s).replace(/-/g, '')); };
    var arg = function () { var o = st.per.preset === 'all' ? {} : { from: num(st.per.from), to: num(st.per.to) }; if (st.unit) o.companyId = st.unit; return o; };
    var key = function () { return 'clean_rec_' + DB.me.id + JSON.stringify(arg()); };
    var pct = function (x) { return x.total ? Math.round(x.done * 100 / x.total) : null; };
    var paint = function (r) {
      var s = r.sum, q = pct(s), row = function (x) {
        var n = pct(x), tone = n === null ? 'gray' : n >= 95 ? 'ok' : n >= 80 ? 'warn' : 'err';
        var ex = [x.redo ? x.redo + ' diulang' : '', x.late ? x.late + ' terlambat' : '', x.miss ? x.miss + ' terlewat' : '', x.empty ? x.empty + ' tanpa petugas' : ''].filter(String).join(' · ');
        return '<div class="tk-card cl-still"><div class="tk-row"><div class="grow" style="min-width:0"><div class="tk-t">' + esc(x.name) + '</div><div class="tk-s">' + (x.total ? x.done + ' dari ' + x.total + ' tugas' : 'Belum ada tugas') + (r.multi && x.sub ? ' · ' + esc(x.sub) : '') + '</div></div><b class="cl-pc ' + tone + '">' + (n === null ? '-' : n + '%') + '</b></div><div class="cl-bar"><i class="' + tone + '" style="width:' + (n || 0) + '%"></i></div>' + (ex ? '<div class="tk-meta">' + ex + '</div>' : '') + '</div>';
      };
      var g = r.damage, any = s.total + s.empty + s.open;
      p.innerHTML = '<div class="tk-body"><div class="kf-tools"><button class="btn db-per" type="button" data-per>' + ic('calendar', 'sm') + '<span>' + esc(dashPeriodLabel(st.per)) + '</span>' + ic('down', 'sm') + '</button><button class="btn kf-xls" type="button" data-xls aria-label="Ekspor Excel" title="Ekspor Excel">' + ic('download', 'sm') + '</button></div>' +
        (d.units.length > 1 ? '<select data-unit aria-label="Unit"><option value="">Semua unit</option>' + d.units.map(function (u) { return '<option value="' + esc(u.id) + '"' + (u.id === st.unit ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select>' : '') +
        (any ? '<div class="kf-tiles cl-4">' + [[q === null ? '-' : q + '%', 'Selesai', 'ok'], [s.redo, 'Diulang', 'info'], [s.late, 'Terlambat', 'warn'], [s.miss, 'Terlewat', 'err']].map(function (t) { return '<div class="kf-tile ' + t[2] + '"><b>' + t[0] + '</b><span>' + t[1] + '</span></div>'; }).join('') + '</div>' +
          sec('Per petugas', r.staff.length) + '<div class="tk-list">' + r.staff.map(row).join('') + '</div>' + sec('Per area', r.areas.length) + '<div class="tk-list">' + r.areas.map(row).join('') + '</div>' +
          sec('Per hari', r.days.length + ' hari kerja') + '<div class="tk-list">' + r.days.map(function (x) {
            return '<div class="tk-card" data-day="' + x.id + '"><div class="tk-row"><div class="grow"><div class="tk-t">' + esc(dayName(x.id)) + '</div><div class="tk-s">' + (x.total ? x.done + ' dari ' + x.total + ' tugas selesai' : '') + (x.open ? (x.total ? ' · ' : '') + x.open + ' belum' : '') + (x.miss ? ' · ' + x.miss + ' terlewat' : '') + (x.empty ? ' · ' + x.empty + ' tanpa petugas' : '') + '</div></div>' + ic('right', 'sm') + '</div></div>';
          }).join('') + '</div>' : emptyHtml('broom', 'Belum ada tugas di periode ini')) +
        (g.total ? sec('Kerusakan', g.total + ' laporan') + '<div class="kf-tiles">' + [[g.open, 'Belum selesai', 'warn'], [g.done, 'Selesai', 'ok'], [g.done ? (g.avg < 1 ? '< 1' : g.avg.toFixed(1).replace('.', ',')) + ' hari' : '-', 'Rata-rata', 'info']].map(function (t) { return '<div class="kf-tile ' + t[2] + '"><b>' + t[0] + '</b><span>' + t[1] + '</span></div>'; }).join('') + '</div>' : '') + '</div>';
      $('[data-per]', p).onclick = function (e) { e.stopPropagation(); dashPeriodSheet(st.per, function () { go(); }); };
      $('[data-xls]', p).onclick = function (e) { e.stopPropagation(); var b = e.currentTarget; busy(b, true); API.call('clean.export', arg()).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); }).catch(function (er) { toast(er.network ? 'Butuh sinyal untuk ekspor' : er.message, 'err'); }).finally(function () { busy(b, false); }); };
      var un = $('[data-unit]', p); if (un) un.onchange = function () { st.unit = un.value; go(); };
      $$('[data-day]', p).forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); dayDlg(Number(b.dataset.day), arg()); }; });
    };
    var go = function () {
      var k = key(), c = LS.get(k, null);
      if (c) paint(c); else if (!p.firstElementChild) p.innerHTML = '<div class="tk-body">' + loadingHtml() + '</div>';
      API.call('clean.recap', arg()).then(function (r) { LS.set(k, r); if (p.isConnected && k === key()) paint(r); }).catch(function (e) { if (!c) p.innerHTML = emptyHtml('broom', e.network ? 'Butuh sinyal untuk memuat rekap' : e.message); });
    };
    p._show = function () { if (!p._on) { p._on = true; go(); } };
  }
  function dayDlg(day, arg) {
    var body = el('div', { html: loadingHtml() }), close = modal({ title: dayName(day), body: body, actions: [{ label: 'Tutup' }] });
    API.call('clean.recap', Object.assign({}, arg, { day: day, from: day, to: day })).then(function (r) {
      body.innerHTML = '<div class="tk-list cl-in">' + r.logs.map(function (x) { return card({ go: 'clean/' + x.id, icon: x.status === 'selesai' ? 'check' : 'clipboard', tone: x.status === 'selesai' ? 'ok' : x.status === 'terlewat' ? 'err' : 'gray', t: x.area, s: x.staff || '-', m: x.sentAt ? 'Dikirim ' + hm(x.sentAt) + (x.late ? ' · terlambat' : '') : '', r: chip(x.status) }); }).join('') + '</div>';
      body.onclick = function (e) { var g = e.target.closest('[data-go]'); if (g) { close(); Router.go(g.dataset.go); } };
    }).catch(function (e) { body.innerHTML = emptyHtml('alert', e.network ? 'Butuh sinyal untuk memuat' : e.message); });
  }

  /* ---------- foto laporan ---------- */
  function photoGrid(kind, r) {
    if (!r.photos.length) return el('p', { class: 'sm muted', style: 'margin:0' }, r.photoN || kind === 'dmg' ? 'Foto dihapus otomatis setelah 7 hari' : 'Belum ada foto');
    return el('div', { class: 'cl-ph' }, r.photos.map(function (x, i) {
      return el('button', { class: 'cl-p', type: 'button', 'aria-label': 'Buka foto ' + (i + 1), html: '<img src="' + esc(x.t) + '" alt=""><span>' + esc(Cam.stamp(x.at)) + '</span>', onclick: function () { showPhoto(kind, r, i); } });
    }));
  }
  function showPhoto(kind, r, i) {
    var k = kind + r.id + i + (r.photos[i] || {}).at, body = el('div', { html: loadingHtml() }), put = function (d) { body.innerHTML = '<img src="data:image/jpeg;base64,' + d + '" alt="Foto laporan" style="width:100%;border-radius:12px;display:block">'; };
    modal({ title: r.area || r.title, body: body, actions: [{ label: 'Tutup' }] });
    if (full[k]) return put(full[k]);
    API.call('clean.photo', { kind: kind, id: r.id, i: i }).then(function (x) { full[k] = x.data; put(x.data); }).catch(function (e) { body.innerHTML = emptyHtml('image', e.network ? 'Butuh sinyal untuk membuka foto' : e.message); });
  }
  var back = function (to) { return function () { if (history.length > 1) history.back(); else Router.go(to); }; };
  function hero(o) {
    return el('div', { class: 'dt-hero' }, el('div', { class: 'dt-nav' }, el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Kembali', html: ic('left'), onclick: back(isGA() ? 'tasks' : 'clean') }), el('span', { class: 'dt-code' }, o.code), o.right || el('span', { style: 'width:40px' })),
      el('div', { class: 'dt-main' }, el('div', { class: 'dt-id' }, o.badge ? el('div', { class: 'dt-badges', html: o.badge }) : null, el('h1', null, o.title), o.sub ? el('div', { class: 'dt-sub' }, o.sub) : null)));
  }
  var pad = function (c, x) { c.append(el('div', { class: 'cl-pad' }, x)); return c; };

  /* ---------- satu tugas: GA mengisi, Admin melihat ---------- */
  var PageOne = {
    live: false,
    render: function (v, params) {
      var id = params[0], d = data(), x = d && d.today === LV.todayLocal() ? d.logs.find(function (l) { return l.id === id; }) : null;
      var show = function (r) { if (isGA() && (r.status === 'belum' || r.status === 'ulang') && r.day === LV.todayLocal()) form(v, r); else view(v, r, d); };
      if (x) return show(Object.assign({ today: d.today, edit: d.edit }, x));
      v.innerHTML = loadingHtml();
      return API.call('clean.get', { id: id }).then(show).catch(function (e) { v.innerHTML = emptyHtml('broom', e.network ? 'Butuh sinyal untuk membuka laporan' : e.message); });
    }
  };
  function view(v, r, d) {
    v.innerHTML = '';
    var re = function () { PageOne.render(v, [r.id]); }, today = r.day === LV.todayLocal(), B = [];
    if (r.edit && today && r.status === 'selesai') B.push(el('button', { class: 'btn block', type: 'button', onclick: function (e) {
      var b = e.currentTarget;
      formDlg('Minta ulang ' + r.area, [{ key: 'note', label: 'Yang perlu diperbaiki', type: 'textarea', required: true }], 'Minta ulang').then(function (o) { if (o) act(b, 'clean.redo', { id: r.id, note: o.note }, 'Petugas diberi tahu').then(re).catch(quiet); });
    } }, icEl('refresh', 'sm'), ' Minta ulang'));
    if (r.edit && today && (r.status === 'belum' || r.status === 'ulang') && d && d.units) B.push(el('button', { class: 'btn block', type: 'button', onclick: function () { assign(d, [r.id], r.companyId, r.staffId, re); } }, icEl('swap', 'sm'), ' Alihkan petugas'));
    var sent = r.status === 'selesai' || r.status === 'ulang', okN = r.items.filter(function (i) { return i.ok; }).length, jobs = dtCard('Pekerjaan', sent ? okN + '/' + r.items.length : r.items.length);
    pad(jobs, el('div', { class: 'cl-jobs' }, r.items.map(function (i) { return el('div', { class: 'cl-job' + (sent ? i.ok ? ' ok' : ' no' : '') }, icEl(sent ? i.ok ? 'check' : 'x' : 'minus', 'sm'), el('div', null, el('b', null, i.t), i.note ? el('small', null, i.note) : null)); })));
    v.append(hero({ code: dayName(r.day), badge: chip(r.status) + (r.late ? stChip('Hold', 'Terlambat') : ''), title: r.area, sub: (r.staff || '-') + (r.sentAt ? ' · dikirim ' + hm(r.sentAt) : r.due ? ' · sebelum ' + dot(r.due) : '') }),
      el('div', { class: 'dt-col cl-col' }, r.redoN ? pad(dtCard('Diminta ulang', r.redoN + ' kali'), el('div', null, el('div', { class: 'kf-note' }, r.note), el('div', { class: 'tk-meta', style: 'margin-top:8px' }, r.redoBy + ' · ' + hm(r.redoAt)))) : null, pad(dtCard('Foto', r.photoN || null), photoGrid('log', r)), jobs, B));
  }
  function form(v, r) {
    var key = 'cl_' + r.id, f = { items: r.items.map(function (i) { return { t: i.t, done: false, note: '' }; }), photos: [], op: '' }, sending = false;
    var paint = function () {
      v.innerHTML = '';
      var num = el('span', null, ''), pn = el('span', null, ''), badge = el('div', { class: 'dt-badges' }), send = el('button', { class: 'btn primary block', type: 'button', onclick: go }, 'Kirim laporan');
      var tick = function (save) {
        var n = f.items.filter(function (i) { return i.done; }).length, ready = f.photos.length >= r.min && f.items.every(function (i) { return i.done || i.note.trim(); }) && n + f.items.filter(function (i) { return !i.done && i.note.trim(); }).length > 0;
        num.textContent = n + '/' + f.items.length; pn.textContent = f.photos.length + ' dari min. ' + r.min; send.disabled = !ready;
        badge.innerHTML = stChip(ready ? 'Selesai' : r.status === 'ulang' ? 'Proses' : 'Menunggu', ready ? 'Siap dikirim' : n + ' dari ' + f.items.length);
        if (save) { f.op = ''; IDB.put('files', key, f).catch(quiet); var k = LS.get('cl_draft', {}); k[key] = r.day; LS.set('cl_draft', k); }
      };
      var list = el('div', { class: 'cl-list' }, f.items.map(function (i) {
        var note = el('div', { class: 'ck-body', hidden: i.done }, el('input', { class: 'ck-note', value: i.note, maxlength: 200, placeholder: 'Catatan bila tidak dikerjakan', oninput: function (e) { i.note = e.target.value; tick(true); } }));
        var row = el('div', { class: 'ck-row' + (i.done ? ' on' : '') }, el('label', { class: 'ck-head' }, el('input', { type: 'checkbox', checked: i.done, onchange: function (e) { i.done = e.target.checked; if (i.done) { i.note = ''; $('input', note).value = ''; } note.hidden = i.done; row.classList.toggle('on', i.done); tick(true); } }), el('span', { class: 'b' }, el('b', null, i.t))), note);
        return row;
      }));
      var h = hero({ code: 'Checklist kebersihan', title: r.area, sub: dayName(r.day) + (r.due ? ' · sebelum ' + dot(r.due) : '') });
      $('.dt-id', h).prepend(badge);
      var c1 = el('section', { class: 'dt-card' }, el('div', { class: 'dt-h' }, el('h2', null, 'Pekerjaan'), num)), c2 = el('section', { class: 'dt-card' }, el('div', { class: 'dt-h' }, el('h2', null, 'Foto'), pn));
      pad(c1, list); pad(c2, Cam.box(f.photos, 4, function () { return r.area + ' · ' + DB.me.name; }, function () { tick(true); }));
      v.append(h, el('div', { class: 'dt-col cl-col' }, r.status === 'ulang' ? pad(dtCard('Diminta ulang', r.redoBy), el('div', { class: 'kf-note' }, r.note)) : null, c1, c2, send));
      tick(false);
      function go(e) {
        if (sending) return; sending = true; var b = e.currentTarget; busy(b, true);
        f.op = f.op || 'cs' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        IDB.put('files', key, f).catch(quiet).then(function () { return API.call('clean.send', { opId: f.op, id: r.id, items: f.items, photos: f.photos }); }).then(function () {
          IDB.del('files', key); toast('Laporan terkirim', 'ok'); return settle().then(function () { Router.go('tasks'); });
        }).catch(function (er) { sending = false; busy(b, false); toast(er.network ? 'Belum terkirim. Isian tersimpan di HP, kirim lagi saat ada sinyal.' : er.message, 'err'); if (!er.network && er.code === 'VALIDATION') refresh(); });
      }
    };
    // isian yang belum dikirim tersimpan di HP (kamera kadang menutup aplikasi di HP dengan memori kecil)
    var old = LS.get('cl_draft', {}); Object.keys(old).forEach(function (k) { if (old[k] !== LV.todayLocal()) { IDB.del('files', k); delete old[k]; } }); LS.set('cl_draft', old);
    v.innerHTML = loadingHtml();
    return IDB.get('files', key).catch(function () { return null; }).then(function (s) {
      if (s && s.items && s.items.length === f.items.length && s.items.every(function (x, i) { return x.t === f.items[i].t; }) && (!s.photos.length || s.photos[0].at > r.redoAt)) f = s;
      paint();
    });
  }

  /* ---------- kerusakan ---------- */
  var PageDamage = {
    live: false,
    render: function (v, params) {
      if (params[0] === 'new') return isGA() ? newDamage(v) : Router.go('clean');
      var id = params[0], find = function () { var d = data(); return d && d.damages.find(function (x) { return x.id === id; }); };
      var show = function () { var r = find(); if (r) one(v, r, data().edit); else v.innerHTML = emptyHtml('wrench', 'Laporan tidak ditemukan'); };
      if (find()) return show();
      v.innerHTML = loadingHtml(); return reload().then(show);
    }
  };
  function one(v, r, edit) {
    v.innerHTML = '';
    var re = function () { PageDamage.render(v, [r.id]); }, B = [];
    // gagal atau jawabannya tidak sampai: tampilkan keadaan sebenarnya di server
    var go = function (b, p, msg) { act(b, 'damage.act', Object.assign({ id: r.id }, p), msg).then(re).catch(function () { reload().then(function () { if (v.isConnected) re(); }); }); };
    if (edit && r.status === 'baru') B.push(el('button', { class: 'btn primary block', type: 'button', onclick: function (e) { go(e.currentTarget, { act: 'take' }, 'Tim GA diberi tahu'); } }, icEl('wrench', 'sm'), ' Tangani'));
    if (edit && r.status === 'baru') B.push(el('button', { class: 'btn block', type: 'button', onclick: function (e) {   // update-92
      var b = e.currentTarget; formDlg('Tolak laporan', [{ key: 'note', label: 'Catatan', type: 'textarea', required: true, placeholder: 'mis. Sudah dilaporkan sebelumnya' }], 'Tolak').then(function (o) { if (o) go(b, { act: 'reject', note: o.note }, 'Laporan ditolak'); });
    } }, icEl('x', 'sm'), ' Tolak'));
    if (isGA() && r.status === 'proses') B.push(el('button', { class: 'btn primary block', type: 'button', onclick: function (e) {
      var b = e.currentTarget; formDlg('Selesaikan ' + r.title, [{ key: 'note', label: 'Catatan perbaikan', type: 'textarea', required: true, placeholder: 'mis. Freon diisi teknisi, AC sudah dingin' }], 'Selesaikan').then(function (o) { if (o) go(b, { act: 'done', note: o.note }, 'Kerusakan selesai'); });
    } }, icEl('check', 'sm'), ' Selesaikan'));
    var info = dtCard('Laporan'); info.append(dtKv([['Lokasi', r.place], ['Pelapor', r.by], r.note ? ['Keterangan', r.note, true] : null, r.takenBy ? ['Ditugaskan', r.takenBy + ', ' + fmtDate(r.takenAt, true), true] : null,
      r.doneBy ? [r.status === 'ditolak' ? 'Ditolak' : 'Ditangani', el('span', null, r.doneBy + ', ' + fmtDate(r.doneAt, true), el('span', { class: 'cl-tn' }, r.doneNote)), true] : null]));
    v.append(hero({ code: 'Laporan kerusakan', badge: chip(r.status), title: r.title, sub: fmtDate(r.createdAt, true) }), el('div', { class: 'dt-col cl-col' }, pad(dtCard('Foto', r.photos.length || null), photoGrid('dmg', r)), info, B));
  }
  function newDamage(v) {
    var f = { photos: [], place: '', title: '', note: '' }, op = '';
    v.innerHTML = '';
    var send = el('button', { class: 'btn primary block', type: 'button', disabled: true, onclick: function (e) {
      var b = e.currentTarget; busy(b, true); op = op || 'dm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      API.call('damage.create', Object.assign({ opId: op }, f)).then(function () { toast('Laporan terkirim ke Admin unit', 'ok'); return settle().then(back('tasks')); }).catch(function (er) { busy(b, false); toast(er.network ? 'Butuh sinyal untuk mengirim' : er.message, 'err'); });
    } }, 'Kirim laporan');
    var tick = function () { op = ''; send.disabled = !(f.photos.length && f.place.trim() && f.title.trim()); };
    var fld = function (k, label, ph, area, last) { return el('div', { class: 'fld', style: last ? 'margin:0' : '' }, el('label', { class: 'lbl' }, label, k === 'note' ? null : el('span', { class: 'req' }, ' *')), el(area ? 'textarea' : 'input', { placeholder: ph, maxlength: area ? 500 : 100, rows: area ? 3 : null, oninput: function (e) { f[k] = e.target.value; tick(); } })); };
    var card1 = pad(dtCard('Foto'), Cam.box(f.photos, 4, function () { return DB.me.name; }, tick)), card2 = pad(el('section', { class: 'dt-card' }), el('div', null, fld('place', 'Lokasi', 'mis. Ruang rapat'), fld('title', 'Yang rusak', 'mis. AC bocor'), fld('note', 'Keterangan', '', true, true)));
    v.append(hero({ code: 'Baru', title: 'Lapor kerusakan' }), el('div', { class: 'dt-col cl-col' }, card1, card2, send));
  }

  /* ---------- form checklist per area ---------- */
  var PageArea = {
    live: false,
    render: function (v, params) {
      var d = data(), id = params[0];
      if (!d || !d.units) { v.innerHTML = loadingHtml(); return reload().then(function () { if (data() && data().units) PageArea.render(v, params); else Router.go('clean'); }); }
      var a = id === 'new' ? { id: '', companyId: (d.units.find(function (u) { return u.staff.length; }) || d.units[0]).id, name: '', staffId: '', days: [1, 2, 3, 4, 5], due: '', min: 1, items: [''] } : clone(d.areas.find(function (x) { return x.id === id; }) || {});
      if (!a.days) return Router.go('clean');
      var st = el('select', { onchange: function (e) { a.staffId = e.target.value; } });
      var fill = function () { var l = (d.units.find(function (u) { return u.id === a.companyId; }) || { staff: [] }).staff; st.innerHTML = ''; if (!l.length) st.append(el('option', { value: '' }, 'Belum ada akun GA di unit ini')); l.forEach(function (s) { st.append(el('option', { value: s.id, selected: s.id === a.staffId }, s.name)); }); if (!l.some(function (s) { return s.id === a.staffId; })) a.staffId = l[0] ? l[0].id : ''; st.value = a.staffId; };
      fill();
      var F = function (label, node, last) { return el('div', { class: 'fld', style: last ? 'margin:0' : '' }, el('label', { class: 'lbl' }, label), node); };
      var days = el('div', { class: 'cl-days' }, [1, 2, 3, 4, 5].map(function (n) { return el('button', { class: 'chip sm' + (a.days.indexOf(n) >= 0 ? ' on' : ''), type: 'button', 'aria-pressed': String(a.days.indexOf(n) >= 0), onclick: function (e) { var i = a.days.indexOf(n); if (i >= 0) a.days.splice(i, 1); else a.days.push(n); e.currentTarget.classList.toggle('on', i < 0); e.currentTarget.setAttribute('aria-pressed', String(i < 0)); } }, DAY[n]); }));
      var n = el('span', null, ''), box = el('div'), draw = function (focus) {
        box.innerHTML = ''; n.textContent = String(a.items.length);
        a.items.forEach(function (x, i) { box.append(el('div', { class: 'opt-row' }, el('input', { value: x, maxlength: 120, placeholder: 'Pekerjaan ' + (i + 1), oninput: function (e) { a.items[i] = e.target.value; }, onkeydown: function (e) { if (e.key === 'Enter') { e.preventDefault(); more(); } } }), el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Hapus pekerjaan ' + (i + 1), html: ic('trash', 'sm'), onclick: function () { a.items.splice(i, 1); if (!a.items.length) a.items.push(''); draw(); } }))); });
        if (focus) box.lastElementChild.firstElementChild.focus();
      }, more = function () { if (a.items.length >= 25) return toast('Maksimal 25 pekerjaan', 'err'); a.items.push(''); draw(true); };
      draw();
      var min = el('select', { onchange: function (e) { a.min = Number(e.target.value); } }, [1, 2, 3, 4].map(function (x) { return el('option', { value: x, selected: x === a.min }, x + ' foto'); }));
      var c1 = pad(el('section', { class: 'dt-card' }), el('div', null, d.units.length > 1 ? F('Unit', a.id ? el('input', { value: (d.units.find(function (u) { return u.id === a.companyId; }) || {}).name || '', disabled: true }) : el('select', { onchange: function (e) { a.companyId = e.target.value; fill(); } }, d.units.map(function (u) { return el('option', { value: u.id, selected: u.id === a.companyId }, u.name); }))) : null,
        F('Area', el('input', { value: a.name, maxlength: 80, placeholder: 'mis. Pantry', oninput: function (e) { a.name = e.target.value; } })), F('Petugas', st), F('Hari', days), el('div', { class: 'cl-two' }, F('Selesai sebelum', el('input', { type: 'time', value: a.due, oninput: function (e) { a.due = e.target.value; } }), true), F('Foto minimal', min, true))));
      var c2 = el('section', { class: 'dt-card' }, el('div', { class: 'dt-h' }, el('h2', null, 'Pekerjaan'), n)); pad(c2, el('div', null, box, el('button', { class: 'btn block cl-more', type: 'button', onclick: function () { more(); } }, icEl('plus', 'sm'), ' Pekerjaan')));
      var del = a.id ? el('button', { class: 'iconbtn', type: 'button', 'aria-label': 'Hapus form', html: ic('trash', 'sm'), onclick: function () { confirmDlg('Hapus form ' + a.name + '? Catatan laporan yang sudah ada tetap tersimpan di rekap.', 'Hapus').then(function (y) { if (y) act(null, 'clean.area.delete', { id: a.id }, 'Form dihapus').then(back('clean')).catch(quiet); }); } }) : null;
      v.innerHTML = '';
      v.append(hero({ code: 'Form checklist', title: a.id ? a.name : 'Form baru', sub: a.id ? 'Tugas hari ini yang belum dikirim ikut berubah' : '', right: del }), el('div', { class: 'dt-col cl-col' }, c1, c2, el('button', { class: 'btn primary block', type: 'button', onclick: function (e) {
        act(e.currentTarget, 'clean.area.save', a, 'Form disimpan').then(back('clean')).catch(quiet);
      } }, 'Simpan')));
    }
  };
  return { ga: PageGA, main: PageClean, one: PageOne, damage: PageDamage, area: PageArea };
})();
