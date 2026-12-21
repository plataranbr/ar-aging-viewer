/**
 * Cashflow API — Apps Script backend untuk menu Cashflow di Finance Viewer.
 * ------------------------------------------------------------------------
 * PROJECT TERPISAH dari Code.gs (AR Aging). Buat project baru di
 * script.google.com dengan akun PEMILIK Sheet Cashflow dan Forecast Monitoring,
 * tempel file ini, lalu isi Script Properties (ikon roda gigi > Script Properties):
 *   GOOGLE_CLIENT_ID = Client ID OAuth yang dipakai FMD (bukan rahasia)
 *   CF_SHEET_ID      = ID Google Sheet "Cashflow Treasury PBR"
 *   FM_SHEET_ID      = ID Google Sheet "Forecast Monitoring"
 * Jalankan setupSekali() satu kali dari editor (memicu layar izin), lalu
 * Deploy > New deployment > Web app: Execute as "Me", Who has access "Anyone".
 * Salin URL /exec ke CF_API_URL di cashflow.js.
 * Perubahan berikutnya: Manage deployments > pensil > Version: New version.
 *
 * Keamanan:
 *  - Login = Google ID token (diverifikasi ke Google: aud, iss, email_verified, exp)
 *    + email harus ada di tab Pengguna dengan Aktif = Ya.
 *  - Peran: Lihat (hanya baca), Input (baca + tambah/hapus baris miliknya), Admin (hapus baris siapa pun).
 *  - Lihat_Saldo = Ya: saldo bank dan proyeksi saldo ikut dikirim. Selain itu tidak.
 *  - Sheet tidak perlu dibagikan ke siapa pun: script berjalan sebagai pemilik.
 *  - Yang TIDAK pernah dikirim ke browser: kolom Catatan semua tab, Nama_Event dan
 *    Event_Key (diganti id acak), nomor/nama sheet rekening, keterangan transaksi.
 *  - Simpan: hanya appendRow ke satu tab Input_* + satu baris Log_Edit (cepat, pakai lock).
 */

const CF = {
  TOKEN_TTL_SEC: 6 * 60 * 60,
  MAX_FAIL: 6, FAIL_WINDOW_SEC: 15 * 60,
  HORIZON_DAYS: 42,          // forecast 6 minggu dari hari setelah data aktual terakhir
  ACT_DEFAULT_DAYS: 42,      // jendela data aktual default ke browser
  ACT_MAX_DAYS: 400,
  TRAIL_DAYS: 28,            // jendela rata-rata AR & tarik tunai
  DEFAULT_FAKTOR: 1.13,
  KOREKSI_MIN: 0.5, KOREKSI_MAX: 2.5,
  DEPOSIT_PERSEN: 0.5, DEPOSIT_HARI: 7,
  UNIT_ALIAS: { TSMG: 'TSM' },
  // Libur nasional (untuk arsiran grafik dan hari kerja AR). 2026 dari SKB 3 Menteri
  // (Bisnis.com); cuti bersama belum dimasukkan. Tambahan bisa diisi di Config:
  // Pengaturan "Libur_Tambahan", Nilai "2026-12-24,2026-12-26" (pisah koma).
  LIBUR: ['2025-12-25', '2025-12-26', '2026-01-01', '2026-01-16', '2026-02-16', '2026-02-17',
    '2026-03-18', '2026-03-19', '2026-03-20', '2026-03-21', '2026-03-22', '2026-03-23', '2026-03-24',
    '2026-08-17', '2026-08-25', '2026-12-25', '2027-01-01'],
};

// Kelompok aktual -> pos forecast (untuk forecast vs aktual)
const KEL_KE_POS = {
  'Omset kartu kredit': 'omset', 'Omset debit/QR': 'omset', 'Omset cash': 'omset',
  'AR/transfer': 'ar', 'Event/deposit': 'deposit', 'Pinjaman': 'pinjaman', 'Leasing': 'leasing',
  'Bayar supplier': 'rf', 'Utilitas': 'rf', 'Pajak': 'pajak', 'Tarik tunai': 'tarik',
  'Investasi/aset': 'lain', 'Lain-lain': 'lain', 'Refund': 'lain', 'Biaya bank': 'lain',
  'Belum dikategorikan': 'lain', 'Kontribusi': 'rutin',
};
const KEL_PINDAH = 'Pindah antar rekening';

// Tab input yang boleh ditulis dari web app. Kolom mengikuti judul di Sheet.
const INPUT_TABS = {
  Input_Event_Bayar: [['Event_Key', 'event'], ['Tanggal_Bayar', 'date'], ['Bank', 'bank'], ['Nilai', 'pos'], ['Catatan', 'text']],
  Input_Omset_Koreksi: [['Unit', 'unit'], ['Tanggal', 'date'], ['Nilai_Baru', 'nonneg'], ['Catatan', 'text']],
  Input_RF: [['Bulan', 'month'], ['RF_Ke', 'rfke'], ['Tanggal', 'date'], ['Total', 'nonneg'], ['Status', 'rfstatus'], ['Catatan', 'text']],
  Input_Rutin: [['Pos', 'label'], ['Tanggal', 'date'], ['Nilai', 'nonneg'], ['Catatan', 'text']],
  Input_Leasing: [['Leasing', 'label'], ['Unit', 'unitopt'], ['Tanggal_Debet', 'date'], ['Nilai', 'pos'], ['Bulan_Terakhir', 'month'], ['Catatan', 'text']],
  Input_Lain: [['Tanggal', 'date'], ['Keterangan', 'label'], ['Kategori', 'labelopt'], ['Arah', 'arah'], ['Nilai', 'pos'], ['Catatan', 'text']],
};

// ===================================================================== HTTP

function doPost(e) {
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {}; } catch (err) { body = {}; }
  try {
    switch (String(body.action || '')) {
      case 'login': return out_(login_(body));
      case 'meta': return out_(withSession_(body, s => ({ ok: true, ver: dataVer_() })));
      case 'data': return out_(withSession_(body, s => getData_(s, body)));
      case 'save': return out_(withSession_(body, s => save_(s, body)));
      case 'remove': return out_(withSession_(body, s => remove_(s, body)));
      case 'logout': CacheService.getScriptCache().remove('tok_' + String(body.token || '')); return out_({ ok: true });
      case 'ping': return out_({ ok: true });
      default: return out_({ ok: false, error: 'unknown_action' });
    }
  } catch (err) {
    return out_({ ok: false, error: 'server_error', detail: String(err && err.message || err) });
  }
}
function doGet() { return out_({ ok: true, app: 'cashflow-api' }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/** Jalankan SEKALI dari editor: memicu izin UrlFetch, Drive, Sheets dan cek Script Properties. */
function setupSekali() {
  UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=x', { muteHttpExceptions: true });
  const p = PropertiesService.getScriptProperties().getProperties();
  const cf = SpreadsheetApp.openById(p.CF_SHEET_ID);
  const fm = SpreadsheetApp.openById(p.FM_SHEET_ID);
  DriveApp.getFileById(p.CF_SHEET_ID).getLastUpdated();
  const peng = cf.getSheetByName('Pengguna');
  const n = peng ? Math.max(0, peng.getLastRow() - 1) : 0;
  Logger.log('GOOGLE_CLIENT_ID: ' + (p.GOOGLE_CLIENT_ID ? 'ada' : 'BELUM') + ' | Sheet Cashflow: ' + cf.getName() +
    ' | Forecast Monitoring: ' + fm.getName() + ' | baris Pengguna: ' + n);
}

/** Uji hitung dari editor tanpa login: tampilkan ringkasan forecast di log. */
function ujiForecast() {
  const b = buildBundle_({ email: 'uji', role: 'Admin', saldo: true }, {});
  Logger.log('Data aktual terakhir: ' + b.asOf + ' | baris aktual: ' + b.act.length + ' | baris forecast: ' + b.fc.length);
  const tot = { masuk: 0, keluar: 0 };
  b.fc.forEach(r => { if (r[2] > 0) tot.masuk += r[3]; else tot.keluar += r[3]; });
  Logger.log('Forecast %s hari: masuk %s, keluar %s', CF.HORIZON_DAYS, Math.round(tot.masuk), Math.round(tot.keluar));
  if (b.bal) { const low = b.bal.reduce((a, x) => (x[4] < a[4] ? x : a), b.bal[0]); Logger.log('Saldo terendah (normal): %s pada %s', Math.round(low[4]), low[0]); }
}

// ===================================================================== LOGIN

function login_(body) {
  const props = PropertiesService.getScriptProperties();
  const clientId = String(props.getProperty('GOOGLE_CLIENT_ID') || '').trim();
  if (!clientId) return { ok: false, error: 'not_configured' };
  const idToken = String(body.idToken || '').trim();
  if (!idToken) return { ok: false, error: 'google_required' };
  const g = verifyGoogle_(idToken, clientId);
  if (!g.ok) return g;
  const failKey = 'fail_' + g.email;
  const cache = CacheService.getScriptCache();
  if (Number(cache.get(failKey) || 0) >= CF.MAX_FAIL) return { ok: false, error: 'locked' };
  const user = findUser_(g.email);
  if (!user) {
    cache.put(failKey, String(Number(cache.get(failKey) || 0) + 1), CF.FAIL_WINDOW_SEC);
    return { ok: false, error: 'not_registered', email: g.email };
  }
  cache.remove(failKey);
  const token = Utilities.getUuid();
  const sess = { email: g.email, role: user.role, saldo: user.saldo };
  cache.put('tok_' + token, JSON.stringify(sess), CF.TOKEN_TTL_SEC);
  return { ok: true, token: token, email: g.email, role: user.role, saldo: user.saldo, ttl: CF.TOKEN_TTL_SEC };
}

function verifyGoogle_(idToken, clientId) {
  let res;
  try {
    res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  } catch (e) { return { ok: false, error: 'google_unreachable' }; }
  if (res.getResponseCode() !== 200) return { ok: false, error: 'google_invalid' };
  let t; try { t = JSON.parse(res.getContentText()); } catch (e) { return { ok: false, error: 'google_invalid' }; }
  const iss = String(t.iss || '');
  if (t.aud !== clientId) return { ok: false, error: 'google_wrong_app' };
  if (iss !== 'accounts.google.com' && iss !== 'https://accounts.google.com') return { ok: false, error: 'google_invalid' };
  if (String(t.email_verified) !== 'true') return { ok: false, error: 'google_unverified' };
  if (Number(t.exp || 0) * 1000 < Date.now()) return { ok: false, error: 'google_expired' };
  return { ok: true, email: String(t.email || '').trim().toLowerCase() };
}

/** Tab Pengguna: Email | Peran (Lihat/Input/Admin) | Lihat_Saldo (Ya/Tidak) | Aktif (Ya/Tidak) | Catatan */
function findUser_(email) {
  const sh = cfSheet_().getSheetByName('Pengguna');
  if (!sh || sh.getLastRow() < 2) return null;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  for (const r of rows) {
    if (String(r[0]).trim().toLowerCase() !== email) continue;
    if (!isYa_(r[3])) return null;
    const p = String(r[1] || '').trim().toLowerCase();
    const role = p === 'admin' ? 'Admin' : p === 'input' ? 'Input' : 'Lihat';
    return { role: role, saldo: isYa_(r[2]) };
  }
  return null;
}
function isYa_(v) { return v === true || /^(ya|yes|y|true|1)$/i.test(String(v).trim()); }

function withSession_(body, fn) {
  const raw = CacheService.getScriptCache().get('tok_' + String(body.token || ''));
  if (!raw) return { ok: false, error: 'session_expired' };
  return fn(JSON.parse(raw));
}

// ===================================================================== DATA

function cfSheet_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('CF_SHEET_ID')); }
function fmSheet_() { return SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('FM_SHEET_ID')); }
function tz_() { return 'Asia/Jakarta'; }

