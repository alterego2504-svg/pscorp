/**
 * Info.gs — menu "Informasi": posting dokumen dari Unit Kerja / Unit Support / Unit Usaha / Superadmin.
 * Sasaran: semua akun · Unit Usaha tertentu · personal (akun tertentu) · terkait pengajuan tertentu.
 * Unit Usaha (Admin & Direktur): hanya internal — unit sendiri / induk / anak perusahaan, atau personal di dalamnya.
 * (Marketing pengirim + Admin UU + Direktur UU; juga tampil di detail pengajuan).
 * Penerima hanya melihat & mengunduh. Posting tersimpan selamanya sebagai histori.
 */
const INFO_POSTERS = ['superadmin', 'admin_uk', 'dir_uk', 'admin_us', 'admin_uu', 'dir_uu', 'dir_pst', 'fin_pst'];
/** Unit Usaha hanya boleh mengirim ke internal: unit sendiri + induk / anak perusahaannya, tanpa "terkait pengajuan". */
const INFO_INTERNAL = ['admin_uu', 'dir_uu'];
function infoGroup_(u) {
  const me = company_(u.companyId);
  if (!me) return [];
  return readAll_('Companies').filter(function (c) {
    return c.status !== 'disabled' && (c.id === me.id || c.id === me.parentId || c.parentId === me.id);
  }).map(function (c) { return c.id; });
}
const INFO_TARGETS = { all: 'Semua akun', company: 'Unit Usaha', users: 'Personal', request: 'Pengajuan' };

/** Unit yang bisa dipilih sebagai sasaran: Unit Pusat → semua jenis unit; lainnya → Unit Usaha. */
function infoUnits_(u, comps) {
  const pst = R_PST.indexOf(u.role) >= 0, order = ['usaha', 'kerja', 'support', 'pusat'];
  const name = {}; comps.forEach(function (c) { name[c.id] = c.name; });
  return comps.filter(function (c) { return c.status !== 'disabled' && (pst ? order.indexOf(c.type) >= 0 : c.type === 'usaha'); })
    .sort(function (a, b) { return pst ? order.indexOf(a.type) - order.indexOf(b.type) : 0; })
    .map(function (c) { return { id: c.id, name: c.name, parent: c.parentId ? name[c.parentId] || '' : '' }; });
}

function infoFolderId_(u) {
  // Unit Kerja / Support memakai folder unitnya; Unit Usaha & Unit Pusat memakai folder Informasi umum (folder keuangan Pusat tidak dipakai)
  if (u.companyId) { const c = company_(u.companyId); if (c && (c.type === 'kerja' || c.type === 'support') && c.driveFolderId) return c.driveFolderId; }
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('INFO_FOLDER_ID');
  if (!id) {
    let parent = null;
    try { const it = DriveApp.getFileById(ss_().getId()).getParents(); if (it.hasNext()) parent = it.next(); } catch (e) { parent = null; }
    id = (parent ? parent.createFolder('PSCorp - Informasi') : DriveApp.createFolder('PSCorp - Informasi')).getId();
    props.setProperty('INFO_FOLDER_ID', id);
  }
  return id;
}

function isInfoStaff_(u, i) {
  if (u.role === 'superadmin') return true;
  if (i.createdBy === u.id) return true;
  return !!i.ownerId && i.ownerId === u.companyId && ['admin_uk', 'dir_uk', 'admin_us', 'admin_uu', 'dir_uu', 'dir_pst', 'fin_pst'].indexOf(u.role) >= 0;
}

function canSeeInfo_(u, i) {
  if (i.deleted && String(i.deleted) !== 'false') return false;
  if (isInfoStaff_(u, i)) return true;
  const ids = String(i.targetIds || '').split(',').filter(String);
  switch (i.target) {
    case 'all': return true;
    case 'company': return ids.indexOf(u.companyId) >= 0;
    case 'users': return ids.indexOf(u.id) >= 0;
    case 'request': {
      const r = findBy_('Requests', 'id', ids[0]);
      if (!r) return false;
      return ((u.role === 'marketing' || u.role === 'marketing_uk') && r.createdBy === u.id) || (u.role === 'admin_uu' && r.companyId === u.companyId) ||
        (u.role === 'dir_uu' && (r.approverId === u.companyId || r.companyId === u.companyId));
    }
  }
  return false;
}

