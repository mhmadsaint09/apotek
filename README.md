# ApotekCloud

**Implementasi Cloud Computing pada Sistem Informasi Manajemen Inventaris dan Stok Barang Apotek Berbasis Web**

ApotekCloud adalah aplikasi manajemen inventaris apotek berbasis web yang dibangun dengan arsitektur cloud-native stateless untuk Google Cloud Run, menggunakan Express.js, MySQL (`mysql2`), Google Cloud Storage, Sharp image compression, dan Gemini API (server-side).

---

## Fitur Utama

1. **Autentikasi & Hak Akses Berbasis Role (`bcryptjs` + HttpOnly Signed Cookie)**
   - **Admin**: Mengelola produk, kategori, supplier, batch, transaksi stok, laporan, AI Assistant, dan akun pengguna.
   - **Petugas**: Mengelola produk, memantau batch & kedaluwarsa, mencatat transaksi stok masuk/keluar, menggunakan AI Assistant, dan melihat laporan.
2. **Dashboard Inventaris Real-Time**
   - Statistik total jenis produk, total stok, batch hampir kedaluwarsa, batch kedaluwarsa, stok minimum, transaksi masuk & keluar, grafik pergerakan 14 hari, serta daftar peringatan langsung dari database.
3. **Manajemen Produk, Kategori & Supplier**
   - Relasi terpisah antara `products` dan `product_batches` sehingga satu produk dapat memiliki banyak batch dan tanggal kedaluwarsa berbeda.
   - Unggah foto produk otomatis dikompres dan di-resize ke format WebP oleh **Sharp** dan disimpan ke **Google Cloud Storage** (atau disk lokal `.data/uploads` pada mode preview).
4. **Manajemen Batch & Monitoring Kedaluwarsa Otomatis**
   - Klasifikasi dihitung dinamis berdasarkan tanggal saat ini:
     - **Aman**: > 30 hari sebelum kedaluwarsa
     - **Mendekati Kedaluwarsa**: 1 – 30 hari
     - **Kedaluwarsa**: tanggal kedaluwarsa telah terlewati
5. **Transaksi Stok Masuk & Keluar Atomik**
   - Menggunakan database transaction (`BEGIN` / `COMMIT` / `ROLLBACK`) untuk menjamin pembaruan stok batch dan pencatatan mutasi berjalan bersamaan serta mencegah stok negatif.
6. **AI Assistant Katalog Produk (Gemini API + Sharp)**
   - Dipanggil melalui backend Node.js (`@google/genai`), dibatasi rate limiter, disertai aturan keselamatan medis (tidak mengarang klaim kesehatan/dosis), serta mendukung ekspor TXT dan Markdown dan menyimpan riwayat ke database.
7. **Laporan & Ekspor CSV / PDF**
   - Laporan stok masuk, stok keluar, produk kedaluwarsa, hampir kedaluwarsa, aktivitas pengguna, dan riwayat AI dengan filter tanggal serta ekspor CSV dan PDF.
8. **Cloud Architecture & Health Check (`GET /api/health`)**
   - Memeriksa konektivitas aktual Backend API, MySQL (`mysql2`), Google Cloud Storage, dan Gemini API tanpa status palsu.

---

## Akun Demonstrasi (Seed Database)

Seed otomatis membuat dua akun awal dengan password yang di-hash menggunakan `bcryptjs`:

| Role | Username | Password Default |
| :--- | :--- | :--- |
| **Admin** | `admin` | `adminapotek123` |
| **Petugas** | `petugas` | `petugasapotek123` |

> Anda dapat mengubah password seed awal melalui environment variable `SEED_ADMIN_PASSWORD` dan `SEED_STAFF_PASSWORD` sebelum seed pertama dijalankan.

---

## Struktur Database MySQL (`database/schema.sql` & `database/seed.sql`)

Skema relasional terdiri dari 8 tabel:
1. `users`
2. `categories`
3. `suppliers`
4. `products`
5. `product_batches`
6. `stock_transactions`
7. `ai_generations`
8. `activity_logs`

Untuk mengimpor manual ke MySQL 8.0:

```bash
mysql -u root -p < database/schema.sql
mysql -u root -p < database/seed.sql
```

*(Saat dijalankan dengan konfigurasi `DB_HOST`, `DB_USER`, `DB_PASSWORD`, dan `DB_NAME`, aplikasi juga akan otomatis membuat tabel jika belum ada dan mengisi data awal apabila tabel `users` masih kosong.)*

---

## Instalasi & Menjalankan Secara Lokal

1. **Install dependensi**:
   ```bash
   npm install
   ```
2. **Salin konfigurasi environment**:
   ```bash
   cp .env.example .env
   ```
3. **Konfigurasi Environment Variables di `.env`**:
   - `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`: Kredensial server MySQL Anda (Cloud SQL MySQL atau MySQL lokal).
   - `GEMINI_API_KEY`: API key Gemini untuk fitur AI Assistant (tersimpan hanya di server).
   - `GCS_BUCKET_NAME`, `GCS_PROJECT_ID`: Nama bucket Google Cloud Storage untuk penyimpanan gambar produk persisten.
   - `SESSION_SECRET`: String acak minimal 32 karakter untuk penandatanganan cookie sesi.
4. **Jalankan server development**:
   ```bash
   npm run dev
   ```
   Aplikasi dapat diakses pada `http://localhost:3000`.

> **Catatan Mode Preview**: Apabila `DB_HOST` atau `GCS_BUCKET_NAME` belum dikonfigurasi pada environment preview, aplikasi tetap dapat dijalankan menggunakan database SQLite persisten lokal (`.data/apotekcloud.db`) dan direktori media lokal (`.data/uploads`), sementara halaman **Cloud Architecture** dan `GET /api/health` tetap menampilkan status **"Belum dikonfigurasi"** secara jujur.

---

## Deployment ke Google Cloud Run

1. **Siapkan Layanan Google Cloud**:
   - Buat instance **Cloud SQL for MySQL** (database `apotekcloud`).
   - Buat bucket **Google Cloud Storage** untuk media produk.
   - Simpan `GEMINI_API_KEY`, `DB_PASSWORD`, dan `SESSION_SECRET` di **Secret Manager**.

2. **Build & Push Container Image**:
   ```bash
   gcloud builds submit --tag gcr.io/PROJECT_ID/apotekcloud
   ```

3. **Deploy ke Cloud Run**:
   ```bash
   gcloud run deploy apotekcloud \
     --image gcr.io/PROJECT_ID/apotekcloud \
     --platform managed \
     --region asia-southeast2 \
     --allow-unauthenticated \
     --add-cloudsql-instances PROJECT_ID:asia-southeast2:INSTANCE_NAME \
     --set-env-vars NODE_ENV=production,DB_HOST=/cloudsql/PROJECT_ID:asia-southeast2:INSTANCE_NAME,DB_USER=apotek_user,DB_NAME=apotekcloud,GCS_BUCKET_NAME=BUCKET_NAME,GCS_PROJECT_ID=PROJECT_ID \
     --set-secrets GEMINI_API_KEY=GEMINI_API_KEY:latest,DB_PASSWORD=DB_PASSWORD:latest,SESSION_SECRET=SESSION_SECRET:latest
   ```

4. **Verifikasi Health Check**:
   Akses `https://<CLOUD_RUN_URL>/api/health` untuk memastikan Backend, MySQL, Cloud Storage, dan Gemini API berstatus aktif.
