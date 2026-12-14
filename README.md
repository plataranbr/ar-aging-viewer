# ar-aging-viewer
AR Aging Venue &amp; Dining

Satu halaman web (`index.html`) untuk melihat AR aging City Ledger dan Owner Ledger.
Menu: **Dashboard**, **City Ledger**, **Owner Ledger**, **Customers**, **Summary**,
**Analytics**, dan **Cashflow** (belum aktif, "segera"). Di laptop menu ada di sidebar
(bisa dilipat), di HP menu pindah ke bawah layar.

Data diambil lewat Google Apps Script dari Google Sheet **KK AR** (API v3, JSON) atau
dari file Aging AR `.xlsx` lama, atau dari file Excel yang dibuka langsung dari perangkat.

## Fitur

- Bahasa **EN / ID** (default EN), pilihan tersimpan di perangkat.
- Angka **Ringkas / Full** (misalnya `Rp 2,29 Bio` atau `Rp 2.290.000.000`); angka lengkap selalu ada di tooltip.
- **Salin ke Excel** di tiap tabel (tab-separated, angka mentah, tanggal ISO). Kolom tamu tidak pernah ikut.
- Dashboard: total, >90 hari, perlu tindakan, perubahan sejak kunjungan terakhir, bar aging,
  10 customer terbesar, daftar perlu tindakan, past due per sales.
- Ledger: filter unit, aging, status, tanggal follow up, cari, "perlu tindakan saja";
  kolom Due date dengan tanda lewat jatuh tempo; timeline follow up (terbaru disorot).
- Customers: ranking customer berdasarkan saldo, dengan detail per customer.
- **Perlu tindakan**: belum ada follow up, follow up terakhir lebih dari 7 hari, atau
  tanggal "Janji bayar" sudah lewat.
- **Sejak kunjungan terakhir**: invoice baru dan yang hilang (lunas/arsip) dibanding data
  saat terakhir dibuka di perangkat yang sama.

## Data tamu

Nama tamu dan kontak tamu (Guest Name, Guest Contact) **tidak pernah dikirim** ke browser.
Apps Script v3 hanya mengirim kolom yang ada di daftar `KOLOM_DIKIRIM`.

## Umur piutang

**Sumber KK AR (API v3):** umur dihitung dari **Tanggal Event** (kalau kosong, Invoice Date)
sampai hari ini (zona waktu Sheet). Jatuh tempo memakai kolom **Due Date**.

**Sumber xlsx lama:** umur dihitung dari **tanggal cut-off** di sheet `SUM` sel `J1`, dan jatuh tempo memakai
**term bayar** di sel `J2` (default 30 hari). Jadi angka per bucket di viewer sama dasarnya
dengan sheet. Tanggal cut-off tampil di bar atas. Kalau sheet `SUM` tidak ada atau `J1`
kosong, umur dihitung dari hari ini dan bar atas memberi tanda.

Umur follow up ("F/U >14 hari") tetap dihitung dari hari ini.

## Auto refresh

Setelah login, viewer bertanya ke Apps Script tiap 1 menit apakah Google Sheet berubah
(`action=meta`, hanya waktu ubah file, tanpa isi). Kalau berubah, data diambil ulang
tanpa mengubah tab, filter dan urutan yang sedang dipakai. Saat tab browser tidak
terlihat, pengecekan berhenti, lalu langsung dicek lagi saat tab dibuka kembali.

- Waktu ubah dari Google Drive kadang tertinggal 1–2 menit setelah sheet diedit.
- Kalau `Code.gs` di Apps Script belum diperbarui (belum kenal `action=meta`),
  viewer tetap jalan tapi mengecek tiap 5 menit dan mengambil file penuh tiap kali.
- Kalau password diganti, viewer kembali ke layar password pada pengecekan berikutnya.

## Cara kerja akses

1. Halaman dibuka, lalu muncul layar password. Data **belum** diambil.
2. Password yang diketik dikirim ke Apps Script.
3. Apps Script membandingkan dengan `ACCESS_KEY` di Script Properties.
   Kalau cocok, file Aging AR dikirim. Kalau salah, yang dikirim hanya `{"error":"unauthorized"}`.
4. Setelah berhasil, password disimpan di `sessionStorage` (hilang saat tab ditutup),
   jadi refresh halaman tidak perlu login lagi.