/** Versi data = waktu ubah terakhir kedua Sheet (dicache 30 detik). Berubah setiap ada simpan. */
function dataVer_() {
  const c = CacheService.getScriptCache();
  const hit = c.get('cf_ver');
  if (hit) return hit;
  const p = PropertiesService.getScriptProperties().getProperties();
  let v;
  try { v = DriveApp.getFileById(p.CF_SHEET_ID).getLastUpdated().getTime() + '_' + DriveApp.getFileById(p.FM_SHEET_ID).getLastUpdated().getTime(); }
  catch (e) { v = String(Date.now()); }
  c.put('cf_ver', v, 30);
  return v;
}

function getData_(sess, body) {
  const ver = dataVer_();
  const key = ['cfb', ver, sess.saldo ? 1 : 0, String(body.from || ''), String(body.to || '')].join('_');
  const hit = cacheGetBig_(key);
  if (hit) { const b = JSON.parse(hit); b.user = userOut_(sess); b.cached = true; return b; }
  const b = buildBundle_(sess, body);
  b.ver = ver;
  try { cachePutBig_(key, JSON.stringify(b), 300); } catch (e) { /* terlalu besar: lewati cache */ }
  b.user = userOut_(sess);
  return b;
}
function userOut_(s) { return { email: s.email, role: s.role, saldo: !!s.saldo }; }

function readTab_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 1 || sh.getLastColumn() < 1) return [];
  return sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
}

/** Baca semua tab yang dibutuhkan lalu hitung (fungsi hitung murni ada di bawah, bisa diuji tanpa Apps Script). */
function buildBundle_(sess, body) {
  const cf = cfSheet_();
  const raw = {
    tz: tz_(),
    aktual: readTab_(cf, 'Aktual_Harian'),
    saldo: sess.saldo ? readTab_(cf, 'Saldo_Bank') : [],
    config: readTab_(cf, 'Config'),
    pinjaman: readTab_(cf, 'Jadwal_Pinjaman'),
    cek: readTab_(cf, 'Cek_Treasury'),
    kualitas: readTab_(cf, 'Kualitas_Data'),
    logTarik: readTab_(cf, 'Log_Tarik'),
    rfPos: readTab_(cf, 'RF_Pos'),
    jadwal: readTab_(cf, 'Jadwal_Rutin'),
    kontribusi: readTab_(cf, 'Aturan_Kontribusi'),
    inputs: {},
    fm: fmBundle_(),
  };
  Object.keys(INPUT_TABS).forEach(n => { raw.inputs[n] = readTab_(cf, n); });
  return computeBundle_(raw, { saldo: !!sess.saldo, from: body.from, to: body.to, hash: hashKey_ });
}

/** Ringkasan Forecast Monitoring (revenue reguler per unit per tanggal, forecast terbaru, event pipeline), dicache per versi file. */
function fmBundle_() {
  const p = PropertiesService.getScriptProperties().getProperties();
  let v = '';
  try { v = String(DriveApp.getFileById(p.FM_SHEET_ID).getLastUpdated().getTime()); } catch (e) { v = String(Date.now()); }
  const key = 'fmb3_' + v;
  const hit = cacheGetBig_(key);
  if (hit) return JSON.parse(hit);
  const fm = fmSheet_();
  const b = summarizeFm_(readTab_(fm, 'Revenue_Master'), readTab_(fm, 'Forecast_Output'), readTab_(fm, 'Event_Pipeline'), tz_(), hashKey_);
  try { cachePutBig_(key, JSON.stringify(b), 21600); } catch (e) {}
  return b;
}

function hashKey_(s) {
  const d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'cfev:' + s, Utilities.Charset.UTF_8);
  return d.slice(0, 8).map(x => ('0' + (x & 255).toString(16)).slice(-2)).join('');
}

// Cache untuk teks > 100 KB: dipecah per 90.000 karakter.
function cachePutBig_(key, str, ttl) {
  const c = CacheService.getScriptCache();
  const n = Math.ceil(str.length / 90000);
  if (n > 40) throw new Error('too big');
  const o = { [key + '_n']: String(n) };
  for (let i = 0; i < n; i++) o[key + '_' + i] = str.slice(i * 90000, (i + 1) * 90000);
  c.putAll(o, ttl);
}
function cacheGetBig_(key) {
  const c = CacheService.getScriptCache();
  const n = Number(c.get(key + '_n') || 0);
  if (!n) return null;
  const keys = []; for (let i = 0; i < n; i++) keys.push(key + '_' + i);
  const got = c.getAll(keys);
  let s = '';
  for (const k of keys) { if (got[k] == null) return null; s += got[k]; }
  return s;
}

// ===================================================================== SIMPAN

function save_(sess, body) {
  if (sess.role !== 'Input' && sess.role !== 'Admin') return { ok: false, error: 'read_only' };
  const tab = String(body.tab || '');
  const spec = INPUT_TABS[tab];
  if (!spec) return { ok: false, error: 'bad_tab' };
  const cid = String(body.cid || '').slice(0, 64);
  const cache = CacheService.getScriptCache();
  if (cid && cache.get('cid_' + cid)) return { ok: true, dup: true, cid: cid };
  const ctx = validationContext_();
  const v = validateRow_(spec, body.row || {}, ctx);
  if (!v.ok) return v;
  const now = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm:ss');
  const row = v.values.concat([sess.email, now]);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'busy' };
  try {
    const ss = cfSheet_();
    const sh = ss.getSheetByName(tab);
    if (!sh) return { ok: false, error: 'bad_tab' };
    sh.appendRow(row);
    const rowNum = sh.getLastRow();
    const log = ss.getSheetByName('Log_Edit');
    if (log) log.appendRow([now, sess.email, tab, 'Tambah baris ' + rowNum, '', JSON.stringify(row.slice(0, spec.length))]);
    if (cid) cache.put('cid_' + cid, '1', 21600);
    cache.remove('cf_ver');
    return { ok: true, cid: cid, rowNum: rowNum };
  } finally { lock.releaseLock(); }
}

