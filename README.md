# Timeline Satelit — Google Maps Timeline Video Generator

Aplikasi web *client-side* untuk mengubah file export **Google Maps Timeline (`.json`)** menjadi video animasi perjalanan di atas citra satelit resolusi tinggi (`16:9 Landscape` dan `9:16 Portrait`, `60fps`) yang siap diputar di HP.

**Live Demo:** https://bobby175.github.io/TimelineGmap/

## Fitur
- **100% Client-Side & Privasi Aman**: File linimasa diproses langsung di browser tanpa diunggah ke server mana pun.
- **Dukungan Multi-Format JSON**: Google Maps Android Timeline (`semanticSegments` + `rawSignals`), Google Takeout (`timelineObjects`, `Records.json`), dan file simpanan `.json` aplikasi ini.
- **Mode 16:9 Landscape & 9:16 Portrait**: Kamera *Smooth Follow 60fps* dengan *cinematic zoom-out finale* menampilkan seluruh rute.
- **Export MP4 Siap HP**: Konversi otomatis dari fMP4 ke MP4 progresif *faststart* (`mp4_fix.js`) agar bisa langsung diputar di Android, iPhone, WhatsApp, dan CapCut.
- **Musik Latar Opsional & Responsif Desktop/Mobile**.
