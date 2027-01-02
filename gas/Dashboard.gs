/**
 * Dashboard.gs — statistik periode, kumulatif, rekapitulasi, ekspor Excel; serta MyTask.
 */
function periodOf_(p) {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(p.from || '') ? Date.parse(p.from + 'T00:00:00+07:00') : 0;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(p.to || '') ? Date.parse(p.to + 'T23:59:59+07:00') : Date.now() + 864e5;
  return { from: from, to: to };
}

function statBucket_(status) {
  if (status === ST.PROSES || status === ST.KEMBALI) return 'Diproses';
  if (status === ST.TOLAK || status === ST.BATAL) return 'Dibatalkan';
  return status;
}

function countReq_(list) {
  const by = { Pemberkasan: 0, Diproses: 0, Hold: 0, Selesai: 0, Dibatalkan: 0, 'Tidak Aktif': 0 };
  list.forEach(function (r) { const k = statBucket_(r.status); by[k] = (by[k] || 0) + 1; });
  return { total: list.length, by: by };
}

function dashData_(p, u) {
  const per = periodOf_(p);
  const out = { period: { from: p.from || '', to: p.to || '' } };
  const unit = str_(p.companyId, 40);
  if (['admin_us', 'team_us', 'kreatif_us'].indexOf(u.role) < 0) {
    const all = readAll_('Requests').filter(function (r) { return canSeeRequest_(u, r) && (!unit || r.companyId === unit || r.ownerId === unit); });
    const inPer = all.filter(function (r) { return Number(r.createdAt) >= per.from && Number(r.createdAt) <= per.to; });
    const owners = {};
    readAll_('Companies').forEach(function (c) { owners[c.id] = c.code; });
    out.req = {
      period: countReq_(inPer), cumulative: countReq_(all),
      rows: inPer.sort(function (a, b) { return b.createdAt - a.createdAt; }).map(function (r) {
        return { id: r.id, code: r.code, clientName: r.clientName, serviceName: r.serviceName, unit: owners[r.ownerId] || '', status: r.status,
          jenis: r.jenis, createdByName: r.createdByName, createdAt: r.createdAt };
      })
    };
  }
  if (u.role === 'superadmin' || u.role === 'admin_us') {
    const orders = readAll_('SupportOrders').filter(function (o) { return canSeeOrder_(u, o) && (!unit || o.supportId === unit || o.requesterCompanyId === unit); })
      .filter(function (o) { return Number(o.createdAt) >= per.from && Number(o.createdAt) <= per.to; }).filter(rekapFilter_(p, true));
    const by = {}, staff = {};
    orders.forEach(function (o) {
      by[o.status] = (by[o.status] || 0) + 1;
      if (o.assigneeName) staff[o.assigneeName] = (staff[o.assigneeName] || 0) + 1;
    });
    out.so = { total: orders.length, by: by, staff: Object.keys(staff).map(function (k) { return { name: k, count: staff[k] }; }).sort(function (a, b) { return b.count - a.count; }),
      rows: orders.sort(function (a, b) { return b.createdAt - a.createdAt; }).map(function (o) {
        return { id: o.id, code: o.code, serviceName: o.serviceName, clientName: o.clientName, route: soRoute_(o), status: o.status, stage: o.stage,
          assigneeName: o.assigneeName, requesterName: o.requesterName, date: o.schedDate, createdAt: o.createdAt,
          fromLoc: locClean_(o.fromLoc), toLoc: locClean_(o.toLoc), est: estOut_(o), stops: parseJson_(o.stops, []), optEst: soIsKr_(o) ? null : parseJson_(o.optEst, null), kr: krOut_(o) };
      }) };
  }
  return out;
}

function hDashboard_(p, ctx) { return dashData_(p, ctx.user); }

/** Filter Rekapitulasi (update-44): status (kelompok seperti kotak Dashboard) dan layanan; boleh beberapa sekaligus. */
function listArg_(x) { return Array.isArray(x) ? x.map(function (v) { return String(v).slice(0, 160); }).filter(Boolean).slice(0, 60) : []; }
function rekapFilter_(p, isSo) {
  const st = listArg_(p.status), sv = listArg_(p.services);
  return function (r) {
    const b = isSo ? r.status : statBucket_(r.status);
    return (!st.length || st.indexOf(b) >= 0) && (!sv.length || sv.indexOf(r.serviceName || '-') >= 0);
  };
}

