/* PSCorp — animasi angka & grafik (update-49; update-51: lebih lambat, diputar ulang tiap Dashboard dibuka,
 * penanda perubahan "+N" untuk angka Dashboard yang berbeda dari kunjungan sebelumnya).
 * Angka di kotak status/statistik berjalan dari nilai lama ke nilai baru; batang & donat tumbuh;
 * garis tren tergambar. Hanya saat nilainya berubah (atau tampil pertama kali di sesi ini).
 * Mengikuti setelan "kurangi animasi" perangkat. Tidak menyentuh server. */
var Motion = (function () {
  var NUM = '.tk-tile b, .db-total b, .db-tile b, .db-li b, .db-sum b, .db-avg b, .db-done b, .db-bt b, .db-donut svg text:first-of-type';
  var BAR = '.db-stack, .db-track1 > i';
  var mem = {}, busy = typeof WeakSet === 'function' ? new WeakSet() : null, DUR = 1300;
  var rm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var off = function () { return rm.matches || document.hidden; };
  var ease = function (t) { return 1 - Math.pow(1 - t, 3); };

  // "Diselesaikan periode ini: 12 pengajuan" → { a:'Diselesaikan periode ini: ', n:12, d:0, b:' pengajuan' }
  function parse(t) {
    var m = /^([^\d]*?)(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d+))?(.*)$/.exec(t || '');
    if (!m) return null;
    var d = m[3] ? m[3].length : 0;
    return { a: m[1], n: Number(m[2].replace(/\./g, '') + (d ? '.' + m[3] : '')), d: d, b: m[4] };
  }
  function fmt(p, v) {
    var s = v.toFixed(p.d).split('.');
    return p.a + s[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (s[1] ? ',' + s[1] : '') + p.b;
  }
  function countTo(node, p, from) {
    if (busy) busy.add(node);
    var t0 = performance.now();
    (function step(now) {
      var k = Math.min(1, (now - t0) / DUR);
      node.textContent = fmt(p, from + (p.n - from) * ease(k));
      if (k < 1 && node.isConnected) requestAnimationFrame(step);
      else { node.textContent = fmt(p, p.n); if (busy) busy.delete(node); }
    })(t0);
  }
  // Penanda perubahan (Dashboard): bandingkan dengan nilai saat terakhir dilihat
  var seen = LS.get('mvSeen', {}) || {}, saveT = 0;
  function saveSeen() { clearTimeout(saveT); saveT = setTimeout(function () { LS.set('mvSeen', seen); }, 400); }
  function delta(node, k, n) {
    var was = seen[k]; seen[k] = n; saveSeen();
    if (was === undefined || was === n) return;
    var host = node.closest('.db-total, .db-tile, .db-done'); if (!host) return;   // hanya kotak statistik utama
    var old = host.querySelector(':scope > .mv-d'); if (old) old.remove();
    var dv = Math.round((n - was) * 100) / 100;
    host.classList.add('mv-host', 'mv-hl');
    var chip = el('span', { class: 'mv-d ' + (dv > 0 ? 'up' : 'down'), title: 'Sebelumnya ' + String(was).replace('.', ',') }, (dv > 0 ? '+' : '−') + String(Math.abs(dv)).replace('.', ','));
    host.append(chip);
    setTimeout(function () { chip.classList.add('out'); host.classList.remove('mv-hl'); setTimeout(function () { chip.remove(); }, 600); }, 6000);
  }
  function key(view, sel, i) { return (view.getAttribute('data-route') || '') + '|' + sel + '|' + i; }

  function nums(view) {
    NUM.split(', ').forEach(function (sel) {
      Array.prototype.forEach.call(view.querySelectorAll(sel), function (node, i) {
        if (busy && busy.has(node) || node.children.length) return;
        var p = parse(node.textContent.trim()); if (!p) return;
        var k = key(view, sel, i), prev = mem[k];
        mem[k] = p.n;
        if ((view.getAttribute('data-route') || '') === 'dash') delta(node, k, p.n);
        if (prev === p.n || off() || !p.n && prev === undefined) return;
        countTo(node, p, prev === undefined ? 0 : prev);
      });
    });
  }
  function bars(view) {
    var grow = [];
    Array.prototype.forEach.call(view.querySelectorAll(BAR), function (b, i) {
      if (b._mv) return; b._mv = 1;
      var k = key(view, 'bar', i), to = b.style.width || '100%', prev = mem[k];
      mem[k] = to;
      if (prev === to || off()) return;
      b.style.transition = 'none'; b.style.width = prev || '0%'; grow.push([b, to]);
    });
    Array.prototype.forEach.call(view.querySelectorAll('.db-donut svg circle[stroke-dasharray]'), function (c, i) {
      if (c._mv) return; c._mv = 1;
      var k = key(view, 'arc', i), to = [c.getAttribute('stroke-dasharray'), c.getAttribute('stroke-dashoffset')], prev = mem[k];
      mem[k] = to;
      if (prev && prev[0] === to[0] && prev[1] === to[1] || off()) return;
      var C = to[0].split(' ')[1];
      c.style.transition = 'none'; c.style.strokeDasharray = prev ? prev[0] : '0 ' + C; c.style.strokeDashoffset = prev ? prev[1] : to[1];
      grow.push([c, to]);
    });
    Array.prototype.forEach.call(view.querySelectorAll('.db-chart svg path.db-la, .db-chart svg path.db-lb'), function (pth, i) {
      if (pth._mv) return; pth._mv = 1;
      var k = key(view, 'line', i), d = pth.getAttribute('d');
      if (mem[k] === d || off()) { mem[k] = d; return; }
      mem[k] = d;
      var L = pth.getTotalLength ? pth.getTotalLength() : 0; if (!L) return;
      pth.style.transition = 'none'; pth.style.strokeDasharray = L + ' ' + L; pth.style.strokeDashoffset = String(L);
      grow.push([pth, null]);
    });
    if (!grow.length) return;
    void view.offsetWidth;
    requestAnimationFrame(function () {
      grow.forEach(function (g) {
        var e = g[0], to = g[1];
        e.style.transition = '';
        if (to === null) e.style.strokeDashoffset = '0';
        else if (Array.isArray(to)) { e.style.strokeDasharray = to[0]; e.style.strokeDashoffset = to[1]; }
        else e.style.width = to;
        e.classList.add('mv');
      });
    });
  }
  function run(view) { if (!view || view.hidden) return; nums(view); bars(view); }
  /** Putar ulang semua animasi di halaman (dari nol), mis. saat Dashboard dibuka lagi atau pindah tab. */
  function replay(view) {
    if (!view || view.hidden || off()) return;
    var pre = (view.getAttribute('data-route') || '') + '|';
    Object.keys(mem).forEach(function (k) { if (k.indexOf(pre) === 0) delete mem[k]; });
    Array.prototype.forEach.call(view.querySelectorAll(BAR + ', .db-donut svg circle[stroke-dasharray], .db-chart svg path'), function (e) { e._mv = 0; e.classList.remove('mv'); });
    run(view);
  }
  if (window.Bus) Bus.on('show', function (v) { if (v && v.key === 'dash') requestAnimationFrame(function () { replay(v.el); }); });

  var queued = false;
  function scan() {
    queued = false;
    var v = Router.cur && Router.cur.el;
    run(v);
  }
  function start() {
    var root = document.getElementById('views'); if (!root || !window.MutationObserver) return;
    new MutationObserver(function () { if (!queued) { queued = true; requestAnimationFrame(scan); } }).observe(root, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  return { run: run, replay: replay, parse: parse, fmt: fmt };
})();
