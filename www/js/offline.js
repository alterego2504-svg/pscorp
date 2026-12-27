/* PSCorp — mode offline.
 *  - Outbox: antrean perintah & unggahan yang tersimpan di perangkat, dikirim berurutan saat ada sinyal.
 *    Perintah ber-opId sehingga server tidak mencatat dua kali walau terkirim ulang.
 *  - Unggahan: file disimpan dulu (IndexedDB / salinan native), dikirim per potongan dan bisa melanjutkan
 *    dari byte terakhir bila sinyal putus. Checkout yang memakai dokumen itu menunggu unggahannya selesai.
 *  - APK: antrean juga disalin ke sisi native agar tetap terkirim di latar belakang saat aplikasi ditutup.
 *  - DocCache: dokumen yang pernah dibuka tersimpan di perangkat dan bisa dibuka lagi tanpa sinyal.
 */
'use strict';

/* ================= IndexedDB kecil ================= */
var IDB = (function () {
  var dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('Penyimpanan offline tidak didukung'));
      var r = indexedDB.open('pscorp', 1);
      r.onupgradeneeded = function () { var d = r.result; if (!d.objectStoreNames.contains('files')) d.createObjectStore('files'); if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('IndexedDB gagal')); };
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return open().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(store, mode), s = t.objectStore(store), out;
        out = fn(s);
        t.oncomplete = function () { res(out && 'result' in out ? out.result : out); };
        t.onerror = t.onabort = function () { rej(t.error || new Error('IndexedDB gagal')); };
      });
    });
  }
  return {
    get: function (store, k) { return tx(store, 'readonly', function (s) { return s.get(k); }); },
    put: function (store, k, v) { return tx(store, 'readwrite', function (s) { s.put(v, k); }); },
    del: function (store, k) { return tx(store, 'readwrite', function (s) { s.delete(k); }).catch(function () {}); },
    all: function (store) {
      return open().then(function (d) {
        return new Promise(function (res, rej) {
          var out = [], c = d.transaction(store, 'readonly').objectStore(store).openCursor();
          c.onsuccess = function () { var cur = c.result; if (cur) { out.push({ key: cur.key, value: cur.value }); cur.continue(); } else res(out); };
          c.onerror = function () { rej(c.error); };
        });
      });
    },
    clear: function (store) { return tx(store, 'readwrite', function (s) { s.clear(); }); }
  };
})();

