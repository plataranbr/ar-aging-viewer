/**
 * AR Aging Viewer — Apps Script backend (API v3)
 * ------------------------------------------------------------------
 * Mengirim data piutang ke halaman viewer, HANYA kalau permintaan membawa
 * kunci akses (password) yang benar.
 *
 * Dua jenis sumber:
 *   1. Google Sheet KK AR (punya tab "KK AR"). Data dikirim sebagai JSON:
 *      hanya invoice yang belum lunas, hanya kolom di KOLOM_DIKIRIM di bawah.
 *      Nama dan kontak guest, Paper ID, dan sheet lain (LOG, CUSTOMER, LUNAS, ...)
 *      TIDAK pernah dikirim ke browser.
 *   2. File lama Aging_AR (.xlsx atau Google Sheet tanpa tab "KK AR"). Dikirim
 *      utuh sebagai .xlsx (base64) seperti versi sebelumnya.
 *
 * Password dan ID file TIDAK ditulis di kode ini. Simpan di:
 *   Project Settings (ikon roda gigi) → Script Properties
 *     ACCESS_KEY = <password viewer>                 (wajib)
 *     FILE_ID    = <ID Google Sheet KK AR>           (ambil dari URL
 *                  docs.google.com/spreadsheets/d/<FILE_ID>/edit)
 *     FILE_NAME  = Aging_AR.xlsx                     (dipakai kalau FILE_ID kosong)
 *
 * Deploy: Deploy → Manage deployments → (deployment yang sudah ada) → Edit
 *         → Version: New version → Deploy.
 * Dengan cara ini URL /exec tetap sama, jadi index.html tidak perlu diubah.
 * Script harus berjalan sebagai pemilik ("Execute as: Me") dan pemilik harus
 * punya akses ke Sheet KK AR.
 *
 * Permintaan:
 *   ?key=<password>              → kirim data
 *   ?key=<password>&action=meta  → hanya info perubahan file (tanpa data), dipakai
 *                                   viewer untuk cek tiap menit apakah sheet berubah.
 *                                   Waktu ubah dari Drive kadang tertinggal 1-2 menit.
 *
 * Format jawaban (JSON):
 *   KK AR  : { api, source:'kkar', filename, updatedAt, cutOff, timeZone, city:[...], owner:[...] }
 *   xlsx   : { api, source:'xlsx', fileBase64, filename, updatedAt, size }
 *   meta   : { api, source, filename, updatedAt, size }
 *   gagal  : { error: 'unauthorized' | 'locked' | 'not_configured' | 'file_not_found' | '<pesan>' }
 */

var API_VERSION = 3;              // 3 = KK AR dikirim sebagai JSON; 2 = action=meta

var MAX_FAILED_ATTEMPTS = 20;     // batas salah password per jendela waktu (semua pengguna)
var LOCK_WINDOW_SECONDS = 600;    // 10 menit
var FAILED_DELAY_MS     = 1500;   // jeda tiap password salah, memperlambat tebak-tebakan

// Tab di Sheet KK AR yang dibaca
var KKAR_CITY  = 'KK AR';
var KKAR_OWNER = 'OWNER LEDGER';

// Satu-satunya kolom yang boleh keluar dari Sheet KK AR (judul kolom → nama field JSON).
// Kolom lain (Guest Name, Guest Contact, Paper ID, Tanggal Bayar, ...) tidak dikirim.
var KOLOM_DIKIRIM = {
  'ID': 'id',
  'Unit': 'unit',
  'Bill Art': 'art',
  'Company Name': 'company',
  'Nama Event': 'event',
  'Tanggal Event': 'eventDate',
  'Sales': 'sales',
  'No Invoice': 'noInv',
  'Invoice Date': 'invoiceDate',
  'Due Date': 'dueDate',
  'Total Revenue': 'revenue',
  'Total Payment': 'payment',
  'PPH': 'pph',
  'Balance': 'balance',
  'Status Invoice': 'status',
  'Last Follow Up': 'followUp'
};
var KOLOM_TANGGAL = { eventDate: true, invoiceDate: true, dueDate: true };
var KOLOM_ANGKA   = { revenue: true, payment: true, pph: true, balance: true };
var BATAS_LUNAS   = 1;            // saldo di bawah Rp 1 dianggap lunas, tidak dikirim

function doGet(e) {
  var p = (e && e.parameter) || {};
  return handleRequest_(p.key || '', p.action || '');
}

// Disediakan juga untuk POST (body JSON {"key": "...", "action": "meta"} dengan Content-Type text/plain).
function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {};
  } catch (err) {
    body = {};
  }
  return handleRequest_(body.key || '', body.action || '');
}

function handleRequest_(providedKey, action) {
  var props = PropertiesService.getScriptProperties();
  var accessKey = props.getProperty('ACCESS_KEY');
  if (!accessKey) return json_({ error: 'not_configured' });

  var cache = CacheService.getScriptCache();
  var failed = Number(cache.get('failed_attempts') || 0);
  if (failed >= MAX_FAILED_ATTEMPTS) return json_({ error: 'locked' });

  if (!safeEqual_(String(providedKey || ''), accessKey)) {
    cache.put('failed_attempts', String(failed + 1), LOCK_WINDOW_SECONDS);
    Utilities.sleep(FAILED_DELAY_MS);
    return json_({ error: 'unauthorized' });
  }

  try {
    var file = findFile_(props);
    if (!file) return json_({ error: 'file_not_found' });
    var isSheet = file.getMimeType() === MimeType.GOOGLE_SHEETS;
    var info = {
      api: API_VERSION,
      filename: file.getName(),
      updatedAt: file.getLastUpdated().toISOString(),
      size: file.getSize()
    };
    // Cek ringan: hanya info file, isi file tidak dibaca.
    if (action === 'meta') return json_(info);

    var ss = isSheet ? SpreadsheetApp.openById(file.getId()) : null;
    if (ss && ss.getSheetByName(KKAR_CITY)) {
      var tz = ss.getSpreadsheetTimeZone() || Session.getScriptTimeZone();
      info.source = 'kkar';
      info.timeZone = tz;
      info.cutOff = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
      info.city = bacaKkar_(ss.getSheetByName(KKAR_CITY), tz);
      info.owner = bacaKkar_(ss.getSheetByName(KKAR_OWNER), tz);
      delete info.size;
      return json_(info);
    }

    info.source = 'xlsx';
    info.fileBase64 = Utilities.base64Encode(getXlsxBytes_(file));
    return json_(info);
  } catch (err) {
    return json_({ error: 'Gagal membaca file: ' + err.message });
  }
}

