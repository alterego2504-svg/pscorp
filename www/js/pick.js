/* PSCorp — dropdown bergaya aplikasi.
 * Semua <select> di aplikasi otomatis diganti tampilannya (select asli tetap ada & tersembunyi,
 * jadi value/onchange yang sudah ada tetap berfungsi). Pencarian lokal muncul bila pilihan > 5.
 * Di HP tampil sebagai lembar dari bawah; di layar lebar sebagai kotak di bawah isian.
 * Juga menyediakan Pick.multi() untuk pilihan ganda dengan pencarian. */
'use strict';
var Pick = (function () {
  var SEARCH_MIN = 6, LIMIT = 200, cur = null;
  var norm = function (s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); };
  var isWide = function () { return window.matchMedia('(min-width:760px)').matches; };

  /* ---------- panel umum (dipakai single & multi) ---------- */
  function openPanel(o) {
    close();
    var items = o.items, sel = o.selected.slice(), q = '', active = -1, shown = [];
    var real = items.filter(function (x) { return !x.ph; }).length;
    var useSearch = real >= SEARCH_MIN;
    var list = el('div', { class: 'pk-list', role: 'listbox' });
    var search = useSearch ? el('input', { class: 'pk-q', type: 'search', placeholder: 'Cari ' + real + ' pilihan…', autocomplete: 'off', enterkeyhint: 'search' }) : null;
    var info = el('div', { class: 'pk-info' });
    var head = el('div', { class: 'pk-head' }, el('b', null, o.title || 'Pilih'), o.multi && o.max ? el('small', { class: 'muted' }, 'maks. ' + o.max) : null,
      el('button', { class: 'pk-x', type: 'button', 'aria-label': 'Tutup', onclick: function () { finish(false); } }, '✕'));
    var foot = o.multi ? el('div', { class: 'pk-foot' },
      el('span', { class: 'muted sm pk-count' }),
      el('button', { class: 'btn', type: 'button', onclick: function () { sel = []; draw(); } }, 'Kosongkan'),
      el('button', { class: 'btn primary', type: 'button', onclick: function () { finish(true); } }, 'Selesai')) : null;
    var box = el('div', { class: 'pk-box' + (isWide() && o.anchor ? ' pop' : ' sheet') }, head, search, list, info, foot);
    var back = el('div', { class: 'pk-back', onmousedown: function (e) { if (e.target === back) finish(o.multi); } }, box);
    document.body.append(back);

    function match(it) {
      if (!q) return true;
      var t = it.n || (it.n = norm(it.label + ' ' + it.value));
      return q.split(' ').every(function (w) { return t.indexOf(w) >= 0; });
    }
    function draw() {
      var all = items.filter(match);
      shown = all.slice(0, LIMIT);
      list.innerHTML = '';
      shown.forEach(function (it, i) {
        var on = sel.indexOf(String(it.value)) >= 0;
        var full = o.multi && !on && o.max && sel.length >= o.max;
        var row = el('div', { class: 'pk-it' + (on ? ' on' : '') + (i === active ? ' act' : '') + (it.ph ? ' ph' : '') + (full ? ' dis' : ''), role: 'option', 'aria-selected': on ? 'true' : 'false',
          onclick: function () { pickIt(it); } },
          o.multi ? el('span', { class: 'pk-cb' }) : null,
          el('span', { class: 'pk-l' }, it.label || '—'),
          !o.multi && on ? el('span', { class: 'pk-ck' }, '✓') : null);
        list.append(row);
      });
      info.textContent = !all.length ? 'Tidak ada pilihan yang cocok' : (all.length > shown.length ? 'Menampilkan ' + shown.length + ' dari ' + all.length + ' — ketik untuk mempersempit' : '');
      info.hidden = !info.textContent;
      if (foot) $('.pk-count', foot).textContent = sel.length + ' dipilih';
    }
    function pickIt(it) {
      var v = String(it.value);
      if (!o.multi) { sel = [v]; return finish(true); }
      var i = sel.indexOf(v);
      if (i >= 0) sel.splice(i, 1); else if (!o.max || sel.length < o.max) sel.push(v); else toast('Maksimal ' + o.max + ' pilihan', 'err');
      draw();
    }
    function place() {
      if (!box.classList.contains('pop')) return;
      var r = o.anchor.getBoundingClientRect(), vh = window.innerHeight, below = vh - r.bottom - 12, above = r.top - 12;
      var up = below < 260 && above > below, h = Math.min(420, Math.max(180, up ? above : below));
      box.style.left = Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 300) - 8)) + 'px';
      box.style.width = Math.max(r.width, 300) + 'px';
      box.style.maxHeight = h + 'px';
      box.style.top = up ? '' : (r.bottom + 4) + 'px';
      box.style.bottom = up ? (vh - r.top + 4) + 'px' : '';
    }
    function finish(commit) {
      if (!cur) return;
      close();
      if (commit) o.done(sel);
      if (o.anchor && isWide()) o.anchor.focus();
    }
    function key(e) {
      if (e.key === 'Escape') { e.preventDefault(); finish(o.multi); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); active = Math.max(0, Math.min(shown.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))); draw();
        var a = $('.pk-it.act', list); if (a) a.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault(); if (shown[active]) pickIt(shown[active]); else if (shown.length === 1) pickIt(shown[0]); else if (o.multi) finish(true);
      }
    }
    if (search) search.addEventListener('input', function () { q = norm(search.value); active = q ? 0 : -1; draw(); list.scrollTop = 0; });
    box.addEventListener('keydown', key);
    var onWin = function () { if (box.classList.contains('pop')) finish(o.multi); };
    window.addEventListener('resize', onWin);
    cur = { back: back, off: function () { window.removeEventListener('resize', onWin); } };
    draw(); place();
    if (!o.multi) { var on = $('.pk-it.on', list); if (on) on.scrollIntoView({ block: 'center' }); }
    if (search && isWide()) search.focus(); else box.setAttribute('tabindex', '-1'), box.focus();
  }
  function close() { if (cur) { cur.back.remove(); cur.off(); cur = null; } }

  /* ---------- pengganti <select> ---------- */
  function labelOf(s) { var o = s.options[s.selectedIndex]; return o ? o.textContent : ''; }
  function enhance(s) {
    if (s._ps || s.multiple || s.closest('.no-pick')) return;
    var btn = el('button', { type: 'button', class: 'psel', 'aria-haspopup': 'listbox' });
    s._ps = { btn: btn, sync: function () {
      var o = s.options[s.selectedIndex], t = labelOf(s);
      btn.textContent = t || '— Pilih —';
      btn.classList.toggle('ph', !o || o.value === '');
      btn.disabled = s.disabled;
      btn.title = t;
    } };
    s.classList.add('psel-native');
    s.after(btn);
    btn.addEventListener('click', function () {
      if (s.disabled) return;
      var items = Array.prototype.map.call(s.options, function (op) { return { value: op.value, label: op.textContent, ph: op.value === '' }; })
        .filter(function (op) { return !op.disabled; });
      var lab = s.closest('.fld') && s.closest('.fld').querySelector('.lbl');
      openPanel({ anchor: btn, items: items, selected: [s.value], title: lab ? lab.firstChild.textContent : (s.getAttribute('aria-label') || 'Pilih'),
        done: function (v) { if (String(s.value) !== v[0]) { s.value = v[0]; s.dispatchEvent(new Event('change', { bubbles: true })); s.dispatchEvent(new Event('input', { bubbles: true })); } } });
    });
    new MutationObserver(function () { s._ps.sync(); }).observe(s, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    s._ps.sync();
  }
  // value/selectedIndex/disabled yang diubah lewat kode → tombol ikut diperbarui
  ['value', 'selectedIndex', 'disabled'].forEach(function (p) {
    var d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, p);
    Object.defineProperty(HTMLSelectElement.prototype, p, { configurable: true, enumerable: d.enumerable, get: d.get,
      set: function (v) { d.set.call(this, v); if (this._ps) this._ps.sync(); } });
  });
  function scan(root) {
    if (root.tagName === 'SELECT') return enhance(root);
    if (root.querySelectorAll) Array.prototype.forEach.call(root.querySelectorAll('select'), enhance);
  }
  new MutationObserver(function (ms) {
    ms.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) scan(n); }); });
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('hashchange', close);

  return {
    /** Pilihan ganda: items [{value,label}], selected [], max, title → done(values) */
    multi: function (o) { o.multi = true; openPanel(o); },
    single: function (o) { openPanel(o); },
    close: close, enhance: scan
  };
})();
