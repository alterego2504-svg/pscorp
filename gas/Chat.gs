/**
 * Chat.gs — Diskusi per pengajuan (req) dan pesanan Unit Support (so).
 * Disimpan di spreadsheet modul (tabel Chats), bukan spreadsheet utama.
 * Tidak ada polling: pesan dimuat saat tab Diskusi dibuka; notifikasi push memicu penyegaran.
 */
const CHAT_MAX = 2000;

function chatReady_() { if (!moduleReady_()) throw err_('Diskusi belum tersedia: spreadsheet modul belum diatur oleh Superadmin.', 'MODULE_DB'); }

/** Sumber diskusi + siapa saja yang terlibat. Melempar galat bila tidak boleh melihat. */
function chatRef_(u, kind, refId) {
  if (kind === 'req') {
    const r = getVisibleRequest_(u, str_(refId, 40));
    const p = parties_(r);
    const base = [].concat(p.sender, p.senderAdmins, p.senderDir, p.owner, p.ownerDir);
    return { kind: 'req', id: r.id, ownerId: r.ownerId, title: r.clientName + ' · ' + r.serviceName, link: 'chat/req/' + r.id,
      notify: [].concat(p.sender, p.owner), people: base, closed: [ST.TOLAK, ST.BATAL, ST.NONAKTIF].indexOf(r.status) >= 0 };
  }
  if (kind === 'so') {
    const o = getVisibleOrder_(u, str_(refId, 40));
    const adm = supportAdmins_(o.supportId);
    const base = [o.requesterId].concat(adm, o.assigneeId ? [o.assigneeId] : []).filter(String);
    return { kind: 'so', id: o.id, ownerId: o.supportId, title: (o.code || 'Pesanan') + ' · ' + (o.serviceName || ''), link: 'chat/so/' + o.id,
      notify: base, people: base, closed: o.status === SO.CANCEL };
  }
  throw err_('Jenis diskusi tidak dikenal', 'VALIDATION');
}

function chatRows_(kind, refId) {
  return readAll_('Chats').filter(function (m) { return m.kind === kind && m.refId === refId; })
    .sort(function (a, b) { return (Number(a.createdAt) - Number(b.createdAt)) || (a._row - b._row); });
}
function chatOut_(m) {
  const gone = isTrue_(m.deleted);
  return { id: m.id, userId: m.userId, userName: m.userName, userRole: m.userRole, text: gone ? '' : clean_(m.text), deleted: gone,
    docIds: gone ? [] : String(m.docIds || '').split(',').filter(String), mentions: String(m.mentions || '').split(',').filter(String), createdAt: Number(m.createdAt) };
}
/** Jumlah pesan (untuk lencana tab Diskusi di detail). Tidak pernah menggagalkan detail. */
function chatCount_(kind, refId) {
  try { if (!moduleReady_()) return 0; return chatRows_(kind, refId).length; } catch (e) { return 0; }
}
function personOut_(id, users, comps) {
  const u = users[id]; if (!u) return null;
  const c = comps[u.companyId];
  return { id: u.id, name: u.name, role: u.role, roleLabel: (ROLE_INFO[u.role] || {}).label || u.role, unit: c ? c.name : '' };
}

function hChatList_(p, ctx) {
  chatReady_();
  const u = ctx.user, ref = chatRef_(u, p.kind, p.refId);
  const rows = chatRows_(ref.kind, ref.id);
  const users = {}; readAll_('Users').forEach(function (x) { users[x.id] = x; });
  const comps = {}; readAll_('Companies').forEach(function (c) { comps[c.id] = c; });
  const ids = []; ref.people.concat(rows.map(function (m) { return m.userId; })).forEach(function (id) { if (id && ids.indexOf(id) < 0 && users[id] && users[id].status === 'active') ids.push(id); });
  const docIdSet = {}; rows.forEach(function (m) { String(m.docIds || '').split(',').filter(String).forEach(function (d) { docIdSet[d] = 1; }); });
  const docs = Object.keys(docIdSet).length ? readAll_('Documents').filter(function (d) { return docIdSet[d.id]; }).map(docOut_) : [];
  return {
    msgs: rows.map(chatOut_), docs: docs, closed: ref.closed,
    people: ids.filter(function (id) { return id !== u.id; }).map(function (id) { return personOut_(id, users, comps); }).filter(Boolean)
  };
}

function hChatSend_(p, ctx) {
  chatReady_();
  const u = ctx.user, ref = chatRef_(u, p.kind, p.refId);
  if (ref.closed) throw err_('Diskusi sudah ditutup karena pengajuan/pesanan tidak aktif', 'VALIDATION');
  const id = /^c[a-z0-9]{6,40}$/.test(String(p.id || '')) ? String(p.id) : uid_('c');
  const text = String(p.text == null ? '' : p.text).replace(/\r/g, '').trim().slice(0, CHAT_MAX);
  const want = (Array.isArray(p.docIds) ? p.docIds : []).slice(0, 10).map(function (x) { return str_(x, 40); });
  let notice = null;
  const out = withLock_(function () {
    const dup = readAll_('Chats').find(function (m) { return m.id === id; });
    if (dup) return chatOut_(dup);
    const owned = readAll_('Documents').filter(function (d) { return want.indexOf(d.id) >= 0 && d.kind === 'chat' && d.uploadedBy === u.id; });
    const docIds = owned.map(function (d) { return d.id; });
    if (!text && !docIds.length) throw err_('Pesan kosong', 'VALIDATION');
    const prev = chatRows_(ref.kind, ref.id);
    const allowed = ref.people.concat(prev.map(function (m) { return m.userId; }));
    const mentions = (Array.isArray(p.mentions) ? p.mentions : []).map(function (x) { return str_(x, 40); })
      .filter(function (x, i, a) { return x && x !== u.id && a.indexOf(x) === i && allowed.indexOf(x) >= 0; });
    const m = { id: id, kind: ref.kind, refId: ref.id, ownerId: ref.ownerId, userId: u.id, userName: u.name, userRole: u.role,
      text: text, docIds: docIds.join(','), mentions: mentions.join(','), createdAt: Date.now(), deleted: '' };
    insert_('Chats', m);
    const body = u.name.split(' ')[0] + ': ' + (text || ('mengirim ' + docIds.length + ' lampiran'));
    const others = ref.notify.concat(prev.map(function (x) { return x.userId; }))
      .filter(function (x, i, a) { return x && x !== u.id && mentions.indexOf(x) < 0 && a.indexOf(x) === i; });
    notice = [[mentions, u.name + ' menyebut Anda', body + ' · ' + ref.title], [others, 'Diskusi baru · ' + ref.title, body]];
    return chatOut_(m);
  });
  if (notice) notice.forEach(function (n) { if (n[0].length) notifyUsers_(n[0], n[1], n[2], ref.link); });
  return out;
}

function hChatDelete_(p, ctx) {
  chatReady_();
  const u = ctx.user;
  return withLock_(function () {
    const m = readAll_('Chats').find(function (x) { return x.id === str_(p.id, 40); });
    if (!m) throw err_('Pesan tidak ditemukan', 'NOT_FOUND');
    if (m.userId !== u.id) throw err_('Hanya pengirim yang bisa menghapus pesannya', 'FORBIDDEN');
    chatRef_(u, m.kind, m.refId);
    m.deleted = 'true'; m.text = '';
    update_('Chats', m);
    return chatOut_(m);
  });
}
