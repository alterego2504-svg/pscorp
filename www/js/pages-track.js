/* PSCorp — Tracking (pengajuan & pesanan support), detail, Dashboard, MyTask, Notifikasi, Akun, Login. */
'use strict';
var REQ_STATUSES = ['Pemberkasan', 'Proses', 'Hold', 'Kembali Proses', 'Selesai', 'Tidak Aktif', 'Dibatalkan'];
var SO_STATUSES = ['Menunggu', 'Terjadwal', 'Berjalan', 'Selesai', 'Dibatalkan'];

function canSeeSupportTab() { return ['marketing', 'admin_uu', 'dir_uu', 'admin_uk', 'dir_uk', 'superadmin', 'marketing_uk'].indexOf(role()) >= 0; }
/** Penanda ringan dalam HARI KERJA: pemeriksaan / Persetujuan Direktur melewati batas (Pengaturan → slaDays). */
function slaLate(r) {
  if (!r || r.pending) return null;
  var lim = Number(DB.cfg && DB.cfg.slaDays) || 3, now = Date.now(), w;
  if (r.status === 'Pemberkasan' && !r.checkDone && (w = HOL.workDays(r.createdAt, now, r.ownerId)) > lim) return { kind: 'check', days: Math.floor(w), label: 'Belum diperiksa' };
  if (r.needsApproval && (w = HOL.workDays(r.lengkapAt || r.updatedAt || r.createdAt, now, r.approverId)) > lim) return { kind: 'approve', days: Math.floor(w), label: 'Menunggu persetujuan' };
  return null;
}
function reqBadge(r) {
  var extra = '';
  var late = slaLate(r);
  if (late) extra += ' <span class="st sla" title="' + late.label + ' lebih dari ' + (Number(DB.cfg && DB.cfg.slaDays) || 3) + ' hari kerja">' + ic('clock', 'sm') + ' ' + late.days + ' hari kerja</span>';
  if (r.needsApproval) extra = ' <span class="st st-Menunggu">' + (r.emergency ? 'Darurat · menunggu persetujuan' : 'Menunggu Persetujuan Direktur') + '</span>';
  else if (r.emergency && !r.dirApproved) extra = ' <span class="st st-Menunggu">Menunggu Persetujuan Direktur</span>';
  return stChip(r.status) + extra;
}

/* ================= Tracking ================= */
var PageTrack = {
  keep: true,
  render: function (v, params) {
    var st = v._st = v._st || { tab: params[0] === 'support' ? 'so' : 'req', status: '', q: '' };
    if (params[0] === 'support') st.tab = 'so';
    var isSo = st.tab === 'so';
    var all = isSo ? orderList() : reqList();
    var q = st.q.toLowerCase();
    var list = all.filter(function (x) {
      return (!st.status || x.status === st.status) &&
        (!q || [x.code, x.clientName, x.serviceName, x.createdByName, x.requesterName, x.fromArea, x.toArea].join(' ').toLowerCase().indexOf(q) >= 0);
    });
    var statuses = isSo ? SO_STATUSES : REQ_STATUSES;
    v.innerHTML = '' +
      (canSeeSupportTab() ? '<div class="chips nobox"><button class="chip' + (!isSo ? ' on' : '') + '" data-t="req" type="button">' + ic('clipboard', 'sm') + ' Layanan</button><button class="chip' + (isSo ? ' on' : '') + '" data-t="so" type="button">' + ic('truck', 'sm') + ' Support</button></div>' : '') +
      '<div class="search mb">' + ic('search') + '<input id="q" type="search" placeholder="Cari kode, klien, layanan…" value="' + esc(st.q) + '"></div>' +
      '<div class="chips"><button class="chip' + (!st.status ? ' on' : '') + '" data-s="" type="button">Semua (' + all.length + ')</button>' +
      statuses.map(function (s) { var n = all.filter(function (x) { return x.status === s; }).length; return n ? '<button class="chip' + (st.status === s ? ' on' : '') + '" data-s="' + s + '" type="button">' + s + ' (' + n + ')</button>' : ''; }).join('') + '</div>' +
      '<div class="card">' + (list.length ? '<div class="list">' + list.map(function (x) {
        var c = comp(isSo ? x.supportId : x.ownerId) || {};
        return '<div class="li' + (x.pending ? ' pending' : '') + '" data-go="' + (isSo ? 'so/' : 'req/') + esc(x.id) + '"><div class="ic">' + ic(isSo ? 'truck' : 'clipboard') + '</div>' +
          '<div class="grow"><div class="t">' + esc(isSo ? x.serviceName + (x.clientName ? ' · ' + x.clientName : '') : x.clientName) + '</div>' +
          '<div class="s">' + esc(c.code || '') + ' · ' + esc(isSo ? x.fromArea + ' → ' + x.toArea + ' · ' + fmtIso(x.schedDate) + ' ' + x.schedTime : x.serviceName + (x.summary ? ' · ' + x.summary : '')) + '</div>' +
          '<div class="xs muted">' + esc(x.code) + ' · ' + fmtDate(x.createdAt) + ' · ' + esc(isSo ? x.requesterName : x.createdByName) + '</div></div>' +
          '<div style="text-align:right">' + (isSo ? stChip(x.status) : reqBadge(x)) + '</div></div>';
      }).join('') + '</div>' : emptyHtml('clipboard', 'Belum ada data')) + '</div>';
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageTrack.render(v, []); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    v.onclick = function (e) {
      var t = e.target.closest('[data-t],[data-s],[data-go]'); if (!t) return;
      if (t.dataset.t) { st.tab = t.dataset.t; st.status = ''; PageTrack.render(v, []); }
      else if (t.dataset.s !== undefined) { st.status = t.dataset.s; PageTrack.render(v, []); }
      else if (t.dataset.go.indexOf('tmp_') < 0) Router.go(t.dataset.go);
    };
  }
};

/* ================= Hapus permanen (Superadmin) ================= */
function purgeDialog(d, btn) {
  busy(btn, true);
  API.call('req.purge', { id: d.id, dry: true }).then(function (x) {
    busy(btn, false);
    var code = el('input', { placeholder: 'Ketik kode pengajuan di sini', autocomplete: 'off', autocapitalize: 'characters', spellcheck: false });
    var why = el('input', { placeholder: 'mis. Data uji coba', maxlength: 300 });
    var body = el('div', null,
      el('div', { class: 'note dz-note' }, icEl('alert', 'sm'), ' Tindakan ini ', el('b', null, 'tidak bisa dibatalkan'), ' dari aplikasi.'),
      el('div', { class: 'list mt' }, el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'grow' },
        el('div', { class: 't' }, x.code + ' · ' + (x.clientName || '-')),
        el('div', { class: 's' }, x.serviceName + ' · ' + x.status + ' · dibuat ' + (x.createdByName || '-') + ', ' + fmtDate(x.createdAt))))),
      el('div', { class: 'b mt', style: 'font-size:12px' }, 'Yang ikut terhapus:'),
      el('ul', { class: 'sm', style: 'margin:4px 0 0;padding-left:18px;line-height:1.7' },
        el('li', null, 'Riwayat aktivitas: ' + x.history + ' catatan'),
        el('li', null, 'Dokumen: ' + x.documents + ' file → dipindah ke Sampah Google Drive (bisa dipulihkan 30 hari)'),
        el('li', null, 'Checklist & surat formulir: ' + x.checklist),
        el('li', null, 'Permintaan dokumen: ' + x.docRequests),
        el('li', null, 'Siklus Monitoring: ' + x.cycles),
        el('li', null, 'Informasi terkait: ' + x.infos),
        el('li', null, 'Notifikasi terkait: ' + x.notifications)),
      el('div', { class: 'fld mt' }, el('label', { class: 'lbl' }, 'Alasan (wajib)'), why),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Ketik ', el('b', null, x.code), ' untuk konfirmasi'), code));
    var close = modal({ title: 'Hapus permanen pengajuan?', body: body, actions: [{ label: 'Batal' }, { label: 'Hapus permanen', cls: 'btn-dz', onClick: function (c, ev) {
      var b = ev.currentTarget; busy(b, true);
      API.call('req.purge', { id: d.id, code: code.value.trim(), reason: why.value.trim() }).then(function () {
        c(); delete DB.requests[d.id]; LS.del('det_' + d.id); changed('requests');
        toast('Pengajuan ' + x.code + ' dihapus permanen', 'ok');
        Router.go('track'); Sync.run().catch(function () {});
      }).catch(function (e) { busy(b, false); check(); toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
    } }] });
    var ok = $$('#modalRoot .mback:last-child .mact .btn').pop();
    function check() { ok.disabled = !(code.value.trim() === x.code && why.value.trim()); }
    code.oninput = check; why.oninput = check; check();
  }).catch(function (e) { busy(btn, false); toast(e.network ? 'Butuh sinyal untuk menghapus' : e.message, 'err'); });
}

