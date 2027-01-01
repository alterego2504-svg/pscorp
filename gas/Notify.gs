/**
 * Notify.gs — notifikasi in-app, push Android (FCM HTTP v1, gratis), dan antrean ringan untuk tray Windows.
 * Script Property: FCM_SERVICE_ACCOUNT = isi file JSON service account Firebase.
 */
const NOTIF_MAX = 50;   // isi lonceng per akun
/** update-96: lonceng berisi paling banyak NOTIF_MAX per akun; yang ke-51 menimpa yang tertua (tidak perlu menghapus baris, jadi tetap cepat). */
function notifPut_(items) {
  if (!items.length) return;
  try {
    withLock_(function () {
      const sh = sheet_('Notifications'), by = {}, add = [], drop = [];
      const want = {}; items.forEach(function (n) { want[n.userId] = 1; });
      readAll_('Notifications').forEach(function (r) { if (want[r.userId]) (by[r.userId] = by[r.userId] || []).push(r); });
      items.forEach(function (n) {
        const mine = (by[n.userId] = by[n.userId] || []);
        if (mine.length < NOTIF_MAX) { add.push(n); return; }
        mine.sort(notifOld_);
        sh.getRange(mine[0]._row, 1, 1, SHEETS.Notifications.length).setValues([rowValues_('Notifications', n)]);
        mine.splice(1, mine.length - NOTIF_MAX).forEach(function (r) { drop.push(r); });   // kelebihan dari sebelum ada batas
      });
      bust_('Notifications');
      if (drop.length) deleteRows_('Notifications', drop);
      insertMany_('Notifications', add);
    });
  } catch (e) { if (e.code !== 'BUSY') throw e; items.forEach(function (n) { insert_('Notifications', n); }); }   // server padat: tetap masuk, dirapikan malam harinya
}
function notifOld_(a, b) { return Number(a.createdAt) - Number(b.createdAt) || a._row - b._row; }
/** Harian: rapikan akun yang isinya masih lebih dari batas. */
function notifTrim_() {
  const by = {}, drop = [];
  readAll_('Notifications').forEach(function (r) { (by[r.userId] = by[r.userId] || []).push(r); });
  Object.keys(by).forEach(function (k) { const l = by[k]; if (l.length > NOTIF_MAX) { l.sort(notifOld_); drop.push.apply(drop, l.slice(0, l.length - NOTIF_MAX)); } });
  if (drop.length) deleteRows_('Notifications', drop);
  return drop.length;
}
function notifyUsers_(userIds, title, body, link) {
  const ids = (userIds || []).filter(function (x, i, a) { return x && a.indexOf(x) === i; });
  if (!ids.length) return 0;
  const now = Date.now();
  const items = ids.map(function (uid) { return { id: uid_('n'), userId: uid, title: str_(title, 150), body: str_(body, 400), link: link || '', read: false, createdAt: now }; });
  notifPut_(items);
  // antrean cache per pengguna → endpoint poll tray tidak perlu membuka Spreadsheet
  const c = CacheService.getScriptCache();
  items.forEach(function (n) {
    let q = [];
    try { q = JSON.parse(c.get('nq_' + n.userId) || '[]'); } catch (e) { q = []; }
    q.push({ id: n.id, title: n.title, body: n.body, link: n.link, createdAt: n.createdAt });
    c.put('nq_' + n.userId, JSON.stringify(q.slice(-20)), 21600);
  });
  try { sendFcm_(ids, title, body, link); } catch (e) { console.warn('FCM gagal: ' + e.message); }
  return ids.length;
}

function b64url_(s) { return Utilities.base64EncodeWebSafe(s, Utilities.Charset.UTF_8).replace(/=+$/, ''); }

function fcmConfig_() {
  const raw = PropertiesService.getScriptProperties().getProperty('FCM_SERVICE_ACCOUNT');
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

function fcmAccessToken_(sa) {
  const cache = CacheService.getScriptCache();
  const c = cache.get('fcm_at');
  if (c) return c;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url_(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url_(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = Utilities.base64EncodeWebSafe(Utilities.computeRsaSha256Signature(head + '.' + claim, sa.private_key)).replace(/=+$/, '');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig }
  });
  const j = JSON.parse(res.getContentText());
  if (!j.access_token) throw new Error('Token FCM gagal: ' + res.getContentText());
  cache.put('fcm_at', j.access_token, 3000);
  return j.access_token;
}

