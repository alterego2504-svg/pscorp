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
  if (u.role !== 'admin_us' && u.role !== 'team_us') {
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
      .filter(function (o) { return Number(o.createdAt) >= per.from && Number(o.createdAt) <= per.to; });
    const by = {}, staff = {};
    orders.forEach(function (o) {
      by[o.status] = (by[o.status] || 0) + 1;
      if (o.assigneeName) staff[o.assigneeName] = (staff[o.assigneeName] || 0) + 1;
    });
    out.so = { total: orders.length, by: by, staff: Object.keys(staff).map(function (k) { return { name: k, count: staff[k] }; }).sort(function (a, b) { return b.count - a.count; }),
      rows: orders.sort(function (a, b) { return b.createdAt - a.createdAt; }).map(function (o) {
        return { id: o.id, code: o.code, serviceName: o.serviceName, clientName: o.clientName, route: o.fromArea + ' → ' + o.toArea, status: o.status,
          assigneeName: o.assigneeName, requesterName: o.requesterName, date: o.schedDate, createdAt: o.createdAt };
      }) };
  }
  return out;
}

function hDashboard_(p, ctx) { return dashData_(p, ctx.user); }

/** Ekspor rekap ke .xlsx (dibuat lewat spreadsheet sementara, lalu dihapus). */
function hExport_(p, ctx) {
  const d = dashData_(p, ctx.user);
  const rows = [];
  if (p.kind === 'so' && d.so) {
    rows.push(['Kode', 'Tanggal', 'Layanan', 'Klien', 'Rute', 'Pemesan', 'Petugas', 'Status']);
    d.so.rows.forEach(function (o) { rows.push([o.code, o.date, o.serviceName, o.clientName, o.route, o.requesterName, o.assigneeName, o.status]); });
  } else if (d.req) {
    rows.push(['Kode', 'Tanggal', 'Nama perusahaan klien', 'Layanan', 'Unit', 'Jenis', 'Pengaju', 'Status']);
    d.req.rows.forEach(function (r) { rows.push([r.code, fmtDate_(r.createdAt, 'yyyy-MM-dd HH:mm'), r.clientName, r.serviceName, r.unit, r.jenis, r.createdByName, r.status]); });
  } else throw err_('Tidak ada data untuk diekspor');
  const tmp = SpreadsheetApp.create('Rekap PSCorp ' + Date.now());
  try {
    const sh = tmp.getSheets()[0];
    sh.setName('Rekapitulasi');
    sh.getRange(1, 1, rows.length, rows[0].length).setNumberFormat('@').setValues(rows);
    sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold').setBackground('#e8eef6');
    sh.setFrozenRows(1);
    sh.autoResizeColumns(1, rows[0].length);
    SpreadsheetApp.flush();
    const res = UrlFetchApp.fetch('https://docs.google.com/spreadsheets/d/' + tmp.getId() + '/export?format=xlsx', {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) throw err_('Ekspor gagal (' + res.getResponseCode() + ')');
    return { name: 'Rekap-PSCorp-' + (p.from || 'semua') + '_' + (p.to || '') + '.xlsx', data: Utilities.base64Encode(res.getContent()),
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  } finally {
    DriveApp.getFileById(tmp.getId()).setTrashed(true);
  }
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
  if (u.role === 'dir_uu') {
    reqs.filter(function (r) { return isApprover_(u, r) && needsApproval_(r); }).forEach(function (r) {
      add('izin', (isTrue_(r.emergency) ? 'Persetujuan Direktur (darurat): ' : 'Persetujuan Direktur: ') + r.serviceName, r.clientName + ' · ' + r.createdByName, 'req/' + r.id, r.updatedAt);
    });
  }
  if (u.role === 'marketing' || u.role === 'admin_uu') {
    readAll_('DocRequests').filter(function (q) { return q.status === 'diminta' && byId[q.requestId] && isRequesterSide_(u, byId[q.requestId]); }).forEach(function (q) {
      const r = byId[q.requestId];
      add('susulan', 'Dokumen susulan: ' + q.name, r.serviceName + ' · ' + r.clientName, 'req/' + r.id, q.createdAt);
    });
    readAll_('Cycles').filter(function (y) { const r = byId[y.requestId]; return y.status === 'aktif' && r && isRequesterSide_(u, r) && dueMs_(y.dueDate) - now <= soon; }).forEach(function (y) {
      const r = byId[y.requestId];
      add('siklus', 'Ajukan ' + y.name + ': ' + r.serviceName, r.clientName + ' · jatuh tempo ' + y.dueDate, 'mon', dueMs_(y.dueDate));
    });
  }
  if (u.role === 'admin_uk' || u.role === 'dir_uk') {
    reqs.filter(function (r) { return isOwnerAdmin_(u, r); }).forEach(function (r) {
      if (r.status === ST.BERKAS && !isTrue_(r.checkDone)) add('periksa', 'Periksa berkas: ' + r.serviceName, r.clientName + ' · ' + r.createdByName, 'req/' + r.id, r.createdAt);
      if (r.status === ST.SELESAI && !r.cycleState) add('siklus', 'Catat siklus berikutnya: ' + r.serviceName, r.clientName, 'req/' + r.id, r.updatedAt);
    });
    readAll_('DocRequests').filter(function (q) { return q.status === 'diunggah' && byId[q.requestId] && isOwnerAdmin_(u, byId[q.requestId]); }).forEach(function (q) {
      const r = byId[q.requestId];
      add('susulan', 'Tinjau dokumen susulan: ' + q.name, r.serviceName + ' · ' + r.clientName, 'req/' + r.id, q.updatedAt);
    });
  }
  if (u.role === 'admin_us' || u.role === 'team_us') {
    const today = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm');
    readAll_('SupportOrders').filter(function (o) { return canSeeOrder_(u, o); }).forEach(function (o) {
      const late = (o.status === SO.WAIT || o.status === SO.SCHED) && (o.schedDate + ' ' + o.schedTime) < today;
      if (u.role === 'admin_us' && o.status === SO.WAIT) add('jadwal', 'Jadwalkan: ' + o.serviceName, o.fromArea + ' → ' + o.toArea + ' · ' + o.needDate + ' ' + o.needTime, 'so/' + o.id, o.createdAt);
      else if (u.role === 'admin_us' && late) add('terlambat', 'Terlambat: ' + o.serviceName, o.assigneeName + ' · ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id, o.createdAt);
      if (u.role === 'team_us' && (o.status === SO.SCHED || o.status === SO.RUN)) add('tugas', o.serviceName + ' · ' + (o.clientName || o.toArea), o.fromArea + ' → ' + o.toArea + ' · ' + o.schedDate + ' ' + o.schedTime, 'so/' + o.id, o.updatedAt);
    });
  }
  if (u.role === 'superadmin') {
    const waitCheck = reqs.filter(function (r) { return r.status === ST.BERKAS && !isTrue_(r.checkDone); }).length;
    const waitDir = reqs.filter(needsApproval_).length;
    const hold = reqs.filter(function (r) { return r.status === ST.HOLD; }).length;
    if (waitCheck) add('ringkas', waitCheck + ' pengajuan menunggu pemeriksaan', 'Semua Unit Kerja', 'track', now);
    if (waitDir) add('ringkas', waitDir + ' pengajuan menunggu Persetujuan Direktur', 'Semua Unit Usaha', 'track', now);
    if (hold) add('ringkas', hold + ' pengajuan berstatus Hold', 'Semua unit', 'track', now);
  }
  leaveTasks_(u).concat(maintTasks_(u)).forEach(function (x) { t.push(x); });
  return t.sort(function (a, b) { return Number(b.at) - Number(a.at); });
}