/* ================= Rekap kinerja: dasar periode, lama per tahap (hari kerja), per layanan, per orang ================= */
const ACT_LABEL = { submit: 'Mengajukan', approve: 'Persetujuan Direktur', check: 'Memeriksa', emergency: 'Proses darurat', hold: 'Hold',
  resume: 'Kembali Proses', docreq: 'Minta dokumen susulan', finish: 'Selesai', cancel: 'Membatalkan' };
const ACTS_UK = ['check', 'emergency', 'hold', 'resume', 'docreq', 'finish', 'cancel'];
const ACTS_UU = ['submit', 'cancel', 'approve'];
function isUkSide_(u) { return u.role === 'admin_uk' || u.role === 'dir_uk' || u.role === 'superadmin'; }   // Marketing UK = sisi pengaju (tanpa rata-rata waktu)

/** Lama tiap tahap (hari kerja), atau null bila tahap belum terjadi. */
function reqDur_(r) {
  const n = function (x) { return Number(x) || 0; };
  const out = { check: null, approve: null, work: null, hold: n(r.holdMs) / 864e5 };
  if (n(r.checkedAt)) out.check = workDays_(r.createdAt, r.checkedAt, r.ownerId);
  const from = n(r.lengkapAt) || n(r.startedAt);
  if (n(r.approvedAt) && from && n(r.approvedAt) >= from) out.approve = workDays_(from, r.approvedAt, r.approverId);
  if (n(r.finishedAt) && n(r.startedAt)) out.work = Math.max(0, workDays_(r.startedAt, r.finishedAt, r.ownerId) - n(r.holdMs) / 864e5);
  return out;
}
function avg_(list) { return list.length ? Math.round(list.reduce(function (a, b) { return a + b; }, 0) / list.length * 10) / 10 : null; }
function isDone_(r) { return r.status === ST.SELESAI || r.status === ST.NONAKTIF; }
function isCancel_(r) { return r.status === ST.BATAL || r.status === ST.TOLAK; }

/**
 * Sekali jalan: isi waktu tahap (mulai/selesai/batal) untuk pengajuan lama yang dibuat sebelum kolom waktu ada (update-34),
 * diambil dari Riwayat di spreadsheet unit. Tanpa ini, dasar periode "Selesai" tidak menemukan pengajuan lama.
 */
function timesBackfill_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('TIMES_BACKFILL_V1')) {
    // update-38 sudah mengisi waktu tetapi perangkat masih memegang data lama: minta sinkron penuh sekali
    if (!props.getProperty('RESYNC_V1')) { props.setProperty('RESYNC_V1', '1'); props.setProperty('RESYNC_AFTER', String(Date.now() + 1000)); }
    return 0;
  }
  props.setProperty('RESYNC_V1', '1');
  const n = function (x) { return Number(x) || 0; };
  const done = [ST.SELESAI, ST.NONAKTIF], cancel = [ST.BATAL, ST.TOLAK];
  const need = readAll_('Requests').filter(function (r) {
    return (done.indexOf(r.status) >= 0 && !n(r.finishedAt)) || (cancel.indexOf(r.status) >= 0 && !n(r.cancelledAt)) ||
      (r.status !== ST.BERKAS && cancel.indexOf(r.status) < 0 && !n(r.startedAt));
  });
  let fixed = 0;
  if (need.length) withLock_(function () {
    const hist = {};
    need.forEach(function (r) {
      if (!hist[r.ownerId]) { hist[r.ownerId] = {}; try { uRead_(r.ownerId, 'Riwayat').forEach(function (h) { (hist[r.ownerId][h.requestId] = hist[r.ownerId][h.requestId] || []).push(h); }); } catch (e) {} }
      const hs = (hist[r.ownerId][r.id] || []).slice().sort(function (a, b) { return n(a.at) - n(b.at); });
      const first = function (fn) { for (let i = 0; i < hs.length; i++) if (fn(hs[i])) return hs[i]; return null; };
      let ch = false;
      if (done.indexOf(r.status) >= 0 && !n(r.finishedAt)) {
        const h = first(function (x) { return x.action === 'Selesai' || x.status === ST.SELESAI; });
        r.finishedAt = h ? n(h.at) : n(r.updatedAt); r.finishedByName = r.finishedByName || (h ? h.byName : ''); ch = true;
      }
      if (cancel.indexOf(r.status) >= 0 && !n(r.cancelledAt)) {
        const h = first(function (x) { return cancel.indexOf(x.status) >= 0; });
        r.cancelledAt = h ? n(h.at) : n(r.updatedAt); ch = true;
      }
      if (r.status !== ST.BERKAS && cancel.indexOf(r.status) < 0 && !n(r.startedAt)) {
        const h = first(function (x) { return RUNNING.indexOf(x.status) >= 0; });
        if (h) { r.startedAt = n(h.at); ch = true; }
      }
      if (ch) { update_('Requests', r); fixed++; }
    });
  });
  props.setProperty('TIMES_BACKFILL_V1', String(Date.now()));
  if (fixed) props.setProperty('RESYNC_AFTER', String(Date.now() + 1000));
  return fixed;
}

