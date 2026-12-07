<div align="center">

# Luoyisse Bot

Bot WhatsApp berbasis **Node.js + Baileys**.

![Node](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/License-Apache--2.0-blue)

</div>

---

## Kebutuhan

- Node.js **18+**
- `ffmpeg` dan `ffprobe` (untuk sticker/audio)
- Git

```bash
sudo apt install ffmpeg git
```

## Instalasi

```bash
git clone <url-repo> wabot-aq
cd wabot-aq
npm install
cp .env.example .env
nano .env
npm start
```

Saat pertama kali jalan, kode pairing muncul di terminal. Masukkan ke
**WhatsApp → Perangkat tertaut → Tautkan perangkat → Tautkan dengan nomor telepon**.

## Konfigurasi `.env`

| Variabel | Wajib | Keterangan |
|:---|:---:|:---|
| `PAIRING_NUMBER` | ✅ | Nomor bot, contoh `6281234567890` |
| `PAIRING_CODE` | – | 8 karakter alfanumerik, kosong = acak |
| `OWNERS` | ✅ | LID owner, format JSON array |
| `OWNER_NUMBER` | – | Nomor owner untuk verifikasi |
| `SELF` | – | `true` = hanya merespons owner |
| `LOG_LEVEL` | – | `info` (default), `debug`, `error`, dst. |
| `GITHUB_TOKEN` dkk | – | Untuk fitur `/backup` dan `/push` |
| `GOOGLE_*` | – | Untuk verifikasi kontak Google |

Daftar lengkap ada di `.env.example`.

## Menjalankan

```bash
npm start                 # langsung
npm run start:prod        # auto-restart (supervisor bawaan)
npm run pm2               # via PM2 (ecosystem.config.cjs)
```

Jalankan **satu instance saja**. Jika start ditolak karena `bot.lock`,
hentikan proses lama dulu:

```bash
pkill -f "src/main.js"
```

## Sesi & Database

- `src/database/database.json` adalah **sesi login** — jangan dihapus sembarangan.
- Backup rutin:
  ```bash
  cp src/database/database.json src/database/database.json.bak
  ```
- Hapus file itu **hanya** jika ingin pairing ulang.

---

<div align="center">

<a href="https://github.com/ryhardiyan">
  <img src="https://github.com/ryhardiyan.png" width="110" alt="RyharDev" />
</a>

### <a href="https://github.com/ryhardiyan">RyharDev</a>

**Powered by [RyharDev](https://github.com/ryhardiyan)** · [Baileys 6.7.24](https://github.com/whiskeysockets/Baileys)

Apache-2.0

</div>