/* ================= Koreksi Superadmin ================= */
var FIX_EDITABLE = ['Pemberkasan', 'Proses', 'Hold', 'Kembali Proses'];
function fixButtons(d) {
  var out = [], b = function (icon, label, fn) { return el('button', { class: 'btn sm', type: 'button', onclick: function (ev) { fn(d, ev.currentTarget); } }, icEl(icon, 'sm'), ' ' + label); };
  if (FIX_EDITABLE.indexOf(d.status) >= 0) out.push(b('edit', 'Ubah isian layanan…', fixAnswersDlg));
  if (d.status === 'Dibatalkan') out.push(b('history', 'Pulihkan dari Dibatalkan…', fixStatusDlg));
  if (d.status === 'Selesai') out.push(b('history', 'Batalkan status Selesai…', fixStatusDlg));
  return out;
}
function fixDone(d, res, msg) {
  if (res) { DB.requests[d.id] = Object.assign(DB.requests[d.id] || {}, res); changed('requests'); }
  LS.del('det_' + d.id);
  toast(msg, 'ok');
  if (Router.cur) Router.paint(Router.cur);
  Sync.run().catch(function () {});
}
function fixErr(btn, e) { busy(btn, false); toast(e.network ? 'Butuh sinyal untuk koreksi' : e.message, 'err'); }
function fixAnswersDlg(d, btn) {
  var s = svcById(d.serviceId);
  if (!s) return toast('Layanan pengajuan ini tidak ditemukan', 'err');
  var init = {};
  (d.answers || []).forEach(function (a) { if (a.type !== 'section') init[a.id] = a.value; });
  // isian file tidak dikoreksi di sini (tetap file lama)
  var fields = (s.fields || []).map(function (f) { return f.type === 'file' ? { id: f.id, type: 'info', label: f.label, help: 'File tidak diubah lewat koreksi.' } : f; });
  var wrap = el('div', { class: 'fix-form' }), form = renderForm(fields, wrap, { initial: init, uid: 'fx' + d.id });
  modal({ title: 'Ubah isian layanan', sticky: true, body: el('div', null,
    el('div', { class: 'note warn', style: 'margin-bottom:12px;padding:10px 12px' }, d.code + ' · ' + d.serviceName + '. Hanya untuk membetulkan salah pilih/isi; layanan tidak bisa diganti.'), wrap),
    actions: [{ label: 'Batal' }, { label: 'Simpan koreksi', cls: 'primary', onClick: function (close, ev) {
      var v = form.validate(); if (!v.ok) return toast('Periksa isian yang ditandai', 'err');
      var b = ev.currentTarget; busy(b, true);
      API.call('req.fix', { id: d.id, act: 'answers', answers: form.values() }).then(function (res) { close(); fixDone(d, res, 'Isian dikoreksi'); })
        .catch(function (e) { if (e.data && e.data.errors) form.showErrors(e.data.errors); fixErr(b, e); });
    } }] });
}
function fixStatusDlg(d, btn) {
  busy(btn, true);
  API.call('req.fix', { id: d.id, act: 'info' }).then(function (x) {
    busy(btn, false);
    var restore = d.status === 'Dibatalkan';
    if (!restore && !x.can.unfinish) return toast('Tidak bisa dikoreksi: ' + (x.unfinishWhy || ''), 'err');
    var to = restore ? x.restoreTo : x.unfinishTo;
    var msg = restore ? 'Pengajuan ' + d.code + ' kembali ke status "' + to + '", seolah tidak pernah dibatalkan. Catatan pembatalan dihapus dari riwayat.'
      : 'Pengajuan ' + d.code + ' kembali ke status "' + to + '". Catatan "Selesai" dan siklus berikutnya yang tercatat ikut dihapus.';
    confirmDlg(msg, restore ? 'Pulihkan' : 'Batalkan Selesai', { title: restore ? 'Pulihkan dari Dibatalkan' : 'Batalkan status Selesai', danger: false }).then(function (ok) {
      if (!ok) return;
      busy(btn, true);
      API.call('req.fix', { id: d.id, act: restore ? 'restore' : 'unfinish' }).then(function (res) {
        if (!restore && DB.cycles) { DB.cycles = DB.cycles.filter(function (y) { return y.requestId !== d.id; }); changed('cycles'); }
        fixDone(d, res, 'Status dikoreksi: ' + to);
      }).catch(function (e) { fixErr(btn, e); });
    });
  }).catch(function (e) { fixErr(btn, e); });
}