function rekap_(p, u) {
  timesBackfill_();
  const per = periodOf_(p), basis = p.basis === 'finished' ? 'finished' : 'created', unit = str_(p.companyId, 40);
  const vis = readAll_('Requests').filter(function (r) { return canSeeRequest_(u, r) && (!unit || r.companyId === unit || r.ownerId === unit); }).filter(rekapFilter_(p, false));
  const inPer = function (t) { t = Number(t) || 0; return t > 0 && t >= per.from && t <= per.to; };
  const rows = vis.filter(function (r) { return basis === 'finished' ? inPer(r.finishedAt) : inPer(r.createdAt); });
  const uk = isUkSide_(u);
  const out = { basis: basis, total: rows.length, showTime: uk };
  const durs = {};
  rows.forEach(function (r) { durs[r.id] = reqDur_(r); });
  if (uk) {
    const pick = function (k) { return rows.map(function (r) { return durs[r.id][k]; }).filter(function (x) { return x !== null; }); };
    out.avg = { check: avg_(pick('check')), approve: avg_(pick('approve')), work: avg_(pick('work')),
      done: rows.filter(isDone_).length };
  }
  const svc = {};
  rows.forEach(function (r) {
    const k = r.serviceName || '-';
    const x = svc[k] = svc[k] || { name: k, total: 0, done: 0, cancel: 0, work: [] };
    x.total++; if (isDone_(r)) x.done++; if (isCancel_(r)) x.cancel++;
    if (durs[r.id].work !== null) x.work.push(durs[r.id].work);
  });
  out.perService = Object.keys(svc).map(function (k) { const x = svc[k]; return { name: x.name, total: x.total, done: x.done, cancel: x.cancel, work: uk ? avg_(x.work) : null }; })
    .sort(function (a, b) { return b.total - a.total; });
  // per unit pengaju (logo ditampilkan di aplikasi)
  const uni = {};
  rows.forEach(function (r) {
    const k = r.companyId || '-';
    const x = uni[k] = uni[k] || { id: k, total: 0, done: 0, cancel: 0 };
    x.total++; if (isDone_(r)) x.done++; if (isCancel_(r)) x.cancel++;
  });
  out.perUnit = Object.keys(uni).map(function (k) { const c = k !== '-' ? findBy_('Companies', 'id', k) : null; return Object.assign(uni[k], { name: c ? c.name : '-' }); })
    .sort(function (a, b) { return b.total - a.total; });
  // per orang: aksi pada periode (berdasarkan waktu aksi), di pengajuan yang terlihat
  const ids = {};
  vis.forEach(function (r) { ids[r.id] = 1; });
  const acts = u.role === 'superadmin' || u.role === 'admin_uk' || u.role === 'dir_uk' ? ACTS_UK.concat(['submit', 'approve']) : uk ? ACTS_UK : ACTS_UU;
  const ukRoles = ['admin_uk', 'dir_uk', 'marketing_uk'], uuRoles = ['marketing', 'admin_uu', 'dir_uu', 'marketing_uk'];   // Marketing UK = sisi pengaju
  const people = {};
  readAll_('Actions').forEach(function (a) {
    if (!ids[a.requestId] || !inPer(a.at) || acts.indexOf(a.act) < 0) return;
    if (u.role !== 'superadmin') {
      if (uk && (ukRoles.indexOf(a.role) < 0 || a.companyId !== u.companyId)) return;
      if (!uk && uuRoles.indexOf(a.role) < 0) return;
    }
    const x = people[a.userId] = people[a.userId] || { name: a.userName, role: (ROLE_INFO[a.role] || {}).label || a.role, counts: {} };
    x.counts[a.act] = (x.counts[a.act] || 0) + 1;
  });
  out.acts = acts.map(function (k) { return { key: k, label: ACT_LABEL[k] }; });
  // Per orang hanya untuk Unit Kerja (Admin/Direktur) dan Superadmin; Unit Usaha & Marketing UK tidak menampilkannya
  out.perPerson = !uk ? null : Object.keys(people).map(function (k) { return people[k]; }).sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
  out._rows = rows; out._durs = durs;
  return out;
}
function hRekap_(p, ctx) { const r = rekap_(p, ctx.user); delete r._rows; delete r._durs; return r; }