function infoRecipients_(i, actorId) {
  const ids = String(i.targetIds || '').split(',').filter(String);
  const users = readAll_('Users').filter(function (u) { return u.status === 'active' && u.id !== actorId; });
  let out = [];
  if (i.target === 'all') out = users;
  else if (i.target === 'company') out = users.filter(function (u) { return ids.indexOf(u.companyId) >= 0; });
  else if (i.target === 'users') out = users.filter(function (u) { return ids.indexOf(u.id) >= 0; });
  else if (i.target === 'request') {
    const r = findBy_('Requests', 'id', ids[0]);
    if (r) out = users.filter(function (u) { return ((u.role === 'marketing' || u.role === 'marketing_uk') && u.id === r.createdBy) || (u.role === 'admin_uu' && u.companyId === r.companyId) || (u.role === 'dir_uu' && u.companyId === r.approverId); });
  }
  return out.map(function (u) { return u.id; });
}

function infoOut_(i, docs, u) {
  const ids = String(i.targetIds || '').split(',').filter(String);
  const comps = {};
  readAll_('Companies').forEach(function (c) { comps[c.id] = c; });
  let label = INFO_TARGETS[i.target] || '';
  if (i.target === 'company') label = ids.map(function (x) { return (comps[x] || {}).name || '?'; }).join(', ');
  if (i.target === 'users') label = ids.length + ' akun';
  if (i.target === 'request') { const r = findBy_('Requests', 'id', ids[0]); label = r ? r.code + ' · ' + r.clientName : 'Pengajuan'; }
  return {
    id: i.id, ownerId: i.ownerId || '', ownerName: (comps[i.ownerId] || {}).name || 'PSCorp', title: i.title, body: i.body, target: i.target, targetLabel: label,
    targetIds: isInfoStaff_(u, i) ? ids : (i.target === 'request' ? ids : []), createdBy: i.createdBy, createdByName: i.createdByName, createdAt: i.createdAt,
    canDelete: isInfoStaff_(u, i),
    files: docs.filter(function (d) { return d.requestIds === 'info:' + i.id; }).map(docOut_)
  };
}

function infosFor_(u, requestId) {
  const docs = readAll_('Documents').filter(function (d) { return String(d.requestIds).indexOf('info:') === 0; });
  return readAll_('Infos').filter(function (i) { return canSeeInfo_(u, i) && (!requestId || (i.target === 'request' && i.targetIds === requestId)); })
    .sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }).slice(0, 300)
    .map(function (i) { return infoOut_(i, docs, u); });
}

function hInfoList_(p, ctx) { return infosFor_(ctx.user, p.requestId ? str_(p.requestId, 40) : ''); }

/** Daftar pilihan sasaran untuk pembuat posting. */
function hInfoTargets_(p, ctx) {
  const u = ctx.user;
  if (INFO_POSTERS.indexOf(u.role) < 0) throw err_('Akses ditolak', 'FORBIDDEN');
  const comps = readAll_('Companies');
  const cname = function (id) { const c = comps.find(function (x) { return x.id === id; }); return c ? c.name : ''; };
  if (INFO_INTERNAL.indexOf(u.role) >= 0) {
    const g = infoGroup_(u);
    return {
      internal: true,
      companies: comps.filter(function (c) { return g.indexOf(c.id) >= 0; }).map(function (c) {
        return { id: c.id, name: c.name, parent: c.parentId ? cname(c.parentId) : '', rel: c.id === u.companyId ? 'Unit sendiri' : c.parentId === u.companyId ? 'Anak perusahaan' : 'Induk' };
      }),
      users: readAll_('Users').filter(function (x) { return x.status === 'active' && x.id !== u.id && g.indexOf(x.companyId) >= 0; })
        .map(function (x) { return { id: x.id, name: x.name, role: (ROLE_INFO[x.role] || {}).label || x.role, company: cname(x.companyId) }; }),
      requests: []
    };
  }
  return {
    companies: infoUnits_(u, comps),
    users: readAll_('Users').filter(function (x) { return x.status === 'active' && x.id !== u.id && x.role !== 'superadmin'; })
      .map(function (x) { return { id: x.id, name: x.name, role: (ROLE_INFO[x.role] || {}).label || x.role, company: cname(x.companyId) }; }),
    requests: readAll_('Requests').filter(function (r) { return canSeeRequest_(u, r); }).sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }).slice(0, 1000)
      .map(function (r) { return { id: r.id, code: r.code, clientName: r.clientName, serviceName: r.serviceName, status: r.status }; })
  };
}