/* ================= Detail pengajuan ================= */
var PageRequest = {
  render: function (v, params) {
    var id = params[0], cached = LS.get('det_' + id, null), row = DB.requests[id];
    if (cached) PageRequest.paint(v, cached); else if (row) PageRequest.paint(v, Object.assign({ loading: true }, row)); else v.innerHTML = loadingHtml();
    return API.call('req.get', { id: id }).then(function (d) {
      LS.set('det_' + id, d);
      DB.requests[id] = Object.assign(DB.requests[id] || {}, d, { answers: undefined, history: undefined, documents: undefined, checklist: undefined, infos: undefined });
      if (Router.cur && Router.cur.el === v) PageRequest.paint(v, d);
    }).catch(function (e) {
      // sudah dihapus di server: buang juga dari perangkat
      if (!e.network && /tidak ditemukan/i.test(e.message || '') && !(row && row.pending)) {
        delete DB.requests[id]; LS.del('det_' + id); changed('requests');
        v.innerHTML = emptyHtml('alert', 'Pengajuan ini sudah dihapus.');
        return;
      }
      if (!cached && !row) v.innerHTML = emptyHtml('alert', e.message); else toast(e.network ? 'Offline — menampilkan data tersimpan' : e.message, e.network ? '' : 'err');
    });
  },
  paint: function (v, d) {
    var c = comp(d.ownerId) || {}, can = d.can || {};
    v.innerHTML = '';
    var reload = function () { Router.paint(Router.cur); };
    var act = function (act, payload, predict, okMsg) {
      var r = DB.requests[d.id];
      if (r && predict) { Object.assign(r, predict, { pending: true }); changed('requests'); }
      var detail = LS.get('det_' + d.id, null);
      if (detail && predict) { Object.assign(detail, predict, { can: {} }); LS.set('det_' + d.id, detail); PageRequest.paint(v, detail); }
      toast(okMsg || 'Tersimpan', 'ok');
      return Outbox.push('req.act', Object.assign({ id: d.id, act: act }, payload), okMsg || act).then(function (res) {
        DB.requests[d.id] = Object.assign(DB.requests[d.id] || {}, res, { pending: false }); changed('requests');
        if (Router.cur && Router.cur.el === v) reload();
      }).catch(function (e) { toast(e.message, 'err'); if (Router.cur && Router.cur.el === v) reload(); });
    };
    v.append(el('div', { class: 'card' }, el('div', { class: 'between' },
      el('div', null, el('div', { class: 'b', style: 'font-size:19px' }, d.clientName), el('div', { class: 'muted' }, (c.code || c.name || '') + ' · ' + d.serviceName)),
      el('div', { html: reqBadge(d) })), d.loading ? el('div', { class: 'xs muted mt' }, 'Memuat detail…') : null));
    var lay = el('div', { class: 'layout2 mt' }), A = el('div'), B = el('div');
    lay.append(A, B); v.append(lay);
    // data pengajuan
    var ans = d.answers || [];
    if (d.status === 'Dibatalkan' && d.cancel) {
      var cx = d.cancel;
      A.append(el('div', { class: 'note err mt', style: 'padding:10px 12px' },
        el('b', null, 'Dibatalkan' + (cx.side ? ' oleh ' + cx.side : '')), (cx.unit ? ' · ' + cx.unit : '') + (cx.by ? ' · ' + cx.by : ''),
        cx.note ? el('div', { class: 'sm', style: 'margin-top:4px' }, 'Alasan: ' + cx.note) : null));
    }
    if (d.archiveState === 'diarsip') A.append(el('div', { class: 'note mt', html: ic('hdd', 'sm') + ' <b>Berkas diarsipkan ke harddisk</b> (label: ' + esc(d.archiveLabel) + ', ' + fmtDate(d.archivedAt) + '). Data & riwayat tetap tersedia; dokumen hubungi Superadmin.' }));
    else if (d.archiveState === 'siap') A.append(el('div', { class: 'note mt', html: ic('archive', 'sm') + ' Berkas sedang disiapkan untuk backup ke harddisk.' }));
    A.append(el('div', { class: 'card' }, el('h3', null, 'Data pengajuan'),
      el('div', { class: 'list' },
        el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('user') }), el('div', null, el('div', { class: 't' }, d.createdByName), el('div', { class: 's' }, d.companyName || (comp(d.companyId) || {}).name || ''))),
        el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('calendar') }), el('div', null, el('div', { class: 't' }, fmtDate(d.createdAt)), el('div', { class: 's' }, 'Tanggal pengajuan · ' + (d.code || '')))),
        el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('route') }), el('div', null, el('div', { class: 't' }, d.jenis || '-'), el('div', { class: 's' }, d.summary || '-')))),
      ans.length ? el('details', { class: 'mt' }, el('summary', { class: 'b', style: 'cursor:pointer;color:var(--navy)' }, 'Lihat semua jawaban formulir'),
        el('dl', { class: 'kv mt', html: (d.clientAddress ? '<dt>Alamat klien</dt><dd>' + GEO.html(d.clientLoc || d.clientAddress) + '</dd>' : '') + ans.map(function (a) {
          return a.type === 'section' ? '<div class="sec">' + esc(a.label) + '</div>' : '<dt>' + esc(a.label) + '</dt><dd>' + (a.type === 'location' ? GEO.html(a.value) : esc(a.display != null ? a.display : a.value)) + '</dd>';
        }).join('') })) : null));
    // aksi
    var bar = el('div', { class: 'row' });
    if (can.approve) bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('check', 'sm') + ' Beri Persetujuan Direktur', onclick: function () {
      confirmDlg('Beri Persetujuan Direktur untuk memproses ' + d.serviceName + ' · ' + d.clientName + '?', 'Setujui').then(function (ok) {
        if (ok) act('approve', {}, { dirApproved: true, needsApproval: false, status: d.status === 'Pemberkasan' ? 'Proses' : d.status }, 'Persetujuan Direktur diberikan');
      });
    } }));
    if (can.emergency) bar.append(el('button', { class: 'btn soft', type: 'button', html: ic('bolt', 'sm') + ' Proses darurat', onclick: function () {
      formDlg('Proses tanpa Persetujuan Direktur', [{ key: 'note', label: 'Alasan mendesak', type: 'textarea', required: true, help: 'Direktur Unit Usaha tetap harus memberi persetujuan sebelum status bisa Selesai.' }], 'Proses sekarang')
        .then(function (r) { if (r) act('emergency', { note: r.note }, { status: 'Proses', emergency: true }, 'Diproses (darurat)'); });
    } }));
    if (can.hold) bar.append(el('button', { class: 'btn', type: 'button', html: ic('pause', 'sm') + ' Hold', onclick: function () {
      formDlg('Hold pengajuan', [{ key: 'note', label: 'Masalah', type: 'textarea', required: true }], 'Hold').then(function (r) { if (r) act('hold', { note: r.note }, { status: 'Hold' }, 'Di-hold'); });
    } }));
    if (can.resume) bar.append(el('button', { class: 'btn primary', type: 'button', html: ic('play', 'sm') + ' Kembali proses', onclick: function () {
      formDlg('Kembali proses', [{ key: 'note', label: 'Catatan penyelesaian masalah', type: 'textarea' }], 'Lanjutkan').then(function (r) { if (r) act('resume', { note: r.note }, { status: 'Kembali Proses' }, 'Kembali diproses'); });
    } }));
    if (can.finish) bar.append(el('button', { class: 'btn brand', type: 'button', disabled: can.finishBlocked, title: can.finishBlocked ? 'Menunggu Persetujuan Direktur pihak pengaju' : '', html: ic('check', 'sm') + ' Selesai', onclick: function () { finishDlg(d, act, 'finish'); } }));
    if (can.finish && can.finishBlocked) A.append(el('div', { class: 'note warn mt' }, 'Belum bisa Selesai: belum ada Persetujuan Direktur pihak pengaju.'));
    if (can.recordCycle) bar.append(el('button', { class: 'btn soft', type: 'button', html: ic('calendar', 'sm') + ' Catat siklus berikutnya', onclick: function () { finishDlg(d, act, 'cycle.record'); } }));
    if (can.cancel) bar.append(el('button', { class: 'btn danger', type: 'button', html: ic('trash', 'sm') + ' Batalkan', onclick: function () {
      var side = d.ownerId === DB.me.companyId ? 'Unit Kerja' : ((comp(d.companyId) || {}).type === 'kerja' ? 'Pengaju (Unit Kerja)' : 'Unit Usaha');
      formDlg('Batalkan pengajuan', [
        { type: 'note', text: 'Pembatalan bersifat final. Pengajuan tidak bisa dilanjutkan dan harus diajukan ulang. Untuk menghentikan sementara, gunakan Hold.' },
        { key: 'note', label: 'Alasan pembatalan (tercatat: dibatalkan oleh ' + side + ')', type: 'textarea', required: true }], 'Batalkan').then(function (r) {
        if (r) act('cancel', { note: r.note }, { status: 'Dibatalkan', cancel: { side: side, unit: (comp(DB.me.companyId) || {}).name || '', by: DB.me.name, note: r.note } }, 'Pengajuan dibatalkan');
      });
    } }));
    if (bar.children.length) A.prepend(el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', null, 'Tindakan'), bar));
    // checklist: centang = diterima → Lengkap / Perlu Perbaikan / Belum Lengkap (+ alasan wajib selain Lengkap)
    var CK_ST = [['lengkap', 'Lengkap'], ['perbaikan', 'Perlu Perbaikan'], ['belum', 'Belum Lengkap']];
    var ckNorm = function (st) { return st === 'kurang' || st === 'na' ? 'belum' : st; };   // data lama
    var needNote = function (it) { return it.received && (it.status === 'perbaikan' || it.status === 'belum'); };
    var CK_RES = { lengkap: 'Lengkap', perbaikan: 'Perlu Perbaikan', belum: 'Belum Lengkap', layak: 'Lengkap', kurang: 'Perlu Perbaikan' };
    var items = clone(d.checklist || []).map(function (i) { if (i.received === undefined) i.received = !!i.status; i.status = ckNorm(i.status); return i; });
    var cnt = el('span', { class: 'muted' });
    var recount = function () { cnt.textContent = items.filter(function (i) { return i.received; }).length + ' dari ' + items.length + ' diterima'; };
    // pihak pengaju (Unit Usaha) cukup melihat & mengunduh Surat Formulir Checklist; pemeriksaan dikerjakan Unit Kerja
    var reqSide = role() !== 'superadmin' && d.ownerId !== (DB.me && DB.me.companyId);   // sisi pengaju (termasuk Unit Kerja pengaju)
    var ck = el('div', { class: 'card' }, el('div', { class: 'between' }, el('h3', { style: 'margin:0' }, reqSide ? 'Surat Formulir Checklist' : 'Checklist pemeriksaan'), reqSide ? null : cnt));
    recount();
    if (reqSide && !(d.checklists || []).length) ck.append(el('p', { class: 'muted', style: 'margin:10px 0 0' }, d.checkDone ? 'Surat belum tersedia.' : 'Berkas sedang diperiksa oleh unit kerja. Surat akan tersedia di sini setelah pemeriksaan selesai.'));
    if (!reqSide) items.forEach(function (it) {
      var stTxt = function () { return it.received ? ((CK_ST.find(function (x) { return x[0] === it.status; }) || [0, 'Diterima'])[1]) : 'Belum diterima'; };
      if (can.check) {
        var noteIn;
        var syncNote = function () {
          var req = needNote(it);
          noteIn.placeholder = req ? 'Detail / alasan (wajib untuk ' + (it.status === 'perbaikan' ? 'Perlu Perbaikan' : 'Belum Lengkap') + ')' : 'Catatan (opsional)';
          noteIn.classList.toggle('need', req && !String(it.note || '').trim());
        };
        var sel = el('select', { 'aria-label': 'Status ' + it.label, onchange: function (e) { it.status = e.target.value; syncNote(); } }, el('option', { value: '' }, '— Status —'),
          CK_ST.map(function (o) { return el('option', { value: o[0], selected: it.status === o[0] }, o[1]); }));
        var stWrap = el('div', { class: 'ck-st' }, sel);
        var box = el('input', { type: 'checkbox', checked: it.received, onchange: function (e) {
          it.received = e.target.checked; if (!it.received) { it.status = ''; sel.value = ''; } else if (!it.status) { it.status = 'lengkap'; sel.value = 'lengkap'; }
          stWrap.hidden = !it.received; row.classList.toggle('on', it.received); recount(); syncNote();
        } });
        stWrap.hidden = !it.received;
        var row = el('div', { class: 'ck-row' + (it.received ? ' on' : '') },
          el('label', { class: 'ck-head' }, box, el('span', { class: 'b' }, it.label), el('small', { class: 'muted' }, 'Diterima')),
          el('div', { class: 'ck-body' }, stWrap, noteIn = el('input', { class: 'ck-note', value: it.note || '', oninput: function (e) { it.note = e.target.value; syncNote(); } })));
        syncNote();
        ck.append(row);
      } else {
        var tone = !it.received ? 'Dibatalkan' : it.status === 'lengkap' ? 'lengkap' : it.status === 'perbaikan' ? 'Hold' : 'Menunggu';
        ck.append(el('div', { class: 'check-item' }, el('div', { class: 'ic', html: ic(it.received ? 'check' : 'file'), style: 'display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--soft);color:var(--navy);flex:none' }),
          el('div', { class: 'grow' }, el('div', { class: 'b' }, it.label), it.note ? el('div', { class: 'sm muted' }, it.note) : null),
          el('span', { html: (it.received || d.checkDone) ? stChip(tone, stTxt()) : '<span class="muted sm">Belum diperiksa</span>' })));
      }
    });
    if (!items.length && !reqSide) ck.append(el('p', { class: 'muted' }, 'Tidak ada daftar persyaratan untuk layanan ini.'));
    if (can.check) {
      ck.append(el('div', { class: 'row mt' },
        el('button', { class: 'btn soft', type: 'button', onclick: function () { act('check.save', { items: items }, null, 'Checklist disimpan'); } }, 'Simpan'),
        el('button', { class: 'btn primary', type: 'button', html: ic('check', 'sm') + ' Selesaikan pemeriksaan', onclick: function () {
          var lack = items.filter(function (i) { return needNote(i) && !String(i.note || '').trim(); });
          if (lack.length) return toast('Isi detail / alasan untuk "' + lack[0].label + '" (' + (lack[0].status === 'perbaikan' ? 'Perlu Perbaikan' : 'Belum Lengkap') + ')', 'err');
          var miss = items.filter(function (i) { return !i.received || i.status !== 'lengkap'; }).length;
          formDlg('Selesaikan pemeriksaan', [
            { key: 'result', label: 'Hasil pemeriksaan', type: 'select', value: miss ? 'perbaikan' : 'lengkap', options: [['lengkap', 'Lengkap → minta Persetujuan Direktur'], ['perbaikan', 'Perlu Perbaikan'], ['belum', 'Belum Lengkap']] },
            { key: 'note', label: 'Catatan pemeriksa (tampil di surat)', type: 'textarea' }], 'Selesaikan & buat surat').then(function (r) {
            if (!r) return;
            var go = function () { act('check.finish', { items: items, result: r.result, note: r.note }, { checkDone: true, checkResult: r.result, needsApproval: r.result === 'lengkap' && !d.dirApproved }, 'Pemeriksaan selesai — surat checklist (PDF & Word) dibuat'); };
            if (r.result === 'lengkap' && miss) confirmDlg(miss + ' persyaratan belum diterima / belum lengkap / perlu perbaikan. Tetap tandai Lengkap? (mis. dokumen dikirim di luar aplikasi)', 'Ya, tandai Lengkap', { danger: false }).then(function (ok) { if (ok) go(); });
            else go();
          });
        } })));
    }
    (d.checklists || []).forEach(function (x) {
      var dl = function (id, ext, mime) { return el('button', { class: 'btn sm soft', type: 'button', onclick: function (e) { downloadDoc({ id: id, name: x.letterNo.replace(/\//g, '-') + '.' + ext, mime: mime }, e.currentTarget); } }, ext === 'pdf' ? 'PDF' : 'Word'); };
      ck.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('file') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, 'Surat Checklist v' + x.version), el('div', { class: 's' }, x.letterNo + ' · ' + x.checkerName + ' · ' + (CK_RES[x.result] || x.result))),
        el('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, dl(x.docId, 'pdf', 'application/pdf'), x.docxId ? dl(x.docxId, 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') : null)));
    });
    B.append(ck);
    // dokumen & permintaan susulan
    var maxMB = Number(DB.cfg.uploadMaxMB) || 200;
    var dc = el('div', { class: 'card' }, el('div', { class: 'between' }, el('h3', { style: 'margin:0' }, 'Dokumen'), el('span', { class: 'muted sm' }, fmtSize(d.usedBytes || 0) + ' / ' + maxMB + ' MB')));
    var reqsOpen = (d.docRequests || []);
    reqsOpen.forEach(function (q) {
      dc.append(el('div', { class: 'note ' + (q.status === 'diminta' ? 'warn' : '') + ' mt' }, el('div', { class: 'between' },
        el('div', null, el('b', null, 'Susulan: ' + q.name), q.note ? el('div', { class: 'sm' }, q.note) : null),
        el('div', { class: 'row' }, el('span', { html: stChip(q.status === 'diterima' ? 'Selesai' : q.status === 'diunggah' ? 'Terjadwal' : 'Menunggu', q.status) }),
          can.upload && q.status !== 'diterima' ? el('button', { class: 'btn sm primary', type: 'button', onclick: function () { uploadSusulan(d, q.id); } }, 'Unggah') : null,
          can.requestDoc && q.status === 'diunggah' ? el('button', { class: 'btn sm', type: 'button', onclick: function () { act('docreq.accept', { docReqId: q.id }, null, 'Dokumen diterima'); } }, 'Terima') : null))));
    });
    var dl = el('div', { class: 'list mt' });
    (d.documents || []).filter(function (x) { return x.kind !== 'checklist'; }).forEach(function (x) {
      dl.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('file') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, x.name), el('div', { class: 's' }, (x.kind === 'susulan' ? 'Susulan · ' : '') + fmtSize(x.size) + ' · ' + x.uploadedByName + ' · ' + fmtDate(x.createdAt))),
        DocCache.has[x.id] ? el('span', { class: 'off-badge', title: 'Tersimpan di perangkat, bisa dibuka tanpa sinyal' }, 'offline') : null,
        x.archived && !DocCache.has[x.id] ? el('span', { class: 'st st-Menunggu', title: 'Sudah dipindah ke harddisk backup' }, x.archived) :
        el('button', { class: 'iconbtn', type: 'button', html: ic('download', 'sm'), onclick: function (e) { downloadDoc(x, e.currentTarget); } })));
    });
    Outbox.uploadsFor('request', d.id).forEach(function (u) {
      dl.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic('upload') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, u.name), el('div', { class: 'progress', 'data-up': u.opId }, el('i', { style: 'width:' + Math.round((u.p || 0) * 100) + '%' })),
          el('div', { class: 's' }, 'Susulan · ' + fmtSize(u.size) + ' · tersimpan di perangkat')),
        el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(u)),
        el('button', { class: 'iconbtn danger', type: 'button', html: ic('trash', 'sm'), onclick: function () { Outbox.cancel(u.opId); Router.paint(Router.cur); } })));
    });
    if (!dl.children.length) dl.append(el('p', { class: 'muted' }, 'Belum ada dokumen.'));
    dc.append(dl);
    var dr = el('div', { class: 'row mt' });
    if (can.upload) dr.append(el('button', { class: 'btn soft', type: 'button', html: ic('upload', 'sm') + ' Unggah dokumen susulan', onclick: function () { uploadSusulan(d, ''); } }));
    if (can.requestDoc) dr.append(el('button', { class: 'btn soft', type: 'button', html: ic('plus', 'sm') + ' Minta dokumen', onclick: function () {
      formDlg('Minta dokumen tambahan', [{ key: 'name', label: 'Nama dokumen', required: true }, { key: 'note', label: 'Catatan', type: 'textarea' }], 'Kirim permintaan')
        .then(function (r) { if (r) act('docreq.create', r, null, 'Permintaan dokumen dikirim'); });
    } }));
    if (dr.children.length) dc.append(dr);
    B.append(dc);
    // informasi / dokumen hasil dari Unit Kerja (menu Informasi, sasaran pengajuan ini)
    var infos = (d.infos || []).slice();
    (DB.infos || []).forEach(function (i) {
      if (i.target === 'request' && i.targetIds && i.targetIds[0] === d.id && !infos.some(function (x) { return x.id === i.id; })) infos.unshift(i);
    });
    var canInfo = INFO_POSTERS.indexOf(role()) >= 0 && (role() === 'superadmin' || d.ownerId === DB.me.companyId);
    if (infos.length || canInfo) {
      var ic2 = el('div', { class: 'card' }, el('h3', null, 'Dokumen hasil & informasi'));
      if (!infos.length) ic2.append(el('p', { class: 'muted' }, 'Belum ada dokumen hasil yang dibagikan.'));
      infos.sort(function (a, b) { return Number(b.createdAt) - Number(a.createdAt); }).forEach(function (i) { ic2.append(infoCard(i, { noTarget: true, onChange: reload })); });
      if (canInfo) ic2.append(el('a', { class: 'btn soft mt', href: '#/info/new/' + d.id, html: ic('upload', 'sm') + ' Bagikan dokumen hasil' }));
      B.append(ic2);
    }
    // riwayat
    var hist = el('div', { class: 'card' }, el('h3', null, 'Riwayat'));
    var hl = el('div', { class: 'list' });
    (d.history || []).forEach(function (h) {
      hl.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(/izin|ersetujuan|Selesai|diterima/.test(h.action) ? 'check' : /dikirim/.test(h.action) ? 'send' : /Hold|tolak|batal/i.test(h.action) ? 'alert' : 'clock') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, h.action), el('div', { class: 's' }, fmtDate(h.at, true) + ' · ' + h.byName), h.note ? el('div', { class: 'sm' }, h.note) : null)));
    });
    if (!hl.children.length) hl.append(el('p', { class: 'muted' }, d.loading ? 'Memuat…' : 'Belum ada riwayat.'));
    hist.append(hl);
    A.append(hist);
    if (d.cycle) A.append(el('div', { class: 'card' }, el('h3', null, 'Siklus berikutnya'), el('dl', { class: 'kv', html: '<dt>Siklus</dt><dd>' + esc(d.cycle.name) + '</dd><dt>Jatuh tempo</dt><dd>' + fmtIso(d.cycle.dueDate) +
      '</dd><dt>Berlaku hingga</dt><dd>' + fmtIso(d.cycle.validUntil) + '</dd><dt>Status</dt><dd>' + stChip(d.cycle.status, cycleBadge(d.cycle)[1]) + '</dd>' })));
    if (d.prevCycle) A.append(el('div', { class: 'note mt' }, 'Pengajuan ini adalah siklus "' + d.prevCycle.name + '" dari ', el('a', { href: '#/req/' + d.prevCycle.requestId }, 'pengajuan sebelumnya'), '.'));
    // koreksi Superadmin: membetulkan salah input (tanpa riwayat baru; pemilik & Admin Unit Kerja mendapat notifikasi penanda)
    if (role() === 'superadmin' && !(DB.me && DB.me.remote) && !d.loading) {
      var fx = fixButtons(d);
      if (fx.length) v.append(el('div', { class: 'card mt fix-zone' },
        el('div', { class: 'b fz-t' }, 'Koreksi · khusus Superadmin'),
        el('p', { class: 'sm muted', style: 'margin:6px 0 10px' }, 'Untuk membetulkan salah input. Tidak menambah riwayat; pemilik pengajuan dan Admin Unit Kerja mendapat notifikasi penanda.'),
        el('div', { class: 'fix-btns' }, fx)));
    }
    // zona berbahaya: hapus permanen (khusus Superadmin, bukan status Selesai, bukan mode remote)
    if (role() === 'superadmin' && !(DB.me && DB.me.remote) && d.status !== 'Selesai' && !d.loading) {
      v.append(el('div', { class: 'card mt danger-zone' },
        el('div', { class: 'b dz-t' }, 'Zona berbahaya · khusus Superadmin'),
        el('p', { class: 'sm muted', style: 'margin:6px 0 10px' }, 'Menghapus pengajuan beserta seluruh data terkait. Gunakan hanya untuk data uji coba atau salah input.'),
        el('button', { class: 'btn sm btn-dz', type: 'button', onclick: function (ev) { purgeDialog(d, ev.currentTarget); } }, icEl('trash', 'sm'), ' Hapus permanen…')));
    }
  }
};

