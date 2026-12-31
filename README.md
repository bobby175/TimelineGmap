# Timeline Satelit — Google Maps Timeline Video Generator

Aplikasi web *client-side* untuk mengubah file export **Google Maps Timeline (`.json`)** menjadi video animasi perjalanan di atas citra satelit resolusi tinggi (`16:9 Landscape` dan `9:16 Portrait`, `60fps`) yang siap diputar di HP.

**Live Website:** https://bobby175.github.io/TimelineGmap/

## Cara Mendapatkan File Google Maps Timeline

### Android
1. Buka **Setelan (Settings)** di HP Android Anda.
2. Pilih **Lokasi (Location)** → **Layanan lokasi (Location services)** → **Linimasa (Timeline)**.
   *(Di beberapa HP: **Setelan** → **Google** → **Semua layanan** → **Lokasi** → **Linimasa**).*
3. Pilih akun Google Anda, lalu ketuk **Ekspor data Linimasa (Export Timeline data)**.
4. Ketuk **Lanjutkan (Continue)** dan simpan file `Timeline.json` ke folder **Download / Unduhan**.
5. Buka web ini, ketuk **Pilih Linimasa**, lalu pilih file lewat **☰ → Penyimpanan Internal → Download**.

### iPhone / iOS
1. Buka aplikasi **Google Maps** di iPhone Anda.
2. Ketuk **foto profil** di pojok kanan atas → pilih **Linimasa Anda (Your Timeline)**.
3. Ketuk ikon titik tiga (**⋯**) di pojok kanan atas → pilih **Setelan lokasi & privasi (Location & privacy settings)**.
4. Gulir ke bawah, lalu ketuk **Ekspor data Linimasa (Export Timeline data)**.
5. Pilih **Simpan ke File (Save to Files)** (misalnya di *Di iPhone Saya / Downloads*) — akan tersimpan file `location-history.json`.
6. Buka web ini, ketuk **Pilih Linimasa**, lalu pilih file `location-history.json` dari aplikasi **File (Files)**.

### Arsip Lama (Google Takeout)
File `Records.json` maupun file bulanan `timelineObjects` (mis. `2024_OCTOBER.json`) dari `takeout.google.com` juga langsung didukung.

## Fitur
- **100% Client-Side & Privasi Aman**: File linimasa diproses langsung di browser tanpa diunggah ke server mana pun.
- **Dukungan Android, iOS & Takeout**: Mendukung `Timeline.json` (Android), `location-history.json` (iOS), `timelineObjects`, `Records.json`, dan file simpanan `.json`.
- **Mode 16:9 Landscape & 9:16 Portrait**: Kamera *Smooth Follow 60fps* dengan *cinematic zoom-out finale* dan opsi **HUD Bulanan otomatis** untuk linimasa setahun.
- **Export MP4 Siap HP**: Konversi otomatis dari fMP4 ke MP4 progresif *faststart* (`mp4_fix.js`) agar bisa langsung diputar di Android, iPhone, WhatsApp, dan CapCut.
- **Musik Latar Opsional & Responsif Desktop/Mobile**.
