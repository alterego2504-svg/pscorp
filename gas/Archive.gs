/**
 * Archive.gs — arsip untuk backup ke harddisk (Superadmin).
 *  1. "Layak diarsip": pengajuan tidak aktif / ditolak / dibatalkan (≥ 30 hari), atau yang lebih dari N tahun (bawaan 3)
 *     dan sudah tidak berjalan.
 *  2. "Siap backup": file dipindah ke folder "PSCorp - Siap Backup / Unit / Tahun / Klien / Kode" (+ INFO.txt),
 *     lalu diunduh ke harddisk lewat Google Drive.
 *  3. "Sudah diarsip": file di Drive dibuang ke sampah (ruang kembali), data pengajuan, riwayat & surat checklist
 *     tetap ada di aplikasi dengan keterangan label harddisk.
 */
const ARCHIVE_ACTIVE = ['Pemberkasan', 'Proses', 'Hold', 'Kembali Proses'];
const ARCHIVE_CLOSED = ['Tidak Aktif', 'Ditolak', 'Dibatalkan'];

function archiveYears_() { return Number(getSettings_().archiveYears) || 3; }

function archiveEligible_(r, now) {
  if (r.archiveState) return false;
  if (storeOf_(r.ownerId)) return false;   // berkas milik unit tidak boleh dipindah ke Drive server (update-83)
  if (ARCHIVE_ACTIVE.indexOf(r.status) >= 0) return false;
  const last = Number(r.updatedAt || r.createdAt) || 0, created = Number(r.createdAt) || 0;
  if (ARCHIVE_CLOSED.indexOf(r.status) >= 0 && now - last > 30 * 864e5) return true;
  return now - created > archiveYears_() * 365 * 864e5;
}

function archiveDocs_(docs, id) {
  return docs.filter(function (d) { return d.kind !== 'checklist' && String(d.requestIds).split(',').indexOf(id) >= 0; });
}

function hArchiveList_(p, ctx) {
  const now = Date.now();
  const docs = readAll_('Documents');
  const units = {};
  readAll_('Companies').forEach(function (c) { units[c.id] = c; });
  const row = function (r) {
    const ds = archiveDocs_(docs, r.id);
    const live = ds.filter(function (d) { return !d.archived; });
    return { id: r.id, code: r.code, clientName: r.clientName, serviceName: r.serviceName, unit: (units[r.ownerId] || {}).code || '', status: r.status,
      createdAt: r.createdAt, updatedAt: r.updatedAt, docs: live.length, size: live.reduce(function (a, d) { return a + (Number(d.size) || 0); }, 0),
      archiveState: r.archiveState || '', archiveLabel: r.archiveLabel || '', archivedAt: r.archivedAt || '' };
  };
  const reqs = readAll_('Requests');
  return {
    years: archiveYears_(),
    folderUrl: PropertiesService.getScriptProperties().getProperty('BACKUP_FOLDER_ID') ? 'https://drive.google.com/drive/folders/' + PropertiesService.getScriptProperties().getProperty('BACKUP_FOLDER_ID') : '',
    eligible: reqs.filter(function (r) { return archiveEligible_(r, now); }).map(row),
    ready: reqs.filter(function (r) { return r.archiveState === 'siap'; }).map(row),
    archived: reqs.filter(function (r) { return r.archiveState === 'diarsip'; }).map(row).sort(function (a, b) { return Number(b.archivedAt) - Number(a.archivedAt); }).slice(0, 500)
  };
}