function finishDlg(d, act, kind) {
  var none = false, f = { name: 'Surveillance 1', dueDate: '', validUntil: '' };
  var body = el('div', null,
    el('p', { class: 'muted sm', style: 'margin-top:0' }, 'Catat satu siklus berikutnya (mis. surveilan). Pengajuan otomatis Tidak Aktif bila siklus tidak diajukan sampai 1 hari setelah jatuh tempo.'),
    el('label', { class: 'opt' }, el('input', { type: 'checkbox', onchange: function (e) { none = e.target.checked; box.style.opacity = none ? .4 : 1; } }), 'Tidak ada siklus berikutnya'));
  var box = el('div', null,
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Nama siklus berikutnya'), el('input', { value: f.name, oninput: function (e) { f.name = e.target.value; } })),
    el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Jatuh tempo'), el('input', { type: 'date', oninput: function (e) { f.dueDate = e.target.value; } })),
      el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Berlaku hingga'), el('input', { type: 'date', oninput: function (e) { f.validUntil = e.target.value; } }))));
  var note = el('textarea', { placeholder: 'Catatan (opsional)', style: 'min-height:70px' });
  body.append(box, kind === 'finish' ? note : null);
  modal({ title: kind === 'finish' ? 'Selesaikan pengajuan' : 'Catat siklus berikutnya', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c) {
    if (!none && (!f.name || !f.dueDate)) return toast('Isi nama siklus & jatuh tempo, atau centang "Tidak ada siklus"', 'err');
    c();
    act(kind, { note: note.value, noCycle: none, cycle: none ? null : f }, kind === 'finish' ? { status: 'Selesai', cycleState: none ? 'none' : 'recorded' } : { cycleState: 'recorded' }, kind === 'finish' ? 'Pengajuan selesai' : 'Siklus dicatat');
  } }] });
}

function uploadSusulan(d, docRequestId) {
  pickFiles(true).then(function (list) {
    list.forEach(function (f) {
      Outbox.upload(f, { type: 'request', requestId: d.id, docRequestId: docRequestId || '' }).then(function () {
        toast(navigator.onLine ? 'Mengunggah ' + f.name + '…' : f.name + ' disimpan di perangkat — terunggah otomatis saat ada sinyal', 'ok');
        if (Router.cur && Router.cur.key === 'req/' + d.id) Router.paint(Router.cur);
      }).catch(function (e) { toast(f.name + ': ' + e.message, 'err'); });
    });
  }).catch(function (e) { toast(e.message, 'err'); });
}