function remove_(sess, body) {
  if (sess.role !== 'Input' && sess.role !== 'Admin') return { ok: false, error: 'read_only' };
  const tab = String(body.tab || '');
  if (!INPUT_TABS[tab]) return { ok: false, error: 'bad_tab' };
  const rowNum = Number(body.rowNum || 0);
  if (!(rowNum >= 2)) return { ok: false, error: 'bad_row' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return { ok: false, error: 'busy' };
  try {
    const ss = cfSheet_();
    const sh = ss.getSheetByName(tab);
    if (!sh || rowNum > sh.getLastRow()) return { ok: false, error: 'row_changed' };
    const width = INPUT_TABS[tab].length + 2;
    const row = sh.getRange(rowNum, 1, 1, width).getValues()[0].map(x => normCell_(x, tz_()));
    if (rowCheck_(row) !== String(body.check || '')) return { ok: false, error: 'row_changed' };
    const by = String(row[width - 2] || '').toLowerCase();
    if (sess.role !== 'Admin' && by !== sess.email) return { ok: false, error: 'not_owner' };
    sh.deleteRow(rowNum);
    const now = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm:ss');
    const log = ss.getSheetByName('Log_Edit');
    if (log) log.appendRow([now, sess.email, tab, 'Hapus baris ' + rowNum, JSON.stringify(row), '']);
    CacheService.getScriptCache().remove('cf_ver');
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/** Daftar bank & unit dari Config, dan peta id event -> Event_Key (dicache). */
function validationContext_() {
  const c = CacheService.getScriptCache();
  const hit = c.get('cf_valctx');
  let ctx;
  if (hit) ctx = JSON.parse(hit);
  else {
    const cfg = readTab_(cfSheet_(), 'Config');
    const banks = {}, units = {};
    cfg.slice(1).forEach(r => { if (r[0]) banks[String(r[0]).trim()] = 1; if (r[8]) units[String(r[8]).trim()] = 1; });
    ctx = { banks: Object.keys(banks), units: Object.keys(units) };
    c.put('cf_valctx', JSON.stringify(ctx), 600);
  }
  ctx.eventKey = id => {
    const fm = fmBundle_();
    return (fm.evKeys && fm.evKeys[id]) || null;
  };
  return ctx;
}

// ===================================================================== FUNGSI MURNI (tanpa layanan Apps Script)

function isoDate_(v, tz) {
  if (v == null || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return '';
    if (typeof Utilities !== 'undefined') return Utilities.formatDate(v, tz || 'Asia/Jakarta', 'yyyy-MM-dd');
    return v.getFullYear() + '-' + pad2_(v.getMonth() + 1) + '-' + pad2_(v.getDate());
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return m[3] + '-' + pad2_(m[2]) + '-' + pad2_(m[1]);
  return '';
}
function normCell_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (typeof Utilities !== 'undefined') return Utilities.formatDate(v, tz || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss');
    return v.toISOString();
  }
  return v == null ? '' : v;
}
function monthStr_(v, tz) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isoDate_(v, tz).slice(0, 7);
  const m = String(v == null ? '' : v).replace(/^'/, '').match(/^(\d{4})-(\d{1,2})/);
  return m ? m[1] + '-' + pad2_(m[2]) : '';
}
function pad2_(n) { return ('0' + Number(n)).slice(-2); }
function num_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = String(v == null ? '' : v).replace(/[^0-9.\-]/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
}
function addDays_(iso, n) {
  const d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n));
  return d.getUTCFullYear() + '-' + pad2_(d.getUTCMonth() + 1) + '-' + pad2_(d.getUTCDate());
}
function dow_(iso) { return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay(); } // 0 Minggu
function mondayOf_(iso) { const w = dow_(iso); return addDays_(iso, w === 0 ? -6 : 1 - w); }
function headerIdx_(row) { const o = {}; (row || []).forEach((h, i) => { o[String(h).trim()] = i; }); return o; }
function cleanText_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').replace(/^[=+\-@]+/, '').trim().slice(0, max || 120); }
function rowCheck_(row) {
  const s = row.map(x => String(x == null ? '' : x)).join('|');
  let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

/** Validasi satu baris input dari browser. Mengembalikan nilai sesuai urutan kolom tab. */
function validateRow_(spec, row, ctx) {
  const values = [];
  for (const [col, type] of spec) {
    const v = row[col];
    const s = v == null ? '' : String(v).trim();
    let out;
    switch (type) {
      case 'date': out = isoDate_(s); if (!out) return { ok: false, error: 'invalid', field: col }; break;
      case 'month': if (!/^\d{4}-\d{2}$/.test(s)) return { ok: false, error: 'invalid', field: col }; out = "'" + s; break; // ' = simpan sebagai teks
      case 'bank': if (ctx.banks.indexOf(s) < 0) return { ok: false, error: 'invalid', field: col }; out = s; break;
      case 'unit': if (ctx.units.indexOf(s) < 0) return { ok: false, error: 'invalid', field: col }; out = s; break;
      case 'unitopt': if (s && ctx.units.indexOf(s) < 0) return { ok: false, error: 'invalid', field: col }; out = s; break;
      case 'pos': out = num_(s); if (!(out > 0) || out > 1e13) return { ok: false, error: 'invalid', field: col }; break;
      case 'nonneg': out = num_(s); if (!(out >= 0) || out > 1e13 || s === '') return { ok: false, error: 'invalid', field: col }; break;
      case 'rfke': if (['1', '2', '3'].indexOf(s) < 0) return { ok: false, error: 'invalid', field: col }; out = Number(s); break;
      case 'rfstatus': out = s === 'Final' ? 'Final' : 'Perkiraan'; break;
      case 'arah': if (s !== 'Masuk' && s !== 'Keluar') return { ok: false, error: 'invalid', field: col }; out = s; break;
      case 'label': out = cleanText_(s, 80); if (!out) return { ok: false, error: 'invalid', field: col }; break;
      case 'labelopt': out = cleanText_(s, 80); break;
      case 'text': out = cleanText_(s, 300); break;
      case 'event': out = ctx.eventKey(s); if (!out) return { ok: false, error: 'invalid', field: col }; break;
      default: return { ok: false, error: 'invalid', field: col };
    }
    values.push(out);
  }
  return { ok: true, values: values };
}

/** Ringkas data Forecast Monitoring. Nama_Event & Event_Key tidak ikut keluar (hanya peta id -> key untuk server). */
function summarizeFm_(rm, fo, ep, tz, hash) {
  const out = { rev: {}, trev: {}, revLast: '', revMonth: {}, fo: {}, foSnap: '', events: [], evKeys: {} };
  // Revenue aktual reguler = Total_Revenue_FB - Event, per unit per tanggal; simpan 70 hari terakhir saja.
  if (rm.length > 1) {
    const I = headerIdx_(rm[0]);
    const all = {}, allT = {};
    let last = '';
    for (let i = 1; i < rm.length; i++) {
      const r = rm[i];
      const d = isoDate_(r[I.Tanggal], tz); if (!d) continue;
      const u = unitOf_(r[I.Unit]);
      const v = num_(r[I.Total_Revenue_FB]) - num_(r[I.Event]);
      (all[u] = all[u] || {})[d] = (all[u][d] || 0) + v;
      // Total revenue per bulan (termasuk event) untuk pos RF yang dihitung dari revenue (PB1, bahan F&B)
      const tr = I.Total_Revenue != null ? num_(r[I.Total_Revenue]) : num_(r[I.Total_Revenue_FB]);
      out.revMonth[d.slice(0, 7)] = (out.revMonth[d.slice(0, 7)] || 0) + tr;
      (allT[u] = allT[u] || {})[d] = (allT[u][d] || 0) + tr;
      if (d > last) last = d;
    }
    const from = last ? addDays_(last, -70) : '';
    Object.keys(all).forEach(u => { out.rev[u] = {}; Object.keys(all[u]).forEach(d => { if (d > from) out.rev[u][d] = Math.round(all[u][d]); }); });
    // Total revenue (termasuk event) per unit per tanggal, 130 hari terakhir: dasar kontribusi (periode PLS 3 bulan).
    const fromT = last ? addDays_(last, -130) : '';
    Object.keys(allT).forEach(u => { out.trev[u] = {}; Object.keys(allT[u]).forEach(d => { if (d > fromT) out.trev[u][d] = Math.round(allT[u][d]); }); });
    out.revLast = last;
    Object.keys(out.revMonth).forEach(m => { out.revMonth[m] = Math.round(out.revMonth[m]); });
  }
  // Forecast revenue reguler (FB_Reg) dari snapshot terbaru
  if (fo.length > 1) {
    const I = headerIdx_(fo[0]);
    let snap = '';
    for (let i = 1; i < fo.length; i++) { const s = isoDate_(fo[i][I.Snapshot_Date], tz); if (s > snap) snap = s; }
    for (let i = 1; i < fo.length; i++) {
      const r = fo[i];
      if (isoDate_(r[I.Snapshot_Date], tz) !== snap) continue;
      const d = isoDate_(r[I.Target_Date], tz); if (!d) continue;
      const u = unitOf_(r[I.Unit]);
      (out.fo[u] = out.fo[u] || {})[d] = Math.round((out.fo[u][d] || 0) + num_(r[I.FB_Reg]));
    }
    out.foSnap = snap;
  }
  // Event pipeline, snapshot terbaru, hanya yang aktif
  if (ep.length > 1) {
    const I = headerIdx_(ep[0]);
    const seen = {};
    let snap = '';
    for (let i = 1; i < ep.length; i++) { const s = isoDate_(ep[i][I.Snapshot_Date], tz); if (s > snap) snap = s; }
    for (let i = 1; i < ep.length; i++) {
      const r = ep[i];
      if (isoDate_(r[I.Snapshot_Date], tz) !== snap) continue;
      if (String(r[I.Status_Event] || '').toUpperCase() !== 'AKTIF') continue;
      const key = String(r[I.Event_Key] || '').trim(); if (!key) continue;
      const id = hash(key);
      out.evKeys[id] = key;
      const ev = {
        id: id, unit: unitOf_(r[I.Unit]), date: isoDate_(r[I.Tanggal_Event], tz), pax: num_(r[I.Pax]),
        value: num_(r[I.Nilai_Event]), status: String(r[I.Status] || ''), def: String(r[I.Kategori] || '').toUpperCase() === 'DEF',
      };
      // Satu Event_Key bisa muncul dua kali (mis. Enquiry dan Proposal). Ambil status paling maju.
      const prev = seen[id];
      if (prev === undefined) { seen[id] = out.events.length; out.events.push(ev); }
      else if (statusRank_(ev) >= statusRank_(out.events[prev])) out.events[prev] = ev;
    }
    out.evSnap = snap;
  }
  return out;
}
function statusRank_(e) {
  const r = { ENQUIRY: 1, TENTATIVE: 2, PROPOSAL: 3, CONFIRMED: 4, DEFINITE: 5 }[String(e.status).toUpperCase()] || 0;
  return (e.def ? 10 : 0) + r;
}
function unitOf_(u) { u = String(u || '').trim(); return CF.UNIT_ALIAS[u] || u; }

/**
 * Hitung semua yang dikirim ke browser.
 * raw: { tz, aktual, saldo, config, pinjaman, cek, kualitas, logTarik, inputs{tab:rows}, fm }
 * opt: { saldo:boolean, from, to, hash }
 */
function computeBundle_(raw, opt) {
  const tz = raw.tz;
  // ---------- Config
  const cfg = { faktor: {}, set: {}, jeda: [] };
  raw.config.slice(1).forEach(r => {
    if (r[0] && r[2] !== '' && r[2] != null) cfg.jeda.push(num_(r[2]));
    if (r[5]) cfg.set[String(r[5]).trim()] = r[6];
    if (r[8]) cfg.faktor[String(r[8]).trim()] = num_(r[9]) || CF.DEFAULT_FAKTOR;
  });
  const jeda = mode_(cfg.jeda, 1);
  const depPct = cfg.set.Deposit_Persen !== undefined && cfg.set.Deposit_Persen !== '' ? pct_(cfg.set.Deposit_Persen) : CF.DEPOSIT_PERSEN;
  const depHari = cfg.set.Deposit_Hari_Sebelum !== undefined && cfg.set.Deposit_Hari_Sebelum !== '' ? num_(cfg.set.Deposit_Hari_Sebelum) : CF.DEPOSIT_HARI;
  const batasAman = num_(cfg.set.Batas_Saldo_Aman);
  const libur = CF.LIBUR.slice();
  String(cfg.set.Libur_Tambahan || '').split(/[,;\s]+/).forEach(s => { const d = isoDate_(s); if (d) libur.push(d); });
  const liburSet = {}; libur.forEach(d => { liburSet[d] = 1; });
  const isKerja = d => { const w = dow_(d); return w !== 0 && w !== 6 && !liburSet[d]; };
  const kerjaMundur = d => { for (let i = 0; i < 10 && !isKerja(d); i++) d = addDays_(d, -1); return d; };

  // ---------- Aktual
  const dict = { bank: [], unit: [], kat: [], kel: [] };
  const di = (k, v) => { let i = dict[k].indexOf(v); if (i < 0) { i = dict[k].length; dict[k].push(v); } return i; };
  const A = raw.aktual;
  const IA = headerIdx_(A[0] || []);
  const rows = [];
  let asOf = '';
  for (let i = 1; i < A.length; i++) {
    const r = A[i];
    const d = isoDate_(r[IA.Tanggal], tz); if (!d) continue;
    rows.push({ d: d, bank: String(r[IA.Bank] || ''), unit: String(r[IA.Unit] || ''), kat: String(r[IA.Kategori] || ''),
      kel: String(r[IA.Kelompok] || '') || 'Belum dikategorikan', inn: num_(r[IA.Masuk]), out: num_(r[IA.Keluar]), n: num_(r[IA.Jumlah_Trx]) });
    if (d > asOf) asOf = d;
  }
  if (!asOf) asOf = isoDate_(new Date(), tz);
  const to = isoDate_(opt.to) || asOf;
  let from = isoDate_(opt.from) || addDays_(asOf, -(CF.ACT_DEFAULT_DAYS - 1));
  if (from < addDays_(to, -CF.ACT_MAX_DAYS)) from = addDays_(to, -CF.ACT_MAX_DAYS);
  const act = [];
  rows.forEach(x => {
    if (x.d < from || x.d > to) return;
    act.push([x.d, di('bank', x.bank), di('unit', x.unit), di('kat', x.kat), di('kel', x.kel), Math.round(x.inn), Math.round(x.out), x.n]);
  });

  // ---------- Saldo
  let saldo = null, openBal = null;
  if (opt.saldo && raw.saldo.length > 1) {
    const IS = headerIdx_(raw.saldo[0]);
    saldo = [];
    const latest = {};
    for (let i = 1; i < raw.saldo.length; i++) {
      const r = raw.saldo[i];
      const d = isoDate_(r[IS.Tanggal], tz); if (!d) continue;
      const b = String(r[IS.Bank] || ''); const v = num_(r[IS.Saldo_Akhir]);
      if (d >= from && d <= to) saldo.push([d, b, Math.round(v)]);
      if (d <= asOf && (!latest[b] || d >= latest[b].d)) latest[b] = { d: d, v: v };
    }
    openBal = Object.keys(latest).reduce((s, b) => s + latest[b].v, 0);
  }

  // ---------- Forecast
  const start = addDays_(asOf, 1);
  const end = addDays_(asOf, CF.HORIZON_DAYS);
  const fcMap = {}; // d|pos -> {v, conf}
  const addFc = (d, pos, v, conf) => {
    if (!(v > 0) || d < start || d > end) return;
    const k = d + '|' + pos;
    const e = fcMap[k] || (fcMap[k] = { v: 0, conf: conf });
    e.v += v; e.conf = Math.max(e.conf, conf);
  };
  const fm = raw.fm || { rev: {}, fo: {}, events: [] };
  const trailFrom = addDays_(asOf, -(CF.TRAIL_DAYS - 1));

  // 1) Omset: revenue reguler tanggal (D - jeda) x faktor unit. Aktual kalau ada, kalau belum: forecast FM x koreksi bergulir 14 hari.
  const koreksi = {};
  const omsetOverride = latestBy_(raw.inputs.Input_Omset_Koreksi, tz, ['Unit', 'Tanggal'], 'Nilai_Baru');
  const units = unionKeys_(fm.rev, fm.fo);
  units.forEach(u => {
    const fk = cfg.faktor[u] || CF.DEFAULT_FAKTOR;
    const rev = fm.rev[u] || {}, fo = fm.fo[u] || {};
    const revLast = fm.revLast || asOf;
    // koreksi: rata-rata revenue aktual 14 hari terakhir / rata-rata forecast 14 hari pertama
    let sa = 0, na = 0, sf = 0, nf = 0;
    for (let k = 0; k < 14; k++) { const d = addDays_(revLast, -k); if (rev[d] != null) { sa += rev[d]; na++; } }
    for (let k = 1; k <= 14; k++) { const d = addDays_(revLast, k); if (fo[d] != null) { sf += fo[d]; nf++; } }
    let kr = 1;
    if (na >= 7 && nf >= 7 && sf > 0) kr = Math.min(CF.KOREKSI_MAX, Math.max(CF.KOREKSI_MIN, (sa / na) / (sf / nf)));
    koreksi[u] = Math.round(kr * 100) / 100;
    for (let d = start; d <= end; d = addDays_(d, 1)) {
      const ov = omsetOverride[u + '|' + d];
      if (ov != null) { addFc(d, 'omset', ov, 1); continue; }
      const rd = addDays_(d, -jeda);
      if (rev[rd] != null) addFc(d, 'omset', rev[rd] * fk, 0);
      else if (fo[rd] != null) addFc(d, 'omset', fo[rd] * kr * fk, 1);
    }
  });

  // Rata-rata aktual per hari kerja (AR, tarik tunai) dari jendela 28 hari
  const trail = (kel, field) => {
    let sum = 0;
    rows.forEach(x => { if (x.d >= trailFrom && x.d <= asOf && x.kel === kel) sum += x[field] || 0; });
    let n = 0; for (let d = trailFrom; d <= asOf; d = addDays_(d, 1)) if (isKerja(d)) n++;
    const firstData = rows.reduce((m, x) => (!m || x.d < m ? x.d : m), '');
    if (firstData > trailFrom) { n = 0; for (let d = firstData; d <= asOf; d = addDays_(d, 1)) if (isKerja(d)) n++; }
    return n >= 5 ? sum / n : 0;
  };
  // 2) AR / transfer: rata-rata per hari kerja, hanya di hari kerja (keyakinan rendah, dibaca per minggu)
  const arPerHari = trail('AR/transfer', 'inn');
  // 3) Tarik tunai: rata-rata per hari kerja
  const tarikPerHari = trail('Tarik tunai', 'out');
  for (let d = start; d <= end; d = addDays_(d, 1)) {
    if (!isKerja(d)) continue;
    addFc(d, 'ar', arPerHari, 2);
    addFc(d, 'tarik', tarikPerHari, 1);
  }

  // 4) Deposit event: event pasti (DEF) -> Deposit_Persen x nilai, masuk Deposit_Hari_Sebelum hari sebelum event,
  //    dikurangi pembayaran yang sudah diinput. Event yang tanggal depositnya sudah lewat tidak diramal.
  const paid = {};
  rowsOf_(raw.inputs.Input_Event_Bayar).forEach(r => { const id = opt.hash(String(r.Event_Key || '')); paid[id] = (paid[id] || 0) + num_(r.Nilai); });
  let eventBelumPasti = 0;
  const events = (fm.events || []).filter(e => e.date >= start).map(e => {
    const depDate = addDays_(e.date, -depHari);
    const target = e.value * depPct;
    const sisa = Math.max(0, target - (paid[e.id] || 0));
    if (e.def && depDate >= start) addFc(depDate, 'deposit', sisa, 2);
    if (!e.def && e.date <= end) eventBelumPasti += e.value;
    return { id: e.id, unit: e.unit, date: e.date, pax: e.pax, value: Math.round(e.value), status: e.status, def: e.def, paid: Math.round(paid[e.id] || 0) };
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  // 5) Pinjaman dari jadwal
  const IP = headerIdx_(raw.pinjaman[0] || []);
  raw.pinjaman.slice(1).forEach(r => addFc(isoDate_(r[IP.Tanggal_Debet], tz), 'pinjaman', num_(r[IP.Angsuran]), 0));

  // 6) Leasing: bulanan dari Tanggal_Debet sampai Bulan_Terakhir
  rowsOf_(raw.inputs.Input_Leasing).forEach(r => {
    const d0 = isoDate_(r.Tanggal_Debet, tz); if (!d0) return;
    const last = monthStr_(r.Bulan_Terakhir, tz) || d0.slice(0, 7);
    for (let m = 0; m < 120; m++) {
      const d = addMonths_(d0, m);
      if (d.slice(0, 7) > last || d > end) break;
      addFc(d, 'leasing', num_(r.Nilai), 0);
    }
  });

  // 7) RF. Kalau tab RF_Pos berisi pos aktif: RF ke-1/2/3 tiap bulan dihitung per pos (persen revenue bulan
  //    sebelumnya atau nilai tetap). Baris Input_RF yang diisi pengguna untuk Bulan + RF_Ke yang sama menggantikan
  //    pos berjenis RF di batch itu (pos Pajak dan Rutin tetap). Tanpa RF_Pos: cara lama (total dari Input_RF).
  const rfPos = rfPosRows_(raw.rfPos);
  const rfSplit = rfPos.length > 0;
  const fromClaude = r => /^claude/i.test(String(r.Diinput_Oleh || '').trim());
  const rfLatest = latestRows_(raw.inputs.Input_RF, r => monthStr_(r.Bulan, tz) + '|' + String(r.RF_Ke));
  const rfDetail = [], revBasis = {};
  const ovr = {};
  // Sewa di Jadwal_Rutin menggantikan pos sewa di RF_Pos (supaya tidak dihitung dua kali).
  const jadwalSewa = jadwalRows_(raw.jadwal, tz).some(r => /sewa|rent/.test(r.jenis));
  if (!rfSplit) {
    rfLatest.forEach(r => addFc(isoDate_(r.Tanggal, tz), 'rf', num_(r.Total), String(r.Status) === 'Final' ? 0 : 1));
  } else {
    rfLatest.forEach(r => { if (!fromClaude(r)) ovr[monthStr_(r.Bulan, tz) + '|' + String(r.RF_Ke)] = r; });
    // Revenue bulan m: aktual (Revenue_Master) + forecast reguler x koreksi + event pasti untuk hari setelah data aktual terakhir.
    const revLast = fm.revLast || asOf;
    const revOf = m => {
      if (revBasis[m]) return revBasis[m].total;
      const act = (fm.revMonth || {})[m] || 0;
      let fcv = 0;
      const mEnd = addDays_(addMonths_(m + '-01', 1), -1);
      for (let d = addDays_(revLast, 1) > m + '-01' ? addDays_(revLast, 1) : m + '-01'; d <= mEnd; d = addDays_(d, 1)) {
        Object.keys(fm.fo || {}).forEach(u => { const v = (fm.fo[u] || {})[d]; if (v != null) fcv += v * (koreksi[u] || 1); });
        (fm.events || []).forEach(e => { if (e.def && e.date === d) fcv += e.value; });
      }
      revBasis[m] = { act: Math.round(act), fc: Math.round(fcv), total: Math.round(act + fcv), actTo: revLast < mEnd ? revLast : mEnd };
      return act + fcv;
    };
    // Dasar "Aktual": nilai batch yang sama di bulan terakhir yang datanya sudah lengkap (keluar - masuk Kelompok itu).
    // Jendela batch: RF ke-1 tgl 1-15, ke-2 tgl 16-25, ke-3 tgl 26-akhir bulan. Belum ada aktual -> kolom Nilai.
    const winOf = (mm, k) => { const e = addDays_(addMonths_(mm + '-01', 1), -1); return k === 1 ? [mm + '-01', mm + '-15'] : k === 2 ? [mm + '-16', mm + '-25'] : [mm + '-26', e]; };
    const aktualCache = {};
    // Kelompok_Aktual boleh lebih dari satu (pisahkan koma). Dasar "Sisa_Aktual" hanya menghitung uang keluar,
    // supaya uang masuk yang belum dikategorikan tidak mengurangi RF.
    const aktualOf = (kels, m, k, keluarSaja) => {
      const key = kels.join(',') + '|' + m + '|' + k + '|' + (keluarSaja ? 1 : 0);
      if (aktualCache[key]) return aktualCache[key];
      let res = null;
      for (let j = 1; j <= 24 && !res; j++) {
        const mm = addMonths_(m + '-01', -j).slice(0, 7);
        const [a, b] = winOf(mm, k);
        if (b > asOf) continue;
        let v = 0, n = 0;
        rows.forEach(x => { if (kels.indexOf(x.kel.toLowerCase()) >= 0 && x.d >= a && x.d <= b) { v += keluarSaja ? x.out : x.out - x.inn; n++; } });
        if (n) res = { v: Math.max(0, v), m: mm };
      }
      return (aktualCache[key] = res || { v: null, m: '' });
    };
    // Sewa dari Jadwal_Rutin per bulan + batch (ikut dihitung sebagai bagian RF, dipakai untuk Sisa_Aktual).
    const sewaBatch = {};
    jadwalRows_(raw.jadwal, tz).forEach(r => {
      if (!/sewa|rent/.test(r.jenis)) return;
      const ke = r.tgl <= 15 ? 1 : r.tgl <= 25 ? 2 : 3;
      Object.keys(r.bulan).forEach(m => { const v = r.bulan[m]; if (!(v > 0) || (r.akhir && m > r.akhir)) return; sewaBatch[m + '|' + ke] = (sewaBatch[m + '|' + ke] || 0) + v; });
    });
    for (let m = start.slice(0, 7); m <= end.slice(0, 7); m = addMonths_(m + '-01', 1).slice(0, 7)) {
      const last = addDays_(addMonths_(m + '-01', 1), -1);
      const prevM = addMonths_(m + '-01', -1).slice(0, 7);
      [1, 2, 3].forEach(k => {
        const ov = ovr[m + '|' + k];
        const dDef = kerjaMundur(k === 1 ? m + '-10' : k === 2 ? m + '-20' : last);
        let rfLain = jadwalSewa ? (sewaBatch[m + '|' + k] || 0) : 0; // pos RF lain di batch ini (untuk Sisa_Aktual)
        const urut = rfPos.filter(p => p.ke === k && p.dasar !== 'sisa').concat(rfPos.filter(p => p.ke === k && p.dasar === 'sisa'));
        urut.forEach(p => {
          if (ov && p.fcPos === 'rf') return;
          if (jadwalSewa && /sewa|rent/i.test(p.pos)) return;
          const ak = p.dasar === 'aktual' || p.dasar === 'sisa' ? aktualOf(p.kels, m, k, p.dasar === 'sisa') : null;
          let v = p.dasar === 'pct' ? p.nilai * revOf(prevM) : ak ? (ak.v != null ? ak.v : p.nilai) : p.nilai;
          if (p.dasar === 'sisa' && ak.v != null) v = Math.max(0, ak.v - rfLain);
          else if (p.fcPos === 'rf' && v > 0) rfLain += v;
          const d = p.fcPos === 'rf' && ov ? isoDate_(ov.Tanggal, tz) || dDef : dDef;
          if (!(v > 0) || d < start || d > end) return;
          addFc(d, p.fcPos, v, 1);
          const basis = ak ? (ak.v != null ? (p.dasar === 'sisa' ? 'sisa' : 'aktual') : 'tetap') : p.dasar;
          rfDetail.push([d, k, p.pos, p.fcPos, Math.round(v), basis, p.dasar === 'pct' ? p.nilai : null, p.dasar === 'pct' ? prevM : ak && ak.v != null ? ak.m : '']);
        });
        if (ov) {
          const d = isoDate_(ov.Tanggal, tz) || dDef;
          if (d >= start && d <= end && num_(ov.Total) > 0) {
            addFc(d, 'rf', num_(ov.Total), String(ov.Status) === 'Final' ? 0 : 1);
            rfDetail.push([d, k, String(ov.Status) === 'Final' ? 'RF final (Input)' : 'RF perkiraan (Input)', 'rf', Math.round(num_(ov.Total)), 'input', null, '']);
          }
        }
      });
    }
    rfDetail.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : b[4] - a[4]));
  }
  const pajakDariPos = rfSplit && rfPos.some(p => p.fcPos === 'pajak');

  // 7b) Jadwal_Rutin: satu baris per pos, satu kolom per bulan. Angka = bayar bulan itu pada tanggal Tgl
  //     (lewat batas akhir bulan -> hari terakhir; libur/akhir pekan -> hari kerja sebelumnya). Kosong/0 = tidak bayar,
  //     kecuali baris berjenis Kontribusi: kosong = dihitung otomatis dari Aturan_Kontribusi, angka = menggantikan hitungan.
  const jadwal = jadwalRows_(raw.jadwal, tz);
  const tglDi = (m, tgl) => kerjaMundur(addMonths_(m + '-01', 0).slice(0, 8) + pad2_(Math.min(Math.max(1, tgl || 1), Number(addDays_(addMonths_(m + '-01', 1), -1).slice(8, 10)))));
  const jPos = j => /gaji|payroll/.test(j) ? 'gaji' : /leasing/.test(j) ? 'leasing' : /pajak|tax/.test(j) ? 'pajak' : /sewa|rent/.test(j) ? 'rf' : 'rutin';
  const manualK = {}, akhirK = {};
  jadwal.forEach(r => {
    const isK = /kontribusi/.test(r.jenis);
    const isSewa = /sewa|rent/.test(r.jenis);
    if (isK && r.akhir) akhirK[r.pos.toLowerCase()] = r.akhir;
    Object.keys(r.bulan).forEach(m => {
      const v = r.bulan[m]; if (v == null) return;
      if (r.akhir && m > r.akhir) return; // lewat Periode_Berakhir
      if (isK) { manualK[r.pos.toLowerCase() + '|' + m] = { v: v, d: tglDi(m, r.tgl), used: false }; return; }
      const d = tglDi(m, r.tgl);
      if (!(v > 0) || d < start || d > end) return;
      if (isSewa) {
        // Sewa dibayar lewat RF: hanya dipakai bila RF dihitung per pos (RF_Pos), dan tidak bila total RF batch itu diisi di Input_RF.
        const ke = r.tgl <= 15 ? 1 : r.tgl <= 25 ? 2 : 3;
        if (!rfSplit || ovr[m + '|' + ke]) return;
        addFc(d, 'rf', v, 1);
        rfDetail.push([d, ke, r.pos, 'rf', Math.round(v), 'jadwal', null, '']);
        return;
      }
      addFc(d, jPos(r.jenis), v, /leasing/.test(r.jenis) ? 0 : 1);
    });
  });
  rfDetail.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : b[4] - a[4]));
  // Kontribusi otomatis: Persen x (1 + PPN) x total revenue unit (aktual Revenue_Master, lalu forecast reguler x koreksi + event pasti).
  const kontribusiDetail = [];
  const revLastK = fm.revLast || asOf;
  const revUnit = (u, a, b) => {
    let act = 0, f = 0;
    for (let d = a; d <= b; d = addDays_(d, 1)) {
      if (d <= revLastK) { act += ((fm.trev || {})[u] || {})[d] || 0; continue; }
      const v = ((fm.fo || {})[u] || {})[d]; if (v != null) f += v * (koreksi[u] || 1);
      (fm.events || []).forEach(e => { if (e.def && e.date === d && unitOf_(e.unit) === u) f += e.value; });
    }
    return { act: act, fc: f };
  };
  kontribusiRows_(raw.kontribusi, tz).forEach(k => {
    let pEnd = k.lastEnd;
    for (let i = 0; i < 40 && pEnd; i++) {
      const pStart = addDays_(pEnd, 1);
      const pEnd2 = addDays_(addMonths_(pStart, k.bulan), -1);
      const payM = addMonths_(pEnd2.slice(0, 7) + '-01', k.jeda).slice(0, 7);
      const akh = akhirK[k.pos.toLowerCase()];
      if (akh && payM > akh) break;
      const man = manualK[k.pos.toLowerCase() + '|' + payM];
      const d = man ? man.d : tglDi(payM, k.tgl);
      pEnd = pEnd2;
      if (d > end) break;
      if (man) man.used = true;
      if (d < start) continue;
      const rv = revUnit(k.unit, pStart, pEnd2);
      if (!man && k.tglPpn) {
        // PPN dibayar terpisah dari nilai kontribusi (mis. PLS: kontribusi tgl 9, PPN tgl 14 bulan yang sama).
        const base = (rv.act + rv.fc) * k.persen, ppnV = base * k.ppn;
        const dP = tglDi(payM, k.tglPpn);
        if (base > 0) addFc(d, 'rutin', base, 1);
        kontribusiDetail.push([d, k.pos, pStart, pEnd2, Math.round(rv.act), Math.round(rv.fc), Math.round(base), 'auto']);
        if (ppnV > 0 && dP >= start && dP <= end) {
          addFc(dP, 'rutin', ppnV, 1);
          kontribusiDetail.push([dP, k.pos + ' (PPN)', pStart, pEnd2, Math.round(rv.act), Math.round(rv.fc), Math.round(ppnV), 'auto']);
        }
        continue;
      }
      const v = man ? man.v : (rv.act + rv.fc) * k.persen * (1 + k.ppn);
      if (v > 0) addFc(d, 'rutin', v, 1);
      kontribusiDetail.push([d, k.pos, pStart, pEnd2, Math.round(rv.act), Math.round(rv.fc), Math.round(v), man ? 'manual' : 'auto']);
    }
  });
  Object.keys(manualK).forEach(key => {
    const x = manualK[key]; if (x.used || !(x.v > 0) || x.d < start || x.d > end) return;
    addFc(x.d, 'rutin', x.v, 1);
    const pos = (jadwal.find(r => r.pos.toLowerCase() === key.split('|')[0]) || {}).pos || key.split('|')[0];
    kontribusiDetail.push([x.d, pos, '', '', 0, 0, Math.round(x.v), 'manual']);
  });
  kontribusiDetail.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  // 8) Rutin: per Pos + Tanggal, baris terakhir menang. Pajak, gaji, leasing dipisah sebagai pos sendiri.
  //    Kalau pajak sudah dihitung dari RF_Pos, perkiraan pajak buatan Claude di Input_Rutin diabaikan (supaya tidak dobel).
  latestRows_(raw.inputs.Input_Rutin, r => String(r.Pos).trim().toLowerCase() + '|' + isoDate_(r.Tanggal, tz)).forEach(r => {
    const p = String(r.Pos || '').toLowerCase();
    const pos = /pajak|pph|ppn|pb1|tax/.test(p) ? 'pajak' : /gaji|payroll|thr/.test(p) ? 'gaji' : /leasing/.test(p) ? 'leasing' : 'rutin';
    if (pos === 'pajak' && pajakDariPos && fromClaude(r)) return;
    if (jadwal.length && fromClaude(r)) return; // perkiraan lama Claude sudah dipindah ke Jadwal_Rutin
    addFc(isoDate_(r.Tanggal, tz), pos, num_(r.Nilai), 1);
  });

  // 9) Lain (manual sekali jalan): arah dari kolom Arah. Disimpan sebagai pos 'lainM' (masuk) / 'lainK' (keluar).
  rowsOf_(raw.inputs.Input_Lain).forEach(r => addFc(isoDate_(r.Tanggal, tz), String(r.Arah) === 'Masuk' ? 'lainM' : 'lainK', num_(r.Nilai), 1));

  const posArah = { omset: 1, ar: 1, deposit: 1, lainM: 1, pinjaman: -1, leasing: -1, rf: -1, pajak: -1, gaji: -1, rutin: -1, tarik: -1, lainK: -1 };
  const fc = Object.keys(fcMap).sort().map(k => { const [d, pos] = k.split('|'); return [d, pos, posArah[pos], Math.round(fcMap[k].v), fcMap[k].conf]; });

  // ---------- Proyeksi saldo (normal & aman). Aman = tanpa uang masuk yang belum pasti (keyakinan rendah).
  let bal = null;
  if (opt.saldo && openBal != null) {
    bal = [];
    let normal = openBal, aman = openBal;
    for (let d = start; d <= end; d = addDays_(d, 1)) {
      let inn = 0, out = 0, innPasti = 0;
      fc.forEach(r => { if (r[0] !== d) return; if (r[2] > 0) { inn += r[3]; if (r[4] < 2) innPasti += r[3]; } else out += r[3]; });
      const open = normal;
      normal += inn - out; aman += innPasti - out;
      bal.push([d, Math.round(open), Math.round(inn), Math.round(out), Math.round(normal), Math.round(aman)]);
    }
  }

  // ---------- Forecast vs aktual per minggu (forecast H-1 dihitung ulang dari data yang ada)
  const weekly = backcastWeekly_(rows, fm, cfg, jeda, raw, tz, isKerja, opt, asOf);

  // ---------- Pindah buku tanpa pasangan (per hari: masuk dan keluar antar rekening tidak seimbang)
  const pb = {};
  rows.forEach(x => { if (x.kel !== KEL_PINDAH || x.d < from || x.d > to) return; const e = pb[x.d] || (pb[x.d] = { inn: 0, out: 0, rows: [] }); e.inn += x.inn; e.out += x.out; e.rows.push(x); });
  const unpaired = [];
  Object.keys(pb).sort().forEach(d => {
    const e = pb[d];
    if (Math.abs(e.inn - e.out) < 1e6) return;
    const by = {};
    e.rows.forEach(x => { const k = x.bank + '|' + x.unit; const b = by[k] || (by[k] = { bank: x.bank, unit: x.unit, inn: 0, out: 0 }); b.inn += x.inn; b.out += x.out; });
    Object.keys(by).forEach(k => { const b = by[k]; if (b.inn || b.out) unpaired.push([d, b.bank, b.unit, Math.round(b.inn), Math.round(b.out), Math.round(e.inn - e.out)]); });
  });

  // ---------- Kualitas data (tanpa nama sheet/rekening & keterangan)
  const quality = { stale: asOf, temuan: {} };
  const IC = headerIdx_(raw.cek[0] || []);
  raw.cek.slice(1).forEach(r => {
    const j = String(r[IC.Jenis_Temuan] || '').replace(/\s*\(.*\)\s*$/, '').trim(); if (!j) return;
    const q = quality.temuan[j] || (quality.temuan[j] = { n: 0, inn: 0, out: 0 });
    q.n++; q.inn += num_(r[IC.Masuk]); q.out += num_(r[IC.Keluar]);
  });
  Object.keys(quality.temuan).forEach(k => { quality.temuan[k].inn = Math.round(quality.temuan[k].inn); quality.temuan[k].out = Math.round(quality.temuan[k].out); });
  const IL = headerIdx_(raw.logTarik[0] || []);
  quality.tarik = raw.logTarik.slice(1).map(r => [String(r[IL.Bank] || ''), isoDate_(r[IL.Tanggal_Data_Terakhir], tz), String(r[IL.Status] || ''),
    String(r[IL.Waktu] instanceof Date ? isoDate_(r[IL.Waktu], tz) : r[IL.Waktu] || '')]).slice(-20);

  // ---------- Isi tab input untuk halaman Input (TANPA kolom Catatan; event pakai id)
  const inputs = {};
  Object.keys(INPUT_TABS).forEach(tab => {
    const R = raw.inputs[tab] || [];
    const I = headerIdx_(R[0] || []);
    const cols = INPUT_TABS[tab].map(c => c[0]).filter(c => c !== 'Catatan');
    inputs[tab] = [];
    for (let i = 1; i < R.length; i++) {
      const r = R[i];
      if (r.every(x => x === '' || x == null)) continue;
      const o = { rowNum: i + 1 };
      const full = INPUT_TABS[tab].map(c => c[0]).concat(['Diinput_Oleh', 'Diinput_Pada']).map(c => normCell_(r[I[c]], tz));
      o.check = rowCheck_(full);
      cols.forEach(c => {
        const v = r[I[c]];
        if (c === 'Event_Key') o.event = opt.hash(String(v || ''));
        else if (c === 'Bulan' || c === 'Bulan_Terakhir') o[c] = monthStr_(v, tz);
        else o[c] = v instanceof Date ? isoDate_(v, tz) : v;
      });
      o.by = String(r[I.Diinput_Oleh] || '');
      o.at = r[I.Diinput_Pada] instanceof Date ? isoDateTime_(r[I.Diinput_Pada], tz) : String(r[I.Diinput_Pada] || '');
      inputs[tab].push(o);
    }
  });

  return {
    ok: true, generatedAt: new Date().toISOString(), asOf: asOf, from: from, to: to, start: start, end: end,
    dict: dict, act: act, saldo: saldo, fc: fc, bal: bal, weekly: weekly, unpaired: unpaired, quality: quality,
    events: events, inputs: inputs, libur: libur.filter(d => d >= addDays_(from, -7) && d <= addDays_(end, 7)),
    banks: unique_(raw.config.slice(1).map(r => String(r[0] || '').trim()).filter(Boolean)),
    units: Object.keys(cfg.faktor),
    method: { jeda: jeda, koreksi: koreksi, faktor: cfg.faktor, arPerHari: Math.round(arPerHari), tarikPerHari: Math.round(tarikPerHari),
      depPct: depPct, depHari: depHari, revLast: fm.revLast || '', foSnap: fm.foSnap || '', evSnap: fm.evSnap || '' },
    batasAman: batasAman || null, eventBelumPasti: Math.round(eventBelumPasti),
    rfDetail: rfDetail, revBasis: revBasis, rfSplit: rfSplit, kontribusiDetail: kontribusiDetail,
  };
}

