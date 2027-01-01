/**
 * Letter.gs — surat "Checklist Pengajuan" (A4) dibuat sebagai Word (.docx), lalu dikonversi
 * lewat Google Docs menjadi PDF. Keduanya disimpan di folder Drive unit dan bisa diunduh.
 * Kop: logo PSCorp di kiri, logo Unit Kerja di kanan, nama & alamat Unit Kerja. Hitam putih (update-97).
 */
const ID_MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function idDate_(ms) {
  const p = Utilities.formatDate(new Date(Number(ms)), tz_(), 'yyyy-MM-dd').split('-');
  return Number(p[2]) + ' ' + ID_MONTHS[Number(p[1]) - 1] + ' ' + p[0];
}

const CHECK_STATUS = { lengkap: 'Lengkap', perbaikan: 'Perlu Perbaikan', belum: 'Belum Lengkap' };
/** Status per item: data lama "Tidak lengkap" / "Tidak berlaku" dianggap Belum Lengkap. */
function normItemSt_(s) { return CHECK_STATUS[s] ? s : (s === 'kurang' || s === 'na' ? 'belum' : ''); }
const CHECK_RESULT = { lengkap: 'Lengkap', perbaikan: 'Perlu Perbaikan', belum: 'Belum Lengkap' };
function normResult_(x) { return x === 'layak' ? 'lengkap' : (CHECK_RESULT[x] ? x : (x === 'kurang' ? 'perbaikan' : '')); }