/* ================= Detail pesanan support ================= */
var PageOrder = {
  render: function (v, params) {
    var id = params[0], cached = LS.get('so_' + id, null), row = DB.orders[id];
    if (cached) PageOrder.paint(v, cached); else if (row) PageOrder.paint(v, Object.assign({ loading: true, logs: [], can: {} }, row)); else v.innerHTML = loadingHtml();
    return API.call('so.get', { id: id }).then(function (d) {
      LS.set('so_' + id, d);
      if (Router.cur && Router.cur.el === v) PageOrder.paint(v, d);
    }).catch(function (e) { if (!cached && !row) v.innerHTML = emptyHtml('alert', e.message); });
  },
  paint: function (v, d) {
    var can = d.can || {};
    var act = function (a, payload, predict, msg) {
      var r = DB.orders[d.id]; if (r && predict) { Object.assign(r, predict, { pending: true }); changed('orders'); }
      var det = LS.get('so_' + d.id, null); if (det && predict) { Object.assign(det, predict, { can: {} }); LS.set('so_' + d.id, det); PageOrder.paint(v, det); }
      toast(msg, 'ok');
      return Outbox.push('so.act', Object.assign({ id: d.id, act: a }, payload), msg).then(function (res) {
        DB.orders[d.id] = Object.assign(DB.orders[d.id] || {}, res, { pending: false }); changed('orders');
        if (Router.cur && Router.cur.el === v) Router.paint(Router.cur);
      }).catch(function (e) { toast(e.message, 'err'); if (Router.cur && Router.cur.el === v) Router.paint(Router.cur); });
    };
    v.innerHTML = '';
    v.append(el('div', { class: 'card' }, el('div', { class: 'between' }, el('div', null, el('div', { class: 'b', style: 'font-size:19px' }, d.serviceName), el('div', { class: 'muted' }, (d.clientName || '') + ' · ' + d.code)), el('div', { html: stChip(d.status) }))));
    var lay = el('div', { class: 'layout2 mt' }), A = el('div'), B = el('div'); lay.append(A, B); v.append(lay);
    var li = function (icn, t, s) { return el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(icn) }), el('div', { class: 'grow' }, el('div', { class: 't' }, t), el('div', { class: 's' }, s || ''))); };
    A.append(el('div', { class: 'card' }, el('h3', null, 'Rute pengantaran'), el('div', { class: 'list' },
      li('pin', d.fromArea, d.fromLoc ? GEO.label(d.fromLoc) : d.fromAddr), li('flag', d.toArea, d.toLoc ? GEO.label(d.toLoc) : d.toAddr), li('user', d.requesterName, 'Pengaju · ' + ((comp(d.requesterCompanyId) || {}).name || '')),
      d.item ? li('file', d.item, 'Barang / keterangan') : null, li('clock', fmtIso(d.schedDate) + ' · ' + d.schedTime + ' WIB', 'Jadwal'),
      li('users', d.assigneeName || 'Belum ditugaskan', d.vehicleName || 'Petugas'))));
    var fL = d.fromLoc || (d.fromAddr ? { text: d.fromAddr } : null), tL = d.toLoc || (d.toAddr ? { text: d.toAddr } : null);
    if ((d.stops || []).length) A.append(stopsCard(d, can, act));
    else if (fL || tL || d.est) {
      var nav = el('div', { class: 'nav-btns' });
      if (fL) nav.append(el('button', { class: 'btn soft sm', type: 'button', onclick: function () { GEO.open(GEO.dirUrl(fL)); } }, icEl('pin', 'sm'), ' Navigasi ke jemput'));
      if (tL) nav.append(el('button', { class: 'btn soft sm', type: 'button', onclick: function () { GEO.open(GEO.dirUrl(tL)); } }, icEl('flag', 'sm'), ' Navigasi ke tujuan'));
      if (fL && tL) nav.append(el('button', { class: 'btn sm', type: 'button', onclick: function () { GEO.open(GEO.dirUrl(tL, d.officeLoc && (d.officeLoc.text || GEO.has(d.officeLoc)) ? d.officeLoc : null, fL)); } }, icEl('route', 'sm'), ' Rute lengkap di Google Maps'));
      A.append(el('div', { class: 'card' }, el('div', { html: estHtml(d.est, false) }), nav));
    }
    if ((d.answers || []).length) A.append(el('div', { class: 'card' }, el('h3', null, 'Rincian'), el('dl', { class: 'kv', html: d.answers.map(function (a) { return a.type === 'section' ? '<div class="sec">' + esc(a.label) + '</div>' : '<dt>' + esc(a.label) + '</dt><dd>' + (a.type === 'location' ? GEO.html(a.value) : esc(a.display)) + '</dd>'; }).join('') })));
    if (can.assign) {
      var f = { assigneeId: d.assigneeId || '', vehicleId: d.vehicleId || '', schedDate: d.schedDate || isoDate(), schedTime: d.schedTime || '09:00' };
      var staff = (DB.staff || []), veh = (DB.vehicles || []).filter(function (x) { return x.status === 'aktif'; });
      if (!f.assigneeId && staff[0]) f.assigneeId = staff[0].id;
      A.prepend(el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', null, 'Penugasan'),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Petugas'), el('select', { onchange: function (e) { f.assigneeId = e.target.value; } }, staff.map(function (s) { return el('option', { value: s.id, selected: s.id === f.assigneeId }, s.name + ' · ' + s.subRole); }))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Kendaraan (opsional)'), el('select', { onchange: function (e) { f.vehicleId = e.target.value; } }, el('option', { value: '' }, '— Tanpa kendaraan —'), veh.map(function (x) { return el('option', { value: x.id, selected: x.id === f.vehicleId }, x.name + ' · ' + x.plate); }))),
        el('div', { class: 'grid2' }, el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tanggal pelaksanaan'), el('input', { type: 'date', value: f.schedDate, oninput: function (e) { f.schedDate = e.target.value; } })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Waktu WIB'), el('input', { type: 'time', value: f.schedTime, oninput: function (e) { f.schedTime = e.target.value; } }))),
        el('div', { class: 'row' }, el('button', { class: 'btn primary', type: 'button', html: ic('check', 'sm') + ' Simpan penugasan', onclick: function () {
          if (!f.assigneeId) return toast('Belum ada petugas. Superadmin perlu menambahkan akun Tim Support.', 'err');
          var s = staff.find(function (x) { return x.id === f.assigneeId; }) || {};
          act('assign', f, { status: 'Terjadwal', assigneeId: f.assigneeId, assigneeName: s.name, schedDate: f.schedDate, schedTime: f.schedTime }, 'Ditugaskan ke ' + s.name);
        } }), can.cancel ? el('button', { class: 'btn danger', type: 'button', onclick: function () { cancelSo(); } }, 'Batalkan') : null)));
    } else if (can.cancel) A.prepend(el('div', { class: 'row', style: 'margin-bottom:14px' }, el('button', { class: 'btn danger', type: 'button', onclick: function () { cancelSo(); } }, 'Batalkan pesanan')));
    function cancelSo() { formDlg('Batalkan pesanan', [{ key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Batalkan').then(function (r) { if (r) act('cancel', r, { status: 'Dibatalkan' }, 'Pesanan dibatalkan'); }); }
    var tb = el('div', { class: 'row' });
    if (can.start) tb.append(el('button', { class: 'btn primary', type: 'button', html: ic('play', 'sm') + ' Mulai tugas', onclick: function () { act('start', {}, { status: 'Berjalan', stage: 'Mulai' }, 'Tugas dimulai'); } }));
    if (can.progress) tb.append(el('button', { class: 'btn primary', type: 'button', html: ic('send', 'sm') + ' Catat progres', onclick: function () { progressDlg(d, act); } }));
    if (can.transfer) tb.append(el('button', { class: 'btn soft', type: 'button', html: ic('swap', 'sm') + ' Alihkan', onclick: function () { transferDlg(d, act); } }));
    if (tb.children.length) A.prepend(el('div', { class: 'card', style: 'margin-bottom:14px' }, el('h3', null, 'Tugas'), tb));
    var lg = el('div', { class: 'card' }, el('h3', null, 'Riwayat'));
    var ll = el('div', { class: 'list' });
    (d.logs || []).forEach(function (l) {
      ll.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(l.photoId ? 'eye' : 'clock') }),
        el('div', { class: 'grow' }, el('div', { class: 't' }, l.action), el('div', { class: 's' }, fmtDate(l.at, true) + ' · ' + l.byName), l.note ? el('div', { class: 'sm' }, l.note) : null),
        l.photoId ? el('button', { class: 'iconbtn', type: 'button', title: 'Foto bukti', html: ic('download', 'sm'), onclick: function (e) { downloadDoc({ id: l.photoId, name: 'bukti.jpg', mime: 'image/jpeg' }, e.currentTarget); } }) : null));
    });
    if (!ll.children.length) ll.append(el('p', { class: 'muted' }, d.loading ? 'Memuat…' : 'Belum ada riwayat.'));
    lg.append(ll); B.append(lg);
  }
};

/** Order multi-titik: daftar titik (urutan pemesan), navigasi per titik, tandai selesai (urutan bebas), saran rute terpendek (info). */
function stopsCard(d, can, act) {
  var stops = d.stops, KIND = { jemput: 'Jemput', antar: 'Antar' };
  var next = stops.find(function (x) { return !x.doneAt; });
  var card = el('div', { class: 'card' }, el('div', { class: 'between' }, el('h3', { style: 'margin:0' }, 'Titik (' + stops.length + ')'),
    el('span', { class: 'xs muted' }, stops.filter(function (x) { return x.doneAt; }).length + '/' + stops.length + ' selesai')));
  var list = el('div', { class: 'stops mt' });
  stops.forEach(function (x, i) {
    var row = el('div', { class: 'stop' + (x.doneAt ? ' done' : '') + (x === next ? ' next' : '') },
      el('span', { class: 'stop-no' }, x.doneAt ? '✓' : String(i + 1)),
      el('div', { class: 'grow', style: 'min-width:0' },
        el('div', { class: 't' }, el('span', { class: 'st ' + (x.kind === 'jemput' ? 'st-Terjadwal' : 'st-Proses') }, KIND[x.kind] || ''), ' ', x.loc ? x.loc.text : ''),
        x.loc && x.loc.mark ? el('div', { class: 'xs muted' }, 'Patokan: ' + x.loc.mark) : '',
        x.name || x.phone ? el('div', { class: 'xs' }, (x.name || '') + (x.phone ? ' · ' : ''), x.phone ? el('a', { href: 'tel:' + x.phone.replace(/[^0-9+]/g, ''), class: 'maplink' }, x.phone) : '') : '',
        x.note ? el('div', { class: 'xs muted' }, x.note) : '',
        x.doneAt ? el('div', { class: 'xs loc-ok' }, 'Selesai ' + fmtDate(x.doneAt, true) + (x.doneBy ? ' · ' + x.doneBy : '')) : '',
        el('div', { class: 'row', style: 'gap:6px;margin-top:6px;flex-wrap:wrap' },
          x.loc ? el('button', { class: 'btn soft sm', type: 'button', onclick: function () { GEO.open(GEO.dirUrl(x.loc)); } }, icEl('pin', 'sm'), ' Navigasi') : '',
          can.stop && !x.doneAt ? el('button', { class: 'btn primary sm', type: 'button', onclick: function () { stopDoneDlg(d, x, i + 1, act); } }, icEl('check', 'sm'), ' Tandai selesai') : '')));
    list.append(row);
  });
  card.append(list);
  if (d.estLegs) card.append(el('div', { class: 'mt', html: estLegsHtml(d.estLegs, false) }));
  else card.append(el('div', { class: 'mt', html: estLegsHtml(null) }));
  var opt = el('div', { class: 'mt' });
  var drawOpt = function (o) {
    opt.innerHTML = '';
    if (o) {
      var no = function (id) { return stops.findIndex(function (x) { return x.id === id; }) + 1; };
      opt.append(el('div', { class: 'note', style: 'padding:10px 12px' },
        el('div', { class: 'b' }, 'Saran rute terpendek' + (o.fromLast ? ' (dari titik terakhir selesai)' : ' (dari kantor Unit Support)')),
        el('div', null, 'Titik ' + o.order.map(no).join(' → ') + ' · ' + GEO.km(o.km) + ' · ' + GEO.min(o.min) + (d.est ? '  (rute pemesan ' + GEO.km(d.est.km) + ')' : '')),
        el('div', { class: 'xs muted' }, 'Hanya informasi — urutan pengerjaan tetap bebas sesuai kondisi jalan. Dihitung ' + fmtDate(o.at, true) + (o.byName ? ' oleh ' + o.byName : ''))));
    }
    if (can.optimize) opt.append(el('button', { class: 'btn soft sm', style: 'margin-top:8px', type: 'button', onclick: function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('so.act', { id: d.id, act: 'optimize' }).then(function (r) { busy(b, false); d.optEst = r.optEst; drawOpt(r.optEst); })
        .catch(function (er) { busy(b, false); toast(er.network ? 'Butuh sinyal untuk saran rute' : er.message, 'err'); });
    } }, icEl('route', 'sm'), o ? ' Hitung ulang saran rute' : ' Saran rute terpendek'));
  };
  drawOpt(d.optEst);
  card.append(opt);
  return card;
}
function stopDoneDlg(d, x, no, act) {
  var f = { stopId: x.id, note: '', photo: '' }, prev = el('div', { class: 'xs muted' });
  modal({ title: 'Titik ' + no + ' selesai', body: el('div', null,
    el('p', { class: 'sm muted', style: 'margin-top:0' }, (x.kind === 'jemput' ? 'Jemput' : 'Antar') + ' · ' + (x.loc ? x.loc.text : '')),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan'), el('textarea', { style: 'min-height:60px', oninput: function (e) { f.note = e.target.value; } })),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Foto bukti (opsional)'), el('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: function (e) {
      var fl = e.target.files[0]; if (!fl) return;
      compressImage(fl, 1280, 0.75).then(function (url) { f.photo = url.split(',')[1]; prev.textContent = 'Foto siap (' + fmtSize(f.photo.length * 0.75) + ')'; }).catch(function (er) { toast(er.message, 'err'); });
    } }), prev)),
    actions: [{ label: 'Batal' }, { label: 'Tandai selesai', cls: 'primary', onClick: function (c) {
      c();
      var left = d.stops.filter(function (y) { return !y.doneAt && y.id !== x.id; }).length;
      act('stop', f, { stage: left ? 'Titik ' + no + ' selesai' : 'Selesai diantar', status: left ? 'Berjalan' : 'Selesai' }, left ? 'Titik ' + no + ' selesai' : 'Semua titik selesai');
    } }] });
}
function progressDlg(d, act) {
  var stages = d.stages || ['Dijemput / berangkat', 'Dalam perjalanan', 'Selesai diantar'];
  var f = { stage: stages[Math.min(stages.indexOf(d.stage) + 1, stages.length - 1)] || stages[0], note: '', photo: '' };
  var prev = el('div', { class: 'xs muted' });
  var body = el('div', null,
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Tahap'), el('select', { onchange: function (e) { f.stage = e.target.value; } }, stages.map(function (s) { return el('option', { value: s, selected: s === f.stage }, s); }))),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Catatan'), el('textarea', { style: 'min-height:70px', oninput: function (e) { f.note = e.target.value; } })),
    el('div', { class: 'fld' }, el('label', { class: 'lbl' }, 'Foto bukti (opsional)'), el('input', { type: 'file', accept: 'image/*', capture: 'environment', onchange: function (e) {
      var fl = e.target.files[0]; if (!fl) return;
      compressImage(fl, 1280, 0.75).then(function (url) { f.photo = url.split(',')[1]; prev.textContent = 'Foto siap (' + fmtSize(f.photo.length * 0.75) + ')'; }).catch(function (er) { toast(er.message, 'err'); });
    } }), prev));
  modal({ title: 'Catat progres', body: body, actions: [{ label: 'Batal' }, { label: 'Simpan', cls: 'primary', onClick: function (c) {
    c(); var last = f.stage === stages[stages.length - 1];
    act('progress', f, { stage: f.stage, status: last ? 'Selesai' : 'Berjalan' }, last ? 'Tugas selesai' : 'Progres: ' + f.stage);
  } }] });
}
function transferDlg(d, act) {
  var others = (DB.staff || []).filter(function (s) { return s.id !== d.assigneeId; });
  if (!others.length) return toast('Tidak ada rekan lain untuk dialihkan', 'err');
  formDlg('Alihkan tugas', [{ key: 'toUserId', label: 'Alihkan ke', type: 'select', options: others.map(function (s) { return [s.id, s.name + ' · ' + s.subRole]; }) },
    { key: 'note', label: 'Alasan', type: 'textarea', required: true }], 'Alihkan').then(function (r) {
    if (!r) return;
    var s = others.find(function (x) { return x.id === r.toUserId; }) || {};
    act('transfer', r, { assigneeId: s.id, assigneeName: s.name }, 'Dialihkan ke ' + s.name);
    if (role() === 'team_us') Router.go('today');
  });
}

