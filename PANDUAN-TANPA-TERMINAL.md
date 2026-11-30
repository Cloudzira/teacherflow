# Panduan Push Notifikasi TeacherFlow: tanpa terminal, tanpa coding

Semua langkah di bawah hanya memakai **browser**, **dashboard Cloudflare**, dan **copy-paste**. Tidak ada yang perlu diketik di terminal atau diedit kodenya.

> **Catatan:** dashboard Cloudflare sering berubah tampilan. Nama menu di panduan ini mengikuti dokumentasi Cloudflare terbaru, tetapi letaknya bisa sedikit berbeda di layar Anda. Jika bingung, cari menu dengan nama yang mirip, atau kirim tangkapan layar ke saya dan saya sesuaikan langkahnya.

## Yang Anda butuhkan

- Akun Cloudflare gratis (https://dash.cloudflare.com/sign-up), tanpa kartu kredit.
- Akses untuk mengunggah berkas ke tempat TeacherFlow Anda di-hosting (GitHub Pages, Netlify, Vercel, Cloudflare Pages, dsb.). Situs harus berawalan **https://**.
- Isi paket ini:
  - `worker.js`: kode server push (tinggal ditempel, tidak perlu diubah).
  - `buat-kunci-vapid.html`: pembuat kunci rahasia (dibuka di browser).
  - `teacherflow-main/`: aplikasi TeacherFlow yang sudah mendukung push.

## Ringkasan 6 tahap

1. Buat kunci rahasia (2 menit)
2. Buat database di Cloudflare (3 menit)
3. Buat Worker dan tempel kode (5 menit)
4. Hubungkan database, isi pengaturan, nyalakan jadwal menit-an (5 menit)
5. Perbarui situs TeacherFlow Anda (5 menit)
6. Aktifkan push di aplikasi dan uji (2 menit)

---

## Tahap 1: Buat kunci rahasia

1. Klik dua kali **`buat-kunci-vapid.html`** (terbuka di browser; tidak memakai internet).
2. Tekan **Buat kunci baru**.
3. Muncul dua kotak: **VAPID_PUBLIC** dan **VAPID_PRIVATE**. Salin keduanya ke catatan sementara (mis. aplikasi catatan atau pengelola kata sandi). Anda akan menempelnya di Tahap 4.

> VAPID_PRIVATE bersifat **rahasia**: jangan dikirim ke siapa pun dan jangan diunggah ke GitHub. Jangan menutup halaman sebelum kedua nilai tersalin.

---

## Tahap 2: Buat database

1. Masuk ke https://dash.cloudflare.com.
2. Di menu kiri pilih **Storage & databases → D1 SQL database** (atau cari "D1").
3. Klik **Create database**. Nama: `teacherflow-push`. Lokasi biarkan otomatis (atau pilih Asia-Pasifik). Klik **Create**.
4. Di halaman database, buka tab **Console**.
5. Tempel kode berikut, lalu klik **Execute**:

```sql
CREATE TABLE IF NOT EXISTS subs (
  id TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  reminders TEXT NOT NULL DEFAULT '[]',
  sent TEXT NOT NULL DEFAULT '[]',
  next_at INTEGER,
  fails INTEGER NOT NULL DEFAULT 0,
  last_test INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
```

6. Hapus isi kotak, tempel kode kedua, lalu **Execute** lagi:

```sql
CREATE INDEX IF NOT EXISTS idx_subs_next ON subs(next_at);
```

Jika berhasil, tab **Tables** akan menampilkan tabel `subs`.

---

## Tahap 3: Buat Worker dan tempel kode

1. Di menu kiri pilih **Workers & Pages** → **Create application**.
2. Pilih templat **Hello World** (kalau tidak terlihat, ketik "Hello World" di kolom pencarian templat).
3. Beri nama `teacherflow-push` → klik **Deploy**.
4. Setelah selesai, klik **Edit code** (di bagian atas halaman Worker).
5. Di editor, klik di dalam berkas kode (biasanya `worker.js` atau `index.js`), tekan **Ctrl+A** (Mac: **Cmd+A**) lalu **Delete** sampai kosong.
6. Buka `worker.js` dari paket ini dengan aplikasi catatan/Notepad, **salin seluruh isinya**, lalu **tempel** ke editor Cloudflare.
7. Klik **Deploy** (atau **Save and deploy**).

---

## Tahap 4: Hubungkan database, isi pengaturan, nyalakan jadwal

Semua ini di halaman Worker `teacherflow-push` (menu **Workers & Pages** → klik `teacherflow-push`).

### 4a. Hubungkan database

1. Buka tab **Bindings** → **Add binding** → pilih **D1 database** → **Add binding**.
2. **Variable name**: tulis persis `DB` (huruf besar).
3. **D1 database**: pilih `teacherflow-push`.
4. Klik **Add binding**.

### 4b. Isi pengaturan

Buka **Settings** → **Variables and Secrets** → **Add**. Tambahkan **empat** entri berikut, satu per satu:

| Type | Variable name | Value |
|---|---|---|
| **Text** | `ALLOWED_ORIGIN` | alamat situs TeacherFlow Anda (lihat aturan di bawah) |
| **Text** | `VAPID_SUBJECT` | `mailto:` diikuti email Anda, mis. `mailto:guru@gmail.com` |
| **Text** | `VAPID_PUBLIC` | kunci publik dari Tahap 1 |
| **Secret** | `VAPID_PRIVATE` | kunci privat dari Tahap 1 |

Klik **Deploy** / **Save** setelah selesai.

**Aturan `ALLOWED_ORIGIN`:** tulis hanya awalan dan domain situs, **tanpa garis miring di akhir dan tanpa folder**.

| Alamat situs Anda | Isi `ALLOWED_ORIGIN` |
|---|---|
| `https://namaanda.github.io/teacherflow/` | `https://namaanda.github.io` |
| `https://teacherflow.netlify.app/` | `https://teacherflow.netlify.app` |
| `https://guru.sekolahku.sch.id/agenda` | `https://guru.sekolahku.sch.id` |

Jika dipakai dari dua alamat, pisahkan dengan koma tanpa spasi: `https://a.example.com,https://b.example.com`.

### 4c. Nyalakan jadwal setiap menit

1. Di **Settings**, cari bagian **Triggers** (di sebagian tampilan bernama **Trigger Events**) → **Cron Triggers** → **Add**.
2. Isi ekspresi: `* * * * *` (artinya: setiap menit). Klik **Add**.

### 4d. Catat alamat Worker dan cek

1. Di halaman Worker, lihat alamat `…workers.dev`, bentuknya `https://teacherflow-push.NAMA-ANDA.workers.dev` (juga ada di **Settings → Domains & Routes**). **Salin alamat ini.**
2. Buka di browser: `https://teacherflow-push.NAMA-ANDA.workers.dev/api/health`. Harus tampil `{"ok":true,...}`.
3. Buka `.../api/vapid`. Harus tampil `publicKey` yang sama dengan kunci publik Anda.

Jika langkah 3 menampilkan `"publicKey":""`, variabel `VAPID_PUBLIC` belum tersimpan; ulangi 4b dan klik Deploy.

---

## Tahap 5: Perbarui situs TeacherFlow Anda

Berkas aplikasi yang berubah, semuanya ada di folder `teacherflow-main/`:

- `index.html`, `sw.js` (folder utama)
- `js/push.js` (**baru**), `js/core.js`, `js/dialogs.js`, `js/sync.js` (folder `js`)

**Jika memakai GitHub Pages**

1. Buka repositori TeacherFlow Anda di github.com.
2. Untuk berkas di folder utama: **Add file → Upload files**, seret `index.html` dan `sw.js` → **Commit changes**.
3. Buka folder `js` di repositori: **Add file → Upload files**, seret `push.js`, `core.js`, `dialogs.js`, `sync.js` → **Commit changes**.
4. Tunggu sekitar 1–2 menit sampai GitHub Pages memperbarui situs.

**Jika memakai Netlify, Vercel, atau Cloudflare Pages**

Unggah ulang seluruh isi folder `teacherflow-main/` lewat halaman *deploy* / *drag and drop* di layanan tersebut.

Lalu buka situs TeacherFlow dan **muat ulang 1–2 kali** sampai muncul pesan *"Pembaruan TeacherFlow terpasang"*.

---

## Tahap 6: Aktifkan push di aplikasi dan uji

Lakukan di setiap HP/laptop yang ingin dinyalakan.

1. Buka TeacherFlow → **Pengaturan** → cari kotak **Push saat aplikasi ditutup**.
2. Tempel alamat Worker (dari 4d) → **Simpan URL**.
3. Tekan **Aktifkan push** → pada pertanyaan izin notifikasi pilih **Izinkan**.
4. Tekan **Uji push**. Notifikasi *"Uji push TeacherFlow"* harus muncul dalam beberapa detik.

**Uji sungguhan:** buat agenda yang mulai sekitar 12 menit lagi, lalu **tutup aplikasi sepenuhnya**. Sekitar 2 menit kemudian muncul pengingat "dimulai 10 menit lagi", dan satu lagi saat jam mulai.

### Khusus iPhone / iPad

Butuh iOS 16.4 atau lebih baru. Buka situs di Safari → ikon Bagikan → **Tambah ke Layar Utama**. Lalu **buka TeacherFlow dari ikon di layar utama** dan lakukan langkah 1–4 di atas. Dari tab Safari biasa, tombol push tidak tersedia.

### Khusus Android

Jika notifikasi sering telat, matikan penghematan baterai untuk Chrome (atau aplikasi TeacherFlow yang terpasang) di pengaturan HP.

---

## Jika ada masalah

| Gejala | Yang dicek |
|---|---|
| "Tidak bisa menghubungi Worker" | Alamat Worker salah ketik, atau `ALLOWED_ORIGIN` tidak sama persis dengan alamat situs (cek `https`, tanpa `/` di akhir, tanpa folder). Perbaiki di **Settings → Variables and Secrets**, lalu Deploy. |
| "Origin tidak diizinkan" | Sama seperti di atas: `ALLOWED_ORIGIN` belum memuat domain situs Anda. |
| `/api/health` tidak muncul / error | Kode di Tahap 3 belum ter-**Deploy**, atau tertempel tidak lengkap. Ulangi Tahap 3 (hapus semua, tempel seluruh `worker.js`, Deploy). |
| "Worker belum memiliki VAPID_PUBLIC" | `VAPID_PUBLIC` belum diisi atau belum di-Deploy (Tahap 4b). |
| Uji push gagal (error 502 atau 500) | Biasanya `VAPID_PRIVATE` bukan pasangan dari `VAPID_PUBLIC`, atau binding `DB` belum ada. Ulangi Tahap 1 sampai 4b dengan **satu pasang kunci yang sama**, lalu di aplikasi tekan **Nonaktifkan → Aktifkan** push. |
| Izin "diblokir browser" | Buka pengaturan situs di browser → **Notifikasi** → **Izinkan**. |
| Tombol push tidak ada di iPhone | Aplikasi belum dibuka dari ikon Layar Utama. |
| Notifikasi tidak datang sama sekali | Di Cloudflare: Worker → tab **Observability** (atau **Logs**) untuk melihat jalannya cron. Di D1 → database → **Console**, jalankan `SELECT COUNT(*) FROM subs;`: angkanya minimal 1 bila perangkat sudah terdaftar. Pastikan juga cron `* * * * *` sudah terdaftar (4c). |

**Mengubah kode Worker di kemudian hari:** buka Worker → **Edit code** → ganti seluruh isi dengan `worker.js` baru → Deploy. Pengaturan dan database tidak ikut hilang.

---

## Batas gratis dan privasi (ringkas)

- Paket gratis Cloudflare memberi sekitar 100.000 permintaan Worker per hari dan 5 jadwal cron per akun. Kebutuhan fitur ini jauh di bawahnya (jadwal menit-an hanya 1.440 kali per hari). Cek angka terbaru di dokumentasi Cloudflare.
- Server menyimpan alamat langganan push perangkat dan daftar pengingat 7 hari ke depan (judul, jam, lokasi). Catatan dan data lain tidak dikirim.
- Untuk berhenti: tekan **Nonaktifkan** di aplikasi (data perangkat itu dihapus dari server), atau hapus Worker dan database dari dashboard Cloudflare.
