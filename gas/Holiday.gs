/**
 * Holiday.gs — kalender hari libur (diisi Superadmin) + hitungan HARI KERJA.
 * Hari kerja = Senin–Jumat, dikurangi hari libur yang berlaku untuk unit terkait:
 *   nasional → semua unit; internal → semua unit (unitIds kosong) atau unit tertentu.
 * Dipakai untuk: penanda SLA, lama pemeriksaan / persetujuan / pengerjaan (Dashboard), dan pengajuan cuti.
 * Satu hari kerja = 24 jam pada tanggal kerja itu (zona WIB), jadi 1,5 = satu setengah hari kerja.
 */
const HOLIDAY_TYPES = { nasional: 'Libur nasional', internal: 'Libur internal' };

function holOn_(h) { return !(h.deleted && String(h.deleted) !== 'false'); }
function holUnits_(h) { return String(h.unitIds || '').split(',').filter(String); }
function holAppliesTo_(h, unitId) {
  if (h.type !== 'internal') return true;
  const ids = holUnits_(h);
  return !ids.length || !unitId || ids.indexOf(unitId) >= 0;
}
function holidayOut_(h) {
  return { id: h.id, day: Number(h.day), name: h.name, type: h.type, unitIds: holUnits_(h) };
}
/** Hari libur yang terlihat oleh pengguna (Superadmin: semua). */
function holidaysFor_(u) {
  return readAll_('Holidays').filter(function (h) { return holOn_(h) && (u.role === 'superadmin' || holAppliesTo_(h, u.companyId)); }).map(holidayOut_);
}
/** Peta yyyymmdd → nama libur untuk satu unit (dibuat sekali per eksekusi). */
const _holMap = {};
function holMap_(unitId) {
  const k = unitId || '*';
  if (_holMap[k]) return _holMap[k];
  const m = {};
  readAll_('Holidays').forEach(function (h) { if (holOn_(h) && holAppliesTo_(h, unitId)) m[Number(h.day)] = h.name; });
  return (_holMap[k] = m);
}
function holReset_() { Object.keys(_holMap).forEach(function (k) { delete _holMap[k]; }); }
function isWorkDay_(day, unitId) { return isWeekday_(day) && !holMap_(unitId)[Number(day)]; }

/** Lama dalam HARI KERJA antara dua waktu (ms), untuk unit tertentu. */
const TZ_MS = 7 * 3600e3;
function workDays_(from, to, unitId) {
  from = Number(from); to = Number(to);
  if (!from || !to || to <= from) return 0;
  const hol = holMap_(unitId);
  let ms = 0;
  let start = Math.floor((from + TZ_MS) / 864e5) * 864e5 - TZ_MS;   // 00.00 WIB hari pertama
  for (let n = 0; start < to && n < 4000; n++, start += 864e5) {
    const d = new Date(start + TZ_MS + 12 * 3600e3);
    const day = d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
    const w = d.getUTCDay();
    if (w === 0 || w === 6 || hol[day]) continue;
    ms += Math.max(0, Math.min(to, start + 864e5) - Math.max(from, start));
  }
  return ms / 864e5;
}

/* ---------- API kalender libur ---------- */
function hHolidayList_(p, ctx) { return holidaysFor_(ctx.user); }

function hHolidaySave_(p, ctx) {
  const u = ctx.user;
  if (u.role !== 'superadmin') throw err_('Hanya Superadmin yang bisa mengatur hari libur', 'FORBIDDEN');
  const days = (Array.isArray(p.days) ? p.days : [p.day]).map(Number).filter(function (n, i, a) { return validDay_(n) && a.indexOf(n) === i; });
  const name = str_(p.name, 100), type = HOLIDAY_TYPES[p.type] ? p.type : '';
  if (!days.length) throw err_('Pilih tanggal libur', 'VALIDATION');
  if (days.length > 31) throw err_('Maksimal 31 tanggal sekali simpan', 'VALIDATION');
  if (!name) throw err_('Nama hari libur wajib diisi', 'VALIDATION');
  if (!type) throw err_('Pilih jenis libur', 'VALIDATION');
  const units = type === 'internal' ? (Array.isArray(p.unitIds) ? p.unitIds : []).map(function (x) { return str_(x, 40); }).filter(function (x) { return company_(x); }) : [];
  return once_(p.opId, function () {
    return withLock_(function () {
      const all = readAll_('Holidays');
      const now = Date.now();
      if (p.id) {
        const h = all.find(function (x) { return x.id === p.id && holOn_(x); });
        if (!h) throw err_('Hari libur tidak ditemukan', 'NOT_FOUND');
        Object.assign(h, { day: days[0], name: name, type: type, unitIds: units.join(',') });
        update_('Holidays', h);
      } else {
        insertMany_('Holidays', days.map(function (d) {
          return { id: uid_('hl'), day: d, name: name, type: type, unitIds: units.join(','), createdBy: u.id, createdAt: now, deleted: '' };
        }));
      }
      holReset_();
      log_(u.id, 'holiday_save', days.join(',') + ' · ' + name);
      return holidaysFor_(u);
    });
  });
}

function hHolidayDelete_(p, ctx) {
  const u = ctx.user;
  if (u.role !== 'superadmin') throw err_('Hanya Superadmin yang bisa mengatur hari libur', 'FORBIDDEN');
  return withLock_(function () {
    const h = readAll_('Holidays').find(function (x) { return x.id === p.id && holOn_(x); });
    if (!h) throw err_('Hari libur tidak ditemukan', 'NOT_FOUND');
    h.deleted = Date.now(); update_('Holidays', h);
    holReset_();
    log_(u.id, 'holiday_delete', h.day + ' · ' + h.name);
    return holidaysFor_(u);
  });
}

/* ---------- Catatan aksi per orang (rekap Dashboard) ---------- */
function logAct_(r, u, act, at) {
  if (!u) return;
  insert_('Actions', { id: uid_('ac'), requestId: r.id, act: act, userId: u.id, userName: u.name, role: u.role, companyId: u.companyId || '', at: at || Date.now() });
}
/** Hapus catatan aksi terakhir (dipakai Koreksi Superadmin: batalkan Selesai / pulihkan pembatalan). */
function unlogAct_(r, act) {
  const list = readAll_('Actions').filter(function (a) { return a.requestId === r.id && a.act === act; }).sort(function (a, b) { return Number(b.at) - Number(a.at); });
  if (list.length) deleteRows_('Actions', [list[0]]);
}
