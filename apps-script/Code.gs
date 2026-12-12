/**
 * AR Aging Viewer — Apps Script backend
 * ------------------------------------------------------------------
 * Mengirim file Aging AR (dari Google Drive) ke halaman viewer,
 * HANYA kalau permintaan membawa kunci akses (password) yang benar.
 *
 * Password TIDAK ditulis di kode ini. Simpan di:
 *   Project Settings (ikon roda gigi) → Script Properties
 *     ACCESS_KEY = <password viewer>            (wajib)
 *     FILE_ID    = <ID file Aging_AR di Drive>  (disarankan)
 *     FILE_NAME  = Aging_AR.xlsx                (dipakai kalau FILE_ID kosong)
 *
 * Deploy: Deploy → Manage deployments → (deployment yang sudah ada) → Edit
 *         → Version: New version → Deploy.
 * Dengan cara ini URL /exec tetap sama, jadi index.html tidak perlu diubah.
 *
 * Format jawaban (JSON):
 *   sukses : { fileBase64, filename, updatedAt }
 *   gagal  : { error: 'unauthorized' | 'locked' | 'not_configured' | 'file_not_found' | '<pesan>' }
 */

var MAX_FAILED_ATTEMPTS = 20;     // batas salah password per jendela waktu (semua pengguna)
var LOCK_WINDOW_SECONDS = 600;    // 10 menit
var FAILED_DELAY_MS     = 1500;   // jeda tiap password salah, memperlambat tebak-tebakan

function doGet(e) {
  return handleRequest_(e && e.parameter ? e.parameter.key : '');
}

// Disediakan juga untuk POST (body JSON {"key": "..."} dengan Content-Type text/plain).
function doPost(e) {
  var key = '';
  try {
    key = JSON.parse((e && e.postData && e.postData.contents) || '{}').key || '';
  } catch (err) {
    key = '';
  }
  return handleRequest_(key);
}

function handleRequest_(providedKey) {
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
    return json_({
      fileBase64: Utilities.base64Encode(getXlsxBytes_(file)),
      filename: file.getName(),
      updatedAt: file.getLastUpdated().toISOString()
    });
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
  Logger.log(file ? ('File: ' + file.getName() + ' (' + file.getMimeType() + ')') : 'File tidak ditemukan');
}
