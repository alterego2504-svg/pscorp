/**
 * Auth.gs — login, sesi token, peran, dan manajemen sesi oleh Superadmin.
 */
const ROLE_INFO = {
  superadmin: { label: 'Superadmin', type: '' },
  dir_uu: { label: 'Direktur Unit Usaha', type: 'usaha' },
  marketing: { label: 'Marketing', type: 'usaha' },
  marketing_uk: { label: 'Marketing Unit Kerja', type: 'kerja' },
  admin_uu: { label: 'Admin Finance Unit Usaha', type: 'usaha' },
  dir_uk: { label: 'Direktur Unit Kerja', type: 'kerja' },
  admin_uk: { label: 'Admin Unit Kerja', type: 'kerja' },
  fin_uk: { label: 'Admin Finance Unit Kerja', type: 'kerja' },
  dir_pst: { label: 'Direktur Unit Pusat', type: 'pusat' },
  fin_pst: { label: 'Admin Finance Unit Pusat', type: 'pusat' },
  admin_us: { label: 'Admin Unit Support', type: 'support' },
  team_us: { label: 'Tim Support', type: 'support' },
  kreatif_us: { label: 'Tim Kreatif', type: 'support' },
  ga_uk: { label: 'GA Unit Kerja', type: 'kerja' },
  ga_uu: { label: 'GA Unit Usaha', type: 'usaha' }
};
const SUB_ROLES = ['Messenger', 'Driver', 'Tim Backup'];
const R_PST = ['dir_pst', 'fin_pst'];   // Unit Pusat: hak keduanya sama, hanya beda jabatan
const R_FINANCE = ['admin_uu', 'dir_uu', 'fin_uk', 'admin_uk', 'dir_uk', 'dir_pst', 'fin_pst'];   // pemegang data keuangan
const R_UU = ['dir_uu', 'marketing', 'admin_uu'];
const R_DANA = ['admin_uu', 'fin_uk', 'admin_us', 'dir_uu', 'dir_uk', 'fin_pst', 'dir_pst'];   // Pengajuan Keuangan (update-98)
const R_UK = ['dir_uk', 'admin_uk', 'marketing_uk'];

function hashPw_(pw, salt) {
  let h = String(pw);
  for (let i = 0; i < 300; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + h, Utilities.Charset.UTF_8));
  }
  return h;
}
function newSalt_() { return Utilities.base64Encode(Utilities.getUuid() + Math.random()); }
function newToken_() { return 't' + (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); }
function tempPassword_() {
  const c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += c.charAt(Math.floor(Math.random() * c.length));
  return s;
}

function sessionMs_() { return Math.max(1, Number(getSettings_().sessionDays) || 60) * 86400000; }

function company_(id) { return id ? findBy_('Companies', 'id', id) : null; }
function getUser_(id) { return findBy_('Users', 'id', id); }

function pubUser_(u) {
  const c = company_(u.companyId);
  return {
    id: u.id, username: u.username, name: u.name, email: u.email, role: u.role, roleLabel: (ROLE_INFO[u.role] || {}).label || u.role,
    subRole: u.subRole || '', companyId: u.companyId || '', companyName: c ? c.name : '', companyCode: c ? c.code : '',
    companyType: c ? c.type : '', isParent: c ? !c.parentId : false, status: u.status
  };
}

/** Perusahaan pemberi izin untuk pengajuan dari perusahaan Unit Usaha tertentu (anak → induk). */
function approverCompanyId_(companyId) {
  const c = company_(companyId);
  return c && c.parentId ? c.parentId : companyId;
}

function authenticate_(token) {
  if (!token) throw err_('Silakan login terlebih dahulu', 'AUTH');
  const cache = CacheService.getScriptCache();
  const key = 's_' + token;
  let s = null;
  const c = cache.get(key);
  if (c) s = JSON.parse(c);
  if (!s) s = findBy_('Sessions', 'token', token);
  const now = Date.now();
  if (!s || isTrue_(s.revoked) || Number(s.expiresAt) < now) { cache.remove(key); throw err_('Sesi berakhir, silakan login ulang', 'AUTH'); }
  const u = getUser_(s.userId);
  if (!u || u.status !== 'active') { cache.remove(key); throw err_('Akun tidak aktif', 'AUTH'); }
  if (u.companyId) {
    const co = company_(u.companyId);
    if (!co || co.status === 'disabled') throw err_('Perusahaan Anda dinonaktifkan', 'AUTH');
  }
  // remote workspace: sesi remote hanya berlaku selama kunci aktif; pemilik akun diblokir sementara
  let user = u;
  if (s.actorId) {
    if (u.remoteToken !== token || Number(u.remoteUntil) < now) { cache.remove(key); throw err_('Remote workspace sudah berakhir', 'REMOTE_END'); }
    if (Number(u.remoteUntil) - now < REMOTE_IDLE_MS - 5 * 60 * 1000) extendRemote_(u.id, token);
    user = Object.assign({}, u, { name: u.name + ' (oleh ' + s.actorName + ')', realName: u.name, actorId: s.actorId, actorName: s.actorName });
  } else if (u.remoteBy && Number(u.remoteUntil) > now) {
    const e = err_('Akun Anda sedang dibuka sementara oleh ' + u.remoteName + ' melalui remote workspace. Anda bisa memakai akun lagi setelah selesai.', 'REMOTE_LOCK');
    e.data = { by: u.remoteName, until: Number(u.remoteUntil) };
    throw e;
  }
  if (now - Number(s.lastSeen || 0) > 10 * 60 * 1000) {
    // sliding session: diperpanjang selama aplikasi dipakai
    const row = findBy_('Sessions', 'token', token);
    if (row) { row.lastSeen = now; row.expiresAt = now + sessionMs_(); update_('Sessions', row); s = row; }
  }
  cache.put(key, JSON.stringify(s), 300);
  return { user: user, session: s };
}