5. Tombol **Keluar** menghapus sesi dan data yang tersimpan di perangkat.

Password **tidak** ditulis di `index.html` maupun di `Code.gs`. Alamat Apps Script
boleh terlihat publik, karena tanpa password yang benar Apps Script tidak mengirim data.

Perlindungan tambahan di Apps Script: tiap password salah diberi jeda 1,5 detik, dan
setelah 20 kali salah dalam 10 menit, semua permintaan ditolak (`locked`) sampai 10 menit berlalu.

## Setup Apps Script v3

**Urutan:** merge PR viewer dulu, baru deploy `Code.gs` v3. Viewer baru bisa membaca
jawaban lama (xlsx) dan baru (KK AR JSON), tapi viewer lama tidak bisa membaca KK AR JSON.

1. Buka [script.google.com](https://script.google.com), buka project Apps Script yang dipakai viewer
   (atau buat project baru).
2. Ganti seluruh isi `Code.gs` dengan isi file [`apps-script/Code.gs`](apps-script/Code.gs) dari repo ini.
3. **Project Settings** (ikon roda gigi), lalu **Script Properties**, tambahkan:

   | Property     | Isi                                                            |
   |--------------|----------------------------------------------------------------|
   | `ACCESS_KEY` | Password viewer (wajib). Pakai password baru yang kuat.         |
   | `FILE_ID`    | ID Google Sheet KK AR (yang punya tab `KK AR` dan `OWNER LEDGER`), atau ID file Aging AR lama. Untuk Google Sheet ambil dari URL `https://docs.google.com/spreadsheets/d/<FILE_ID>/edit`, untuk file .xlsx dari `https://drive.google.com/file/d/<FILE_ID>/view` |
   | `FILE_NAME`  | Nama file, misalnya `Aging_AR.xlsx` (dipakai kalau `FILE_ID` kosong) |

4. Pilih fungsi `testSetup`, lalu **Run**. Di log harus muncul `ACCESS_KEY terisi: true`, nama file,
   dan untuk KK AR jumlah invoice terbuka serta total per ledger.
   Saat pertama kali, Google akan minta izin akses Drive.
5. **Deploy → Manage deployments**, pilih deployment yang sudah ada, klik ikon pensil (Edit),
   pilih **Version: New version**, lalu **Deploy**.
   Dengan cara ini URL `/exec` tetap sama, jadi `index.html` tidak perlu diubah.
   (Kalau membuat deployment baru: Execute as **Me**, Who has access **Anyone**, lalu
   isi URL baru di konstanta `APPS_SCRIPT_URL` di `index.html`.)

Kalau file adalah Google Sheet dengan tab `KK AR`, Apps Script mengirim JSON berisi kolom
yang diizinkan saja (tanpa tamu) dan hanya baris dengan saldo. File lain dikirim sebagai `.xlsx`.
ID Sheet hanya disimpan di Script Properties, tidak di repo ini.

## Ganti password

Cukup ubah `ACCESS_KEY` di Script Properties. Tidak perlu deploy ulang dan tidak perlu
mengubah `index.html`. Pengguna yang sedang login akan diminta password baru saat data dimuat ulang.

## Format file Excel

- Sheet `CITY LEDGER` dan/atau `OWNER LEDGER`.
- Sheet `SUM` dengan tanggal cut-off di `J1` dan term bayar di `J2` (opsional, lihat Umur piutang).
- Baris judul (dalam 10 baris pertama) memuat kolom `No` dan `Unit`, serta kolom lain seperti
  `Company`, `Guest`, `Sales`, `Bill Date`, `Balance`, `Invoice Date`, `No Invoice`, `Status`, `Last Follow Up`.
- Baris data dikenali dari kolom `No` yang berisi angka.

## Mode file lokal

Di layar password ada link **Buka file Excel dari perangkat ini**. File dibaca di browser saja,
tidak dikirim ke mana pun, dan tidak butuh password.

## Catatan

- Data terakhir yang berhasil dimuat disimpan di `localStorage` (`ar_aging_data_v2`) perangkat sebagai cadangan
  kalau Drive sedang tidak bisa dihubungi. Cadangan ini hanya ditampilkan setelah login di tab itu.
  Di perangkat bersama, pakai tombol **Keluar** setelah selesai.
- Library pembaca Excel: SheetJS 0.18.5 dari cdnjs.