/* ================= Dashboard (dihitung lokal dari cache, instan) ================= */
var PageDash = {
  keep: true,
  render: function (v) {
    var now = new Date();
    var st = v._st = v._st || { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)), unit: '', q: '', cum: false, basis: 'created' };
    var r = role(), isSo = r === 'admin_us';
    var from = new Date(st.from + 'T00:00:00').getTime(), to = new Date(st.to + 'T23:59:59').getTime();
    var inUnit = function (x) { return !st.unit || x.ownerId === st.unit || x.companyId === st.unit || x.supportId === st.unit || x.requesterCompanyId === st.unit; };
    var all = (isSo ? orderList() : reqList()).filter(function (x) { return !x.pending && inUnit(x); });
    var fin = !isSo && st.basis === 'finished';
    var per = all.filter(function (x) { var t = fin ? Number(x.finishedAt) || 0 : x.createdAt; return t > 0 && t >= from && t <= to; });
    var bucket = function (s) { return isSo ? s : (s === 'Proses' || s === 'Kembali Proses' ? 'Diproses' : s); };
    var count = function (list) { var o = {}; list.forEach(function (x) { var k = bucket(x.status); o[k] = (o[k] || 0) + 1; }); return o; };
    var cp = count(per), ca = count(all);
    var cards = isSo ? [['Menunggu', 'clock'], ['Terjadwal', 'calendar'], ['Berjalan', 'truck'], ['Selesai', 'check'], ['Dibatalkan', 'x']]
      : [['Pemberkasan', 'file'], ['Diproses', 'clock'], ['Hold', 'pause'], ['Selesai', 'check'], ['Dibatalkan', 'x'], ['Tidak Aktif', 'history']];
    var units = DB.companies.filter(function (c) { return all.some(function (x) { return [x.ownerId, x.companyId, x.supportId, x.requesterCompanyId].indexOf(c.id) >= 0; }); });
    var q = st.q.toLowerCase();
    var rows = per.filter(function (x) { return !q || (x.clientName || '').toLowerCase().indexOf(q) >= 0 || (x.serviceName || '').toLowerCase().indexOf(q) >= 0; });
    v.innerHTML = '<div class="card between"><div><div class="b" style="font-size:14px">' + fmtIso(st.from) + ' – ' + fmtIso(st.to) + '</div><div class="muted">Diperbarui ' + fmtDate(DB.since + 3000, true) + '</div></div>' +
      '<button class="btn soft" id="flt" type="button">' + ic('filter', 'sm') + ' Filter</button></div>' +
      (isSo ? '' : '<div class="row mt" style="gap:6px;align-items:center"><span class="xs muted">Dasar periode:</span>' +
        [['created', 'Diajukan'], ['finished', 'Selesai']].map(function (b) { return '<button class="chip' + (st.basis === b[0] ? ' on' : '') + '" data-basis="' + b[0] + '" type="button">' + b[1] + '</button>'; }).join('') + '</div>') +
      '<div class="between mt mb"><h2 style="margin:0">Statistik periode terpilih</h2><span class="muted">' + esc(st.unit ? (comp(st.unit) || {}).name : 'Semua unit') + '</span></div>' +
      '<div class="stats"><div class="stat total">' + ic(isSo ? 'truck' : 'clipboard') + '<span class="b" style="font-size:15px">Total ' + (isSo ? 'Pesanan' : 'Pengajuan') + '</span><b>' + per.length + '</b></div>' +
      cards.map(function (c, i) { return '<div class="stat' + (i === cards.length - 1 && cards.length % 2 ? ' wide' : '') + '" data-s="' + c[0] + '">' + ic(c[1]) + '<span class="b">' + c[0] + '</span><b>' + (cp[c[0]] || 0) + '</b></div>'; }).join('') + '</div>' +
      (function () {
        if (isSo) return '';
        var late = all.filter(function (x) { return slaLate(x); });
        if (!late.length) return '';
        var lc = late.filter(function (x) { return slaLate(x).kind === 'check'; }).length;
        return '<div class="note warn mt sla-note" id="slaN" style="cursor:pointer">' + ic('clock', 'sm') + ' <b>' + late.length + ' pengajuan melewati batas ' + (Number(DB.cfg.slaDays) || 3) + ' hari kerja</b> — ' +
          lc + ' belum diperiksa, ' + (late.length - lc) + ' menunggu Persetujuan Direktur. Ketuk untuk melihat.</div>';
      })() +
      (isSo ? '' : '<div id="rk"></div>') +
      '<div class="card mt"><div class="between" id="cum" style="cursor:pointer"><span class="row b">' + ic('grid') + ' Statistik kumulatif</span><span class="muted">' + all.length + ' ' + (isSo ? 'pesanan' : 'pengajuan') + ' ' + ic(st.cum ? 'up' : 'down', 'sm') + '</span></div>' +
      (st.cum ? '<div class="stats mt">' + cards.map(function (c) { return '<div class="stat">' + ic(c[1]) + '<span>' + c[0] + '</span><b>' + (ca[c[0]] || 0) + '</b></div>'; }).join('') + '</div>' : '') + '</div>' +
      '<div class="card mt"><div class="between mb"><h2 style="margin:0">Rekapitulasi</h2><button class="btn soft" id="xls" type="button">' + ic('sheet', 'sm') + ' Ekspor Excel</button></div>' +
      '<div class="search mb">' + ic('search') + '<input id="q" type="search" placeholder="Cari nama perusahaan klien" value="' + esc(st.q) + '"></div>' +
      '<div class="scroll-x"><table class="tbl"><thead><tr><th>' + (isSo ? 'Rute' : 'Nama perusahaan klien') + '</th><th>Layanan</th><th>Status</th></tr></thead><tbody>' +
      (rows.length ? rows.slice(0, 300).map(function (x) {
        return '<tr data-go="' + (isSo ? 'so/' : 'req/') + x.id + '" style="cursor:pointer"><td class="b">' + esc(isSo ? x.fromArea + ' → ' + x.toArea : x.clientName) + '</td><td>' + esc(x.serviceName) + '</td><td>' + stChip(x.status) + '</td></tr>';
      }).join('') : '<tr><td colspan="3" class="muted" style="text-align:center">Tidak ada data pada periode ini</td></tr>') + '</tbody></table></div></div>';
    var qi = $('#q', v);
    qi.oninput = function () { st.q = qi.value; clearTimeout(st.t); st.t = setTimeout(function () { PageDash.render(v); var x = $('#q', v); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }, 250); };
    if ($('#slaN', v)) $('#slaN', v).onclick = function () { Router.go(NAVS[role()] && NAVS[role()].some(function (n) { return n[0] === 'tasks'; }) ? 'tasks' : 'track'); };
    $('#cum', v).onclick = function () { st.cum = !st.cum; PageDash.render(v); };
    $('#flt', v).onclick = function () {
      formDlg('Filter', [{ key: 'from', label: 'Dari tanggal', type: 'date', value: st.from }, { key: 'to', label: 'Sampai tanggal', type: 'date', value: st.to },
        { key: 'unit', label: 'Unit', type: 'select', value: st.unit, options: [['', 'Semua unit']].concat(units.map(function (c) { return [c.id, c.name]; })) }], 'Terapkan')
        .then(function (f) { if (f) { st.from = f.from || st.from; st.to = f.to || st.to; st.unit = f.unit; PageDash.render(v); } });
    };
    $('#xls', v).onclick = function (e) {
      var b = e.currentTarget; busy(b, true);
      API.call('dash.export', { from: st.from, to: st.to, companyId: st.unit, kind: isSo ? 'so' : 'req', basis: st.basis }).then(function (x) { return saveB64Parts([x.data], x.name, x.mime); })
        .catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
    };
    v.onclick = function (e) {
      var b = e.target.closest('[data-basis]');
      if (b) { st.basis = b.dataset.basis; PageDash.render(v); return; }
      var t = e.target.closest('[data-go]'); if (t) Router.go(t.dataset.go);
    };
    if (!isSo) dashRekap(v, st);
  }
};