/** Forecast H-1 untuk minggu-minggu yang sudah ada aktualnya, dibandingkan dengan aktual per pos. */
function backcastWeekly_(rows, fm, cfg, jeda, raw, tz, isKerja, opt, asOf) {
  if (!rows.length) return [];
  const first = rows.reduce((m, x) => (!m || x.d < m ? x.d : m), '');
  const wk0 = mondayOf_(first);
  const out = [];
  const act = {}; // week|pos -> v
  rows.forEach(x => {
    if (x.kel === KEL_PINDAH) return;
    const pos = KEL_KE_POS[x.kel] || 'lain';
    const w = mondayOf_(x.d);
    const add = (p, v) => { if (v) act[w + '|' + p] = (act[w + '|' + p] || 0) + v; };
    if (pos === 'lain') { add('lainM', x.inn); add('lainK', x.out); }
    else add(pos, (x.inn || 0) + (x.out || 0));
  });
  // forecast per hari d (dibuat d-1): omset = revenue aktual (d-jeda) x faktor; AR & tarik = rata-rata 28 hari kerja sebelum minggu itu;
  // pinjaman/RF/rutin/leasing/lain = jadwal & input yang tanggalnya jatuh di hari itu.
  const sched = {};
  const addS = (d, pos, v) => { if (!(v > 0)) return; const w = mondayOf_(d); sched[w + '|' + pos] = (sched[w + '|' + pos] || 0) + v; };
  const IP = headerIdx_(raw.pinjaman[0] || []);
  raw.pinjaman.slice(1).forEach(r => { const d = isoDate_(r[IP.Tanggal_Debet], tz); if (d && d <= asOf) addS(d, 'pinjaman', num_(r[IP.Angsuran])); });
  latestRows_(raw.inputs.Input_RF, r => monthStr_(r.Bulan, tz) + '|' + String(r.RF_Ke)).forEach(r => { const d = isoDate_(r.Tanggal, tz); if (d && d <= asOf) addS(d, 'rf', num_(r.Total)); });
  latestRows_(raw.inputs.Input_Rutin, r => String(r.Pos).trim().toLowerCase() + '|' + isoDate_(r.Tanggal, tz)).forEach(r => {
    const d = isoDate_(r.Tanggal, tz); if (!d || d > asOf) return;
    const p = String(r.Pos || '').toLowerCase();
    addS(d, /pajak|pph|ppn|pb1|tax/.test(p) ? 'pajak' : /gaji|payroll|thr/.test(p) ? 'gaji' : /leasing/.test(p) ? 'leasing' : 'rutin', num_(r.Nilai));
  });
  rowsOf_(raw.inputs.Input_Lain).forEach(r => { const d = isoDate_(r.Tanggal, tz); if (d && d <= asOf) addS(d, String(r.Arah) === 'Masuk' ? 'lainM' : 'lainK', num_(r.Nilai)); });
  const hasSched = {}; Object.keys(sched).forEach(k => { hasSched[k] = 1; });

  for (let w = wk0; w <= asOf; w = addDays_(w, 7)) {
    const wEnd = addDays_(w, 6);
    const days = []; for (let d = w; d <= wEnd && d <= asOf; d = addDays_(d, 1)) if (d >= first) days.push(d);
    const fcv = {};
    // omset
    let om = 0, omOk = true;
    Object.keys(fm.rev || {}).forEach(u => {
      const fk = cfg.faktor[u] || CF.DEFAULT_FAKTOR;
      days.forEach(d => { const v = fm.rev[u][addDays_(d, -jeda)]; if (v != null) om += v * fk; });
    });
    if (!Object.keys(fm.rev || {}).length) omOk = false;
    if (omOk) fcv.omset = om;
    // AR & tarik: rata-rata hari kerja di 28 hari sebelum minggu itu (minimal 5 hari kerja data)
    const tf = addDays_(w, -CF.TRAIL_DAYS), tt = addDays_(w, -1);
    const prior = rows.filter(x => x.d >= tf && x.d <= tt);
    if (prior.length) {
      let nk = 0; const pf = prior.reduce((m, x) => (!m || x.d < m ? x.d : m), '');
      for (let d = pf; d <= tt; d = addDays_(d, 1)) if (isKerja(d)) nk++;
      const kerja = days.filter(isKerja).length;
      if (nk >= 5) {
        fcv.ar = prior.filter(x => x.kel === 'AR/transfer').reduce((s, x) => s + x.inn, 0) / nk * kerja;
        fcv.tarik = prior.filter(x => x.kel === 'Tarik tunai').reduce((s, x) => s + x.out, 0) / nk * kerja;
      }
    }
    ['pinjaman', 'rf', 'pajak', 'gaji', 'rutin', 'leasing', 'lainM', 'lainK'].forEach(p => { if (hasSched[w + '|' + p]) fcv[p] = sched[w + '|' + p]; });
    const posList = ['omset', 'ar', 'deposit', 'lainM', 'pinjaman', 'leasing', 'rf', 'pajak', 'gaji', 'rutin', 'tarik', 'lainK'];
    posList.forEach(p => {
      const a = act[w + '|' + p] || 0;
      const f = fcv[p];
      if (!a && f == null) return;
      out.push([w, p, f == null ? null : Math.round(f), Math.round(a), days.length]);
    });
  }
  return out;
}