/* ================= Antrean (Outbox) ================= */
var Outbox = (function () {
  var BACKOFF = [3, 6, 12, 30, 60, 120, 300];               // detik
  var RETRY_CODES = ['REMOTE_LOCK', 'REMOTE_END', 'BUSY', 'SERVER', 'ERR', 'AUTH'];
  var saved = LS.get('outbox', null);
  if (Array.isArray(saved)) saved = { q: saved };            // format lama
  saved = saved || {};
  var O = {
    q: (saved.q || []).map(function (i) { i.kind = i.kind || 'api'; if (i.state === 'send') i.state = 'wait'; return i; }),
    map: saved.map || {},                                    // id unggahan lokal → id dokumen server
    failed: saved.failed || [],
    uid: saved.uid || null,
    waiters: {}, lane: { A: false, U: false }, timer: null, paused: false, nativeQ: null
  };

  function newId(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  var mirrorT = null, emitT = null;
  O.save = function () {
    LS.set('outbox', { uid: O.uid || (DB && DB.uid) || null, q: O.q, map: O.map, failed: O.failed.slice(-30) });
    clearTimeout(emitT); emitT = setTimeout(function () { Bus.emit('outbox'); }, 120);
    clearTimeout(mirrorT); mirrorT = setTimeout(O.mirror, 400);
  };
  O.pending = function () { return O.q.length; };
  O.items = function (filter) { return O.q.filter(filter || function () { return true; }); };
  O.uploadsFor = function (type, id) {
    return O.q.filter(function (i) { return i.kind === 'upload' && i.target && i.target.type === type && (!id || i.target.requestId === id); });
  };
  O.isLocal = function (id) { return /^lu/.test(String(id || '')); };

  /** Perintah API. tmp: {requests:[id], orders:[id]} data sementara yang dihapus saat selesai/gagal. */
  O.push = function (action, payload, label, rollback, opt) {
    var opId = newId('op');
    payload = Object.assign({}, payload, { opId: opId });
    var deps = (JSON.stringify(payload).match(/"lu[0-9a-z]{10,}"/g) || []).map(function (x) { return x.slice(1, -1); });
    O.q.push({ kind: 'api', opId: opId, action: action, payload: payload, label: label || action, at: Date.now(), tries: 0, state: 'wait', deps: deps, tmp: (opt && opt.tmp) || null });
    O.uid = DB.uid; O.save();
    var p = new Promise(function (res, rej) { O.waiters[opId] = { res: res, rej: rej, rollback: rollback }; });
    O.flush();
    return p;
  };

  /** Unggahan: simpan file di perangkat dulu, lalu kirim. Mengembalikan Promise id lokal ("lu…"). */
  O.upload = function (f, target, label) {
    var id = newId('lu');
    var item = { kind: 'upload', opId: id, name: f.name, size: f.size, mime: f.mime || 'application/octet-stream', target: target, label: label || ('Unggah ' + f.name),
      at: Date.now(), tries: 0, state: 'wait', p: 0, off: 0, store: f.file ? 'idb' : 'native', ref: f.ref || '' };
    var stage = f.file ? IDB.put('files', id, f.file) :
      Native.call('stage', { ref: f.ref, id: id }).then(function (r) { if (r && r.ref) item.ref = r.ref; }).catch(function () { /* APK lama: pakai ref asli */ });
    return stage.then(function () {
      O.q.push(item); O.uid = DB.uid; O.save(); O.flush();
      return id;
    });
  };

  /* ---------- pengiriman ---------- */
  function retryable(e, item) {
    if (e.network) return true;
    if (RETRY_CODES.indexOf(e.code) < 0) return false;
    return e.code === 'ERR' ? item.tries < 6 : true;
  }
  function schedule() {
    clearTimeout(O.timer);
    var nexts = O.q.filter(function (i) { return i.next; }).map(function (i) { return i.next; });
    if (!nexts.length) return;
    O.timer = setTimeout(O.flush, Math.max(500, Math.min.apply(null, nexts) - Date.now()));
  }
  function wait(item, e) {
    item.tries++; item.state = 'wait'; item.err = e.network ? 'Menunggu sinyal' : e.message;
    item.next = Date.now() + BACKOFF[Math.min(item.tries - 1, BACKOFF.length - 1)] * 1000 * (0.85 + Math.random() * 0.3);
    if (e.network) { $('#offline') && ($('#offline').hidden = false); Sync.setDot('err'); }
    O.save(); schedule();
  }
  function cleanupTmp(item) {
    var t = item.tmp; if (!t) return;
    (t.requests || []).forEach(function (id) { delete DB.requests[id]; });
    (t.orders || []).forEach(function (id) { delete DB.orders[id]; });
  }
  function done(item, data) {
    O.q = O.q.filter(function (x) { return x !== item; }); O.save();
    var w = O.waiters[item.opId]; delete O.waiters[item.opId];
    if (w) w.res(data);
    else { cleanupTmp(item); changed(); toast(item.label + ' terkirim', 'ok'); }
    if (!O.q.length) { Sync.setDot(''); $('#offline') && ($('#offline').hidden = true); Sync.run().catch(function () {}); }
  }
  function fail(item, e) {
    O.q = O.q.filter(function (x) { return x !== item; });
    O.failed.push({ label: item.label, err: e.message, at: Date.now() });
    O.save();
    var w = O.waiters[item.opId]; delete O.waiters[item.opId];
    if (w && w.rollback) w.rollback(); else { cleanupTmp(item); changed(); }
    if (item.kind === 'upload') { IDB.del('files', item.opId); dropLocalDoc(item.opId); if (item.store === 'native') Native.call('unstage', { id: item.opId }).catch(function () {}); }
    if (w) w.rej(e); else toast(item.label + ' gagal: ' + e.message, 'err');
    Sync.run().catch(function () {});
  }
  /** Ganti id unggahan lokal dengan id dokumen server; dokumen yang gagal diunggah dilepas dari checkout. */
  function resolvePayload(item) {
    var s = JSON.stringify(item.payload).replace(/"(lu[0-9a-z]{10,})"/g, function (m, id) { return O.map[id] ? '"' + O.map[id] + '"' : m; });
    var p = JSON.parse(s);
    if (Array.isArray(p.docs)) p.docs = p.docs.filter(function (d) { return !O.isLocal(d.docId); });
    return p;
  }
  function depsPending(item) { return (item.deps || []).some(function (id) { return O.q.some(function (x) { return x.opId === id; }); }); }

  O.flush = function (force) {
    if (!S.token || O.paused) return;
    if (force) O.q.forEach(function (i) { i.next = 0; });
    runLane('U'); runLane('A');
  };
  function runLane(L) {
    if (O.lane[L]) return;
    var item = O.q.find(function (i) { return (L === 'U') === (i.kind === 'upload'); });
    if (!item) return;
    if (item.next && item.next > Date.now()) return schedule();
    if (L === 'A' && depsPending(item)) { item.state = 'deps'; return; }
    O.lane[L] = true; item.state = 'send'; Sync.setDot('busy');
    var job = L === 'U' ? sendUpload(item) : API.call(item.action, resolvePayload(item));
    job.then(function (data) { O.lane[L] = false; item.next = 0; done(item, data); if (L === 'U') applyDoc(item, data); }, function (e) {
      O.lane[L] = false;
      if (retryable(e, item)) wait(item, e); else fail(item, e);
    }).then(function () { O.flush(); });
  }

  /* ---------- unggahan ---------- */
  function paint(item) {
    $$('[data-up="' + item.opId + '"]').forEach(function (b) {
      var bar = b.querySelector('i'); if (bar) bar.style.width = Math.round(item.p * 100) + '%';
      var t = b.parentNode && b.parentNode.parentNode && b.parentNode.parentNode.querySelector('.up-st'); if (t) t.textContent = O.stateText(item);
    });
  }
  O.stateText = function (i) {
    if (i.state === 'send') return i.kind === 'upload' ? Math.round((i.p || 0) * 100) + '%' : 'Mengirim…';
    if (i.state === 'deps') return 'Menunggu unggahan';
    return i.err ? (i.err === 'Menunggu sinyal' ? 'Menunggu sinyal' : 'Dicoba lagi') : 'Antre';
  };
  var saveT2 = 0;
  function prog(item, p) { item.p = p; paint(item); if (Date.now() - saveT2 > 1500) { saveT2 = Date.now(); O.save(); } }
  function sendUpload(item) {
    var start = item.uploadId ? (item.off || item.store === 'native' ? API.call('upload.status', { uploadId: item.uploadId }) : Promise.resolve({ next: 0 })) : Promise.resolve(null);
    return start.then(function (st) {
      if (st && st.done) return st.doc;
      if (st && st.expired) { item.uploadId = ''; item.session = ''; item.off = 0; st = null; }
      if (st && st.next != null) item.off = st.next;
      var t = item.uploadId ? Promise.resolve() :
        API.call('upload.start', { name: item.name, mime: item.mime, size: item.size, target: item.target, native: item.store === 'native' })
          .then(function (r) { item.uploadId = r.uploadId; item.session = r.session; item.chunk = r.chunk; item.off = 0; O.save(); });
      return t.then(function () { return item.store === 'native' ? sendNative(item) : sendBrowser(item); });
    }).catch(function (e) {
      if (e.code === 'UPLOAD_EXPIRED') { item.uploadId = ''; item.off = 0; var x = new Error('Sesi unggah diulang'); x.network = true; throw x; }
      throw e;
    }).then(function (doc) {
      O.map[item.opId] = doc.id;
      IDB.del('files', item.opId);
      if (item.store === 'native') Native.call('unstage', { id: item.opId }).catch(function () {});
      return doc;
    });
  }
  function sendNative(item) {
    if (!item.session) return API.call('upload.start', { name: item.name, mime: item.mime, size: item.size, target: item.target, native: true })
      .then(function (r) { item.uploadId = r.uploadId; item.session = r.session; item.chunk = r.chunk; O.save(); return sendNative(item); });
    return Native.call('upload', { ref: item.ref, session: item.session, size: item.size, mime: item.mime, chunk: item.chunk || 4194304, resume: true }, function (p) { prog(item, p); })
      .catch(function (e) { var x = new Error(e.message); x.network = /HTTP 5|timeout|Unable to resolve|failed to connect|unexpected end|Software caused|reset|refused|Network|host/i.test(e.message); if (/HTTP 404|HTTP 410/.test(e.message)) { item.session = ''; item.uploadId = ''; x.network = true; } throw x; })
      .then(function (r) { return API.call('upload.commit', { uploadId: item.uploadId, fileId: r.fileId }); })
      .then(function (r) { prog(item, 1); return r.doc; });
  }
  function sendBrowser(item) {
    return IDB.get('files', item.opId).then(function (blob) {
      if (!blob) throw Object.assign(new Error('File tidak ditemukan di perangkat, pilih ulang'), { code: 'VALIDATION' });
      var chunk = item.chunk || 4194304;
      function next() {
        var off = item.off || 0;
        var part = blob.slice(off, Math.min(item.size, off + chunk));
        return readB64(part).then(function (b64) { return API.call('upload.chunk', { uploadId: item.uploadId, offset: off, data: b64 }); }).then(function (r) {
          if (r.done) { prog(item, 1); return r.doc; }
          item.off = r.next; prog(item, r.next / item.size); return next();
        });
      }
      return next();
    });
  }
  /** Dokumen selesai diunggah → ganti tempat-sementara di keranjang / pengajuan. */
  function applyDoc(item, doc) {
    var swap = function (list) { (list || []).forEach(function (m) { if (m.docId === item.opId) m.docId = doc.id; }); };
    if (item.target.type === 'cart') {
      var has = function (list) { return (list || []).some(function (m) { return m.docId === item.opId; }); };
      var inCart = has(DB.cart && DB.cart.docs) || (typeof Checkout !== 'undefined' && Checkout.direct && has(Checkout.direct.docs));
      // dokumen yang sudah "dibawa" checkout di antrean tidak dikembalikan ke keranjang
      if (inCart) DB.cartDocs = (DB.cartDocs || []).filter(function (d) { return d.id !== item.opId; }).concat([doc]);
      swap(DB.cart && DB.cart.docs);
      if (typeof Checkout !== 'undefined' && Checkout.direct) swap(Checkout.direct.docs);
      if (DB.cart) Cart.save(); else changed('cart');
    } else {
      changed('docs');
      if (Router.cur && Router.cur.key === 'req/' + item.target.requestId) Router.paint(Router.cur);
    }
  }
  function dropLocalDoc(id) {
    DB.cartDocs = (DB.cartDocs || []).filter(function (d) { return d.id !== id; });
    var drop = function (list) { return (list || []).filter(function (m) { return m.docId !== id; }); };
    if (DB.cart) DB.cart.docs = drop(DB.cart.docs);
    if (typeof Checkout !== 'undefined' && Checkout.direct) Checkout.direct.docs = drop(Checkout.direct.docs);
    changed('cart');
  }

  /** Batalkan satu item antrean. */
  O.cancel = function (opId) {
    var item = O.q.find(function (x) { return x.opId === opId; });
    if (!item) return;
    if (item.state === 'send') return toast('Sedang dikirim, tunggu sebentar', 'err');
    fail(item, new Error('Dibatalkan'));
  };
  O.clearFailed = function () { O.failed = []; O.save(); };

  /** Sesi berganti ke pengguna lain → antrean lama dibuang; pengguna sama → dilanjutkan. */
  O.adopt = function (uid) {
    if (O.uid && O.uid !== uid && O.q.length) {
      O.q.forEach(function (i) { if (i.kind === 'upload') IDB.del('files', i.opId); });
      O.q = []; O.failed = []; O.map = {};
    }
    O.uid = uid; O.save();
  };

  /* ---------- salinan antrean di APK (kirim latar belakang) ---------- */
  O.mirror = function () {
    if (Native.kind !== 'android' || O.nativeQ === false || !S.token) return;
    var items = O.q.filter(function (i) { return i.kind === 'api' || i.store === 'native'; });
    Native.call('queue.sync', { api: CFG.API_URL, token: S.token, meta: meta(), map: O.map, items: items })
      .then(function () { O.nativeQ = true; }).catch(function () { O.nativeQ = false; });
  };
  /** Ambil hasil yang dikirim native saat aplikasi di latar belakang. */
  O.pullNative = function () {
    if (Native.kind !== 'android' || O.nativeQ === false) return Promise.resolve();
    return Native.call('queue.results').then(function (r) {
      O.nativeQ = true;
      var ids = [];
      (r && r.updates || []).forEach(function (u) { var it = O.q.find(function (x) { return x.opId === u.opId; }); if (it) { it.uploadId = u.uploadId || it.uploadId; it.session = u.session || it.session; } });
      (r && r.done || []).forEach(function (d) {
        ids.push(d.opId);
        var it = O.q.find(function (x) { return x.opId === d.opId; });
        if (!it) return;
        if (d.ok) {
          if (it.kind === 'upload') { O.map[it.opId] = d.data && d.data.id; IDB.del('files', it.opId); }
          done(it, d.data);
          if (it.kind === 'upload') applyDoc(it, d.data);
        } else fail(it, Object.assign(new Error(d.error || 'Gagal'), { code: d.code }));
      });
      O.save();
      if (ids.length) return Native.call('queue.ack', { ids: ids });
    }).catch(function () { O.nativeQ = false; });
  };

  /* ---------- pemicu ---------- */
  Bus.on('outbox', function () { O.q.forEach(paint); });
  window.addEventListener('online', function () { O.flush(true); Sync.run().catch(function () {}); });
  Bus.on('native', function (m) {
    if (m.event === 'bg') { O.paused = true; O.mirror(); }
    if (m.event === 'fg') { O.pullNative().then(function () { O.paused = false; O.flush(true); }); }
  });
  return O;
})();

/* ================= Dokumen tersimpan offline ================= */
var DocCache = {
  MAX: 300 * 1048576,
  get: function (id) { return IDB.get('docs', id).catch(function () { return null; }); },
  put: function (id, rec) {
    rec.at = Date.now();
    return IDB.put('docs', id, rec).then(DocCache.trim).catch(function () { /* penyimpanan penuh: abaikan */ });
  },
  list: function () { return IDB.all('docs').catch(function () { return []; }); },
  usage: function () { return DocCache.list().then(function (l) { return { count: l.length, bytes: l.reduce(function (a, x) { return a + (x.value.size || 0); }, 0) }; }); },
  trim: function () {
    return DocCache.list().then(function (l) {
      var total = l.reduce(function (a, x) { return a + (x.value.size || 0); }, 0);
      l.sort(function (a, b) { return (a.value.at || 0) - (b.value.at || 0); });
      var dels = [];
      while (total > DocCache.MAX && l.length) { var x = l.shift(); total -= x.value.size || 0; dels.push(IDB.del('docs', x.key)); }
      return Promise.all(dels);
    });
  },
  clear: function () { return IDB.clear('docs'); },
  has: {}
};
DocCache.list().then(function (l) { l.forEach(function (x) { DocCache.has[x.key] = 1; }); });

/** Ambil isi dokumen: salinan di perangkat bila ada (bisa tanpa sinyal), bila tidak dari server lalu disimpan. */
function fetchDoc(doc, btn) {
  return DocCache.get(doc.id).then(function (hit) {
    if (hit && hit.parts) { hit.at = Date.now(); IDB.put('docs', doc.id, hit); return { parts: hit.parts, name: hit.name || doc.name, mime: hit.mime || doc.mime }; }
    var parts = [], name = doc.name, mime = doc.mime, size = 0;
    var step = function (off) {
      return API.call('file.read', { docId: doc.id, offset: off }).then(function (r) {
        parts.push(r.data); name = r.name; mime = r.mime; size = r.size;
        if (r.next != null) { if (btn) btn.innerHTML = Math.round(r.next / r.size * 100) + '%'; return step(r.next); }
      });
    };
    return step(0).then(function () {
      DocCache.put(doc.id, { name: name, mime: mime, size: size, parts: parts }); DocCache.has[doc.id] = 1;
      return { parts: parts, name: name, mime: mime };
    }, function (e) {
      if (e.network) throw new Error('Dokumen ini belum pernah dibuka di perangkat ini, jadi butuh sinyal untuk mengambilnya.');
      throw e;
    });
  });
}
/** Unduh dokumen ke perangkat. */
function downloadDoc(doc, btn) {
  busy(btn, true);
  return fetchDoc(doc, btn).then(function (f) { return saveB64Parts(f.parts, f.name, f.mime); })
    .catch(function (e) { toast(e.message, 'err'); }).finally(function () { busy(btn, false); });
}

/* ================= update-49: bagikan berkas ke WhatsApp ================= */
var Wa = {
  /** APK yang mendukung (v1.4.2+), atau browser HP yang bisa membagikan berkas. EXE & laptop: tidak tampil. */
  can: function () {
    if (Native.kind === 'android') return (LS.get('nativeCaps', []) || []).indexOf('shareFile') >= 0;
    if (Native.kind) return false;
    var phone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) && navigator.maxTouchPoints > 0;
    try { return phone && !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch (e) { return false; }
  },
  share: function (doc, btn) {
    if (Wa._busy) return; Wa._busy = true;
    var t = toast('Menyiapkan berkas untuk WhatsApp…');
    busy(btn, true);
    return fetchDoc(doc, btn).then(function (f) {
      if (Native.kind === 'android') return Native.call('shareFile', { name: f.name, mime: f.mime, parts: f.parts });
      var bytes = f.parts.map(function (b) { var s = atob(b), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; });
      var file = new File(bytes, f.name, { type: f.mime || 'application/octet-stream' });
      return navigator.share({ files: [file] }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        if (e && e.name === 'NotAllowedError') return toast('Berkas sudah siap. Ketuk lagi tombol WhatsApp.', 'ok');   // jeda unduh terlalu lama untuk browser
        throw e;
      });
    }).catch(function (e) { toast(e.message || 'Gagal membagikan', 'err'); })
      .finally(function () { Wa._busy = false; busy(btn, false); if (t && t.remove) t.remove(); });
  },
  /** Tombol ikon WhatsApp (kosong bila tidak didukung). */
  btn: function (doc, cls) {
    if (!Wa.can()) return null;
    return el('button', { class: 'iconbtn wa-btn' + (cls ? ' ' + cls : ''), type: 'button', title: 'Bagikan ke WhatsApp', 'aria-label': 'Bagikan ' + (doc.name || 'berkas') + ' ke WhatsApp',
      html: ic('whatsapp', 'sm'), onclick: function (e) { e.stopPropagation(); Wa.share(doc, e.currentTarget); } });
  }
};