function revokeSession_(s) {
  s.revoked = true;
  update_('Sessions', s);
  CacheService.getScriptCache().removeAll(['s_' + s.token, 'pollok_' + String(s.device || '').slice(0, 80)]);
}

function activeSessions_() {
  const now = Date.now();
  return readAll_('Sessions').filter(function (s) { return !isTrue_(s.revoked) && Number(s.expiresAt) > now; });
}

function bindDevice_(deviceId, userId, platform, fcm) {
  if (!deviceId) return;
  const d = findBy_('Devices', 'deviceId', deviceId);
  const obj = { deviceId: deviceId, userId: userId, platform: platform || 'web', fcmToken: fcm || (d ? d.fcmToken : ''), updatedAt: Date.now() };
  if (d) { Object.assign(d, obj); update_('Devices', d); } else insert_('Devices', obj);
}

/* ---------- Handlers ---------- */
function hLogin_(p, ctx) {
  const username = str_(p.username, 60).toLowerCase();
  const cache = CacheService.getScriptCache();
  const fk = 'fail_' + username;
  const fails = Number(cache.get(fk) || 0);
  if (fails >= 5) throw err_('Terlalu banyak percobaan gagal. Coba lagi 10 menit lagi.');
  const u = readAll_('Users').find(function (x) { return String(x.username).toLowerCase() === username; });
  if (!u || hashPw_(p.password || '', u.salt) !== u.passHash) {
    cache.put(fk, String(fails + 1), 600);
    throw err_('Username atau password salah');
  }
  if (u.status !== 'active') throw err_('Akun dinonaktifkan. Hubungi Superadmin.');
  cache.remove(fk);
  const set = getSettings_();
  const m = ctx.meta || {};
  return withLock_(function () {
    const now = Date.now();
    const sess = {
      token: newToken_(), userId: u.id, createdAt: now, expiresAt: now + sessionMs_(), lastSeen: now,
      platform: str_(m.platform || 'web', 20), device: str_(m.device, 80), ua: str_(m.ua, 200), revoked: false
    };
    insert_('Sessions', sess);
    const max = Number(set.maxSessions || 0);
    if (max > 0) {
      activeSessions_().filter(function (s) { return s.userId === u.id; })
        .sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); })
        .slice(max).forEach(revokeSession_);
    }
    if (m.device) { bindDevice_(m.device, u.id, m.platform, m.fcm); CacheService.getScriptCache().remove('pollok_' + str_(m.device, 80)); }
    log_(u.id, 'login', sess.platform + ' ' + sess.device);
    return { token: sess.token, user: Object.assign(pubUser_(u), { keu: billOn_(u), dana: danaOn_(u) }) };
  });
}

function hLogout_(p, ctx) {
  withLock_(function () {
    const s = findBy_('Sessions', 'token', ctx.token);
    if (s) revokeSession_(s);
    const dev = ctx.meta && ctx.meta.device;
    if (dev) {
      const d = findBy_('Devices', 'deviceId', dev);
      if (d && d.userId === ctx.user.id) { d.userId = ''; d.updatedAt = Date.now(); update_('Devices', d); }
    }
  });
  return true;
}

function hChangePassword_(p, ctx) {
  let u = getUser_(ctx.user.id);
  if (hashPw_(p.oldPassword || '', u.salt) !== u.passHash) throw err_('Password lama salah');
  if (String(p.newPassword || '').length < 6) throw err_('Password baru minimal 6 karakter');
  withLock_(function () {
    u = getUser_(ctx.user.id);
    u.salt = newSalt_(); u.passHash = hashPw_(p.newPassword, u.salt); u.updatedAt = Date.now();
    update_('Users', u);
    activeSessions_().filter(function (s) { return s.userId === u.id && s.token !== ctx.token; }).forEach(revokeSession_);
  });
  log_(u.id, 'change_password', '');
  return true;
}

/* ---------- Superadmin: sesi ---------- */
function hSessionList_(p, ctx) {
  const users = {};
  readAll_('Users').forEach(function (u) { users[u.id] = u; });
  return activeSessions_().map(function (s) {
    const u = users[s.userId] || {};
    return {
      sid: String(s.token).slice(0, 14), userId: s.userId, username: u.username || '?', name: u.name || '', role: (ROLE_INFO[u.role] || {}).label || '',
      platform: s.platform, device: s.device, ua: s.ua, createdAt: s.createdAt, lastSeen: s.lastSeen, expiresAt: s.expiresAt, current: s.token === ctx.token
    };
  }).sort(function (a, b) { return Number(b.lastSeen) - Number(a.lastSeen); });
}

function hSessionRevoke_(p, ctx) {
  return withLock_(function () {
    let n = 0;
    activeSessions_().forEach(function (s) {
      const hit = (p.sid && String(s.token).indexOf(p.sid) === 0) || (p.userId && s.userId === p.userId) || (p.all && s.token !== ctx.token);
      if (hit) { revokeSession_(s); n++; }
    });
    log_(ctx.user.id, 'session_revoke', JSON.stringify(p));
    return { revoked: n };
  });
}
