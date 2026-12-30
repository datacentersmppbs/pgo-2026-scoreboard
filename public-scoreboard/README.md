# PGO 2026 — Web Skor Publik Online (Firebase + Vercel)

Folder ini **terpisah dan mandiri**, siap langsung di-upload ke GitHub lalu di-deploy ke **Vercel**.
Arsitektur ini dirancang supaya **aman dari limit Firebase gratis (Spark)**:

```text
Laptop Pusat (XAMPP/MySQL)
   │  (PUT satu arah saat skor berubah)
   ▼
Firebase Realtime Database (Rules terkunci: read/write false)
   │  (Hanya diakses 1x per 10 detik oleh server Vercel)
   ▼
Vercel API (/api/scores + Edge Cache s-maxage=10)
   │
   ▼
Penonton (~200+ orang, Smart Polling + Auto-Pause Tab)
```

---

## Langkah 1 — Buat Firebase Realtime Database Baru (Gratis)

1. Buka [Firebase Console](https://console.firebase.google.com/) → **Add project** (buat project **baru & kosong**, misalnya `pgo-skor-2026`).
2. Masuk ke menu **Build → Realtime Database → Create Database**.
3. Pilih lokasi server terdekat: **`Singapore (asia-southeast1)`**.
4. Pilih mode **Start in locked mode** → klik **Enable**.
5. Pastikan di tab **Rules** isinya terkunci:
   ```json
   {
     "rules": {
       ".read": false,
       ".write": false
     }
   }
   ```
6. Salin **Database URL** (contoh: `https://pgo-skor-2026-default-rtdb.asia-southeast1.firebasedatabase.app`).
7. Buka **Project Settings** (ikon gerigi) → tab **Service accounts** → **Database secrets** → klik **Show** lalu salin token secret-nya (atau **Add secret** jika belum ada).

> **Catatan keamanan:** Jangan bagikan Database Secret ke publik. Secret hanya dimasukkan di **Admin lokal (`pgo-olympiad`)** dan **Environment Variables Vercel**.

---

## Langkah 2 — Upload Folder `public-scoreboard` ke GitHub

Buat repository **baru** di GitHub (boleh Private atau Public), misalnya `pgo-2026-scoreboard`, lalu upload **isi** folder `public-scoreboard/` (bukan seluruh folder `pgo-olympiad`!):

```text
api/scores.js
public/index.html
public/styles.css
public/app.js
public/img/...
package.json
vercel.json
.gitignore
```

Atau lewat Git di terminal dari dalam folder `public-scoreboard`:
```bash
git init
git add .
git commit -m "Initial PGO 2026 live scoreboard"
git branch -M main
git remote add origin https://github.com/USERNAME/pgo-2026-scoreboard.git
git push -u origin main
```

---

## Langkah 3 — Deploy ke Vercel

1. Buka [Vercel](https://vercel.com/) → login pakai GitHub → **Add New → Project**.
2. Pilih repository `pgo-2026-scoreboard`.
3. Di bagian **Framework Preset**, biarkan **Other**.
4. Buka bagian **Environment Variables**, tambahkan:
   - `FIREBASE_DB_URL` = *(URL Realtime Database dari Langkah 1)*
   - `FIREBASE_DB_SECRET` = *(Database Secret dari Langkah 1)*
   - `FIREBASE_DB_NODE` = `live_scores` *(opsional)*
5. Klik **Deploy**.
6. Setelah selesai, kamu dapat link tetap seperti `https://pgo-2026-scoreboard.vercel.app`. Bagikan link itu ke peserta, guru, dan orang tua!

---

## Langkah 4 — Hubungkan Laptop Pusat (`pgo-olympiad`)

1. Buka Admin lokal: **`http://localhost/pgo-olympiad/admin/public_scores.php`** (menu **Dashboard & Akses → Skor Publik Online**).
2. Tempel **URL Firebase Realtime Database** dan **Database Secret** yang sama dengan Langkah 1.
3. Biarkan **Nama Node JSON** = `live_scores`.
4. Centang jenjang yang ingin ditampilkan (yang tidak dicentang otomatis tampil **"Coming Soon"** di web publik).
5. Pilih **Kecepatan Refresh Penonton**:
   - **30 detik** saat Penyisihan
   - **10–15 detik** saat Babak Final
6. Centang **Aktifkan Auto-Push setiap ada perubahan skor**.
7. Klik **Simpan & Sinkronkan**.

Buka link Vercel kamu — skor langsung muncul secara live dengan tema Candy Land!

---

## Tips Hari Lomba
- Kalau internet Wi-Fi lomba sempat putus, **lomba lokal tetap jalan normal**. Setelah internet kembali, klik **Kirim Ulang Sekarang** di halaman **Skor Publik Online** (atau otomatis terkirim saat ada input skor berikutnya).
- Tombol **Lihat Preview JSON** di Admin lokal bisa dipakai untuk mengecek struktur angka sebelum dipublikasikan.
- Untuk membuat halaman **Final** terbuka di web publik, cukup **kunci 6 finalis** di mode Operator seperti biasa — otomatis card **Final** berubah dari **Coming Soon** menjadi **Live Skor**!