function backupRoot_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('BACKUP_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* dibuat ulang */ } }
  let parent = null;
  try { const it = DriveApp.getFileById(ss_().getId()).getParents(); if (it.hasNext()) parent = it.next(); } catch (e) { parent = null; }
  const f = parent ? parent.createFolder('PSCorp - Siap Backup') : DriveApp.createFolder('PSCorp - Siap Backup');
  props.setProperty('BACKUP_FOLDER_ID', f.getId());
  return f;
}
function subFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function safeName_(s) { return String(s || '-').replace(/[\\/:*?"<>|#%]/g, '_').trim().slice(0, 80) || '-'; }

/** Pindahkan file pengajuan ke folder Siap Backup (bertahap agar tidak melewati batas 6 menit). */
function hArchivePrepare_(p, ctx) {
  const t0 = Date.now();
  const ids = (p.ids || []).map(String);
  const done = [], left = [];
  const root = backupRoot_();
  const units = {};
  readAll_('Companies').forEach(function (c) { units[c.id] = c; });
  ids.forEach(function (id) {
    if (Date.now() - t0 > 240000) { left.push(id); return; }
    const r = findBy_('Requests', 'id', id);
    if (!r || !archiveEligible_(r, Date.now())) return;
    const ds = archiveDocs_(readAll_('Documents'), r.id).filter(function (d) { return !d.archived; });
    const u = units[r.ownerId] || {};
    const folder = subFolder_(subFolder_(subFolder_(subFolder_(root, safeName_(u.code || u.name)), Utilities.formatDate(new Date(Number(r.createdAt)), tz_(), 'yyyy')),
      safeName_(r.clientName)), safeName_(r.code));
    ds.forEach(function (d) { try { DriveApp.getFileById(d.fileId).moveTo(folder); } catch (e) { console.warn('pindah ' + d.id + ': ' + e.message); } });
    const info = ['Kode pengajuan : ' + r.code, 'Klien          : ' + r.clientName, 'Layanan        : ' + r.serviceName, 'Unit kerja     : ' + (u.name || ''),
      'Status         : ' + r.status, 'Diajukan       : ' + idDateTime_(r.createdAt) + ' oleh ' + r.createdByName, 'Terakhir       : ' + idDateTime_(r.updatedAt),
      '', 'Dokumen (' + ds.length + '):'].concat(ds.map(function (d) { return ' - ' + d.name + ' (' + Math.round((Number(d.size) || 0) / 1024) + ' KB)'; }));
    folder.createFile('INFO-' + safeName_(r.code) + '.txt', info.join('\r\n'), 'text/plain');
    withLock_(function () {
      const x = findBy_('Requests', 'id', id);
      x.archiveState = 'siap'; update_('Requests', x);
    });
    done.push(id);
  });
  log_(ctx.user.id, 'archive_prepare', done.length + ' pengajuan');
  return { done: done, left: left, folderUrl: 'https://drive.google.com/drive/folders/' + root.getId() };
}

/** Setelah disalin ke harddisk: file di Drive dibuang (ruang kembali), data & riwayat tetap. */
function hArchiveDone_(p, ctx) {
  const label = str_(p.label, 40);
  if (!label) throw err_('Isi label harddisk, mis. HDD-01', 'VALIDATION');
  const t0 = Date.now(), done = [], left = [];
  (p.ids || []).map(String).forEach(function (id) {
    if (Date.now() - t0 > 240000) { left.push(id); return; }
    const r = findBy_('Requests', 'id', id);
    if (!r || r.archiveState !== 'siap') return;
    const ds = archiveDocs_(readAll_('Documents'), r.id).filter(function (d) { return !d.archived; });
    let folder = null;
    ds.forEach(function (d) {
      try { const f = DriveApp.getFileById(d.fileId); const it = f.getParents(); if (it.hasNext()) folder = it.next(); f.setTrashed(true); } catch (e) { /* sudah tidak ada */ }
    });
    if (folder) { try { folder.setTrashed(true); } catch (e) { /* abaikan */ } }
    withLock_(function () {
      ds.forEach(function (d) { const x = findBy_('Documents', 'id', d.id); if (x) { x.archived = label; update_('Documents', x); } });
      const x = findBy_('Requests', 'id', id);
      x.archiveState = 'diarsip'; x.archiveLabel = label; x.archivedAt = Date.now(); update_('Requests', x);
    });
    done.push(id);
  });
  log_(ctx.user.id, 'archive_done', done.length + ' pengajuan · ' + label);
  return { done: done, left: left };
}

/** Batal: file dikembalikan ke folder unit. */
function hArchiveUndo_(p, ctx) {
  const done = [];
  (p.ids || []).map(String).forEach(function (id) {
    const r = findBy_('Requests', 'id', id);
    if (!r || r.archiveState !== 'siap') return;
    const target = unitFolder_(r.ownerId);
    archiveDocs_(readAll_('Documents'), r.id).filter(function (d) { return !d.archived; })
      .forEach(function (d) { try { DriveApp.getFileById(d.fileId).moveTo(target); } catch (e) { /* abaikan */ } });
    withLock_(function () { const x = findBy_('Requests', 'id', id); x.archiveState = ''; update_('Requests', x); });
    done.push(id);
  });
  return { done: done };
}

/** Pengingat bulanan ke Superadmin (dipanggil dari daily). */
function archiveReminder_() {
  if (Utilities.formatDate(new Date(), tz_(), 'd') !== '1') return;
  const now = Date.now(), docs = readAll_('Documents');
  const list = readAll_('Requests').filter(function (r) { return archiveEligible_(r, now); });
  if (!list.length) return;
  const bytes = list.reduce(function (a, r) { return a + archiveDocs_(docs, r.id).reduce(function (b, d) { return b + (Number(d.size) || 0); }, 0); }, 0);
  notifyUsers_(usersWhere_(function (u) { return u.role === 'superadmin'; }), 'Arsip bulanan',
    list.length + ' pengajuan (' + (bytes / 1073741824).toFixed(1) + ' GB) siap dipindah ke harddisk backup.', 'archive');
}

/* ---------- foto profil ---------- */
function hProfilePhoto_(p, ctx) {
  const data = String(p.data || '');
  if (data && (data.length > 40000 || !/^data:image\/(webp|png|jpeg);base64,/.test(data))) throw err_('Foto tidak valid atau terlalu besar', 'VALIDATION');
  withLock_(function () {
    const row = findBy_('Avatars', 'userId', ctx.user.id);
    if (row) { row.data = data; row.updatedAt = Date.now(); update_('Avatars', row); }
    else insert_('Avatars', { userId: ctx.user.id, data: data, updatedAt: Date.now() });
  });
  return { photo: data };
}
function avatarOf_(userId) { const r = findBy_('Avatars', 'userId', userId); return r ? String(r.data || '') : ''; }
