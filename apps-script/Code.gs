/**
 * AR Aging Viewer — Apps Script backend
 * ------------------------------------------------------------------
 * Mengirim file Aging AR (Google Sheet atau .xlsx di Google Drive) ke halaman viewer,
 * HANYA kalau permintaan membawa kunci akses (password) yang benar.
 * Google Sheet diekspor dulu ke .xlsx, jadi viewer membacanya dengan cara yang sama.
 *
 * Password TIDAK ditulis di kode ini. Simpan di:
 *   Project Settings (ikon roda gigi) → Script Properties
 *     ACCESS_KEY = <password viewer>            (wajib)
 *     FILE_ID    = <ID Google Sheet Aging AR>   (disarankan; ambil dari URL
 *                  docs.google.com/spreadsheets/d/<FILE_ID>/edit)
 *     FILE_NAME  = Aging_AR.xlsx                (dipakai kalau FILE_ID kosong)
 *
 * Deploy: Deploy → Manage deployments → (deployment yang sudah ada) → Edit
 *         → Version: New version → Deploy.
 * Dengan cara ini URL /exec tetap sama, jadi index.html tidak perlu diubah.
 *
 * Permintaan:
 *   ?key=<password>              → kirim isi file (base64)
 *   ?key=<password>&action=meta  → hanya info file (tanpa isi), dipakai viewer
 *                                   untuk cek tiap menit apakah file sudah berubah.
 *                                   Waktu ubah dari Drive kadang tertinggal 1-2 menit
 *                                   setelah sheet diedit.
 *
 * Format jawaban (JSON):
 *   sukses : { api, fileBase64, filename, updatedAt, size }
 *   meta   : { api, filename, updatedAt, size }
 *   gagal  : { error: 'unauthorized' | 'locked' | 'not_configured' | 'file_not_found' | '<pesan>' }
 */

var API_VERSION = 2;              // 2 = mendukung action=meta

var MAX_FAILED_ATTEMPTS = 20;     // batas salah password per jendela waktu (semua pengguna)
var LOCK_WINDOW_SECONDS = 600;    // 10 menit
var FAILED_DELAY_MS     = 1500;   // jeda tiap password salah, memperlambat tebak-tebakan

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
    var info = {
      api: API_VERSION,
      filename: file.getName(),
      updatedAt: file.getLastUpdated().toISOString(),
      size: file.getSize()
    };
    // Cek ringan: hanya info file, isi file tidak dibaca.
    if (action === 'meta') return json_(info);
    info.fileBase64 = Utilities.base64Encode(getXlsxBytes_(file));
    return json_(info);
  } catch (err) {
    return json_({ error: 'Gagal membaca file: ' + err.message });
  }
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

// File .xlsx dikirim apa adanya. Kalau file-nya Google Sheets, diekspor dulu ke .xlsx.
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
  Logger.log(file
    ? ('File: ' + file.getName() + ' (' + file.getMimeType() + '), terakhir diubah ' + file.getLastUpdated())
    : 'File tidak ditemukan');
}