/** Rekap kinerja dari server: rata-rata waktu (hari kerja, khusus Unit Kerja & Superadmin), per layanan, per orang. */
function dashRekap(v, st) {
  var box = $('#rk', v); if (!box) return;
  var key = 'rekap_' + [st.from, st.to, st.basis, st.unit].join('_');
  var paint = function (k) {
    if (!box.isConnected) return;
    var num = function (x) { return x === null || x === undefined ? '–' : String(x).replace('.', ','); };
    var h = '';
    if (k.showTime && k.avg) h += '<div class="card mt"><h2 style="margin:0 0 8px">Rata-rata waktu <span class="xs muted" style="font-weight:400">(hari kerja)</span></h2><div class="rk-avg">' +
      [['Pemeriksaan pertama', k.avg.check, 'clipboard'], ['Persetujuan Direktur', k.avg.approve, 'check'], ['Pengerjaan (tanpa Hold)', k.avg.work, 'clock'], ['Selesai di periode', k.avg.done, 'grid']].map(function (c, i) {
        return '<div class="rk-i"><div class="xs muted">' + c[0] + '</div><b>' + (i === 3 ? c[1] : num(c[1]) + (c[1] === null ? '' : ' hari')) + '</b></div>';
      }).join('') + '</div></div>';
    h += '<div class="card mt"><h2 style="margin:0 0 8px">Per layanan</h2>' + (k.perService.length ? '<div class="scroll-x"><table class="tbl"><thead><tr><th>Layanan</th><th>Jumlah</th><th>Selesai</th><th>Batal</th>' + (k.showTime ? '<th>Rata-rata kerja</th>' : '') + '</tr></thead><tbody>' +
      k.perService.map(function (x) { return '<tr><td class="b">' + esc(x.name) + '</td><td>' + x.total + '</td><td>' + x.done + '</td><td>' + x.cancel + '</td>' + (k.showTime ? '<td>' + (x.work === null ? '–' : num(x.work) + ' hari') + '</td>' : '') + '</tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="muted" style="margin:0">Tidak ada data pada periode ini.</p>') + '</div>';
    if (k.perPerson) h += '<div class="card mt"><h2 style="margin:0 0 4px">Per orang</h2><p class="xs muted" style="margin:0 0 8px">Jumlah aksi di periode terpilih</p>' + (k.perPerson.length ? '<div class="scroll-x"><table class="tbl"><thead><tr><th>Nama</th>' +
      k.acts.map(function (a) { return '<th>' + esc(a.label) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      k.perPerson.map(function (p) { return '<tr><td class="b">' + esc(p.name) + '<div class="xs muted" style="font-weight:400">' + esc(p.role) + '</div></td>' + k.acts.map(function (a) { return '<td>' + (p.counts[a.key] || 0) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>' : '<p class="muted" style="margin:0">Belum ada aksi pada periode ini.</p>') + '</div>';
    box.innerHTML = h;
  };
  var c = LS.get(key, null);
  if (c) paint(c); else box.innerHTML = '<div class="card mt"><p class="muted" style="margin:0">Memuat rekap…</p></div>';
  if (c && st._rkKey === key && Date.now() - (st._rkT || 0) < 60000) return;   // render ulang (ketik, sinkron) tidak memanggil server lagi
  st._rkKey = key; st._rkT = Date.now();
  API.call('dash.rekap', { from: st.from, to: st.to, basis: st.basis, companyId: st.unit }).then(function (k) { LS.set(key, k); paint(k); })
    .catch(function (e) { if (!c && box.isConnected) box.innerHTML = '<div class="card mt"><p class="muted" style="margin:0">' + esc(e.network ? 'Butuh sinyal untuk memuat rekap.' : e.message) + '</p></div>'; });
}

/* ================= MyTask ================= */
var TASK_IC = { cuti: 'calendar', rawat: 'wrench', izin: 'check', susulan: 'upload', siklus: 'calendar', periksa: 'clipboard', jadwal: 'clock', terlambat: 'alert', tugas: 'truck', ringkas: 'grid' };
var PageTasks = {
  keep: true,
  render: function (v) {
    var t = DB.tasks || [];
    v.innerHTML =
      '<div class="card">' + (t.length ? '<div class="list">' + t.map(function (x) {
        return '<div class="li" data-go="' + esc(x.link) + '"><div class="ic">' + ic(TASK_IC[x.type] || 'task') + '</div><div class="grow"><div class="t">' + esc(x.title) + '</div><div class="s">' + esc(x.sub) + '</div></div>' + ic('right', 'sm') + '</div>';
      }).join('') + '</div>' : emptyHtml('check', 'Tidak ada yang menunggu tindakan Anda')) + '</div>';
    v.onclick = function (e) { var x = e.target.closest('[data-go]'); if (x) Router.go(x.dataset.go); };
  }
};

/* ================= Notifikasi ================= */
var PageNotif = {
  render: function (v) {
    var list = DB.notifs || [];
    v.innerHTML = '<div class="head"><h2>Notifikasi</h2><div class="grow"></div>' + (DB.unread ? '<button class="btn soft sm" id="ra" type="button">Tandai semua dibaca</button>' : '') + '</div>' +
      '<div class="card">' + (list.length ? '<div class="list">' + list.map(function (n) {
        return '<div class="li' + (n.read ? '' : ' unread') + '" data-id="' + esc(n.id) + '" data-l="' + esc(n.link || '') + '"><div class="ic">' + ic('bell') + '</div><div class="grow"><div class="t">' + esc(n.title) + '</div><div class="s">' + esc(n.body) + '</div><div class="xs muted">' + ago(n.createdAt) + '</div></div></div>';
      }).join('') + '</div>' : emptyHtml('bell', 'Belum ada notifikasi')) + '</div>';
    var ra = $('#ra', v);
    if (ra) ra.onclick = function () { DB.notifs.forEach(function (n) { n.read = true; }); DB.unread = 0; changed('notif'); Outbox.push('notif.read', { all: true }, 'Tandai dibaca'); };
    v.onclick = function (e) {
      var x = e.target.closest('[data-id]'); if (!x) return;
      var n = DB.notifs.find(function (k) { return k.id === x.dataset.id; });
      if (n && !n.read) { n.read = true; DB.unread = Math.max(0, DB.unread - 1); changed('notif'); Outbox.push('notif.read', { ids: [n.id] }, 'Tandai dibaca'); }
      var l = x.dataset.l; if (l && l !== 'notif') Router.go(l);
    };
  }
};

/* ================= Akun ================= */
var PageAccount = {
  render: function (v) {
    var u = DB.me || {};
    var plat = esc(deviceLabel());
    var build = /^\d{9,}$/.test(String(CFG.UI_VERSION)) ? 'build ' + fmtDate(Number(CFG.UI_VERSION) * 1000, true) : 'build ' + esc(CFG.UI_VERSION || '-');
    v.innerHTML = '<div class="head"><h2>Akun</h2></div><div class="grid2"><div class="card"><div class="row"><div class="av-edit">' +
      '<button type="button" class="avatar big" id="avb" title="' + (u.remote ? 'Foto profil' : 'Ganti foto profil') + '">' + avatarHtml(u.name, DB.photo) + '</button>' +
      (u.remote ? '' : '<span class="av-cam" aria-hidden="true">' + ic('camera', 'sm') + '</span>') + '</div>' +
      '<div><div class="b" style="font-size:19px">' + esc(u.name) + '</div><div class="muted">@' + esc(u.username) + ' · ' + esc(u.roleLabel) + (u.subRole ? ' (' + esc(u.subRole) + ')' : '') + '</div><div class="muted">' + esc(u.companyName || '') + '</div></div></div>' +
      '<dl class="kv mt"><dt>Perangkat</dt><dd>' + plat + '</dd><dt>Versi</dt><dd title="' + build + '"><span id="appv">' + APP_VERSION + '</span> <span class="muted xs">(' + build + ')</span>' + (Native.available ? ' <button type="button" class="linkbtn" id="updc">Periksa pembaruan</button>' : '') + '</dd><dt>Notifikasi</dt><dd>' + (S.platform === 'android' ? (S.fcm ? 'Push aktif (FCM)' : 'Token FCM belum ada') : S.platform === 'windows' ? 'Tray Windows' : 'Di dalam aplikasi') + '</dd>' +
      '<dt>Antrean offline</dt><dd>' + Outbox.pending() + ' item</dd><dt>Dokumen offline</dt><dd id="dcu">…</dd></dl>' +
      '<label class="switch-row mt"><span>' + ic('moon', 'sm') + ' Mode gelap</span><input type="checkbox" id="dk"' + (document.documentElement.classList.contains('dark') ? ' checked' : '') + '><i class="sw"></i></label>' +
      '<div class="row mt"><button class="btn soft" id="tn" type="button">' + ic('bell', 'sm') + ' Tes notifikasi</button><button class="btn soft" id="rs" type="button">' + ic('refresh', 'sm') + ' Sinkron ulang</button>' +
      (u.role === 'dir_uk' || u.role === 'superadmin' ? '<a class="btn soft" href="#/builder">' + ic('layers', 'sm') + ' Builder layanan</a>' : '') +
      (u.remote ? '<button class="btn danger" id="rx" type="button">' + ic('logout', 'sm') + ' Keluar remote</button>' : '<button class="btn danger" id="lo" type="button">' + ic('logout', 'sm') + ' Keluar</button>') + '</div></div>' +
      (u.remote ? '<div class="card"><h3>Remote workspace</h3><p class="muted">Anda sedang bertindak atas nama <b>' + esc(u.name) + '</b>. Semua tindakan tercatat sebagai "' + esc(u.name) + ' (oleh ' + esc(u.remote.actorName) + ')". Ganti password tidak tersedia selama remote.</p></div>' :
      '<form class="card" id="pf"><h3>Ganti password</h3><div class="fld"><label class="lbl">Password lama</label><input name="o" type="password" required></div>' +
      '<div class="fld"><label class="lbl">Password baru (min. 6)</label><input name="n" type="password" minlength="6" required></div><button class="btn primary" id="pb">Simpan password</button>' +
      '<p class="sm muted">Sesi di perangkat lain akan dikeluarkan.</p></form>') +
      (!u.remote && (u.role === 'dir_uu' || u.role === 'dir_uk' || u.role === 'superadmin') ? '<div class="card" id="rw" style="grid-column:1/-1"><div class="between"><h3 style="margin:0">' + ic('users', 'sm') + ' Remote workspace</h3><span class="muted sm" id="rwn"></span></div>' +
        '<p class="sm muted">' + (u.role === 'superadmin' ? 'Masuk ke ruang kerja akun mana pun untuk membantu.' : u.role === 'dir_uk' ? 'Masuk ke ruang kerja Marketing Unit Kerja di unit Anda.' : 'Masuk ke ruang kerja Marketing / Admin di perusahaan Anda dan anak perusahaannya.') +
        ' Pemilik akun diberi notifikasi dan terkunci sementara sampai Anda keluar (otomatis terbuka setelah 30 menit tanpa aktivitas).</p><input type="search" id="rwq" placeholder="Cari nama, peran, atau perusahaan…" style="margin:6px 0 10px"><div id="rwl">' + loadingHtml() + '</div></div>' : '') +
      '</div>';
    $('#dk', v).onchange = function (e) { App.setDark(e.target.checked); };
    if ($('#lo', v)) $('#lo', v).onclick = function () {
      var n = Outbox.pending();
      confirmDlg(n ? 'Masih ada ' + n + ' perintah/unggahan yang belum terkirim. Keluar sekarang akan MEMBATALKANNYA. Lanjutkan?' : 'Keluar dari PSCorp di perangkat ini?', n ? 'Keluar & batalkan' : 'Keluar').then(function (ok) { if (ok) App.logout(); });
    };
    DocCache.usage().then(function (u) {
      var x = $('#dcu', v); if (!x) return;
      x.innerHTML = '';
      x.append(document.createTextNode(u.count ? u.count + ' file · ' + fmtSize(u.bytes) + ' ' : 'Belum ada'));
      if (u.count) x.append(el('button', { class: 'linkbtn', type: 'button', onclick: function () {
        confirmDlg('Hapus ' + u.count + ' dokumen yang tersimpan di perangkat ini? Dokumen tetap aman di server dan bisa diunduh lagi saat ada sinyal.', 'Hapus').then(function (ok) {
          if (ok) DocCache.clear().then(function () { DocCache.has = {}; toast('Dokumen offline dihapus', 'ok'); Router.paint(Router.cur); });
        });
      } }, 'Kosongkan'));
    });
    var qc = el('div', { class: 'card', id: 'qcard', style: 'grid-column:1/-1' });
    var drawQ = function () {
      qc.innerHTML = '';
      var n = Outbox.pending();
      qc.append(el('div', { class: 'between' }, el('h3', { style: 'margin:0', html: ic('upload', 'sm') + ' Antrean offline' }),
        n ? el('button', { class: 'btn sm primary', type: 'button', onclick: function () { Outbox.flush(true); toast('Mencoba mengirim…'); } }, 'Kirim sekarang') : null));
      qc.append(el('p', { class: 'sm muted' }, n ? 'Perintah & unggahan di bawah tersimpan di perangkat dan terkirim otomatis begitu ada sinyal' + (Native.kind === 'android' ? ', termasuk saat aplikasi ditutup' : '') + '.' : 'Semua perintah sudah terkirim.'));
      Outbox.items().forEach(function (i) {
        qc.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'ic', html: ic(i.kind === 'upload' ? 'upload' : 'clock') }),
          el('div', { class: 'grow' }, el('div', { class: 't' }, i.label),
            i.kind === 'upload' ? el('div', { class: 'progress', 'data-up': i.opId }, el('i', { style: 'width:' + Math.round((i.p || 0) * 100) + '%' })) : null,
            el('div', { class: 's' }, fmtDate(i.at, true) + (i.kind === 'upload' ? ' · ' + fmtSize(i.size) : '') + (i.err && i.err !== 'Menunggu sinyal' ? ' · ' + i.err : ''))),
          el('span', { class: 'st st-Menunggu up-st' }, Outbox.stateText(i)),
          el('button', { class: 'iconbtn danger', type: 'button', title: 'Batalkan', html: ic('x', 'sm'), onclick: function () {
            confirmDlg('Batalkan "' + i.label + '"? Perintah ini tidak akan dikirim.', 'Batalkan').then(function (ok) { if (ok) { Outbox.cancel(i.opId); drawQ(); } });
          } })));
      });
      if (Outbox.failed.length) {
        qc.append(el('div', { class: 'between mt' }, el('b', { class: 'sm' }, 'Gagal terkirim'), el('button', { class: 'linkbtn', type: 'button', onclick: function () { Outbox.clearFailed(); drawQ(); } }, 'Bersihkan')));
        Outbox.failed.slice().reverse().forEach(function (f) { qc.append(el('div', { class: 'sm', style: 'padding:6px 0;border-bottom:1px solid var(--line2)' }, el('b', null, f.label), ' — ', el('span', { class: 'muted' }, f.err + ' · ' + fmtDate(f.at, true)))); });
      }
    };
    drawQ(); qc._draw = drawQ;
    $('.grid2', v).append(qc);
    if (!PageAccount._qb) { PageAccount._qb = true; Bus.on('outbox', function () { var q = $('#qcard'); if (q && q._draw) q._draw(); }); }
    if (!u.remote) $('#avb', v).onclick = function () {
      var b = this;
      var inp = el('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: function () {
        var f = inp.files[0]; inp.remove(); if (!f) return;
        busy(b, true);
        var tryAt = function (sz) { return compressImage(f, sz, 0.82, 'image/webp').then(function (u2) { return u2.length > 38000 && sz > 96 ? tryAt(sz - 48) : u2; }); };
        tryAt(256).then(function (data) { return API.call('profile.photo', { data: data }); }).then(function (r) {
          DB.photo = r.photo; saveDb(); App.header && App.header(); $('#btnAvatar').innerHTML = avatarHtml(DB.me.name, DB.photo); Router.paint(Router.cur); toast('Foto profil diperbarui', 'ok');
        }).catch(function (e) { toast(e.network ? 'Butuh sinyal untuk mengganti foto profil' : e.message, 'err'); }).finally(function () { busy(b, false); });
      } });
      if (DB.photo) {
        modal({ mini: true, title: 'Foto profil', body: el('p', { class: 'cmsg' }, 'Ganti foto atau hapus foto profil Anda?'), actions: [
          { label: 'Hapus foto', onClick: function (c) { c(); API.call('profile.photo', { data: '' }).then(function () { DB.photo = ''; saveDb(); $('#btnAvatar').innerHTML = avatarHtml(DB.me.name, ''); Router.paint(Router.cur); toast('Foto profil dihapus', 'ok'); }).catch(function (e) { toast(e.message, 'err'); }); } },
          { label: 'Ganti foto', cls: 'primary', onClick: function (c) { c(); document.body.append(inp); inp.click(); } }] });
      } else { document.body.append(inp); inp.click(); }
    };
    if ($('#updc', v)) $('#updc', v).onclick = function () { Updater.check(true); };
    if (Native.available) Updater.info().then(function (i) { var x = $('#appv', v); if (x && i && i.version) x.textContent = i.version; });
    if ($('#rx', v)) $('#rx', v).onclick = function (e) { busy(e.currentTarget, true); Remote.stop(); };
    if ($('#rw', v)) {
      var all = [], box = $('#rwl', v);
      var drawRw = function () {
        var q = $('#rwq', v).value.toLowerCase().trim();
        var list = all.filter(function (t) { return !q || (t.name + ' ' + t.username + ' ' + t.roleLabel + ' ' + t.companyName).toLowerCase().indexOf(q) >= 0; });
        box.innerHTML = list.length ? '' : '<p class="muted">Tidak ada akun.</p>';
        list.slice(0, 80).forEach(function (t) {
          box.append(el('div', { class: 'li', style: 'cursor:default' }, el('div', { class: 'avatar', style: 'width:38px;height:38px;display:grid;place-items:center;font-size:12px;border-width:2px', html: avatarHtml(t.name, t.photo) }),
            el('div', { class: 'grow' }, el('div', { class: 't' }, t.name), el('div', { class: 's' }, t.roleLabel + ' · ' + (t.companyName || '-') + (t.remoteBy && !t.remoteMine ? ' · sedang dibuka ' + t.remoteBy : ''))),
            el('button', { class: 'btn sm ' + (t.remoteMine ? 'primary' : 'soft'), type: 'button', disabled: !!(t.remoteBy && !t.remoteMine), onclick: function (e) {
              var b = e.currentTarget;
              confirmDlg('Masuk ke ruang kerja ' + t.name + ' (' + t.roleLabel + ')? ' + t.name + ' akan menerima notifikasi dan akunnya terkunci sementara sampai Anda keluar remote.', 'Masuk', { title: 'Remote workspace', danger: false })
                .then(function (ok) { if (!ok) return; busy(b, true); return Remote.start(t); }).catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
            } }, t.remoteMine ? 'Lanjutkan' : 'Masuk')));
        });
        $('#rwn', v).textContent = all.length + ' akun';
      };
      $('#rwq', v).oninput = drawRw;
      API.call('remote.targets').then(function (l) { all = l; drawRw(); }).catch(function (e) { box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; });
    }
    $('#rs', v).onclick = function () { Sync.run(true).then(function () { toast('Data disinkronkan', 'ok'); }).catch(function (e) { toast(e.message, 'err'); }); };
    $('#tn', v).onclick = function () { API.call('notif.test').then(function () { toast('Notifikasi tes dikirim', 'ok'); setTimeout(Sync.check, 1500); }).catch(function (e) { toast(e.message, 'err'); }); };
    if ($('#pf', v)) $('#pf', v).onsubmit = function (e) {
      e.preventDefault(); var b = $('#pb', v); busy(b, true);
      API.call('auth.changePassword', { oldPassword: e.target.o.value, newPassword: e.target.n.value }).then(function () { toast('Password diganti', 'ok'); e.target.reset(); })
        .catch(function (er) { toast(er.message, 'err'); }).finally(function () { busy(b, false); });
    };
  }
};

/* ================= Login ================= */
var PageLogin = {
  pub: true,
  render: function (v) {
    var cfg = DB.cfg || {};
    var tag = function (cls) { return '<div class="tag' + (cls ? ' ' + cls : '') + '"><span class="txt">#KolaborasiMajuBersama</span><svg viewBox="0 0 400 26" preserveAspectRatio="none" aria-hidden="true"><path class="s1" d="M6 16 C 70 8, 150 6, 230 9 S 360 13, 394 7"/><path class="s2" d="M120 22 C 190 16, 260 15, 330 18"/></svg></div>'; };
    v.innerHTML = '<div class="lgp" id="lgp"><div class="hero"><div class="copy">' + tag('') + '<small>' + esc(cfg.appName || 'PSCorp') + ' · E-commerce layanan internal</small></div>' +
      '<div class="team"><img src="img/team-1.webp" alt=""><img src="img/team-2.webp" alt=""><img src="img/team-3.webp" alt=""></div></div>' +
      '<div class="side"><form class="card login" id="lf"><div class="logo"><img src="' + esc(cfg.appLogo || 'img/logo.png') + '" alt="PSCorp"></div>' +
      '<div class="ctw">' + tag('ctag') + '</div>' +
      '<div class="fld"><label class="lbl">Username</label><input name="u" autocomplete="username" autocapitalize="none" required></div>' +
      '<div class="fld"><label class="lbl">Password</label><input name="p" type="password" autocomplete="current-password" required></div>' +
      '<button class="btn primary block" id="lb">Masuk</button><p class="muted sm" style="text-align:center;margin:16px 0 0">Akun dibuat & dikelola Superadmin. Login tersimpan di perangkat ini.</p></form></div></div>';
    var lg = $('#lgp', v);
    Bumper.whenGone(function () { requestAnimationFrame(function () { lg.classList.add('on'); }); });
    $('#lf', v).onsubmit = function (e) {
      e.preventDefault(); var b = $('#lb', v); busy(b, true);
      API.call('auth.login', { username: e.target.u.value, password: e.target.p.value }).then(function (r) { return App.loggedIn(r); })
        .catch(function (er) { busy(b, false); toast(er.message, 'err'); });
    };
  }
};
