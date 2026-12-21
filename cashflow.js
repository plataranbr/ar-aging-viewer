/* Menu Cashflow — Finance Viewer.
 * Dimuat SETELAH script utama index.html (memakai t, esc, money, fmtShort, showToast, showView, lang, numMode).
 * Data dari Apps Script terpisah (apps-script/Cashflow.gs), login pakai akun Google.
 * Tidak ada rahasia di file ini: Client ID Google memang publik, dan server memeriksa
 * token Google + daftar email di tab Pengguna sebelum mengirim data.
 */
(function () {
  'use strict';

  // ─── KONFIGURASI ───────────────────────────────────────────────────────────
  // Isi setelah Apps Script Cashflow di-deploy (URL berakhiran /exec).
  const CF_API_URL = 'https://script.google.com/macros/s/AKfycbxTwfVnmQmvvTsuC5SJexTgk-J9B69bYEs3pamY3vPlphsAdhBbsvFV5oJa_rsXRVt9/exec';
  // Client ID OAuth yang sama dengan FMD (alamat situs sama: plataranbr.github.io).
  const CF_CLIENT_ID = '551623373117-uumtu4ortk0r2vtjhe19trbun7tvvfe3.apps.googleusercontent.com';
  const SESSION_KEY = 'cf_session';      // sessionStorage: hilang saat tab ditutup
  const QUEUE_KEY = 'cf_queue_v1';       // localStorage: input yang belum terkirim
  const POLL_MS = 60000;
  const KEL_PINDAH = 'Pindah antar rekening';

  // ─── TEKS ──────────────────────────────────────────────────────────────────
  const TXT = {
    en: {
      cfTitle: 'Cashflow', cfOpen: 'Open Cashflow (Google sign-in)', cfNotReady: 'Cashflow is not connected yet',
      cfNotReadyText: 'The Cashflow Apps Script has not been deployed. After deploying, put its /exec URL in CF_API_URL in cashflow.js.',
      cfSignInTitle: 'Sign in to Cashflow', cfSignInText: 'Use your Google account. Only emails listed in the Pengguna tab can open it.',
      cfSigningIn: 'Checking your account…', cfSignOut: 'Sign out of Cashflow', cfGisFail: 'Google sign-in could not load. Check the internet connection and try again.',
      cfErr_not_registered: 'The email {email} is not in the Pengguna list yet. Ask the admin to add it.',
      cfErr_locked: 'Too many attempts. Wait about 15 minutes.', cfErr_not_configured: 'GOOGLE_CLIENT_ID is not set in the Apps Script yet.',
      cfErr_google_wrong_app: 'This sign-in belongs to another app. Check GOOGLE_CLIENT_ID.', cfErr_session_expired: 'Your session ended. Sign in again.',
      cfErr_read_only: 'Your role can only view data.', cfErr_invalid: 'Check the field: {field}', cfErr_busy: 'The sheet is busy. It will retry.',
      cfErr_net: 'Could not reach the server.', cfErr_generic: 'Something went wrong ({code}).',
      cfTabSum: 'Overview', cfTabAct: 'Actual', cfTabFc: 'Forecast', cfTabIn: 'Input',
      cfAsOf: 'Treasury data up to {d}', cfStale: 'Treasury data is {n} days old', cfPindahHidden: 'Bank transfers between own accounts are hidden',
      cfRefresh: 'Refresh', cfLoading: 'Loading cashflow…', cfUpdated: 'Cashflow updated',
      kBalToday: 'Bank balance {d}', kLowNormal: 'Lowest balance (normal)', kLowSafe: 'Lowest balance (safe)', kLowSafeSub: 'without uncertain inflows (AR, deposits)',
      kIn4: 'Money in, last 4 weeks', kOut4: 'Money out, last 4 weeks', kFcIn: 'Forecast in, 6 weeks', kFcOut: 'Forecast out, 6 weeks',
      kOn: 'on {d}', kBelow: 'below the safe limit', kNoSaldo: 'Balances are not shown for your account',
      chDaily: 'Money in and out per day', chDailyNote: 'Solid = actual, light = forecast. Shaded days are weekends and public holidays.',
      chBal: 'Projected bank balance', chBalNote: 'Normal includes every forecast. Safe leaves out money we cannot be sure of (AR, event deposits).',
      lgIn: 'In', lgOut: 'Out', lgFcIn: 'Forecast in', lgFcOut: 'Forecast out', lgHol: 'Weekend / holiday', lgNormal: 'Normal', lgSafe: 'Safe', lgLimit: 'Safe limit', lgActBal: 'Actual',
      wkTitle: 'Forecast vs actual per week', wkNote: 'Forecast made the day before, compared with what came in or went out.',
      wkWeek: 'Week of', wkFc: 'Forecast', wkAct: 'Actual', wkDiff: 'Diff', wkMiss: 'Biggest misses', wkNone: 'No week has both forecast and actual yet.',
      qTitle: 'Treasury data checks', qNote: 'From the daily check of the Treasury files. Fix these in Treasury, not here.', qTarik: 'Last data per bank',
      fBank: 'Bank', fKel: 'Group', fKat: 'Category', fUnit: 'Unit', fFrom: 'From', fTo: 'To', fAll: 'All', fShowPindah: 'Show transfers between own accounts', fReset: 'Reset',
      gBy: 'Group by', gDate: 'Date', colIn: 'In', colOut: 'Out', colNet: 'Net', colTrx: 'Trx', total: 'Total', copy: 'Copy to Excel', copied: 'Copied. Paste into Excel.',
      unpTitle: 'Transfers without a pair', unpNote: 'Days where money moved between own accounts but the in and out amounts do not match.', none: 'Nothing here.',
      fcTitle: 'Forecast per week', fcNote: 'Colour shows how sure the number is.', cHigh: 'Sure (schedule, final)', cMid: 'Estimate', cLow: 'Uncertain',
      fcDaily: 'Daily balance', colOpen: 'Opening', colClose: 'Closing', colSafe: 'Safe closing', colDate: 'Date',
      mTitle: 'How the forecast is made',
      m_omset: 'Revenue: yesterday\'s actual revenue (without events) × payout factor per unit. Beyond that, the Forecast Monitoring forecast × correction per unit (last 14 days actual ÷ forecast). Cash arrives H+{jeda}.',
      m_ar: 'AR / transfers: average per working day over the last 4 weeks ({v}), on working days only.',
      m_tarik: 'Cash withdrawal: average per working day over the last 4 weeks ({v}).',
      m_dep: 'Event deposits: {p}% of each definite event, {h} days before the event, minus payments entered in Input.',
      m_sched: 'Loans from the loan schedule. RF, payroll, tax and leasing from Input.',
      m_schedSplit: 'Loans from the loan schedule. RF (10th, 20th, month end) per item from the RF_Pos tab; payroll and leasing from Input.',
      rfTitle: 'RF breakdown', rfNote: 'Items based on revenue follow the previous month\'s revenue. Fixed items use November RF levels. An RF total typed in Input replaces the RF items of that batch.',
      rfBatch: 'RF {k} · {d}', rfFixed: 'Fixed', rfPct: '{p}% of {m} revenue', rfInput: 'From Input', colItem: 'Item', colBasis: 'Basis',
      rfRev: '{m} revenue {v}: actual to {d} {a} + forecast {f}', rfKind_rf: 'RF', rfKind_pajak: 'Tax', rfKind_rutin: 'Routine',
      rfSched: 'From Jadwal_Rutin', rfAct: 'Actual {m}', rfSisa: 'Rest of actual {m}', kTitle: 'Contributions', kNote: 'Calculated from each unit\'s total revenue in the period (actual, then forecast) x rate x (1 + VAT), per tab Aturan_Kontribusi. A number typed in Jadwal_Rutin replaces the calculation.', colPeriod: 'Period', colRev: 'Revenue', kAuto: 'calculated', kManual: 'typed in schedule', kFcPart: 'incl. forecast {f}',
      m_tent: 'Tentative events in the next 6 weeks worth {v} are not counted yet.',
      evTitle: 'Upcoming definite events', evNote: 'Names are not shown. Enter deposits received in Input > Event payment.', colPax: 'Pax', colVal: 'Value', colPaid: 'Paid', colStatus: 'Status',
      inTitle: 'Add data', inNote: 'Saved at once on this device, then sent to the sheet in the background.', inReadOnly: 'Your role can view data only. Ask the admin for Input access.',
      inSave: 'Save', inSaved: 'Saved', inSending: 'Sending…', inFailed: 'Not sent', inRetry: 'Retry', inDiscard: 'Discard', inRemove: 'Delete',
      inRemoveConfirm: 'Delete this row from the sheet?', inRemoved: 'Row deleted', inRows: 'Rows in the sheet', inBy: 'by {who}', inQueued: 'Waiting to send',
      inPick: 'Choose…', inOpt: 'optional',
      tab_Input_Event_Bayar: 'Event payment', tab_Input_Omset_Koreksi: 'Revenue correction', tab_Input_RF: 'Request Fund', tab_Input_Rutin: 'Routine payment', tab_Input_Leasing: 'Leasing', tab_Input_Lain: 'Other',
      fld_Event_Key: 'Event', fld_Tanggal_Bayar: 'Payment date', fld_Bank: 'Bank', fld_Nilai: 'Amount', fld_Catatan: 'Note', fld_Unit: 'Unit', fld_Tanggal: 'Date',
      fld_Nilai_Baru: 'New amount', fld_Bulan: 'Month', fld_RF_Ke: 'RF no.', fld_Total: 'Total', fld_Status: 'Status', fld_Pos: 'Item', fld_Leasing: 'Leasing',
      fld_Tanggal_Debet: 'Debit date', fld_Bulan_Terakhir: 'Last month', fld_Keterangan: 'Description', fld_Kategori: 'Category', fld_Arah: 'Direction',
      optIn: 'In', optOut: 'Out', optEst: 'Estimate', optFinal: 'Final',
      noteHint: 'The note stays in the sheet and is not shown here.',
      pos_omset: 'Revenue (card, debit, cash)', pos_ar: 'AR / transfer', pos_deposit: 'Event deposit', pos_lainM: 'Other in',
      pos_pinjaman: 'Loan instalment', pos_leasing: 'Leasing', pos_rf: 'Request Fund', pos_pajak: 'Tax', pos_gaji: 'Payroll', pos_tarik: 'Cash withdrawal', pos_rutin: 'Other routine', pos_lainK: 'Other out',
      secIn: 'Money in', secOut: 'Money out', net: 'Net'
    },
    id: {
      cfTitle: 'Cashflow', cfOpen: 'Buka Cashflow (login Google)', cfNotReady: 'Cashflow belum tersambung',
      cfNotReadyText: 'Apps Script Cashflow belum di-deploy. Setelah deploy, isi URL /exec-nya di CF_API_URL pada cashflow.js.',
      cfSignInTitle: 'Masuk ke Cashflow', cfSignInText: 'Pakai akun Google. Hanya email yang ada di tab Pengguna yang bisa membuka.',
      cfSigningIn: 'Memeriksa akun…', cfSignOut: 'Keluar dari Cashflow', cfGisFail: 'Login Google gagal dimuat. Cek internet lalu coba lagi.',
      cfErr_not_registered: 'Email {email} belum ada di daftar Pengguna. Minta admin menambahkannya.',
      cfErr_locked: 'Terlalu banyak percobaan. Tunggu sekitar 15 menit.', cfErr_not_configured: 'GOOGLE_CLIENT_ID belum diisi di Apps Script.',
      cfErr_google_wrong_app: 'Login ini milik aplikasi lain. Cek GOOGLE_CLIENT_ID.', cfErr_session_expired: 'Sesi berakhir. Silakan masuk lagi.',
      cfErr_read_only: 'Peran Anda hanya bisa melihat data.', cfErr_invalid: 'Cek isian: {field}', cfErr_busy: 'Sheet sedang sibuk. Akan dicoba lagi.',
      cfErr_net: 'Server tidak bisa dihubungi.', cfErr_generic: 'Terjadi kesalahan ({code}).',
      cfTabSum: 'Ringkasan', cfTabAct: 'Aktual', cfTabFc: 'Forecast', cfTabIn: 'Input',
      cfAsOf: 'Data Treasury sampai {d}', cfStale: 'Data Treasury sudah {n} hari', cfPindahHidden: 'Pindah buku antar rekening sendiri disembunyikan',
      cfRefresh: 'Perbarui', cfLoading: 'Memuat cashflow…', cfUpdated: 'Cashflow diperbarui',
      kBalToday: 'Saldo bank {d}', kLowNormal: 'Saldo terendah (normal)', kLowSafe: 'Saldo terendah (aman)', kLowSafeSub: 'tanpa uang masuk yang belum pasti (AR, deposit)',
      kIn4: 'Uang masuk, 4 minggu terakhir', kOut4: 'Uang keluar, 4 minggu terakhir', kFcIn: 'Forecast masuk, 6 minggu', kFcOut: 'Forecast keluar, 6 minggu',
      kOn: 'pada {d}', kBelow: 'di bawah batas aman', kNoSaldo: 'Saldo tidak ditampilkan untuk akun Anda',
      chDaily: 'Uang masuk dan keluar per hari', chDailyNote: 'Warna penuh = aktual, pudar = forecast. Hari berarsir adalah Sabtu, Minggu dan tanggal merah.',
      chBal: 'Proyeksi saldo bank', chBalNote: 'Normal memakai semua forecast. Aman tidak memasukkan uang yang belum pasti (AR, deposit event).',
      lgIn: 'Masuk', lgOut: 'Keluar', lgFcIn: 'Forecast masuk', lgFcOut: 'Forecast keluar', lgHol: 'Akhir pekan / libur', lgNormal: 'Normal', lgSafe: 'Aman', lgLimit: 'Batas aman', lgActBal: 'Aktual',
      wkTitle: 'Forecast vs aktual per minggu', wkNote: 'Forecast dibuat sehari sebelumnya, dibandingkan dengan yang benar-benar masuk atau keluar.',
      wkWeek: 'Minggu mulai', wkFc: 'Forecast', wkAct: 'Aktual', wkDiff: 'Selisih', wkMiss: 'Selisih terbesar', wkNone: 'Belum ada minggu yang punya forecast dan aktual.',
      qTitle: 'Pengecekan data Treasury', qNote: 'Dari cek harian file Treasury. Perbaiki di Treasury, bukan di sini.', qTarik: 'Data terakhir per bank',
      fBank: 'Bank', fKel: 'Kelompok', fKat: 'Kategori', fUnit: 'Unit', fFrom: 'Dari', fTo: 'Sampai', fAll: 'Semua', fShowPindah: 'Tampilkan pindah buku antar rekening', fReset: 'Reset',
      gBy: 'Kelompokkan per', gDate: 'Tanggal', colIn: 'Masuk', colOut: 'Keluar', colNet: 'Net', colTrx: 'Trx', total: 'Total', copy: 'Salin ke Excel', copied: 'Tersalin. Tempel di Excel.',
      unpTitle: 'Pindah buku tanpa pasangan', unpNote: 'Hari ketika ada pindah buku antar rekening sendiri tetapi nilai masuk dan keluarnya tidak sama.', none: 'Tidak ada.',
      fcTitle: 'Forecast per minggu', fcNote: 'Warna menunjukkan seberapa pasti angkanya.', cHigh: 'Pasti (jadwal, final)', cMid: 'Perkiraan', cLow: 'Belum pasti',
      fcDaily: 'Saldo harian', colOpen: 'Awal', colClose: 'Akhir', colSafe: 'Akhir (aman)', colDate: 'Tanggal',
      mTitle: 'Cara forecast dihitung',
      m_omset: 'Omset: revenue aktual kemarin (tanpa event) × faktor pencairan per unit. Setelahnya, forecast Forecast Monitoring × koreksi per unit (aktual 14 hari terakhir ÷ forecast). Uang masuk H+{jeda}.',
      m_ar: 'AR / transfer: rata-rata per hari kerja 4 minggu terakhir ({v}), hanya di hari kerja.',
      m_tarik: 'Tarik tunai: rata-rata per hari kerja 4 minggu terakhir ({v}).',
      m_dep: 'Deposit event: {p}% dari tiap event definite, {h} hari sebelum acara, dikurangi pembayaran yang diisi di Input.',
      m_sched: 'Pinjaman dari jadwal pinjaman. RF, gaji, pajak dan leasing dari Input.',
      m_schedSplit: 'Pinjaman dari jadwal pinjaman. RF (tgl 10, 20, akhir bulan) per pos dari tab RF_Pos; gaji dan leasing dari Input.',
      rfTitle: 'Rincian RF', rfNote: 'Pos berbasis revenue mengikuti revenue bulan sebelumnya. Pos tetap memakai level RF November. Total RF yang diisi di Input menggantikan pos RF di batch itu.',
      rfBatch: 'RF ke-{k} · {d}', rfFixed: 'Tetap', rfPct: '{p}% revenue {m}', rfInput: 'Dari Input', colItem: 'Pos', colBasis: 'Dasar',
      rfRev: 'Revenue {m} {v}: aktual s.d. {d} {a} + forecast {f}', rfKind_rf: 'RF', rfKind_pajak: 'Pajak', rfKind_rutin: 'Rutin',
      rfSched: 'Dari Jadwal_Rutin', rfAct: 'Aktual {m}', rfSisa: 'Sisa aktual {m}', kTitle: 'Kontribusi', kNote: 'Dihitung dari total revenue unit pada periodenya (aktual, lalu forecast) x tarif x (1 + PPN), sesuai tab Aturan_Kontribusi. Angka yang diisi di Jadwal_Rutin menggantikan hitungan.', colPeriod: 'Periode', colRev: 'Revenue', kAuto: 'dihitung', kManual: 'diisi di jadwal', kFcPart: 'termasuk forecast {f}',
      m_tent: 'Event tentative 6 minggu ke depan senilai {v} belum dihitung.',
      evTitle: 'Event definite yang akan datang', evNote: 'Nama tidak ditampilkan. Isi deposit yang sudah masuk di Input > Bayar event.', colPax: 'Pax', colVal: 'Nilai', colPaid: 'Dibayar', colStatus: 'Status',
      inTitle: 'Tambah data', inNote: 'Langsung tersimpan di perangkat ini, lalu dikirim ke sheet di belakang layar.', inReadOnly: 'Peran Anda hanya bisa melihat. Minta admin memberi akses Input.',
      inSave: 'Simpan', inSaved: 'Tersimpan', inSending: 'Mengirim…', inFailed: 'Belum terkirim', inRetry: 'Kirim ulang', inDiscard: 'Buang', inRemove: 'Hapus',
      inRemoveConfirm: 'Hapus baris ini dari sheet?', inRemoved: 'Baris dihapus', inRows: 'Baris di sheet', inBy: 'oleh {who}', inQueued: 'Menunggu dikirim',
      inPick: 'Pilih…', inOpt: 'opsional',
      tab_Input_Event_Bayar: 'Bayar event', tab_Input_Omset_Koreksi: 'Koreksi omset', tab_Input_RF: 'Request Fund', tab_Input_Rutin: 'Bayar rutin', tab_Input_Leasing: 'Leasing', tab_Input_Lain: 'Lain-lain',
      fld_Event_Key: 'Event', fld_Tanggal_Bayar: 'Tanggal bayar', fld_Bank: 'Bank', fld_Nilai: 'Nilai', fld_Catatan: 'Catatan', fld_Unit: 'Unit', fld_Tanggal: 'Tanggal',
      fld_Nilai_Baru: 'Nilai baru', fld_Bulan: 'Bulan', fld_RF_Ke: 'RF ke', fld_Total: 'Total', fld_Status: 'Status', fld_Pos: 'Pos', fld_Leasing: 'Leasing',
      fld_Tanggal_Debet: 'Tanggal debet', fld_Bulan_Terakhir: 'Bulan terakhir', fld_Keterangan: 'Keterangan', fld_Kategori: 'Kategori', fld_Arah: 'Arah',
      optIn: 'Masuk', optOut: 'Keluar', optEst: 'Perkiraan', optFinal: 'Final',
      noteHint: 'Catatan tersimpan di sheet dan tidak ditampilkan di sini.',
      pos_omset: 'Omset (kartu, debit, cash)', pos_ar: 'AR / transfer', pos_deposit: 'Deposit event', pos_lainM: 'Lain-lain masuk',
      pos_pinjaman: 'Angsuran pinjaman', pos_leasing: 'Leasing', pos_rf: 'Request Fund', pos_pajak: 'Pajak', pos_gaji: 'Gaji', pos_tarik: 'Tarik tunai', pos_rutin: 'Rutin lain', pos_lainK: 'Lain-lain keluar',
      secIn: 'Uang masuk', secOut: 'Uang keluar', net: 'Net'
    }
  };
  Object.keys(TXT).forEach(l => { I18N[l] = Object.assign(I18N[l] || {}, TXT[l]); });

  const POS_IN = ['omset', 'ar', 'deposit', 'lainM'];
  const POS_OUT = ['rf', 'gaji', 'pajak', 'pinjaman', 'leasing', 'tarik', 'rutin', 'lainK'];

  // Bentuk form per tab (sama dengan INPUT_TABS di Cashflow.gs).
  const FORMS = {
    Input_Event_Bayar: [['Event_Key', 'event'], ['Tanggal_Bayar', 'date'], ['Bank', 'bank'], ['Nilai', 'money'], ['Catatan', 'note']],
    Input_Omset_Koreksi: [['Unit', 'unit'], ['Tanggal', 'date'], ['Nilai_Baru', 'money0'], ['Catatan', 'note']],
    Input_RF: [['Bulan', 'month'], ['RF_Ke', 'rfke'], ['Tanggal', 'date'], ['Total', 'money0'], ['Status', 'rfstatus'], ['Catatan', 'note']],
    Input_Rutin: [['Pos', 'pos'], ['Tanggal', 'date'], ['Nilai', 'money0'], ['Catatan', 'note']],
    Input_Leasing: [['Leasing', 'text'], ['Unit', 'unitopt'], ['Tanggal_Debet', 'date'], ['Nilai', 'money'], ['Bulan_Terakhir', 'month'], ['Catatan', 'note']],
    Input_Lain: [['Tanggal', 'date'], ['Keterangan', 'text'], ['Kategori', 'textopt'], ['Arah', 'arah'], ['Nilai', 'money'], ['Catatan', 'note']]
  };
  const RUTIN_SARAN = ['Gaji (payroll)', 'Pajak bulanan', 'Asuransi / BPJS', 'Leasing kendaraan'];

  // ─── STATE ─────────────────────────────────────────────────────────────────
  const S = {
    sess: readSession(), data: null, loading: false, err: '', tab: 'sum', form: 'Input_Rutin',
    f: { bank: '', kel: '', unit: '', from: '', to: '', pindah: false, by: 'kel' },
    queue: readQueue(), pollTimer: null, reloadTimer: null, gisLoaded: false, signingIn: false, resizeTimer: null
  };

  function readSession() {
    try {
      const s = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
      if (s && s.token && s.exp > Date.now()) return s;
    } catch (e) { /* abaikan */ }
    return null;
  }
  function saveSession(s) { S.sess = s; if (s) sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); else sessionStorage.removeItem(SESSION_KEY); }
  function readQueue() { try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]') || []; } catch (e) { return []; } }
  function saveQueue() { localStorage.setItem(QUEUE_KEY, JSON.stringify(S.queue.filter(q => q.status !== 'saved'))); }

  // ─── API ───────────────────────────────────────────────────────────────────
  async function api(action, payload) {
    let res;
    try {
      res = await fetch(CF_API_URL, { method: 'POST', body: JSON.stringify(Object.assign({ action: action }, payload || {})) });
    } catch (e) { return { ok: false, error: 'net' }; }
    let j;
    try { j = await res.json(); } catch (e) { return { ok: false, error: 'net' }; }
    if (!j || typeof j !== 'object') return { ok: false, error: 'net' };
    if (j.error === 'session_expired') { saveSession(null); S.data = null; }
    return j;
  }
  function errText(j) {
    const code = (j && j.error) || 'net';
    const k = 'cfErr_' + code;
    if (I18N.en[k]) return t(k, { email: j.email || '', field: j.field ? t('fld_' + j.field) : '' });
    return t('cfErr_generic', { code: code });
  }

  // ─── LOGIN GOOGLE ──────────────────────────────────────────────────────────
  function loadGis() {
    return new Promise((resolve, reject) => {
      if (window.google && google.accounts && google.accounts.id) return resolve();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => resolve(); s.onerror = () => reject(new Error('gis'));
      document.head.appendChild(s);
    });
  }
  async function mountGoogleButton() {
    const el = document.getElementById('cf-gbtn');
    if (!el) return;
    try { await loadGis(); } catch (e) { S.err = t('cfGisFail'); render(); return; }
    if (!S.gisLoaded) {
      google.accounts.id.initialize({ client_id: CF_CLIENT_ID, callback: onCredential, auto_select: false, ux_mode: 'popup' });
      S.gisLoaded = true;
    }
    const w = Math.min(280, Math.max(200, el.clientWidth || 280));
    google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: w });
  }
  async function onCredential(resp) {
    if (!resp || !resp.credential) return;
    S.signingIn = true; S.err = ''; render();
    const j = await api('login', { idToken: resp.credential });
    S.signingIn = false;
    if (!j.ok) { S.err = errText(j); render(); return; }
    saveSession({ token: j.token, email: j.email, role: j.role, saldo: !!j.saldo, exp: Date.now() + (j.ttl || 21600) * 1000 - 60000 });
    await load();
    flushQueue();
  }
  async function signOut() {
    const tok = S.sess && S.sess.token;
    saveSession(null);
    S.data = null; S.err = '';
    stopPoll();
    if (tok) api('logout', { token: tok });
    try { google.accounts.id.disableAutoSelect(); } catch (e) { /* belum dimuat */ }
    render();
  }

  // ─── DATA ──────────────────────────────────────────────────────────────────
  async function load(opt) {
    opt = opt || {};
    if (!S.sess) { render(); return; }
    if (S.loading) return;
    S.loading = true;
    if (!opt.silent) { S.err = ''; render(); }
    const range = {};
    if (opt.from) range.from = opt.from;
    if (opt.to) range.to = opt.to;
    const j = await api('data', Object.assign({ token: S.sess.token }, range));
    S.loading = false;
    if (!j.ok) {
      if (!opt.silent || !S.sess) S.err = errText(j);
      render(); return;
    }
    prepare(j);
    S.data = j;
    S.queue = S.queue.filter(q => q.status !== 'saved');
    if (opt.toast) showToast(t('cfUpdated'));
    startPoll();
    render();
  }
  // Tambahkan indeks yang sering dipakai.
  function prepare(d) {
    d.pindahIdx = d.dict.kel.indexOf(KEL_PINDAH);
    d.liburSet = new Set(d.libur || []);
    d.evById = {};
    (d.events || []).forEach(e => { d.evById[e.id] = e; });
  }
  function startPoll() {
    stopPoll();
    S.pollTimer = setInterval(async () => {
      if (!isOpen() || !S.sess || !S.data || document.hidden) return;
      const j = await api('meta', { token: S.sess.token });
      if (j.ok && j.ver && j.ver !== S.data.ver) load({ silent: true, from: S.data.from, to: S.data.to });
      else if (!j.ok && j.error === 'session_expired') render();
    }, POLL_MS);
  }
  function stopPoll() { if (S.pollTimer) clearInterval(S.pollTimer); S.pollTimer = null; }
  function scheduleReload() {
    clearTimeout(S.reloadTimer);
    S.reloadTimer = setTimeout(() => { if (S.data) load({ silent: true, from: S.data.from, to: S.data.to }); }, 1500);
  }

  // ─── SIMPAN CEPAT (optimistic) ─────────────────────────────────────────────
  function newCid() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function enqueue(tab, row) {
    const q = { cid: newCid(), tab: tab, row: row, email: S.sess.email, status: 'sending', at: new Date().toISOString() };
    S.queue.unshift(q); saveQueue();
    send(q);
    return q;
  }
  async function send(q) {
    if (!S.sess || q.email !== S.sess.email) return;
    q.status = 'sending'; q.err = ''; renderInputList();
    const j = await api('save', { token: S.sess.token, tab: q.tab, row: q.row, cid: q.cid });
    if (j.ok) { q.status = 'saved'; saveQueue(); renderInputList(); scheduleReload(); return; }
    q.status = 'failed'; q.err = errText(j); saveQueue(); renderInputList();
    if (j.error === 'busy' || j.error === 'net') setTimeout(() => { if (q.status === 'failed') send(q); }, 8000);
  }
  function flushQueue() { S.queue.filter(q => q.status !== 'saved' && S.sess && q.email === S.sess.email).forEach(send); }
  async function removeRow(tab, rowNum, check) {
    if (!confirm(t('inRemoveConfirm'))) return;
    const j = await api('remove', { token: S.sess.token, tab: tab, rowNum: rowNum, check: check });
    if (!j.ok) { showToast(errText(j)); if (j.error === 'session_expired') render(); else scheduleReload(); return; }
    showToast(t('inRemoved'));
    // Hapus dari tampilan sekarang juga, lalu muat ulang di belakang.
    const list = S.data && S.data.inputs && S.data.inputs[tab];
    if (list) S.data.inputs[tab] = list.filter(r => r.rowNum !== rowNum);
    renderInputList();
    scheduleReload();
  }

  // ─── ALAT BANTU ────────────────────────────────────────────────────────────
  const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const dow = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
  const dayDiffIso = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
  function dShort(iso) {
    if (!iso) return '—';
    const p = String(iso).slice(0, 10).split('-');
    return Number(p[2]) + ' ' + MONTHS[lang][Number(p[1]) - 1];
  }
  function dLong(iso) { if (!iso) return '—'; return dShort(iso) + ' ' + String(iso).slice(0, 4); }
  function isOff(d, iso) { const w = dow(iso); return w === 0 || w === 6 || d.liburSet.has(iso); }
  function axisNum(n) {
    const a = Math.abs(n);
    const f = (v, dg) => v.toLocaleString(lang === 'id' ? 'id-ID' : 'en-US', { maximumFractionDigits: dg });
    if (a >= 1e9) return f(n / 1e9, 1) + ' Bio';
    if (a >= 1e6) return f(n / 1e6, 0) + ' Mio';
    return f(n, 0);
  }
  function pct(a, b) { if (!b) return '—'; const v = (a - b) / b * 100; return (v > 0 ? '+' : '') + v.toFixed(0) + '%'; }
  function moneyOrDash(n) { return n ? money(n) : '<span class="muted">—</span>'; }
  function copyTsv(rows) {
    const tsv = rows.map(r => r.map(v => String(v == null ? '' : v).replace(/[\t\n\r]/g, ' ')).join('\t')).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(tsv) : Promise.reject()).then(() => showToast(t('copied')), () => showToast(t('cfErr_generic', { code: 'clipboard' })));
  }
  function opt(v, label, sel) { return `<option value="${esc(v)}"${String(v) === String(sel) ? ' selected' : ''}>${esc(label)}</option>`; }
  function isOpen() { return typeof currentView !== 'undefined' && currentView === 'cashflow'; }

  // ─── RENDER ────────────────────────────────────────────────────────────────
  function host() { return document.getElementById('cf-section'); }
  function render() {
    const h = host();
    if (!h || !isOpen()) return;
    document.getElementById('page-title').textContent = t('cfTitle');
    renderSrcLine();
    if (!CF_API_URL) {
      h.innerHTML = `<div class="card stack" style="gap:8px"><div class="card-title">${esc(t('cfNotReady'))}</div><div class="card-note">${esc(t('cfNotReadyText'))}</div></div>`;
      return;
    }
    if (!S.sess) {
      h.innerHTML = `<div class="card cf-login">
        <div class="card-title">${esc(t('cfSignInTitle'))}</div>
        <div class="card-note">${esc(t('cfSignInText'))}</div>
        <div id="cf-gbtn" style="margin-top:16px;min-height:44px"></div>
        ${S.signingIn ? `<div class="card-note" style="margin-top:10px">${esc(t('cfSigningIn'))}</div>` : ''}
        ${S.err ? `<div class="cf-err" role="alert">${esc(S.err)}</div>` : ''}
      </div>`;
      if (!S.signingIn) mountGoogleButton();
      return;
    }
    if (!S.data) {
      h.innerHTML = `<div class="card">${S.err ? `<div class="cf-err" role="alert">${esc(S.err)}</div><button class="btn-soft" style="margin-top:12px" data-cf="reload">${esc(t('retry'))}</button>` : `<div class="card-note">${esc(t('cfLoading'))}</div>`}</div>`;
      if (!S.loading && !S.err) load();
      return;
    }
    const tabs = [['sum', 'cfTabSum'], ['act', 'cfTabAct'], ['fc', 'cfTabFc'], ['in', 'cfTabIn']];
    h.innerHTML = `
      <div class="cf-bar">
        <div class="seg cf-tabs" role="tablist">${tabs.map(([id, l]) => `<button type="button" role="tab" data-cf-tab="${id}" aria-pressed="${S.tab === id}">${esc(t(l))}</button>`).join('')}</div>
        <div class="cf-bar-r">
          <button class="btn-coral" data-cf="refresh"${S.loading ? ' disabled' : ''}>${esc(S.loading ? t('cfLoading') : t('cfRefresh'))}</button>
          <button class="btn-line" data-cf="signout" title="${esc(S.sess.email)}">${esc(t('cfSignOut'))}</button>
        </div>
      </div>
      ${S.err ? `<div class="cf-err" role="alert">${esc(S.err)}</div>` : ''}
      <div id="cf-body" class="stack"></div>`;
    const body = document.getElementById('cf-body');
    if (S.tab === 'sum') renderSummary(body);
    else if (S.tab === 'act') renderActual(body);
    else if (S.tab === 'fc') renderForecast(body);
    else renderInput(body);
  }
  function renderSrcLine() {
    const el = document.getElementById('src-line');
    if (!el) return;
    const d = S.data;
    if (!d) { el.textContent = S.sess ? S.sess.email : ''; return; }
    const parts = [t('cfAsOf', { d: dLong(d.asOf) }), S.sess.email + ' · ' + S.sess.role];
    el.textContent = parts.join(' · ');
  }
  function chips(d) {
    const today = new Date(); const iso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    const age = dayDiffIso(iso, d.asOf);
    const out = [];
    if (age >= 2) out.push(`<span class="chip warn">${esc(t('cfStale', { n: age }))}</span>`);
    out.push(`<span class="chip">${esc(t('cfPindahHidden'))}</span>`);
    return `<div class="chips">${out.join('')}</div>`;
  }

  // Ringkas aktual per hari (tanpa pindah buku) dan forecast per hari.
  function dailySeries(d) {
    const act = {}, fc = {};
    d.act.forEach(r => {
      if (r[4] === d.pindahIdx) return;
      const x = act[r[0]] || (act[r[0]] = { inn: 0, out: 0 });
      x.inn += r[5]; x.out += r[6];
    });
    d.fc.forEach(r => {
      const x = fc[r[0]] || (fc[r[0]] = { inn: 0, out: 0 });
      if (r[2] > 0) x.inn += r[3]; else x.out += r[3];
    });
    return { act: act, fc: fc };
  }

  function renderSummary(body) {
    const d = S.data;
    const ser = dailySeries(d);
    const from4 = addDays(d.asOf, -27);
    let in4 = 0, out4 = 0, fcIn = 0, fcOut = 0;
    Object.keys(ser.act).forEach(k => { if (k >= from4 && k <= d.asOf) { in4 += ser.act[k].inn; out4 += ser.act[k].out; } });
    Object.keys(ser.fc).forEach(k => { fcIn += ser.fc[k].inn; fcOut += ser.fc[k].out; });
    let kpis;
    if (d.bal && d.bal.length) {
      const low = d.bal.reduce((a, x) => (x[4] < a[4] ? x : a), d.bal[0]);
      const lowS = d.bal.reduce((a, x) => (x[5] < a[5] ? x : a), d.bal[0]);
      const lim = d.batasAman;
      const bad = v => v < 0 || (lim != null && v < lim);
      kpis = `
        <div class="kpi hero"><div class="k-lbl">${esc(t('kBalToday', { d: dShort(d.asOf) }))}</div><div class="k-val">${money(d.bal[0][1])}</div><div class="k-sub">${esc(t('kFcIn'))}: ${esc(fmtShort(fcIn))}</div></div>
        <div class="kpi${bad(low[4]) ? ' alert' : ''}"><div class="k-lbl">${esc(t('kLowNormal'))}</div><div class="k-val">${money(low[4])}</div><div class="k-sub">${esc(t('kOn', { d: dShort(low[0]) }))}</div></div>
        <div class="kpi${bad(lowS[5]) ? ' alert' : ''}"><div class="k-lbl">${esc(t('kLowSafe'))}</div><div class="k-val">${money(lowS[5])}</div><div class="k-sub">${esc(t('kOn', { d: dShort(lowS[0]) }))} · ${esc(t('kLowSafeSub'))}</div></div>
        <div class="kpi"><div class="k-lbl">${esc(t('kFcOut'))}</div><div class="k-val">${money(fcOut)}</div><div class="k-sub">${esc(t('kOut4'))}: ${esc(fmtShort(out4))}</div></div>`;
    } else {
      kpis = `
        <div class="kpi hero"><div class="k-lbl">${esc(t('kIn4'))}</div><div class="k-val">${money(in4)}</div><div class="k-sub">${esc(t('kNoSaldo'))}</div></div>
        <div class="kpi"><div class="k-lbl">${esc(t('kOut4'))}</div><div class="k-val">${money(out4)}</div></div>
        <div class="kpi"><div class="k-lbl">${esc(t('kFcIn'))}</div><div class="k-val">${money(fcIn)}</div></div>
        <div class="kpi"><div class="k-lbl">${esc(t('kFcOut'))}</div><div class="k-val">${money(fcOut)}</div></div>`;
    }
    body.innerHTML = `${chips(d)}
      <div class="kpis">${kpis}</div>
      <div class="card"><div class="card-title">${esc(t('chDaily'))}</div><div class="card-note">${esc(t('chDailyNote'))}</div><div id="cf-ch-daily" class="cf-chart"></div>
        <div class="legend"><span><i class="sw" style="background:var(--navy)"></i>${esc(t('lgIn'))}</span><span><i class="sw" style="background:var(--coral)"></i>${esc(t('lgOut'))}</span><span><i class="sw" style="background:var(--a2)"></i>${esc(t('lgFcIn'))}</span><span><i class="sw" style="background:#FFB3A8"></i>${esc(t('lgFcOut'))}</span><span><i class="sw" style="background:var(--mist)"></i>${esc(t('lgHol'))}</span></div></div>
      ${d.bal && d.bal.length ? `<div class="card"><div class="card-title">${esc(t('chBal'))}</div><div class="card-note">${esc(t('chBalNote'))}</div><div id="cf-ch-bal" class="cf-chart"></div>
        <div class="legend"><span><i class="sw" style="background:var(--a3)"></i>${esc(t('lgActBal'))}</span><span><i class="sw" style="background:var(--navy)"></i>${esc(t('lgNormal'))}</span><span><i class="sw" style="background:var(--coral)"></i>${esc(t('lgSafe'))}</span>${d.batasAman != null ? `<span><i class="sw" style="background:var(--coral-t)"></i>${esc(t('lgLimit'))}</span>` : ''}</div></div>` : ''}
      <div class="grid-2">${weeklyCard(d)}${qualityCard(d)}</div>`;
    drawDaily(d, ser);
    if (d.bal && d.bal.length) drawBalance(d);
  }

  function chartWidth(el) { return Math.max(300, Math.floor(el.clientWidth || 600)); }
  function drawDaily(d, ser) {
    const el = document.getElementById('cf-ch-daily');
    if (!el) return;
    const start = addDays(d.asOf, -27) < d.from ? d.from : addDays(d.asOf, -27);
    const days = [];
    for (let x = start; x <= d.end; x = addDays(x, 1)) days.push(x);
    const W = chartWidth(el), H = 240, padL = 58, padR = 8, padT = 10, padB = 24;
    const iw = W - padL - padR, ih = H - padT - padB;
    let maxIn = 1, maxOut = 1;
    days.forEach(x => { const s = x <= d.asOf ? ser.act[x] : ser.fc[x]; if (s) { maxIn = Math.max(maxIn, s.inn); maxOut = Math.max(maxOut, s.out); } });
    const tot = maxIn + maxOut;
    const y0 = padT + ih * (maxIn / tot);
    const sc = ih / tot;
    const bw = iw / days.length;
    let svg = '';
    days.forEach((x, i) => {
      const bx = padL + i * bw;
      if (isOff(d, x)) svg += `<rect x="${bx.toFixed(1)}" y="${padT}" width="${bw.toFixed(1)}" height="${ih}" fill="var(--mist)"/>`;
    });
    // garis batas aktual | forecast
    const iSplit = days.indexOf(addDays(d.asOf, 1));
    if (iSplit > 0) svg += `<line x1="${(padL + iSplit * bw).toFixed(1)}" x2="${(padL + iSplit * bw).toFixed(1)}" y1="${padT}" y2="${padT + ih}" stroke="var(--a3)" stroke-dasharray="3 3"/>`;
    const gap = Math.min(2, bw * 0.2);
    days.forEach((x, i) => {
      const isAct = x <= d.asOf;
      const s = isAct ? ser.act[x] : ser.fc[x];
      if (!s) return;
      const bx = padL + i * bw + gap / 2, w = Math.max(1, bw - gap);
      const tip = `${dLong(x)} · ${t('lgIn')} ${fmtShort(s.inn)} · ${t('lgOut')} ${fmtShort(s.out)}`;
      svg += `<g><title>${esc(tip)}</title>`;
      if (s.inn) svg += `<rect x="${bx.toFixed(1)}" y="${(y0 - s.inn * sc).toFixed(1)}" width="${w.toFixed(1)}" height="${(s.inn * sc).toFixed(1)}" fill="${isAct ? 'var(--navy)' : 'var(--a2)'}" rx="1"/>`;
      if (s.out) svg += `<rect x="${bx.toFixed(1)}" y="${y0.toFixed(1)}" width="${w.toFixed(1)}" height="${(s.out * sc).toFixed(1)}" fill="${isAct ? 'var(--coral)' : '#FFB3A8'}" rx="1"/>`;
      svg += `</g>`;
    });
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${y0.toFixed(1)}" y2="${y0.toFixed(1)}" stroke="var(--a2)"/>`;
    svg += `<text x="${padL - 6}" y="${padT + 10}" text-anchor="end" class="cf-ax">${esc(axisNum(maxIn))}</text>`;
    svg += `<text x="${padL - 6}" y="${y0 + 4}" text-anchor="end" class="cf-ax">0</text>`;
    svg += `<text x="${padL - 6}" y="${padT + ih}" text-anchor="end" class="cf-ax">-${esc(axisNum(maxOut))}</text>`;
    const step = Math.max(1, Math.ceil(days.length / Math.max(4, Math.floor(iw / 70))));
    days.forEach((x, i) => { if (i % step === 0) svg += `<text x="${(padL + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="cf-ax">${esc(dShort(x))}</text>`; });
    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('chDaily'))}">${svg}</svg>`;
  }
  // Saldo aktual total per hari: saldo terakhir tiap bank dibawa ke hari berikutnya.
  function actualBalance(d) {
    const byDay = {};
    (d.saldo || []).forEach(r => { (byDay[r[0]] = byDay[r[0]] || {})[r[1]] = r[2]; });
    const days = Object.keys(byDay).sort();
    const last = {}; const out = [];
    days.forEach(x => { Object.assign(last, byDay[x]); out.push([x, Object.values(last).reduce((a, v) => a + v, 0)]); });
    return out;
  }
  function drawBalance(d) {
    const el = document.getElementById('cf-ch-bal');
    if (!el) return;
    const start = addDays(d.asOf, -27);
    const hist = actualBalance(d).filter(r => r[0] >= start && r[0] <= d.asOf);
    const W = chartWidth(el), H = 220, padL = 58, padR = 8, padT = 10, padB = 24;
    const iw = W - padL - padR, ih = H - padT - padB;
    const x0 = hist.length ? hist[0][0] : d.start;
    const nDays = dayDiffIso(d.end, x0) + 1;
    const xs = iso => padL + (dayDiffIso(iso, x0) + 0.5) * iw / nDays;
    const vals = hist.map(r => r[1]).concat(d.bal.map(r => r[4]), d.bal.map(r => r[5]), [0]);
    if (d.batasAman != null) vals.push(d.batasAman);
    let mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals);
    if (mx === mn) mx = mn + 1;
    const ys = v => padT + (mx - v) / (mx - mn) * ih;
    let svg = '';
    for (let x = x0; x <= d.end; x = addDays(x, 1)) if (isOff(d, x)) svg += `<rect x="${(xs(x) - iw / nDays / 2).toFixed(1)}" y="${padT}" width="${(iw / nDays).toFixed(1)}" height="${ih}" fill="var(--mist)"/>`;
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${ys(0).toFixed(1)}" y2="${ys(0).toFixed(1)}" stroke="var(--a2)"/>`;
    if (d.batasAman != null) svg += `<line x1="${padL}" x2="${W - padR}" y1="${ys(d.batasAman).toFixed(1)}" y2="${ys(d.batasAman).toFixed(1)}" stroke="var(--coral-t)" stroke-dasharray="5 4"/>`;
    const path = pts => pts.map((p, i) => (i ? 'L' : 'M') + xs(p[0]).toFixed(1) + ' ' + ys(p[1]).toFixed(1)).join(' ');
    const join = hist.length ? [hist[hist.length - 1]] : [[d.bal[0][0], d.bal[0][1]]];
    if (hist.length > 1) svg += `<path d="${path(hist)}" fill="none" stroke="var(--a3)" stroke-width="2"/>`;
    svg += `<path d="${path(join.concat(d.bal.map(r => [r[0], r[5]])))}" fill="none" stroke="var(--coral)" stroke-width="2" stroke-dasharray="6 4"/>`;
    svg += `<path d="${path(join.concat(d.bal.map(r => [r[0], r[4]])))}" fill="none" stroke="var(--navy)" stroke-width="2"/>`;
    d.bal.forEach(r => { svg += `<circle cx="${xs(r[0]).toFixed(1)}" cy="${ys(r[4]).toFixed(1)}" r="6" fill="transparent"><title>${esc(dLong(r[0]) + ' · ' + t('lgNormal') + ' ' + fmtShort(r[4]) + ' · ' + t('lgSafe') + ' ' + fmtShort(r[5]))}</title></circle>`; });
    svg += `<text x="${padL - 6}" y="${padT + 10}" text-anchor="end" class="cf-ax">${esc(axisNum(mx))}</text>`;
    svg += `<text x="${padL - 6}" y="${ys(0) + 4}" text-anchor="end" class="cf-ax">0</text>`;
    if (mn < 0) svg += `<text x="${padL - 6}" y="${padT + ih}" text-anchor="end" class="cf-ax">${esc(axisNum(mn))}</text>`;
    const step = Math.max(1, Math.ceil(nDays / Math.max(4, Math.floor(iw / 70))));
    for (let i = 0, x = x0; x <= d.end; i++, x = addDays(x, 1)) if (i % step === 0) svg += `<text x="${xs(x).toFixed(1)}" y="${H - 6}" text-anchor="middle" class="cf-ax">${esc(dShort(x))}</text>`;
    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(t('chBal'))}">${svg}</svg>`;
  }

  function weeklyCard(d) {
    const rows = (d.weekly || []).filter(r => r[2] != null);
    if (!rows.length) return `<div class="card"><div class="card-title">${esc(t('wkTitle'))}</div><div class="empty">${esc(t('wkNone'))}</div></div>`;
    const weeks = [...new Set(rows.map(r => r[0]))].sort();
    const posList = POS_IN.concat(POS_OUT).filter(p => rows.some(r => r[1] === p));
    const cell = (w, p) => rows.find(r => r[0] === w && r[1] === p);
    const head = `<tr><th>${esc(t('fKel'))}</th>${weeks.map(w => `<th class="r">${esc(dShort(w))}</th>`).join('')}</tr>`;
    const body = posList.map(p => `<tr><td>${esc(t('pos_' + p))}</td>${weeks.map(w => {
      const c = cell(w, p);
      if (!c) return '<td class="r muted">—</td>';
      return `<td class="r"><span class="num">${esc(fmtShort(c[3]))}</span><div class="ev">${esc(t('wkFc'))} ${esc(fmtShort(c[2]))} · <b>${esc(pct(c[3], c[2]))}</b></div></td>`;
    }).join('')}</tr>`).join('');
    const miss = rows.map(r => ({ w: r[0], p: r[1], d: r[3] - r[2], fc: r[2] })).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3);
    return `<div class="card"><div class="card-title">${esc(t('wkTitle'))}</div><div class="card-note" style="margin-bottom:10px">${esc(t('wkNote'))}</div>
      <div class="table-wrap"><table><thead>${head}</thead><tbody>${body}</tbody></table></div>
      <div class="card-note" style="margin-top:12px;font-weight:600;color:var(--navy)">${esc(t('wkMiss'))}</div>
      ${miss.map(m => `<div class="list-row"><span>${esc(t('pos_' + m.p))} <span class="sub">· ${esc(dShort(m.w))}</span></span><span class="num">${m.d > 0 ? '+' : ''}${esc(fmtShort(m.d))} <span class="sub">(${esc(pct(m.fc + m.d, m.fc))})</span></span></div>`).join('')}
    </div>`;
  }
  function qualityCard(d) {
    const q = d.quality || {};
    const tem = Object.entries(q.temuan || {}).sort((a, b) => b[1].n - a[1].n);
    const tarik = q.tarik || [];
    const stale = x => !x || dayDiffIso(d.asOf, x) >= 2;
    return `<div class="card"><div class="card-title">${esc(t('qTitle'))}</div><div class="card-note" style="margin-bottom:8px">${esc(t('qNote'))}</div>
      ${tem.length ? tem.map(([k, v]) => `<div class="list-row"><span>${esc(k)}</span><span class="num">${v.n}${v.inn || v.out ? ` <span class="sub">· ${esc(fmtShort(v.inn + v.out))}</span>` : ''}</span></div>`).join('') : `<div class="empty">${esc(t('none'))}</div>`}
      ${tarik.length ? `<div class="card-note" style="margin-top:12px;font-weight:600;color:var(--navy)">${esc(t('qTarik'))}</div>
        <div class="chips" style="margin-top:6px">${tarik.map(r => `<span class="chip${stale(r[1]) || !/^ok/i.test(r[2]) ? ' warn' : ''}">${esc(r[0])} · ${esc(r[1] ? dShort(r[1]) : '—')}</span>`).join('')}</div>` : ''}
    </div>`;
  }

  // ─── AKTUAL ────────────────────────────────────────────────────────────────
  function renderActual(body) {
    const d = S.data, f = S.f;
    if (!f.from) f.from = addDays(d.asOf, -27) < d.from ? d.from : addDays(d.asOf, -27);
    if (!f.to) f.to = d.asOf;
    const kelOpts = d.dict.kel.map((k, i) => [i, k]).filter(([i]) => f.pindah || i !== d.pindahIdx);
    const rows = d.act.filter(r =>
      r[0] >= f.from && r[0] <= f.to &&
      (f.pindah || r[4] !== d.pindahIdx) &&
      (f.bank === '' || r[1] === Number(f.bank)) &&
      (f.unit === '' || r[2] === Number(f.unit)) &&
      (f.kel === '' || r[4] === Number(f.kel)));
    const keyOf = { kel: r => d.dict.kel[r[4]], kat: r => d.dict.kat[r[3]], bank: r => d.dict.bank[r[1]], unit: r => d.dict.unit[r[2]] || '—', date: r => r[0] };
    const g = {};
    rows.forEach(r => { const k = keyOf[f.by](r); const x = g[k] || (g[k] = { inn: 0, out: 0, n: 0 }); x.inn += r[5]; x.out += r[6]; x.n += r[7]; });
    let list = Object.entries(g);
    if (f.by === 'date') list.sort((a, b) => (a[0] < b[0] ? 1 : -1)); else list.sort((a, b) => (b[1].inn + b[1].out) - (a[1].inn + a[1].out));
    const tot = list.reduce((a, [, v]) => ({ inn: a.inn + v.inn, out: a.out + v.out, n: a.n + v.n }), { inn: 0, out: 0, n: 0 });
    const byOpts = [['kel', 'fKel'], ['kat', 'fKat'], ['bank', 'fBank'], ['unit', 'fUnit'], ['date', 'gDate']];
    S._actRows = list; S._actTot = tot;
    const unp = (d.unpaired || []).filter(r => r[0] >= f.from && r[0] <= f.to && (f.bank === '' || r[1] === d.dict.bank[Number(f.bank)]));
    body.innerHTML = `${chips(d)}
      <div class="card"><div class="filters">
        <label class="f"><span>${esc(t('fBank'))}</span><select data-cf-f="bank">${opt('', t('fAll'), f.bank)}${d.dict.bank.map((b, i) => opt(i, b, f.bank)).join('')}</select></label>
        <label class="f"><span>${esc(t('fKel'))}</span><select data-cf-f="kel">${opt('', t('fAll'), f.kel)}${kelOpts.map(([i, k]) => opt(i, k, f.kel)).join('')}</select></label>
        <label class="f"><span>${esc(t('fUnit'))}</span><select data-cf-f="unit">${opt('', t('fAll'), f.unit)}${d.dict.unit.map((u, i) => opt(i, u, f.unit)).join('')}</select></label>
        <label class="f"><span>${esc(t('fFrom'))}</span><input type="date" data-cf-f="from" value="${esc(f.from)}" max="${esc(d.asOf)}"></label>
        <label class="f"><span>${esc(t('fTo'))}</span><input type="date" data-cf-f="to" value="${esc(f.to)}" max="${esc(d.asOf)}"></label>
        <label class="f f-check"><input type="checkbox" data-cf-f="pindah"${f.pindah ? ' checked' : ''}><span>${esc(t('fShowPindah'))}</span></label>
        <button class="btn-line" data-cf="freset">${esc(t('fReset'))}</button>
      </div></div>
      <div class="kpis cf-kpi3">
        <div class="kpi"><div class="k-lbl">${esc(t('colIn'))}</div><div class="k-val">${money(tot.inn)}</div></div>
        <div class="kpi"><div class="k-lbl">${esc(t('colOut'))}</div><div class="k-val">${money(tot.out)}</div></div>
        <div class="kpi${tot.inn - tot.out < 0 ? ' alert' : ''}"><div class="k-lbl">${esc(t('colNet'))}</div><div class="k-val">${money(tot.inn - tot.out)}</div><div class="k-sub">${tot.n} ${esc(t('colTrx'))}</div></div>
      </div>
      <div class="results"><div class="seg cf-by" role="group" aria-label="${esc(t('gBy'))}">${byOpts.map(([k, l]) => `<button type="button" data-cf-by="${k}" aria-pressed="${f.by === k}">${esc(t(l))}</button>`).join('')}</div>
        <button class="btn-soft" data-cf="copyact">${esc(t('copy'))}</button></div>
      <div class="table-wrap"><table><thead><tr><th>${esc(t(byOpts.find(b => b[0] === f.by)[1]))}</th><th class="r">${esc(t('colIn'))}</th><th class="r">${esc(t('colOut'))}</th><th class="r">${esc(t('colNet'))}</th><th class="r">${esc(t('colTrx'))}</th></tr></thead>
        <tbody>${list.length ? list.map(([k, v]) => `<tr><td>${esc(f.by === 'date' ? dLong(k) : k)}</td><td class="r">${moneyOrDash(v.inn)}</td><td class="r">${moneyOrDash(v.out)}</td><td class="r">${money(v.inn - v.out)}</td><td class="r num">${v.n}</td></tr>`).join('') : `<tr><td colspan="5" class="no-data">${esc(t('none'))}</td></tr>`}
        ${list.length ? `<tr class="total"><td>${esc(t('total'))}</td><td class="r">${money(tot.inn)}</td><td class="r">${money(tot.out)}</td><td class="r">${money(tot.inn - tot.out)}</td><td class="r num">${tot.n}</td></tr>` : ''}</tbody></table></div>
      <div class="card"><div class="card-title">${esc(t('unpTitle'))} <span class="badge">${unp.length}</span></div><div class="card-note" style="margin-bottom:8px">${esc(t('unpNote'))}</div>
        ${unp.length ? `<div class="table-wrap"><table><thead><tr><th>${esc(t('colDate'))}</th><th>${esc(t('fBank'))}</th><th>${esc(t('fUnit'))}</th><th class="r">${esc(t('colIn'))}</th><th class="r">${esc(t('colOut'))}</th></tr></thead><tbody>
          ${unp.slice().reverse().map(r => `<tr><td>${esc(dLong(r[0]))}</td><td>${esc(r[1])}</td><td>${esc(r[2] || '—')}</td><td class="r">${moneyOrDash(r[3])}</td><td class="r">${moneyOrDash(r[4])}</td></tr>`).join('')}
        </tbody></table></div>` : `<div class="empty">${esc(t('none'))}</div>`}</div>`;
  }

  // ─── FORECAST ──────────────────────────────────────────────────────────────
  function mondayOf(iso) { const w = dow(iso); return addDays(iso, w === 0 ? -6 : 1 - w); }
  function rfCard(d) {
    const rows = d.rfSplit ? (d.rfDetail || []) : [];
    if (!rows.length) return '';
    const mon = m => MONTHS[lang][Number(String(m).slice(5, 7)) - 1] + ' ' + String(m).slice(0, 4);
    const batches = []; const by = {};
    rows.forEach(r => { const k = r[0] + '|' + r[1]; if (!by[k]) { by[k] = []; batches.push(k); } by[k].push(r); });
    const basis = r => r[5] === 'pct' ? t('rfPct', { p: (Math.round(r[6] * 10000) / 100).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US'), m: mon(r[7]) }) : r[5] === 'input' ? t('rfInput') : r[5] === 'jadwal' ? t('rfSched') : r[5] === 'aktual' ? t('rfAct', { m: mon(r[7]) }) : r[5] === 'sisa' ? t('rfSisa', { m: mon(r[7]) }) : t('rfFixed');
    const revs = Object.keys(d.revBasis || {}).sort().map(m => { const b = d.revBasis[m]; return `<div class="list-row">${esc(t('rfRev', { m: mon(m), v: fmtShort(b.total), d: dShort(b.actTo), a: fmtShort(b.act), f: fmtShort(b.fc) }))}</div>`; }).join('');
    return `<div class="card"><div class="card-title">${esc(t('rfTitle'))}</div><div class="card-note" style="margin-bottom:8px">${esc(t('rfNote'))}</div>
      <div class="table-wrap cf-scroll"><table><thead><tr><th>${esc(t('colItem'))}</th><th>${esc(t('colBasis'))}</th><th class="r">${esc(t('colVal'))}</th></tr></thead><tbody>
      ${batches.map(k => { const rs = by[k]; const [dd, ke] = k.split('|'); const tot = rs.reduce((a, r) => a + r[4], 0);
        return `<tr class="cf-sec"><td colspan="2">${esc(t('rfBatch', { k: ke, d: dLong(dd) }))}</td><td class="r">${money(tot)}</td></tr>` +
          rs.map(r => `<tr><td>${esc(r[2])} <span class="muted">· ${esc(t('rfKind_' + r[3]))}</span></td><td>${esc(basis(r))}</td><td class="r">${money(r[4])}</td></tr>`).join(''); }).join('')}
      </tbody></table></div>${revs}</div>`;
  }

  function kontribusiCard(d) {
    const rows = d.kontribusiDetail || [];
    if (!rows.length) return '';
    return `<div class="card"><div class="card-title">${esc(t('kTitle'))}</div><div class="card-note" style="margin-bottom:8px">${esc(t('kNote'))}</div>
      <div class="table-wrap cf-scroll"><table><thead><tr><th>${esc(t('colDate'))}</th><th>${esc(t('colItem'))}</th><th>${esc(t('colPeriod'))}</th><th class="r">${esc(t('colRev'))}</th><th class="r">${esc(t('colVal'))}</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${esc(dLong(r[0]))}</td><td>${esc(r[1])} <span class="muted">· ${esc(t(r[7] === 'manual' ? 'kManual' : 'kAuto'))}</span></td>
        <td>${r[2] ? esc(dShort(r[2]) + ' – ' + dShort(r[3])) : '—'}</td>
        <td class="r">${r[7] === 'manual' && !r[4] && !r[5] ? '—' : money(r[4] + r[5]) + (r[5] ? ` <span class="muted">${esc(t('kFcPart', { f: fmtShort(r[5]) }))}</span>` : '')}</td>
        <td class="r">${money(r[6])}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  }

  function renderForecast(body) {
    const d = S.data;
    const weeks = []; for (let w = mondayOf(d.start); w <= d.end; w = addDays(w, 7)) weeks.push(w);
    const cell = {}; // pos|week -> {v, conf}
    d.fc.forEach(r => {
      const k = r[1] + '|' + mondayOf(r[0]);
      const c = cell[k] || (cell[k] = { v: 0, conf: 0 });
      c.v += r[3]; c.conf = Math.max(c.conf, r[4]);
    });
    const used = p => weeks.some(w => cell[p + '|' + w]);
    const sec = (title, list) => {
      const ps = list.filter(used);
      const tot = weeks.map(w => ps.reduce((a, p) => a + ((cell[p + '|' + w] || {}).v || 0), 0));
      return `<tr class="cf-sec"><td colspan="${weeks.length + 1}">${esc(title)}</td></tr>` +
        ps.map(p => `<tr><td>${esc(t('pos_' + p))}</td>${weeks.map(w => { const c = cell[p + '|' + w]; return c ? `<td class="r cf-c${c.conf}">${money(c.v)}</td>` : '<td class="r muted">—</td>'; }).join('')}</tr>`).join('') +
        `<tr class="total"><td>${esc(t('total'))}</td>${tot.map(v => `<td class="r">${money(v)}</td>`).join('')}</tr>`;
    };
    const inT = weeks.map(w => POS_IN.reduce((a, p) => a + ((cell[p + '|' + w] || {}).v || 0), 0));
    const outT = weeks.map(w => POS_OUT.reduce((a, p) => a + ((cell[p + '|' + w] || {}).v || 0), 0));
    const m = d.method || {};
    const evs = (d.events || []).filter(e => e.def && e.date >= d.start && e.date <= d.end).sort((a, b) => (a.date < b.date ? -1 : 1));
    S._fcCopy = [[t('fKel')].concat(weeks)].concat(POS_IN.concat(POS_OUT).filter(used).map(p => [t('pos_' + p)].concat(weeks.map(w => Math.round((cell[p + '|' + w] || {}).v || 0)))));
    body.innerHTML = `${chips(d)}
      <div class="card"><div class="card-title">${esc(t('fcTitle'))}<button class="btn-soft" data-cf="copyfc">${esc(t('copy'))}</button></div>
        <div class="legend" style="margin:0 0 10px"><span><i class="sw cf-c0"></i>${esc(t('cHigh'))}</span><span><i class="sw cf-c1"></i>${esc(t('cMid'))}</span><span><i class="sw cf-c2"></i>${esc(t('cLow'))}</span></div>
        <div class="table-wrap"><table class="cf-fc"><thead><tr><th>${esc(t('wkWeek'))}</th>${weeks.map(w => `<th class="r">${esc(dShort(w))}</th>`).join('')}</tr></thead><tbody>
          ${sec(t('secIn'), POS_IN)}${sec(t('secOut'), POS_OUT)}
          <tr class="total"><td>${esc(t('net'))}</td>${weeks.map((w, i) => `<td class="r${inT[i] - outT[i] < 0 ? ' cf-neg' : ''}">${money(inT[i] - outT[i])}</td>`).join('')}</tr>
        </tbody></table></div></div>
      ${d.bal && d.bal.length ? `<div class="card"><div class="card-title">${esc(t('fcDaily'))}</div><div class="table-wrap cf-scroll"><table><thead><tr><th>${esc(t('colDate'))}</th><th class="r">${esc(t('colIn'))}</th><th class="r">${esc(t('colOut'))}</th><th class="r">${esc(t('colClose'))}</th><th class="r">${esc(t('colSafe'))}</th></tr></thead><tbody>
        ${d.bal.map(r => { const bad = v => v < 0 || (d.batasAman != null && v < d.batasAman); return `<tr class="${isOff(d, r[0]) ? 'cf-off' : ''}"><td>${esc(dLong(r[0]))}</td><td class="r">${moneyOrDash(r[2])}</td><td class="r">${moneyOrDash(r[3])}</td><td class="r${bad(r[4]) ? ' cf-neg' : ''}">${money(r[4])}</td><td class="r${bad(r[5]) ? ' cf-neg' : ''}">${money(r[5])}</td></tr>`; }).join('')}
      </tbody></table></div></div>` : ''}
      ${rfCard(d)}
      ${kontribusiCard(d)}
      <div class="grid-2">
        <div class="card"><div class="card-title">${esc(t('mTitle'))}</div>
          <div class="list-row">${esc(t('m_omset', { jeda: m.jeda || 1 }))}</div>
          <div class="list-row">${esc(t('m_ar', { v: fmtShort(m.arPerHari || 0) }))}</div>
          <div class="list-row">${esc(t('m_tarik', { v: fmtShort(m.tarikPerHari || 0) }))}</div>
          <div class="list-row">${esc(t('m_dep', { p: Math.round((m.depPct || 0) * 100), h: m.depHari || 0 }))}</div>
          <div class="list-row">${esc(t(d.rfSplit ? 'm_schedSplit' : 'm_sched'))}</div>
          ${d.eventBelumPasti ? `<div class="list-row">${esc(t('m_tent', { v: fmtShort(d.eventBelumPasti) }))}</div>` : ''}
        </div>
        <div class="card"><div class="card-title">${esc(t('evTitle'))} <span class="badge">${evs.length}</span></div><div class="card-note" style="margin-bottom:8px">${esc(t('evNote'))}</div>
          ${evs.length ? `<div class="table-wrap cf-scroll"><table><thead><tr><th>${esc(t('colDate'))}</th><th>${esc(t('fUnit'))}</th><th class="r">${esc(t('colPax'))}</th><th class="r">${esc(t('colVal'))}</th><th class="r">${esc(t('colPaid'))}</th></tr></thead><tbody>
            ${evs.map(e => `<tr><td>${esc(dLong(e.date))}</td><td>${esc(e.unit)}</td><td class="r num">${e.pax || '—'}</td><td class="r">${money(e.value)}</td><td class="r">${moneyOrDash(e.paid)}</td></tr>`).join('')}
          </tbody></table></div>` : `<div class="empty">${esc(t('none'))}</div>`}
        </div>
      </div>`;
  }

  // ─── INPUT ─────────────────────────────────────────────────────────────────
  function canInput() { return S.sess && (S.sess.role === 'Input' || S.sess.role === 'Admin'); }
  function eventLabel(e) { return `${e.unit} · ${dShort(e.date)} · ${e.pax || '?'} pax · ${fmtShort(e.value)} · ${e.status}`; }
  function fieldHtml(col, type) {
    const d = S.data;
    const id = 'cf-in-' + col;
    const lbl = t('fld_' + col);
    const optional = type === 'note' || type === 'unitopt' || type === 'textopt' || (type === 'month' && col === 'Bulan_Terakhir');
    const label = `<span>${esc(lbl)}${optional ? ` <i class="muted">(${esc(t('inOpt'))})</i>` : ''}</span>`;
    let ctl;
    switch (type) {
      case 'event': {
        const evs = (d.events || []).filter(e => e.date >= addDays(d.asOf, -14)).sort((a, b) => (a.date < b.date ? -1 : 1));
        ctl = `<select id="${id}" name="${col}" required>${opt('', t('inPick'), '')}${evs.map(e => opt(e.id, eventLabel(e), '')).join('')}</select>`; break;
      }
      case 'bank': ctl = `<select id="${id}" name="${col}" required>${opt('', t('inPick'), '')}${(d.banks || []).map(b => opt(b, b, '')).join('')}</select>`; break;
      case 'unit': case 'unitopt': ctl = `<select id="${id}" name="${col}"${type === 'unit' ? ' required' : ''}>${opt('', type === 'unit' ? t('inPick') : '—', '')}${(d.units || []).map(u => opt(u, u, '')).join('')}</select>`; break;
      case 'date': ctl = `<input id="${id}" name="${col}" type="date" required>`; break;
      case 'month': ctl = `<input id="${id}" name="${col}" type="month"${optional ? '' : ' required'} placeholder="2026-12">`; break;
      case 'money': case 'money0': ctl = `<input id="${id}" name="${col}" type="text" inputmode="numeric" autocomplete="off" required placeholder="0" class="num">`; break;
      case 'rfke': ctl = `<select id="${id}" name="${col}" required>${opt('1', '1', '')}${opt('2', '2', '')}${opt('3', '3', '')}</select>`; break;
      case 'rfstatus': ctl = `<select id="${id}" name="${col}">${opt('Perkiraan', t('optEst'), '')}${opt('Final', t('optFinal'), '')}</select>`; break;
      case 'arah': ctl = `<select id="${id}" name="${col}" required>${opt('', t('inPick'), '')}${opt('Masuk', t('optIn'), '')}${opt('Keluar', t('optOut'), '')}</select>`; break;
      case 'pos': ctl = `<input id="${id}" name="${col}" type="text" list="cf-pos-list" maxlength="80" required><datalist id="cf-pos-list">${RUTIN_SARAN.map(s => `<option value="${esc(s)}">`).join('')}</datalist>`; break;
      case 'note': ctl = `<input id="${id}" name="${col}" type="text" maxlength="300" title="${esc(t('noteHint'))}">`; break;
      default: ctl = `<input id="${id}" name="${col}" type="text" maxlength="80"${type === 'textopt' ? '' : ' required'}>`;
    }
    return `<label class="f${type === 'note' || type === 'event' ? ' grow' : ''}" for="${id}">${label}${ctl}</label>`;
  }
  function renderInput(body) {
    const tabs = Object.keys(FORMS);
    body.innerHTML = `
      <div class="card"><div class="card-title">${esc(t('inTitle'))}</div>
        <div class="seg cf-forms" role="group">${tabs.map(k => `<button type="button" data-cf-form="${k}" aria-pressed="${S.form === k}">${esc(t('tab_' + k))}</button>`).join('')}</div>
        ${canInput() ? `<form id="cf-form" class="filters" style="margin-top:14px" novalidate>
            ${FORMS[S.form].map(([c, ty]) => fieldHtml(c, ty)).join('')}
            <button class="btn-coral" type="submit">${esc(t('inSave'))}</button>
          </form>
          <div class="card-note" style="margin-top:8px">${esc(t('inNote'))} ${esc(t('noteHint'))}</div>`
        : `<div class="card-note" style="margin-top:12px">${esc(t('inReadOnly'))}</div>`}
      </div>
      <div class="card"><div class="card-title">${esc(t('inRows'))} · ${esc(t('tab_' + S.form))}</div><div id="cf-in-list"></div></div>`;
    renderInputList();
  }
  function fieldText(col, v) {
    if (v == null || v === '') return '—';
    if (col === 'Nilai' || col === 'Nilai_Baru' || col === 'Total') return fmtShort(Number(v));
    if (/^Tanggal/.test(col)) return dLong(String(v));
    if (col === 'Arah') return v === 'Masuk' ? t('optIn') : v === 'Keluar' ? t('optOut') : v;
    if (col === 'Status') return v === 'Final' ? t('optFinal') : t('optEst');
    return String(v);
  }
  function rowSummary(tab, r) {
    return FORMS[tab].filter(([, ty]) => ty !== 'note').map(([c]) => {
      if (c === 'Event_Key') { const e = S.data && S.data.evById[r.event || r.Event_Key]; return e ? eventLabel(e) : '—'; }
      return fieldText(c, r[c]);
    }).join(' · ');
  }
  function renderInputList() {
    const el = document.getElementById('cf-in-list');
    if (!el || !S.data) return;
    const tab = S.form;
    const mine = S.queue.filter(q => q.tab === tab && S.sess && q.email === S.sess.email);
    const rows = ((S.data.inputs || {})[tab] || []).slice().reverse();
    const qHtml = mine.map(q => {
      const st = q.status === 'saved' ? `<span class="badge cf-ok">✓ ${esc(t('inSaved'))}</span>` : q.status === 'failed'
        ? `<span class="badge b-alert">✕ ${esc(t('inFailed'))}</span> <button class="link-btn" data-cf-retry="${esc(q.cid)}">${esc(t('inRetry'))}</button> <button class="link-btn" data-cf-discard="${esc(q.cid)}">${esc(t('inDiscard'))}</button>`
        : `<span class="badge cf-ok">✓ ${esc(t('inSaved'))}</span> <span class="sub">${esc(t('inSending'))}</span>`;
      return `<div class="list-row${q.status === 'failed' ? ' cf-failed' : ''}"><div style="min-width:0">${esc(rowSummary(tab, q.row))}${q.err ? `<div class="sub alert">${esc(q.err)}</div>` : ''}</div><div class="m-meta">${st}</div></div>`;
    }).join('');
    const rHtml = rows.map(r => {
      const own = S.sess && (S.sess.role === 'Admin' || (S.sess.role === 'Input' && String(r.by).toLowerCase() === S.sess.email));
      return `<div class="list-row"><div style="min-width:0">${esc(rowSummary(tab, r))}<div class="sub">${esc(t('inBy', { who: r.by || '—' }))}${r.at ? ' · ' + esc(String(r.at)) : ''}</div></div>
        <div class="m-meta">${own ? `<button class="btn-line" data-cf-del="${r.rowNum}" data-cf-check="${esc(r.check)}">${esc(t('inRemove'))}</button>` : ''}</div></div>`;
    }).join('');
    el.innerHTML = (qHtml + rHtml) || `<div class="empty">${esc(t('none'))}</div>`;
  }
  function readForm(form) {
    const row = {}; let bad = null;
    FORMS[S.form].forEach(([c, ty]) => {
      const elc = form.elements[c];
      let v = elc ? String(elc.value || '').trim() : '';
      if (ty === 'money' || ty === 'money0') {
        const digits = v.replace(/[^\d]/g, '');
        if (!digits || (ty === 'money' && Number(digits) <= 0)) bad = bad || c;
        v = digits ? Number(digits) : '';
      } else if (ty === 'month') {
        if (v && !/^\d{4}-\d{2}$/.test(v)) bad = bad || c;
        if (!v && c !== 'Bulan_Terakhir') bad = bad || c;
      } else if (['event', 'bank', 'unit', 'date', 'arah', 'pos', 'text'].indexOf(ty) >= 0 && !v) bad = bad || c;
      row[c] = v;
    });
    return { row: row, bad: bad };
  }
  function onSubmit(e) {
    e.preventDefault();
    if (!canInput()) { showToast(t('cfErr_read_only')); return; }
    const form = e.target;
    const r = readForm(form);
    if (r.bad) {
      showToast(t('cfErr_invalid', { field: t('fld_' + r.bad) }));
      const elc = form.elements[r.bad]; if (elc && elc.focus) elc.focus();
      return;
    }
    enqueue(S.form, r.row);
    showToast(t('inSaved'));
    // Kosongkan isian nilai & catatan, biarkan tanggal/bank agar input berikutnya cepat.
    FORMS[S.form].forEach(([c, ty]) => { if (['money', 'money0', 'note', 'text', 'textopt'].indexOf(ty) >= 0 && form.elements[c]) form.elements[c].value = ''; });
    const first = form.querySelector('input[type=text],select'); if (first) first.focus();
  }

  // ─── EVENT ─────────────────────────────────────────────────────────────────
  document.addEventListener('click', e => {
    const h = host(); if (!h || !h.contains(e.target)) return;
    const b = e.target.closest('button'); if (!b) return;
    const a = b.dataset;
    if (a.cfTab) { S.tab = a.cfTab; render(); return; }
    if (a.cfForm) { S.form = a.cfForm; render(); return; }
    if (a.cfBy) { S.f.by = a.cfBy; render(); return; }
    if (a.cfRetry) { const q = S.queue.find(x => x.cid === a.cfRetry); if (q) send(q); return; }
    if (a.cfDiscard) { S.queue = S.queue.filter(x => x.cid !== a.cfDiscard); saveQueue(); renderInputList(); return; }
    if (a.cfDel) { removeRow(S.form, Number(a.cfDel), a.cfCheck); return; }
    switch (a.cf) {
      case 'refresh': load({ toast: true, from: S.data && S.data.from, to: S.data && S.data.to }); break;
      case 'reload': S.err = ''; load(); break;
      case 'signout': signOut(); break;
      case 'freset': S.f = { bank: '', kel: '', unit: '', from: '', to: '', pindah: false, by: S.f.by }; render(); break;
      case 'copyact': copyTsv([[t('gBy'), t('colIn'), t('colOut'), t('colNet'), t('colTrx')]].concat((S._actRows || []).map(([k, v]) => [k, Math.round(v.inn), Math.round(v.out), Math.round(v.inn - v.out), v.n]))); break;
      case 'copyfc': copyTsv(S._fcCopy || []); break;
    }
  });
  document.addEventListener('change', e => {
    const h = host(); if (!h || !h.contains(e.target)) return;
    const k = e.target.dataset.cfF; if (!k) return;
    S.f[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    if (k === 'pindah' && !S.f.pindah && S.data && S.f.kel !== '' && Number(S.f.kel) === S.data.pindahIdx) S.f.kel = '';
    if ((k === 'from' || k === 'to') && S.f.from && S.f.from > S.f.to && S.f.to) { const x = S.f.from; S.f.from = S.f.to; S.f.to = x; }
    // Tanggal di luar data yang sudah dimuat: ambil lagi dari server.
    if ((k === 'from' || k === 'to') && S.data && S.f.from && S.f.from < S.data.from) { load({ from: S.f.from, to: S.data.to }); return; }
    render();
  });
  document.addEventListener('submit', e => { if (e.target && e.target.id === 'cf-form') onSubmit(e); });
  window.addEventListener('resize', () => {
    if (!isOpen() || S.tab !== 'sum' || !S.data) return;
    clearTimeout(S.resizeTimer);
    S.resizeTimer = setTimeout(() => { const ser = dailySeries(S.data); drawDaily(S.data, ser); if (S.data.bal && S.data.bal.length) drawBalance(S.data); }, 200);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isOpen() && S.sess && S.data) flushQueue(); });

  // ─── GAYA ──────────────────────────────────────────────────────────────────
  const css = document.createElement('style');
  css.textContent = `
    #cf-section { display: none; }
    body.cf-mode #cf-section { display: flex; flex-direction: column; gap: 20px; }
    body.cf-mode #app-content, body.cf-mode #upload-section, body.cf-mode #ar-chips, body.cf-mode #btn-refresh, body.cf-mode #num-seg + #btn-refresh { display: none !important; }
    .cf-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .cf-bar-r { display: flex; gap: 8px; flex-wrap: wrap; }
    .cf-tabs, .cf-forms, .cf-by { flex-wrap: wrap; }
    .cf-err { color: var(--coral-t); background: var(--coral-bg); border-radius: 14px; padding: 10px 14px; font-size: 13px; margin-top: 10px; }
    .cf-login { max-width: 460px; }
    .cf-chart { margin-top: 10px; overflow: hidden; }
    .cf-chart svg { display: block; max-width: 100%; }
    .cf-ax { font-size: 10px; fill: var(--muted); font-family: 'IBM Plex Mono', ui-monospace, monospace; }
    .legend .sw.cf-c0, .cf-c0 { background: #E3EEE6; }
    .legend .sw.cf-c1, .cf-c1 { background: #F4EFE3; }
    .legend .sw.cf-c2, .cf-c2 { background: var(--coral-bg); }
    .cf-fc td.cf-c0, .cf-fc td.cf-c1, .cf-fc td.cf-c2 { color: var(--navy); }
    .cf-neg, td.cf-neg .num { color: var(--coral-t); font-weight: 600; }
    tr.cf-sec td { background: var(--mist); font-weight: 600; font-size: 12px; }
    tr.cf-off td { background: #F7F3EA; }
    .cf-scroll { max-height: 420px; overflow-y: auto; }
    .cf-kpi3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .badge.cf-ok { background: #E3EEE6; color: #1F6B3A; }
    .list-row.cf-failed { background: var(--coral-bg); border-radius: 10px; padding-left: 8px; padding-right: 8px; }
    .lock-card .cf-open { margin-top: 4px; }
    @media (max-width: 900px) {
      .cf-kpi3 { grid-template-columns: minmax(0, 1fr); }
      .cf-bar-r { width: 100%; }
      .cf-bar-r button { flex: 1; }
      #cf-form .f { flex: 1 1 100%; }
      #cf-form .f select, #cf-form .f input { width: 100%; }
    }`;
  document.head.appendChild(css);

  // ─── API UNTUK index.html ──────────────────────────────────────────────────
  window.CF = {
    render: render,
    reload: () => load({ toast: true, from: S.data && S.data.from, to: S.data && S.data.to }),
    open: () => { if (typeof hideLockScreen === 'function') hideLockScreen(); showView('cashflow'); },
    onShow: () => { if (S.sess && S.data) flushQueue(); },
    onHide: () => { /* polling berhenti sendiri saat menu lain dibuka */ }
  };
  applyI18n();
  if (location.hash === '#cashflow') window.CF.open();
})();