/** Ekspor Excel: pengajuan → Rincian, Per layanan, Per orang (khusus Unit Kerja/Superadmin); pesanan support → 1 sheet. */
function hExport_(p, ctx) {
  const u = ctx.user;
  if (p.kind === 'so') {
    const d = dashData_(p, u);
    if (!d.so) throw err_('Tidak ada data untuk diekspor');
    const rows = [['Kode', 'Tanggal', 'Layanan', 'Klien', 'Rute', 'Pemesan', 'Petugas', 'Status', 'Alamat jemput', 'Patokan jemput', 'Alamat tujuan', 'Patokan tujuan',
      'Km kantor → jemput', 'Km jemput → tujuan', 'Total km (perkiraan)', 'Perkiraan tempuh (menit)', 'Jumlah titik', 'Urutan titik pemesan', 'Saran rute terpendek (info)', 'Km saran rute', 'Jumlah revisi', 'Lama pengerjaan (hari kerja)']];
    const e0 = function (x) { return x === null || x === undefined ? '' : x; };
    d.so.rows.forEach(function (o) {
      const f = o.fromLoc || {}, t = o.toLoc || {}, e = o.est || {};
      rows.push([o.code, o.date, o.serviceName, o.clientName, o.route, o.requesterName, o.assigneeName, (o.status === SO.FAIL && o.stage) || o.status, f.text || '', f.mark || '', t.text || '', t.mark || '',
        e0(e.distA), e0(e.distB), o.est ? e.km : '', o.est ? e.min : '', o.stops.length || '',
        o.stops.map(function (x, i) { return (i + 1) + '. ' + (STOP_KINDS[x.kind] || '') + ' ' + ((x.loc && x.loc.text) || ''); }).join(' | '),
        o.optEst ? o.optEst.order.map(function (id) { return o.stops.findIndex(function (x) { return x.id === id; }) + 1; }).join(' → ') : '', o.optEst ? o.optEst.km : '', o.kr ? o.kr.rev : '', o.kr ? e0(o.kr.days) : '']);
    });
    return xlsx_('Rekap-Support-' + (p.from || 'semua') + '_' + (p.to || '') + '.xlsx', [{ name: 'Rekapitulasi', rows: rows }]);
  }
  const rk = rekap_(p, u), uk = rk.showTime;
  const names = {};
  readAll_('Companies').forEach(function (c) { names[c.id] = c.name; });
  const cyc = {};
  readAll_('Cycles').forEach(function (y) { if (!cyc[y.requestId] || Number(y.createdAt) > Number(cyc[y.requestId].createdAt)) cyc[y.requestId] = y; });
  const dt = function (t) { return Number(t) ? fmtDate_(Number(t), 'yyyy-MM-dd HH:mm') : ''; };
  const hk = function (x) { return x === null || x === undefined ? '' : Math.round(x * 10) / 10; };
  const head = ['Kode', 'Nama perusahaan klien', 'Layanan', 'Unit Usaha', 'Unit Kerja', 'Jenis', 'Pengaju', 'Status', 'Diajukan',
    'Diperiksa (pertama)', 'Pemeriksa', 'Hasil checklist'].concat(uk ? ['Lama pemeriksaan (hari kerja)'] : [])
    .concat(['Disetujui', 'Penyetuju', 'Proses darurat']).concat(uk ? ['Lama persetujuan (hari kerja)'] : [])
    .concat(['Mulai proses']).concat(uk ? ['Lama Hold (hari kerja)'] : []).concat(['Selesai', 'Penyelesai']).concat(uk ? ['Lama pengerjaan tanpa Hold (hari kerja)'] : [])
    .concat(['Siklus berikutnya', 'Jatuh tempo', 'Dibatalkan', 'Dibatalkan oleh', 'Alasan batal']);
  const det = [head];
  rk._rows.slice().sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }).forEach(function (r) {
    const d = rk._durs[r.id], y = cyc[r.id] || {}, c = cancelInfo_(r) || {};
    det.push([r.code, r.clientName, r.serviceName, names[r.companyId] || '', names[r.ownerId] || '', r.jenis, r.createdByName, r.status === ST.TOLAK ? ST.BATAL : r.status, dt(r.createdAt),
      dt(r.checkedAt), r.checkedByName || '', r.checkResult ? (CHECK_RESULT[normResult_(r.checkResult)] || '') : ''].concat(uk ? [hk(d.check)] : [])
      .concat([dt(r.approvedAt), r.approvedByName || '', isTrue_(r.emergency) ? 'Ya' : '']).concat(uk ? [hk(d.approve)] : [])
      .concat([dt(r.startedAt)]).concat(uk ? [hk(d.hold)] : []).concat([dt(r.finishedAt), r.finishedByName || '']).concat(uk ? [hk(d.work)] : [])
      .concat([y.name || '', y.dueDate || '', dt(r.cancelledAt), c.side ? (c.by ? c.by + ' · ' : '') + c.side + (c.unit ? ' (' + c.unit + ')' : '') : '', c.note || '']));
  });
  const svc = [['Layanan', 'Jumlah', 'Selesai', 'Dibatalkan'].concat(uk ? ['Rata-rata pengerjaan (hari kerja)'] : [])];
  rk.perService.forEach(function (x) { svc.push([x.name, x.total, x.done, x.cancel].concat(uk ? [x.work === null ? '' : x.work] : [])); });
  const ppl = [['Nama', 'Peran'].concat(rk.acts.map(function (a) { return a.label; }))];
  (rk.perPerson || []).forEach(function (x) { ppl.push([x.name, x.role].concat(rk.acts.map(function (a) { return x.counts[a.key] || 0; }))); });
  const info = [['Periode', (p.from || 'awal') + ' s/d ' + (p.to || 'sekarang')], ['Dasar periode', rk.basis === 'finished' ? 'Tanggal selesai' : 'Tanggal diajukan'],
    ['Unit', p.companyId ? names[p.companyId] || '' : 'Semua unit'], ['Status', listArg_(p.status).join(', ') || 'Semua'], ['Layanan', listArg_(p.services).join(', ') || 'Semua'], ['Satuan waktu', 'Hari kerja (Senin–Jumat, tanpa hari libur di kalender libur)'],
    ['Diunduh', fmtDate_(Date.now(), 'yyyy-MM-dd HH:mm') + ' oleh ' + u.name]];
  log_(u.id, 'dash_export', (p.from || '') + '..' + (p.to || '') + ' ' + rk.basis);
  return xlsx_('Rekap-PSCorp-' + (p.from || 'semua') + '_' + (p.to || '') + '.xlsx',
    [{ name: 'Rincian', rows: det }, { name: 'Per layanan', rows: svc }].concat(rk.perPerson ? [{ name: 'Per orang', rows: ppl }] : []).concat([{ name: 'Info', rows: info }]));
}