function sendFcm_(userIds, title, body, link) {
  const sa = fcmConfig_();
  if (!sa) return 0;
  const devices = readAll_('Devices').filter(function (d) { return d.fcmToken && d.platform === 'android' && userIds.indexOf(d.userId) >= 0; });
  if (!devices.length) return 0;
  const at = fcmAccessToken_(sa);
  const url = 'https://fcm.googleapis.com/v1/projects/' + sa.project_id + '/messages:send';
  const res = UrlFetchApp.fetchAll(devices.map(function (d) {
    return {
      url: url, method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + at },
      payload: JSON.stringify({ message: { token: d.fcmToken, notification: { title: title, body: body },
        data: { go: link || 'notif', title: String(title), body: String(body) },
        android: { priority: 'HIGH', notification: { channel_id: 'pscorp_default', sound: 'default' } } } })
    };
  }));
  res.forEach(function (r, i) {
    const code = r.getResponseCode();
    if (code === 404 || (code === 400 && /UNREGISTERED|INVALID_ARGUMENT/.test(r.getContentText()))) {
      const d = findBy_('Devices', 'deviceId', devices[i].deviceId);
      if (d) { d.fcmToken = ''; update_('Devices', d); }
    }
  });
  return devices.length;
}

/* ---------- Handlers ---------- */
function notifsOf_(uid, since) {
  return readAll_('Notifications').filter(function (n) { return n.userId === uid && Number(n.createdAt) > (since || 0); })
    .sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt) || b._row - a._row; }).slice(0, NOTIF_MAX)
    .map(function (n) { return { id: n.id, title: n.title, body: n.body, link: n.link, read: isTrue_(n.read), createdAt: n.createdAt }; });
}

function hNotifRead_(p, ctx) {
  withLock_(function () {
    readAll_('Notifications').forEach(function (n) {
      if (n.userId === ctx.user.id && !isTrue_(n.read) && (p.all || (p.ids || [p.id]).indexOf(n.id) >= 0)) { n.read = true; update_('Notifications', n); }
    });
  });
  CacheService.getScriptCache().remove('nq_' + ctx.user.id);
  return true;
}

function hNotifTest_(p, ctx) {
  notifyUsers_([ctx.user.id], 'Tes notifikasi 🔔', 'Jika ini muncul di HP/tray, notifikasi native berjalan.', 'notif');
  return { fcm: !!fcmConfig_() };
}

/** GET ?api=poll&device=…&since=… (tray Windows). Tidak membuka Spreadsheet selama cache tersedia. */
/** update-61: notifikasi tray hanya untuk perangkat yang sesinya masih aktif (cache 5 menit agar polling tetap ringan). */
function pollSessionOk_(deviceId, userId) {
  const c = CacheService.getScriptCache(), k = 'pollok_' + String(deviceId).slice(0, 80);
  const hit = c.get(k);
  if (hit) return hit === userId;
  const now = Date.now();
  const ok = readAll_('Sessions').some(function (s) { return s.device === deviceId && s.userId === userId && !isTrue_(s.revoked) && Number(s.expiresAt) > now; });
  c.put(k, ok ? userId : '-', 300);
  return ok;
}
function pollDevice_(deviceId, since) {
  const now = Date.now();
  if (!deviceId) return { ok: false, error: 'device kosong' };
  const d = findBy_('Devices', 'deviceId', deviceId);
  if (!d || !d.userId || !pollSessionOk_(deviceId, d.userId)) return { ok: true, bound: false, items: [], v: dataVersion_(), now: now };
  let q = [];
  try { q = JSON.parse(CacheService.getScriptCache().get('nq_' + d.userId) || '[]'); } catch (e) { q = []; }
  return { ok: true, bound: true, items: q.filter(function (n) { return Number(n.createdAt) > since; }), v: dataVersion_(), now: now };
}