function hInfoCreate_(p, ctx) {
  const u = ctx.user;
  if (INFO_POSTERS.indexOf(u.role) < 0) throw err_('Anda tidak bisa membuat informasi', 'FORBIDDEN');
  return once_(p.opId, function () {
    const title = str_(p.title, 150), body = str_(p.body, 3000), target = String(p.target || '');
    if (!title) throw err_('Judul wajib diisi', 'VALIDATION');
    if (!INFO_TARGETS[target]) throw err_('Pilih sasaran penerima', 'VALIDATION');
    let ids = (Array.isArray(p.targetIds) ? p.targetIds : []).map(function (x) { return str_(x, 40); }).filter(String);
    if (target === 'all') ids = [];
    if (target !== 'all' && !ids.length) throw err_('Pilih penerima', 'VALIDATION');
    if (INFO_INTERNAL.indexOf(u.role) >= 0) {
      // Unit Usaha: hanya internal (unit sendiri / induk / anak perusahaan), tanpa semua akun & terkait pengajuan
      if (target !== 'company' && target !== 'users') throw err_('Unit Usaha hanya bisa mengirim informasi ke internal', 'VALIDATION');
      const g = infoGroup_(u);
      const ok = target === 'company' ? ids.every(function (x) { return g.indexOf(x) >= 0; })
        : ids.every(function (x) { const t = findBy_('Users', 'id', x); return t && g.indexOf(t.companyId) >= 0; });
      if (!ok) throw err_('Penerima harus dari unit sendiri, induk, atau anak perusahaan', 'VALIDATION');
    }
    if (target === 'request') {
      const r = findBy_('Requests', 'id', ids[0]);
      if (!r || !canSeeRequest_(u, r)) throw err_('Pengajuan tidak ditemukan', 'VALIDATION');
      ids = [r.id];
    }
    const docIds = (p.docIds || []).map(String);
    const now = Date.now();
    const i = { id: uid_('i'), ownerId: u.role === 'superadmin' ? '' : (u.companyId || ''), title: title, body: body, target: target, targetIds: ids.join(','),
      createdBy: u.id, createdByName: u.name, createdAt: now, deleted: '' };
    withLock_(function () {
      insert_('Infos', i);
      readAll_('Documents').filter(function (d) { return docIds.indexOf(d.id) >= 0 && d.cartUserId === u.id && d.kind === 'info'; }).forEach(function (d) {
        d.cartUserId = ''; d.requestIds = 'info:' + i.id; update_('Documents', d);
      });
      if (target === 'request') { const r = findBy_('Requests', 'id', ids[0]); addHistory_(r, u, 'Informasi/dokumen hasil dibagikan: ' + title, body.slice(0, 200)); }
    });
    const who = infoRecipients_(i, u.id);
    notifyUsers_(who, 'Informasi baru: ' + title, (u.name + (i.ownerId ? ' · ' + ((company_(i.ownerId) || {}).name || '') : '')) + (body ? ' — ' + body.slice(0, 120) : ''),
      target === 'request' ? 'req/' + ids[0] : 'info');
    log_(u.id, 'info_create', i.id + ' → ' + target + ' (' + who.length + ' penerima)');
    return infosFor_(u).find(function (x) { return x.id === i.id; });
  });
}

function hInfoDelete_(p, ctx) {
  const u = ctx.user;
  withLock_(function () {
    const i = findBy_('Infos', 'id', str_(p.id, 40));
    if (!i || !isInfoStaff_(u, i)) throw err_('Informasi tidak ditemukan', 'NOT_FOUND');
    i.deleted = Date.now(); update_('Infos', i);
    readAll_('Documents').filter(function (d) { return d.requestIds === 'info:' + i.id; }).forEach(function (d) {
      try { DriveApp.getFileById(d.fileId).setTrashed(true); } catch (e) { /* sudah tidak ada */ }
    });
  });
  log_(u.id, 'info_delete', p.id);
  return true;
}