/**
 * Tab RF_Pos: Pos | Jenis (RF/Pajak/Rutin) | RF_Ke (1/2/3) | Dasar (Persen_Revenue/Tetap) | Nilai | Aktif (Ya/Tidak) | Catatan
 * Persen_Revenue: Nilai = persen dari total revenue bulan sebelumnya (10,87 atau 0,1087). Tetap: Nilai = rupiah.
 */
/** Kelompok Treasury untuk pos "Sisa_Aktual" bila kolom Kelompok_Aktual kosong: pembayaran RF yang tidak punya kategori sendiri. */
const RF_SISA_KELOMPOK_ = 'Bayar supplier, Tarik tunai, Belum dikategorikan';
function rfPosRows_(R) {
  if (!R || R.length < 2) return [];
  const I = headerIdx_(R[0]);
  const out = [];
  for (let i = 1; i < R.length; i++) {
    const r = R[i];
    const pos = String(r[I.Pos] || '').trim(); if (!pos) continue;
    const aktif = String(r[I.Aktif] == null ? 'Ya' : r[I.Aktif]).trim().toLowerCase();
    if (aktif && !/^(ya|y|yes|true|1)$/.test(aktif)) continue;
    const ke = Number(r[I.RF_Ke]); if ([1, 2, 3].indexOf(ke) < 0) continue;
    const j = String(r[I.Jenis] || '').trim().toLowerCase();
    const fcPos = /pajak|tax/.test(j) ? 'pajak' : /rutin|bpjs|asuransi/.test(j) ? 'rutin' : 'rf';
    const ds = String(r[I.Dasar] || '');
    const dasar = /sisa/i.test(ds) && /aktual|actual/i.test(ds) ? 'sisa' : /aktual|actual/i.test(ds) ? 'aktual' : /persen|%|revenue|omset/i.test(ds) ? 'pct' : 'tetap';
    const nilai = dasar === 'pct' ? pct_(r[I.Nilai]) : num_(r[I.Nilai]);
    let kel = I.Kelompok_Aktual != null ? String(r[I.Kelompok_Aktual] || '').trim() : '';
    if (dasar === 'sisa' && !kel) kel = RF_SISA_KELOMPOK_;
    const kels = kel.split(/[,;]/).map(x => x.trim().toLowerCase()).filter(Boolean);
    if (dasar === 'aktual' && !kels.length) continue;
    if (dasar !== 'aktual' && dasar !== 'sisa' && !(nilai > 0)) continue;
    out.push({ pos: pos, fcPos: fcPos, ke: ke, dasar: dasar, nilai: nilai, kel: kel, kels: kels });
  }
  return out;
}

