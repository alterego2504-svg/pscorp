/**
 * Remote.gs — "remote workspace": Direktur Unit Usaha (untuk akun Marketing/Admin UU di perusahaannya
 * dan anak perusahaannya) serta Superadmin (semua akun) bisa masuk ke ruang kerja akun lain dan bertindak
 * atas namanya. Selama remote berlangsung pemilik akun diblokir sementara dan mendapat notifikasi.
 * Setiap tindakan tercatat sebagai "Nama (oleh Direktur/Superadmin)".
 */
const REMOTE_IDLE_MS = 30 * 60 * 1000;     // kunci berakhir sendiri bila 30 menit tidak ada aktivitas
const REMOTE_BLOCKED = ['auth.changePassword', 'profile.photo', 'remote.targets', 'remote.start', 'session.list', 'session.revoke', 'user.resetPassword', 'user.save', 'user.sign', 'user.sign.get', 'event.scan'];

function remoteChildren_(companyId) {
  return [companyId].concat(readAll_('Companies').filter(function (c) { return c.parentId === companyId; }).map(function (c) { return c.id; }));
}

/** Akun yang boleh di-remote oleh pengguna ini. */
function remoteAllowed_(actor, target) {
  if (!target || target.id === actor.id || target.status !== 'active') return false;
  if (actor.role === 'superadmin') return target.role !== 'superadmin' && R_PST.indexOf(target.role) < 0;   // akun Unit Pusat (keuangan) tidak bisa dibuka Superadmin
  if (actor.role === 'dir_uu') return ['marketing', 'admin_uu'].indexOf(target.role) >= 0 && remoteChildren_(actor.companyId).indexOf(target.companyId) >= 0;
  if (actor.role === 'dir_uk') return target.role === 'marketing_uk' && target.companyId === actor.companyId;
  return false;
}

function hRemoteTargets_(p, ctx) {
  const now = Date.now();
  return readAll_('Users').filter(function (u) { return remoteAllowed_(ctx.user, u); }).map(function (u) {
    const busy = u.remoteBy && Number(u.remoteUntil) > now;
    return Object.assign(pubUser_(u), { photo: avatarOf_(u.id), remoteBy: busy ? u.remoteName : '', remoteMine: busy && u.remoteBy === ctx.user.id });
  }).sort(function (a, b) { return (a.companyName + a.name).localeCompare(b.companyName + b.name); });
}

function hRemoteStart_(p, ctx) {
  const actor = ctx.user;
  const m = ctx.meta || {};
  const res = withLock_(function () {
    const t = getUser_(str_(p.userId, 40));
    if (!remoteAllowed_(actor, t)) throw err_('Akun ini tidak bisa Anda buka', 'FORBIDDEN');
    const now = Date.now();
    if (t.remoteBy && Number(t.remoteUntil) > now && t.remoteBy !== actor.id) throw err_('Akun ini sedang dibuka oleh ' + t.remoteName, 'VALIDATION');
    ensureHeader_('Users'); ensureHeader_('Sessions');
    if (t.remoteToken) { const old = findBy_('Sessions', 'token', t.remoteToken); if (old && !isTrue_(old.revoked)) revokeSession_(old); }
    const sess = {
      token: newToken_(), userId: t.id, createdAt: now, expiresAt: now + 12 * 3600 * 1000, lastSeen: now,
      platform: str_(m.platform || 'web', 20), device: 'remote', ua: str_(m.ua, 200), revoked: false, actorId: actor.id, actorName: actor.name
    };
    insert_('Sessions', sess);
    t.remoteBy = actor.id; t.remoteName = actor.name; t.remoteUntil = now + REMOTE_IDLE_MS; t.remoteToken = sess.token;
    update_('Users', t);
    // sesi pemilik akun yang sedang terbuka langsung terkunci (cache sesi dibuang)
    activeSessions_().filter(function (s) { return s.userId === t.id && s.token !== sess.token; })
      .forEach(function (s) { CacheService.getScriptCache().remove('s_' + s.token); });
    log_(actor.id, 'remote_start', t.id + ' ' + t.username);
    return { token: sess.token, target: t };
  });
  notifyUsers_([res.target.id], 'Akun Anda sedang dibuka', actor.name + ' membuka ruang kerja Anda melalui remote workspace. Akun Anda terkunci sementara sampai selesai.', '');
  const pub = pubUser_(res.target);
  pub.remote = { actorName: actor.name, until: Number(res.target.remoteUntil) };
  return { token: res.token, user: pub };
}

function extendRemote_(userId, token) {
  withLock_(function () {
    const u = getUser_(userId);
    if (u && u.remoteToken === token) { u.remoteUntil = Date.now() + REMOTE_IDLE_MS; update_('Users', u); }
  });
}

function hRemoteStop_(p, ctx) {
  if (!ctx.session.actorId) return true;
  const t = withLock_(function () {
    const s = findBy_('Sessions', 'token', ctx.token);
    if (s) revokeSession_(s);
    const u = getUser_(ctx.user.id);
    if (u && u.remoteToken === ctx.token) { u.remoteBy = ''; u.remoteName = ''; u.remoteUntil = ''; u.remoteToken = ''; update_('Users', u); }
    log_(ctx.session.actorId, 'remote_stop', ctx.user.id);
    return u;
  });
  if (t) notifyUsers_([t.id], 'Akun Anda bisa dipakai kembali', ctx.session.actorName + ' telah selesai menggunakan remote workspace.', '');
  return true;
}