/* ---------------- pembangun .docx sederhana ---------------- */
function xe_(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); }
function hex_(c, d) { c = String(c || '').replace('#', ''); return /^[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : d; }
/** Warna lebih terang (untuk latar baris). */
function tint_(hex, k) {
  const n = parseInt(hex, 16), mix = function (v) { return Math.round(v + (255 - v) * k); };
  return [mix(n >> 16 & 255), mix(n >> 8 & 255), mix(n & 255)].map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('').toUpperCase();
}

/** run teks. o: {b,i,sz (pt),color,u,font} */
function wr_(text, o) {
  o = o || {};
  const pr = (o.font ? '<w:rFonts w:ascii="' + o.font + '" w:hAnsi="' + o.font + '" w:cs="' + o.font + '"/>' : '') + (o.b ? '<w:b/>' : '') + (o.i ? '<w:i/>' : '') +
    (o.u ? '<w:u w:val="single"/>' : '') + (o.caps ? '<w:caps/>' : '') + (o.color ? '<w:color w:val="' + o.color + '"/>' : '') +
    (o.sz ? '<w:sz w:val="' + Math.round(o.sz * 2) + '"/><w:szCs w:val="' + Math.round(o.sz * 2) + '"/>' : '') + (o.sp ? '<w:spacing w:val="' + o.sp + '"/>' : '');
  return String(text).split('\n').map(function (t, i) {
    return '<w:r>' + (pr ? '<w:rPr>' + pr + '</w:rPr>' : '') + (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + xe_(t) + '</w:t></w:r>';
  }).join('');
}
/** paragraf. o: {al (left|center|right|both), before, after (twip), keep} */
function wp_(runs, o) {
  o = o || {};
  return '<w:p><w:pPr>' + (o.keep ? '<w:keepNext/>' : '') + '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after || 0) + '" w:line="' + (o.line || 252) + '" w:lineRule="auto"/>' +
    (o.al ? '<w:jc w:val="' + o.al + '"/>' : '') + '</w:pPr>' + (runs || '') + '</w:p>';
}
function border_(sides, color, sz) {
  return sides.map(function (s) { return '<w:' + s + ' w:val="' + (color ? 'single' : 'nil') + '" w:sz="' + (sz || 4) + '" w:space="0" w:color="' + (color || 'auto') + '"/>'; }).join('');
}
/** sel tabel. o: {w (twip), fill, borders: {top:'COLOR'...} , vAlign, span, mar} */
function wc_(content, o) {
  o = o || {};
  let b = '';
  if (o.borders) b = '<w:tcBorders>' + ['top', 'left', 'bottom', 'right'].map(function (s) {
    const c = o.borders[s];
    return '<w:' + s + ' w:val="' + (c ? 'single' : 'nil') + '" w:sz="' + (o.bsz || 4) + '" w:space="0" w:color="' + (c || 'auto') + '"/>';
  }).join('') + '</w:tcBorders>';
  return '<w:tc><w:tcPr><w:tcW w:w="' + o.w + '" w:type="dxa"/>' + (o.span ? '<w:gridSpan w:val="' + o.span + '"/>' : '') + b +
    (o.fill ? '<w:shd w:val="clear" w:color="auto" w:fill="' + o.fill + '"/>' : '') +
    (o.mar ? '<w:tcMar><w:top w:w="' + o.mar[0] + '" w:type="dxa"/><w:left w:w="' + o.mar[1] + '" w:type="dxa"/><w:bottom w:w="' + o.mar[2] + '" w:type="dxa"/><w:right w:w="' + o.mar[3] + '" w:type="dxa"/></w:tcMar>' : '') +
    '<w:vAlign w:val="' + (o.vAlign || 'center') + '"/></w:tcPr>' + (content || wp_('')) + '</w:tc>';
}
/** tabel. widths: lebar kolom (twip); o: {border: 'COLOR'|null, inside, mar, al, indent} */
function wt_(widths, rows, o) {
  o = o || {};
  const total = widths.reduce(function (a, b) { return a + b; }, 0);
  const bc = o.border || null, ic = o.inside === undefined ? bc : o.inside;
  return '<w:tbl><w:tblPr><w:tblW w:w="' + total + '" w:type="dxa"/>' + (o.al ? '<w:jc w:val="' + o.al + '"/>' : '') +
    '<w:tblBorders>' + border_(['top', 'left', 'bottom', 'right'], bc, o.bsz) + border_(['insideH', 'insideV'], ic, o.bsz) + '</w:tblBorders>' +
    '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="' + (o.mar ? o.mar[0] : 50) + '" w:type="dxa"/><w:left w:w="' + (o.mar ? o.mar[1] : 100) + '" w:type="dxa"/>' +
    '<w:bottom w:w="' + (o.mar ? o.mar[2] : 50) + '" w:type="dxa"/><w:right w:w="' + (o.mar ? o.mar[3] : 100) + '" w:type="dxa"/></w:tblCellMar></w:tblPr>' +
    '<w:tblGrid>' + widths.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>' +
    rows.map(function (r) {
      const cells = r.cells || r;
      return '<w:tr><w:trPr><w:cantSplit/>' + (r.h ? '<w:trHeight w:val="' + r.h + '" w:hRule="' + (r.exact ? 'exact' : 'atLeast') + '"/>' : '') + (r.header ? '<w:tblHeader/>' : '') + '</w:trPr>' + cells.join('') + '</w:tr>';
    }).join('') + '</w:tbl>';
}
/** gambar inline (rId), ukuran cm */
function wimg_(rid, wcm, hcm) {
  const cx = Math.round(wcm * 360000), cy = Math.round(hcm * 360000);
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="1" name="Logo"/>' +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>' +
    '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}
/** ukuran gambar PNG/JPEG dari bytes */
function imgSize_(bytes) {
  const b = function (i) { return bytes[i] & 255; };
  if (b(0) === 0x89 && b(1) === 0x50) return { w: (b(16) << 24) | (b(17) << 16) | (b(18) << 8) | b(19), h: (b(20) << 24) | (b(21) << 16) | (b(22) << 8) | b(23), ext: 'png' };
  if (b(0) === 0xFF && b(1) === 0xD8) {
    let i = 2;
    while (i < bytes.length - 9) {
      if (b(i) !== 0xFF) { i++; continue; }
      const m = b(i + 1), len = (b(i + 2) << 8) | b(i + 3);
      if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { h: (b(i + 5) << 8) | b(i + 6), w: (b(i + 7) << 8) | b(i + 8), ext: 'jpeg' };
      i += 2 + len;
    }
  }
  return null;
}

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ' +
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';


/** gambar di belakang teks (tanda air), di tengah halaman; ukuran cm */
function wback_(rid, wcm, hcm) {
  const cx = Math.round(wcm * 360000), cy = Math.round(hcm * 360000);
  return wimg_(rid, wcm, hcm).replace(/<wp:inline[^>]*>/, '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
    '<wp:positionH relativeFrom="page"><wp:posOffset>' + Math.round((7560000 - cx) / 2) + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>' + Math.round(8.6 * 360000 - cy / 2 + 360000) + '</wp:posOffset></wp:positionV>')
    .replace(/(<wp:extent[^>]*>)/, '$1<wp:wrapNone/>').replace('</wp:inline>', '</wp:anchor>');
}
/** data:image… → gambar untuk docx. */
function bytesLogo_(d) {
  if (!/^data:image\/(png|jpe?g);base64,/.test(d || '')) return null;
  try { const bytes = Utilities.base64Decode(d.split(',')[1]), z = imgSize_(bytes); return z && z.w && z.h ? { bytes: bytes, w: z.w, h: z.h, ext: z.ext } : null; } catch (e) { return null; }
}
/** Logo unit dari data organisasi. */
function unitLogo_(c, rid) {
  const g = bytesLogo_((c || {}).logoDoc);
  return g ? Object.assign(g, { rid: rid }) : null;
}
/** Kop semua surat: logo PSCorp, nama & alamat, logo unit di kanan, satu garis penuh. */
function kopSurat_(logo, unit, name, lines) {
  const W = 10206, h = 1.7, pic = function (rid, g, max) { const k = Math.min(h / g.h, max / g.w); return wimg_(rid, g.w * k, g.h * k); };
  const lw = logo ? Math.round(Math.min(h * logo.w / logo.h, 3.4) * 567) + 200 : 0, rw = unit ? 2100 : 0, bd = { bottom: '000000' };
  const text = wp_(wr_(name, { font: 'Arial', b: true, sz: 15, color: '000000' }), { after: 20 }) + lines.filter(Boolean).map(function (t) { return wp_(wr_(t, { font: 'Arial', sz: 9, color: '000000' })); }).join('');
  const w = [], c = [], add = function (x, n, v) { w.push(n); c.push(wc_(x, { w: n, borders: bd, bsz: 12, vAlign: 'center' })); };
  if (logo) add(wp_(pic('rIdLogo', logo, 3.4)), lw);
  add(text, W - lw - rw);
  if (unit) add(wp_(pic(unit.rid, unit, 3.5), { al: 'right' }), rw);
  return wt_(w, [c], { mar: [0, 0, 110, 0] });
}

/** Kop untuk PDF cadangan. */
function kopHtml_(name, address, phone, email, logo, unit) {
  const img = function (d) { return /^data:image\/(png|jpe?g);base64,/.test(d || '') ? '<img src="' + d + '" style="max-height:58px;max-width:120px">' : ''; };
  return '<table style="width:100%;border-collapse:collapse;border-bottom:2px solid #000;margin-bottom:16px"><tr><td style="width:60px;padding:0 12px 8px 0">' + img(logo || B_LOGO) + '</td><td style="padding-bottom:8px"><div style="font-size:16pt;font-weight:bold">' + esc_(name) + '</div><div style="font-size:9.5pt">' + esc_(address) + '</div><div style="font-size:9.5pt">' +
    [phone && 'Telp. ' + esc_(phone), email && esc_(email)].filter(Boolean).join(' · ') + '</div></td><td style="width:130px;text-align:right;padding-bottom:8px">' + img((unit || {}).logoDoc) + '</td></tr></table>';
}
/** Susun isi surat → {document, footer, image} */
function checklistDocx_(L) {
  const ac = '000000', light = 'F2F2F2', head1 = 'E6E6E6', grey = '000000', ink = '000000', mute = '000000';
  const W = 10206; // lebar isi A4 dengan margin 1,5 cm
  const font = 'Arial';
  const T = function (t, o) { return wr_(t, Object.assign({ font: font, sz: 10, color: ink }, o || {})); };
  let body = '';
  // --- kop surat ---
  body += kopSurat_(L.logo, L.unitLogo, L.unitName, [L.address, [L.phone ? 'Telp. ' + L.phone : '', L.email, L.website].filter(Boolean).join('   ·   ')]);
  // --- judul ---
  body += wp_(T('CHECKLIST PENGAJUAN', { b: true, sz: 21, sp: 10 }), { al: 'center', before: 200, after: 30 });
  body += wp_(T(L.subtitle, { i: true, sz: 12, color: '000000' }), { al: 'center', after: 40 });
  body += wp_(T('No. ' + L.letterNo + (L.version > 1 ? '  ·  Versi ' + L.version : ''), { sz: 8.5, color: mute }), { al: 'center', after: 160 });

  const head = function (t) { return wt_([W], [[wc_(wp_(T(t, { b: true, sz: 10.5 })), { w: W, fill: head1 })]], { border: grey, mar: [70, 120, 70, 120] }); };
  // --- identitas ---
  body += head('IDENTITAS PENGAJUAN');
  const pairs = L.identity.slice();
  if (pairs.length % 2) pairs.push(['', '']);
  const lw = 2150, vw = Math.floor(W / 2) - lw;
  body += wt_([lw, vw, lw, W - 2 * lw - vw], Array.from({ length: pairs.length / 2 }, function (_, i) {
    const a = pairs[2 * i], b = pairs[2 * i + 1], t = function (x, w, k) { return wc_(wp_(T(x, k ? { b: true, sz: 9 } : { sz: 9.5 })), { w: w }); };
    return { h: 300, cells: [t(a[0], lw, 1), t(a[1], vw), t(b[0], lw, 1), t(b[1], W - 2 * lw - vw)] };
  }), { border: grey, mar: [60, 120, 60, 80] });
  body += wp_('', { after: 160 });
  // --- tabel persyaratan ---
  const cwid = [560, 3500, 1200, 1700, W - 560 - 3500 - 1200 - 1700];
  const th = function (t, w) { return wc_(wp_(T(t, { b: true, sz: 10 }), { al: 'center' }), { w: w, fill: head1 }); };
  const rows = [{ header: true, h: 380, cells: [th('No', cwid[0]), th('Persyaratan', cwid[1]), th('Diterima', cwid[2]), th('Status', cwid[3]), th('Catatan', cwid[4])] }];
  L.items.forEach(function (it, n) {
    const rec = !!it.received, st = rec ? (CHECK_STATUS[normItemSt_(it.status)] || '—') : 'Belum diterima';
    const stc = ink;
    rows.push({ h: 400, cells: [
      wc_(wp_(T(String(n + 1), { sz: 9.5 }), { al: 'center' }), { w: cwid[0] }),
      wc_(wp_(T(it.label, { sz: 9.5 })), { w: cwid[1] }),
      wc_(wp_((rec ? T('\u2713 ', { sz: 11, b: true, color: ac, font: 'DejaVu Sans' }) + T('Ya', { sz: 9 }) : T('\u2610 ', { sz: 11, color: '000000', font: 'DejaVu Sans' }) + T('Belum', { sz: 9, color: mute })), { al: 'center' }), { w: cwid[2] }),
      wc_(wp_(T(st, { sz: 9.5, b: true, color: stc })), { w: cwid[3] }),
      wc_(wp_(T(it.note || '', { sz: 9 })), { w: cwid[4] })] });
  });
  if (!L.items.length) rows.push([wc_(wp_(T('Tidak ada daftar persyaratan', { i: true, color: mute }), { al: 'center' }), { w: W, span: 5 })]);
  body += wt_(cwid, rows, { border: '000000', mar: [50, 110, 50, 110] });
  body += wp_('', { after: 140 });
  // --- hasil ---
  body += head('HASIL PEMERIKSAAN');
  const third = Math.floor(W / 3);
  body += wt_([third, third, W - 2 * third], [{ h: 520, cells: ['lengkap', 'perbaikan', 'belum'].map(function (k, i) {
    const on = L.result === k;
    return wc_(wp_(T(on ? '\u2713 ' : '\u2610 ', { sz: 13, b: on, color: on ? ac : '000000', font: 'DejaVu Sans' }) + T(CHECK_RESULT[k], { b: true, sz: 11.5, color: on ? ink : mute }), { al: 'center' }),
      { w: i < 2 ? third : W - 2 * third, fill: on ? head1 : null });
  }) }], { border: '000000', inside: grey });
  body += wp_('', { after: 180 });
  // --- catatan (kiri) & tanda tangan pemeriksa (kanan) ---
  const sw = 3500, gap = 300, nw = W - sw - gap, bd = '000000';
  const noteCell = wt_([nw], [[wc_(wp_(T('CATATAN PEMERIKSA', { b: true, sz: 10.5 })), { w: nw, fill: head1 })], { h: 1500, cells: [wc_(wp_(T(L.note || 'Tidak ada catatan', { sz: 10 }), { line: 276 }), { w: nw, vAlign: 'top' })] }], { border: bd, mar: [70, 120, 70, 120] });
  const signCell = wt_([sw], [
    [wc_(wp_(T('Pemeriksa', { b: true, sz: 10.5 }), { al: 'center' }), { w: sw, fill: head1, borders: { top: bd, left: bd, right: bd, bottom: bd } })],
    { h: 1050, cells: [wc_(wp_(''), { w: sw, borders: { left: bd, right: bd } })] },
    [wc_(wp_(T(L.checker, { b: true, sz: 10.5, u: true }), { al: 'center' }) + wp_(T(L.dateText, { sz: 9.5, color: '000000' }), { al: 'center', before: 30 }),
      { w: sw, borders: { left: bd, right: bd, bottom: bd }, mar: [20, 100, 120, 100] })]
  ], { mar: [60, 100, 60, 100] });
  body += wt_([nw, gap, sw], [[wc_(noteCell + wp_('', { line: 60 }), { w: nw, vAlign: 'top' }), wc_(wp_(''), { w: gap }), wc_(signCell + wp_('', { line: 60 }), { w: sw, vAlign: 'top' })]], { mar: [0, 0, 0, 0] });
  body += wp_(T('Dokumen ini dibuat otomatis oleh aplikasi ' + L.appName + ' pada ' + L.dateText + '.', { sz: 7.5, color: '000000' }), { before: 200 });

  // --- footer: kontak + pita ---
  const contacts = [L.phone ? 'Telp. ' + L.phone : '', L.email, L.website].filter(Boolean);
  let footer = wt_([W], [{ h: 60, cells: [wc_(wp_('', { line: 60 }), { w: W, borders: { top: '000000' }, bsz: 12 })] }], { mar: [0, 0, 0, 0] });
  if (contacts.length) {
    const cw2 = Math.floor(W / contacts.length);
    footer += wt_(contacts.map(function (c, i) { return i < contacts.length - 1 ? cw2 : W - cw2 * (contacts.length - 1); }), [contacts.map(function (c, i) {
      return wc_(wp_(T(c, { sz: 9, color: '000000' }), { al: 'center' }), { w: i < contacts.length - 1 ? cw2 : W - cw2 * (contacts.length - 1), borders: null });
    })], { mar: [40, 80, 60, 80] });
  }
  footer += wp_('', { line: 120 });

  const sect = '<w:sectPr><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="760" w:right="850" w:bottom="900" w:left="850" w:header="400" w:footer="300" w:gutter="0"/></w:sectPr>';
  return {
    images: L.unitLogo ? [L.unitLogo] : [],
    document: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + W_NS + '><w:body>' + body + sect + '</w:body></w:document>',
    footer: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ' + W_NS + '>' + footer + '</w:ftr>'
  };
}

/** Kemas bagian-bagian menjadi file .docx (Blob). */
function docxBlob_(parts, image, name) {
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>';
  const drels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
    (parts.images || []).map(function (m) { return '<Relationship Id="' + m.rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + m.rid + '.' + m.ext + '"/>'; }).join('') +
    (image ? '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.' + image.ext + '"/>' : '') + '</Relationships>';
  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="id-ID"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>';
  const blobs = [
    Utilities.newBlob(ct, 'application/xml', '[Content_Types].xml'),
    Utilities.newBlob(rels, 'application/xml', '_rels/.rels'),
    Utilities.newBlob(parts.document, 'application/xml', 'word/document.xml'),
    Utilities.newBlob(drels, 'application/xml', 'word/_rels/document.xml.rels'),
    Utilities.newBlob(styles, 'application/xml', 'word/styles.xml'),
    Utilities.newBlob(parts.footer, 'application/xml', 'word/footer1.xml')
  ];
  if (image) blobs.push(Utilities.newBlob(image.bytes, 'image/' + image.ext, 'word/media/logo.' + image.ext));
  (parts.images || []).forEach(function (m) { blobs.push(Utilities.newBlob(m.bytes, 'image/' + m.ext, 'word/media/' + m.rid + '.' + m.ext)); });
  return Utilities.zip(blobs, name).setContentType('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}

/** .docx → Google Docs (sementara) → PDF. */
function docxToPdf_(docx, folderId, name) {
  const boundary = 'ps' + Utilities.getUuid().replace(/-/g, '');
  const meta = JSON.stringify({ name: name, mimeType: 'application/vnd.google-apps.document', parents: [folderId] });
  const head = Utilities.newBlob('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n--' + boundary +
    '\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').getBytes();
  const tail = Utilities.newBlob('\r\n--' + boundary + '--').getBytes();
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id', {
    method: 'post', contentType: 'multipart/related; boundary=' + boundary, payload: head.concat(docx.getBytes(), tail),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) throw new Error('Konversi Google Docs gagal (' + res.getResponseCode() + '): ' + res.getContentText().slice(0, 200));
  const id = JSON.parse(res.getContentText()).id;
  try { return DriveApp.getFileById(id).getAs('application/pdf'); }
  finally { killFile_(id); }
}

/** PDF cadangan langsung dari HTML (dipakai bila konversi Google Docs gagal). */
function checklistHtml_(L) {
  const rows = L.items.map(function (i, n) {
    return '<tr><td style="text-align:center">' + (n + 1) + '</td><td>' + esc_(i.label) + '</td><td style="text-align:center">' + (i.received ? '&#9745;' : '&#9744;') + '</td><td>' +
      (i.received ? (CHECK_STATUS[normItemSt_(i.status)] || '-') : 'Belum diterima') + '</td><td>' + esc_(i.note) + '</td></tr>';
  }).join('');
  const ident = L.identity.map(function (p) { return '<tr><td style="width:32%;font-weight:bold">' + esc_(p[0]) + '</td><td>: ' + esc_(p[1]) + '</td></tr>'; }).join('');
  return '<html><body style="font-family:Arial,sans-serif;font-size:10pt;color:#000">' +
    kopHtml_(L.unitName, L.address, L.phone, L.email, '', { logoDoc: L.unitLogoData }) +
    '<h2 style="text-align:center;margin:16px 0 2px">CHECKLIST PENGAJUAN</h2><div style="text-align:center;font-style:italic">' + esc_(L.subtitle) + '</div>' +
    '<div style="text-align:center;font-size:8pt;color:#000">No. ' + esc_(L.letterNo) + '</div>' +
    '<h4 style="background:#e6e6e6;padding:4px 8px">IDENTITAS PENGAJUAN</h4><table style="width:100%">' + ident + '</table>' +
    '<table style="width:100%;border-collapse:collapse;margin-top:10px" border="1" cellpadding="5"><tr style="background:#e6e6e6"><th>No</th><th>Persyaratan</th><th>Diterima</th><th>Status</th><th>Catatan</th></tr>' + rows + '</table>' +
    '<h4 style="background:#e6e6e6;padding:4px 8px">HASIL PEMERIKSAAN: ' + esc_(CHECK_RESULT[L.result]) + '</h4><p><i>' + esc_(L.note || 'Tidak ada catatan') + '</i></p>' +
    '<table style="width:100%;margin-top:24px"><tr><td></td><td style="width:38%;text-align:center">Pemeriksa<br><br><br><br><b><u>' + esc_(L.checker) + '</u></b><br>' + esc_(L.dateText) + '</td></tr></table></body></html>';
}

/** Buat surat untuk pemeriksaan yang diselesaikan; simpan PDF + Word di folder unit. */
function createChecklistLetter_(r, det, items, result, note, u) {
  const owner = unitInfo_(r.ownerId);
  uEnsureHeader_(r.ownerId, 'Checklist');
  const prev = uRead_(r.ownerId, 'Checklist');
  const version = prev.filter(function (c) { return c.requestId === r.id; }).length + 1;
  const month = Utilities.formatDate(new Date(), tz_(), 'yyyy/MM');
  const seq = prev.filter(function (c) { return String(c.letterNo).indexOf('CL/' + owner.code + '/' + month + '/') === 0; }).length + 1;
  const letterNo = 'CL/' + owner.code + '/' + month + '/' + ('000' + seq).slice(-4);
  const now = Date.now();
  // isian formulir yang ditandai "Tampilkan di surat checklist"
  const svc = findBy_('Services', 'id', r.serviceId);
  const flagged = svc ? svcFields_(svc).filter(function (f) { return f.letter; }).map(function (f) { return f.id; }) : [];
  const answers = parseJson_(det.answers, []);
  const extra = flagged.map(function (id) { return answers.find(function (a) { return a.id === id; }); }).filter(Boolean)
    .map(function (a) { return [a.label, Array.isArray(a.display) ? a.display.join(', ') : String(a.display == null ? a.value : a.display)]; });
  const requester = company_(r.companyId) || {};
  const identity = [['ID Pengajuan', r.code], ['Unit Kerja', owner.name], ['Layanan', r.serviceName], ['Nama Perusahaan / Klien', r.clientName],
    ['Jenis Pengajuan', r.jenis || '-'], ['Diajukan oleh', (r.createdByName || '-') + (requester.name ? ' (' + requester.name + ')' : '')]]
    .concat(extra).concat([['Tanggal Pemeriksaan', idDate_(now)], ['Pemeriksa', u.name]]);
  let logo = null;
  try { logo = invoiceLogo_(); } catch (e) { logo = bytesLogo_(B_LOGO); }   // Keuangan belum diatur: logo PSCorp bawaan
  const L = {
    color: owner.color, unitName: owner.name, address: owner.address || '', phone: owner.phone || '', email: owner.email || '', website: owner.website || '',
    logo: logo, unitLogo: unitLogo_(owner, 'rIdLogoUnit'), unitLogoData: owner.logoDoc || '', letterNo: letterNo, version: version, subtitle: r.serviceName + ' — ' + r.clientName, identity: identity,
    items: items, result: result, note: note, checker: u.name, dateText: idDate_(now), appName: getSettings_().appName || 'PSCorp'
  };
  const base = letterNo.replace(/\//g, '-') + '_' + r.code;
  const docx = docxBlob_(checklistDocx_(L), logo, base + '.docx');
  let pdf;
  try { pdf = docxToPdf_(docx, stagingFolder_(), base); }
  catch (e) { console.warn('docx→pdf: ' + e.message); pdf = HtmlService.createHtmlOutput(checklistHtml_(L)).getAs('application/pdf'); }
  pdf.setName(base + '.pdf');
  const size = function (b) { return b.getBytes().length; };
  const fPdf = storePut_(r.ownerId, pdf, base + '.pdf'), fDoc = storePut_(r.ownerId, docx, base + '.docx');
  const mk = function (f, name, mime, bytes) {
    return { id: uid_('d'), ownerId: r.ownerId, requestIds: r.id, cartUserId: '', name: name, mime: mime, size: bytes, fileId: f.id, held: f.held, kind: 'checklist',
      docRequestId: '', uploadedBy: u.id, uploadedByName: u.name, createdAt: now };
  };
  const dPdf = mk(fPdf, 'Checklist ' + letterNo.replace(/\//g, '-') + '.pdf', 'application/pdf', size(pdf));
  const dDoc = mk(fDoc, 'Checklist ' + letterNo.replace(/\//g, '-') + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size(docx));
  insert_('Documents', dPdf); insert_('Documents', dDoc);
  uInsert_(r.ownerId, 'Dokumen', [dPdf, dDoc]);
  const c = { id: uid_('k'), requestId: r.id, version: version, items: JSON.stringify(items), result: result, checkerId: u.id, checkerName: u.name,
    letterNo: letterNo, docId: dPdf.id, createdAt: now, docxId: dDoc.id };
  uInsert_(r.ownerId, 'Checklist', c);
  return c;
}