/** Tab Jadwal_Rutin: Jenis | Pos | Tgl | Rekening | Periode_Berakhir | <bulan...> | Catatan. Periode_Berakhir kosong = terus berjalan. Judul bulan boleh "Jan 2027", "2027-01" atau tanggal. */
const BULAN_ID_ = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, ags: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
function bulanJudul_(h, tz) {
  if (Object.prototype.toString.call(h) === '[object Date]') return monthStr_(h, tz);
  const s = String(h == null ? '' : h).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})$/); if (m) return m[1] + '-' + pad2_(m[2]);
  m = s.match(/^([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{4})$/);
  if (m && BULAN_ID_[m[1].toLowerCase()]) return m[2] + '-' + pad2_(BULAN_ID_[m[1].toLowerCase()]);
  return '';
}
function jadwalRows_(R, tz) {
  if (!R || R.length < 2) return [];
  const I = headerIdx_(R[0]);
  const cols = [];
  R[0].forEach((h, i) => { const m = bulanJudul_(h, tz); if (m) cols.push([i, m]); });
  const out = [];
  for (let i = 1; i < R.length; i++) {
    const r = R[i];
    const pos = String(r[I.Pos] || '').trim(); if (!pos) continue;
    const bulan = {};
    cols.forEach(([c, m]) => { const v = r[c]; if (v === '' || v == null) return; bulan[m] = num_(v); });
    const pb = I.Periode_Berakhir != null ? r[I.Periode_Berakhir] : '';
    const akhir = pb === '' || pb == null ? '' : (monthStr_(pb, tz) || bulanJudul_(pb, tz));
    out.push({ jenis: String(r[I.Jenis] || '').trim().toLowerCase(), pos: pos, tgl: Number(num_(r[I.Tgl])) || 1, bulan: bulan, akhir: akhir });
  }
  return out;
}
/** Tab Aturan_Kontribusi: Pos | Unit | Persen | PPN | Bulan_Per_Periode | Tgl_Bayar | Tgl_Bayar_PPN | Jeda_Bulan | Periode_Terakhir_Sampai | Rekening | Aktif | Catatan.
 *  Tgl_Bayar_PPN kosong = PPN dibayar bersama kontribusi; diisi = PPN dibayar terpisah pada tanggal itu di bulan bayar yang sama. */