/** Baca satu tab KK AR: hanya baris belum lunas, hanya kolom di KOLOM_DIKIRIM. */
function bacaKkar_(sheet, tz) {
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  // Baris judul kolom: baris pertama (dari 10 teratas) yang punya kolom ID dan Unit
  var h = -1;
  for (var i = 0; i < Math.min(10, values.length); i++) {
    var row = values[i].map(function (v) { return String(v).trim(); });
    if (row.indexOf('ID') >= 0 && row.indexOf('Unit') >= 0) { h = i; break; }
  }
  if (h < 0) return [];

  var header = values[h].map(function (v) { return String(v).trim(); });
  var cols = [];                                   // [{idx, field}]
  Object.keys(KOLOM_DIKIRIM).forEach(function (judul) {
    var idx = header.indexOf(judul);
    if (idx >= 0) cols.push({ idx: idx, field: KOLOM_DIKIRIM[judul] });
  });
  var idxId = header.indexOf('ID'), idxBal = header.indexOf('Balance');
  if (idxBal < 0) return [];

  var out = [];
  for (var r = h + 1; r < values.length; r++) {
    var v = values[r];
    if (idxId >= 0 && String(v[idxId]).trim() === '') continue;
    var bal = Number(v[idxBal]);
    if (isNaN(bal) || Math.abs(bal) < BATAS_LUNAS) continue;
    var o = {};
    cols.forEach(function (c) {
      var x = v[c.idx];
      if (KOLOM_TANGGAL[c.field]) {
        o[c.field] = x instanceof Date ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : String(x || '').trim();
      } else if (KOLOM_ANGKA[c.field]) {
        o[c.field] = typeof x === 'number' ? Math.round(x * 100) / 100 : (Number(x) || 0);
      } else {
        o[c.field] = x instanceof Date ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : String(x == null ? '' : x).trim();
      }
    });
    out.push(o);
  }
  return out;
}

function findFile_(props) {
  var fileId = props.getProperty('FILE_ID');
  if (fileId) return DriveApp.getFileById(fileId);
  var name = props.getProperty('FILE_NAME') || 'Aging_AR.xlsx';
  var files = DriveApp.getFilesByName(name);
  var newest = null;
  while (files.hasNext()) {
    var f = files.next();
    if (!newest || f.getLastUpdated() > newest.getLastUpdated()) newest = f;
  }
  return newest;
}

// File .xlsx dikirim apa adanya. Kalau file-nya Google Sheets (bukan KK AR), diekspor dulu ke .xlsx.
function getXlsxBytes_(file) {
  if (file.getMimeType() === MimeType.GOOGLE_SHEETS) {
    var url = 'https://docs.google.com/spreadsheets/d/' + file.getId() + '/export?format=xlsx';
    var res = UrlFetchApp.fetch(url, {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
    });
    return res.getBlob().getBytes();
  }
  return file.getBlob().getBytes();
}

// Perbandingan yang waktunya tidak bergantung pada posisi karakter yang beda.
function safeEqual_(a, b) {
  var ha = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, a, Utilities.Charset.UTF_8);
  var hb = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b, Utilities.Charset.UTF_8);
  var diff = 0;
  for (var i = 0; i < ha.length; i++) diff |= (ha[i] ^ hb[i]);
  return diff === 0;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** Jalankan sekali dari editor (Run → testSetup) untuk memastikan file ketemu. */
function testSetup() {
  var props = PropertiesService.getScriptProperties();
  Logger.log('ACCESS_KEY terisi: ' + Boolean(props.getProperty('ACCESS_KEY')));
  var file = findFile_(props);
  if (!file) { Logger.log('File tidak ditemukan'); return; }
  Logger.log('File: ' + file.getName() + ' (' + file.getMimeType() + '), terakhir diubah ' + file.getLastUpdated());
  if (file.getMimeType() !== MimeType.GOOGLE_SHEETS) return;
  var ss = SpreadsheetApp.openById(file.getId());
  if (!ss.getSheetByName(KKAR_CITY)) { Logger.log('Bukan KK AR: dikirim sebagai .xlsx'); return; }
  var tz = ss.getSpreadsheetTimeZone();
  var city = bacaKkar_(ss.getSheetByName(KKAR_CITY), tz);
  var owner = bacaKkar_(ss.getSheetByName(KKAR_OWNER), tz);
  var sum = function (a) { return a.reduce(function (s, r) { return s + r.balance; }, 0); };
  Logger.log('KK AR terbuka: ' + city.length + ' invoice, total ' + Math.round(sum(city)));
  Logger.log('Owner Ledger terbuka: ' + owner.length + ' invoice, total ' + Math.round(sum(owner)));
  Logger.log('Kolom yang dikirim: ' + Object.keys(KOLOM_DIKIRIM).join(', '));
}