/* ---------- MyTask: hal yang menunggu tindakan pengguna ---------- */
function myTasks_(u) {
  const t = [];
  const add = function (type, title, sub, link, at) { t.push({ type: type, title: title, sub: sub, link: link, at: at || 0 }); };
  const now = Date.now();
  const soon = Number(getSettings_().dueSoonDays || 30) * 864e5;
  const reqs = readAll_('Requests');
  const byId = {};
  reqs.forEach(function (r) { byId[r.id] = r; });
  const dead = [ST.TOLAK, ST.BATAL, ST.NONAKTIF];
  if (u.role === 'dir_uu' || u.role === 'dir_uk') {
    reqs.filter(function (r) { return isApprover_(u, r) && needsApproval_(r); }).forEach(function (r) {
      add('izin', (isTrue_(r.emergency) ? 'Persetujuan Direktur (darurat): ' : 'Persetujuan Direktur: ') + r.serviceName, r.clientName + ' · ' + r.createdByName, 'req/' + r.id, r.updatedAt);
    });
  }
  if (u.role === 'marketing' || u.role === 'admin_uu' || u.role === 'marketing_uk' || ((u.role === 'admin_uk' || u.role === 'dir_uk') && reqs.some(function (r) { return isRequesterSide_(u, r); }))) {
    readAll_('DocRequests').filter(function (q) { return q.status === 'diminta' && byId[q.requestId] && dead.indexOf(byId[q.requestId].status) < 0 && isRequesterSide_(u, byId[q.requestId]); }).forEach(function (q) {
      const r = byId[q.requestId];
      add('susulan', 'Dokumen susulan: ' + q.name, r.serviceName + ' · ' + r.clientName, 'req/' + r.id, q.createdAt);
    });
    // update-92: hasil pemeriksaan belum lengkap → pengaju melengkapi berkasnya
    reqs.filter(function (r) { return r.status === ST.BERKAS && isTrue_(r.checkDone) && normResult_(r.checkResult) !== 'lengkap' && isRequesterSide_(u, r); }).forEach(function (r) {
      add('berkas', 'Perbaiki berkas: ' + r.serviceName, r.clientName + ' · ' + (CHECK_RESULT[normResult_(r.checkResult)] || ''), 'req/' + r.id, r.updatedAt);
    });
    readAll_('Cycles').filter(function (y) { const r = byId[y.requestId]; return y.status === 'aktif' && r && isRequesterSide_(u, r) && dueMs_(y.dueDate) - now <= soon; }).forEach(function (y) {
      const r = byId[y.requestId];
      add('siklus', 'Ajukan ' + y.name + ': ' + r.serviceName, r.clientName + ' · jatuh tempo ' + y.dueDate, 'mon', dueMs_(y.dueDate));
    });
  }
  // update-61: Dokumen Keluar — pengaju meminta kirim dokumen fisik yang sudah siap
  reqs.filter(function (r) { return r.status === ST.SELESAI && r.docPhys === 'ada' && !r.docOut && isRequesterSide_(u, r); }).forEach(function (r) {
    add('kirim', 'Minta kirim dokumen: ' + r.serviceName, r.clientName, 'req/' + r.id, r.updatedAt);
  });
  if (u.role === 'admin_uk' || u.role === 'dir_uk') {
    reqs.filter(function (r) { return isOwnerAdmin_(u, r); }).forEach(function (r) {
      if (r.status === ST.BERKAS && !isTrue_(r.checkDone)) add('periksa', 'Periksa berkas: ' + r.serviceName, r.clientName + ' · ' + r.createdByName, 'req/' + r.id, r.createdAt);
      if (r.status === ST.SELESAI && !r.cycleState) add('siklus', 'Catat siklus berikutnya: ' + r.serviceName, r.clientName, 'req/' + r.id, r.updatedAt);
      if (r.status === ST.SELESAI && (r.docOut === 'diminta' || r.docOut === 'sebagian')) add('kirim', 'Kirim dokumen: ' + r.serviceName, r.clientName + ' · ' + DK_LABEL[r.docOut], 'req/' + r.id, r.updatedAt);
    });
    readAll_('DocRequests').filter(function (q) { return q.status === 'diunggah' && byId[q.requestId] && dead.indexOf(byId[q.requestId].status) < 0 && isOwnerAdmin_(u, byId[q.requestId]); }).forEach(function (q) {
      const r = byId[q.requestId];
      add('susulan', 'Tinjau dokumen susulan: ' + q.name, r.serviceName + ' · ' + r.clientName, 'req/' + r.id, q.updatedAt);
    });
  }
  if (u.role === 'admin_us' || u.role === 'team_us') {
    const today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm');
    const pool = [];
    readAll_('SupportOrders').filter(function (o) { return !soIsKr_(o) && canSeeOrder_(u, o); }).forEach(function (o) {
      const late = (o.status === SO.WAIT || o.status === SO.ACC || o.status === SO.SCHED) && (o.schedDate + ' ' + o.schedTime) < today;
      const msgr = soIsMsgr_(o);
      if (u.role === 'team_us' && soInPool_(o)) { pool.push(o); return; }
      if (u.role === 'admin_us' && o.status === SO.WAIT) add('jadwal', (msgr ? 'Terima: ' : 'Jadwalkan: ') + o.serviceName, soRoute_(o) + ' · ' + o.needDate + ' ' + o.needTime, 'so/' + o.id, o.createdAt);
      else if (u.role === 'admin_us' && soPoolStale_(o, Date.now(), today.slice(0, 10))) add('jadwal', 'Belum diambil 1 jam: ' + o.serviceName, soRoute_(o) + ' · bisa ditugaskan langsung', 'so/' + o.id, o.acceptedAt);
      else if (u.role === 'admin_us' && late) add('terlambat', 'Terlambat: ' + o.serviceName, o.assigneeName + ' · ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id, o.createdAt);
      if (u.role === 'team_us' && (o.status === SO.SCHED || o.status === SO.RUN) && !orderTrip_(o)) add('tugas', o.serviceName + ' · ' + (o.clientName || o.toArea), soRoute_(o) + ' · ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id, o.updatedAt);
    });
    if (pool.length) add('tugas', pool.length + ' pesanan Messenger tersedia', 'Pilih yang searah dengan rute Anda', 'today', Math.max.apply(null, pool.map(function (o) { return Number(o.acceptedAt) || 0; })));
  }
  if (u.role === 'team_us') readAll_('Trips').filter(function (t) { return t.assigneeId === u.id && (t.status === TRIP.SCHED || t.status === TRIP.RUN); }).forEach(function (t) {
    add('tugas', 'Perjalanan bersama · ' + parseJson_(t.orderIds, []).length + ' pesanan', t.schedDate + ' ' + t.schedTime, 'trip/' + t.id, t.updatedAt);
  });
  if (u.role === 'superadmin') {
    const waitCheck = reqs.filter(function (r) { return r.status === ST.BERKAS && !isTrue_(r.checkDone); }).length;
    const waitDir = reqs.filter(needsApproval_).length;
    const hold = reqs.filter(function (r) { return r.status === ST.HOLD; }).length;
    if (waitCheck) add('ringkas', waitCheck + ' pengajuan menunggu pemeriksaan', 'Semua Unit Kerja', 'track', now);
    if (waitDir) add('ringkas', waitDir + ' pengajuan menunggu Persetujuan Direktur', 'Semua Unit Usaha', 'track', now);
    if (hold) add('ringkas', hold + ' pengajuan berstatus Hold', 'Semua unit', 'track', now);
  }
  leaveTasks_(u).concat(maintTasks_(u)).forEach(function (x) { t.push(x); });
  try { t.push.apply(t, krTasks_(u)); } catch (e) { console.warn('tugas Tim Kreatif: ' + e.message); }
  try { t.push.apply(t, cleanTasks_(u)); } catch (e) { console.warn('tugas kebersihan: ' + e.message); }
  try { t.push.apply(t, danaTasks_(u)); } catch (e) { console.warn('tugas pengajuan keuangan: ' + e.message); }
  try { t.push.apply(t, billTasks_(u)); } catch (e) { console.warn('tugas tagihan: ' + e.message); }
  return t.sort(function (a, b) { return Number(b.at) - Number(a.at); });
}