function kontribusiRows_(R, tz) {
  if (!R || R.length < 2) return [];
  const I = headerIdx_(R[0]);
  const out = [];
  for (let i = 1; i < R.length; i++) {
    const r = R[i];
    const pos = String(r[I.Pos] || '').trim(); if (!pos) continue;
    const aktif = String(r[I.Aktif] == null ? 'Ya' : r[I.Aktif]).trim().toLowerCase();
    if (aktif && !/^(ya|y|yes|true|1)$/.test(aktif)) continue;
    const lastEnd = isoDate_(r[I.Periode_Terakhir_Sampai], tz); if (!lastEnd) continue;
    out.push({ pos: pos, unit: unitOf_(r[I.Unit]), persen: pct_(r[I.Persen]), ppn: pct_(r[I.PPN]),
      bulan: Math.max(1, Number(num_(r[I.Bulan_Per_Periode])) || 1), tgl: Number(num_(r[I.Tgl_Bayar])) || 1,
      jeda: Number(num_(r[I.Jeda_Bulan])) || 0, lastEnd: lastEnd,
      tglPpn: I.Tgl_Bayar_PPN != null ? Number(num_(r[I.Tgl_Bayar_PPN])) || 0 : 0 });
  }
  return out;
}

function rowsOf_(R) {
  if (!R || R.length < 2) return [];
  const I = headerIdx_(R[0]);
  const keys = Object.keys(I);
  const out = [];
  for (let i = 1; i < R.length; i++) {
    if (R[i].every(x => x === '' || x == null)) continue;
    const o = { _i: i };
    keys.forEach(k => { o[k] = R[i][I[k]]; });
    out.push(o);
  }
  return out;
}
/** Per kunci, ambil baris paling bawah (input terbaru menggantikan yang lama). */
function latestRows_(R, keyFn) {
  const m = {};
  rowsOf_(R).forEach(r => { m[keyFn(r)] = r; });
  return Object.keys(m).map(k => m[k]);
}
function latestBy_(R, tz, keyCols, valCol) {
  const m = {};
  rowsOf_(R).forEach(r => {
    const k = keyCols.map(c => (/Tanggal/.test(c) ? isoDate_(r[c], tz) : String(r[c] || '').trim())).join('|');
    m[k] = num_(r[valCol]);
  });
  return m;
}
function addMonths_(iso, m) {
  const y = +iso.slice(0, 4), mo = +iso.slice(5, 7) - 1 + m, d = +iso.slice(8, 10);
  const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(y, mo, Math.min(d, last)));
  return dt.getUTCFullYear() + '-' + pad2_(dt.getUTCMonth() + 1) + '-' + pad2_(dt.getUTCDate());
}
function mode_(arr, dflt) {
  const c = {}; let best = dflt, n = 0;
  arr.forEach(v => { c[v] = (c[v] || 0) + 1; if (c[v] > n) { n = c[v]; best = v; } });
  return best;
}
function pct_(v) { const n = num_(v); return n > 1 ? n / 100 : n; }
function unionKeys_(a, b) { const o = {}; Object.keys(a || {}).forEach(k => { o[k] = 1; }); Object.keys(b || {}).forEach(k => { o[k] = 1; }); return Object.keys(o); }
function unique_(arr) { return arr.filter((x, i) => arr.indexOf(x) === i); }
function isoDateTime_(d, tz) {
  if (typeof Utilities !== 'undefined') return Utilities.formatDate(d, tz || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');
  return isoDate_(d) + ' ' + pad2_(d.getHours()) + ':' + pad2_(d.getMinutes());
}

if (typeof module !== 'undefined') module.exports = { computeBundle_, summarizeFm_, validateRow_, rowCheck_, addDays_, mondayOf_, INPUT_TABS, CF };
