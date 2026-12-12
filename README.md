# ar-aging-viewer
AR Aging Venue &amp; Dining

Satu halaman web (`index.html`) untuk melihat AR aging City Ledger dan Owner Ledger:
tab **City Ledger**, **Owner Ledger**, **Summary**, dan **Analytics**.
Data diambil dari file `Aging_AR.xlsx` di Google Drive lewat Google Apps Script,
atau dari file Excel yang dibuka langsung dari perangkat.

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

## Setup Apps Script (sekali saja)

1. Buka [script.google.com](https://script.google.com), buka project Apps Script yang dipakai viewer
   (atau buat project baru).
2. Ganti seluruh isi `Code.gs` dengan isi file [`apps-script/Code.gs`](apps-script/Code.gs) dari repo ini.
3. **Project Settings** (ikon roda gigi), lalu **Script Properties**, tambahkan:

   | Property     | Isi                                                            |
   |--------------|----------------------------------------------------------------|
   | `ACCESS_KEY` | Password viewer (wajib). Pakai password baru yang kuat.         |
   | `FILE_ID`    | ID file Aging AR di Drive (disarankan). Ambil dari URL file: `https://drive.google.com/file/d/<FILE_ID>/view` |
   | `FILE_NAME`  | Nama file, misalnya `Aging_AR.xlsx` (dipakai kalau `FILE_ID` kosong) |

4. Pilih fungsi `testSetup`, lalu **Run**. Di log harus muncul `ACCESS_KEY terisi: true` dan nama file.
   Saat pertama kali, Google akan minta izin akses Drive.
5. **Deploy → Manage deployments**, pilih deployment yang sudah ada, klik ikon pensil (Edit),
   pilih **Version: New version**, lalu **Deploy**.
   Dengan cara ini URL `/exec` tetap sama, jadi `index.html` tidak perlu diubah.
   (Kalau membuat deployment baru: Execute as **Me**, Who has access **Anyone**, lalu
   isi URL baru di konstanta `APPS_SCRIPT_URL` di `index.html`.)

File Excel biasa (`.xlsx`) dikirim apa adanya. Kalau file Aging AR berupa Google Sheets,
Apps Script mengekspornya dulu ke `.xlsx`.

## Ganti password

Cukup ubah `ACCESS_KEY` di Script Properties. Tidak perlu deploy ulang dan tidak perlu
mengubah `index.html`. Pengguna yang sedang login akan diminta password baru saat data dimuat ulang.

## Format file Excel

- Sheet `CITY LEDGER` dan/atau `OWNER LEDGER`.
- Baris judul (dalam 10 baris pertama) memuat kolom `No` dan `Unit`, serta kolom lain seperti
  `Company`, `Guest`, `Sales`, `Bill Date`, `Balance`, `Invoice Date`, `No Invoice`, `Status`, `Last Follow Up`.
- Baris data dikenali dari kolom `No` yang berisi angka.

## Mode file lokal

Di layar password ada link **Buka file Excel dari perangkat ini**. File dibaca di browser saja,
tidak dikirim ke mana pun, dan tidak butuh password.

## Catatan

- Data terakhir yang berhasil dimuat disimpan di `localStorage` perangkat sebagai cadangan
  kalau Drive sedang tidak bisa dihubungi. Cadangan ini hanya ditampilkan setelah login di tab itu.
  Di perangkat bersama, pakai tombol **Keluar** setelah selesai.
- Library pembaca Excel: SheetJS 0.18.5 dari cdnjs.
