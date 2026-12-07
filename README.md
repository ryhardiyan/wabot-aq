<div align="center">

# Luoyisse Bot

Bot WhatsApp berbasis **Node.js + Baileys**.

![Node](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=node.js&logoColor=white)
![License](https://img.shields.io/badge/License-Apache--2.0-blue)

</div>

---

## Fitur

- **Downloader** — YouTube, TikTok, X/Twitter, Pinterest, Spotify, MediaFire, Xiaohongshu
- **Maker** — sticker, audio sticker, brat, QC, card generator
- **Tools** — fetch URL, read view-once, upload ke URL, HD/upscale, cari judul lagu, Wink
- **Internet** — Cloudflare, convert config, Perplexity, cek tri, lacak paket, translate, carbon
- **Stalk** — GitHub, Roblox, TikTok, profil
- **Group** — buka/tutup grup, add/kick/promote/demote, hidetag, statistik grup
- **Info** — menu, ping, Enka/Genshin, cek ganda
- **Owner** — AI agent, backup/push GitHub, file manager, exec/eval, kelola user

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

## Perintah

Prefix default: `/` — contoh `/menu`.

| Kategori | Perintah utama |
|:---|:---|
| Downloader | `ytmp3` `ytmp4` `play` `tt` `twitter` `pinterest` `spotify` `mediafire` `xhs` |
| Maker | `sticker` `sa` `brat` `qc` `ccgen` |
| Tools | `fetch` `rvo` `tourl` `upscale` `whatmusic` `wink` |
| Internet | `cf` `convert` `pplx` `tricheck` `resi` `translate` `carbon` |
| Stalk | `ghstalk` `robloxstalk` `ttstalk` `stalk` |
| Group | `group` `hidetag` `statsgc` |
| Info | `menu` `ping` `enka` `cekganda` |
| User | `register` `cekreg` |
| Owner | `ai` `backup` `push` `server` `userlist` `file` |

`/menu` menampilkan daftar lengkap beserta alias.

## Sesi & Database

- `src/database/database.json` adalah **sesi login** — jangan dihapus sembarangan.
- Backup rutin:
  ```bash
  cp src/database/database.json src/database/database.json.bak
  ```
- Hapus file itu **hanya** jika ingin pairing ulang.

## Troubleshooting

| Masalah | Solusi |
|:---|:---|
| `500` / `Stream Errored (ack)` | Normal, bot reconnect otomatis |
| `No matching sessions` / `Bad MAC` | Biasanya echo device sendiri; tidak fatal, log diringkas otomatis |
| `401 loggedOut` | Sesi dicabut — hapus `database.json`, pairing ulang |
| `440 connectionReplaced` | Ada instance lain; jalankan satu bot saja |
| Sticker gagal | Pastikan `ffmpeg` terpasang |
| Start ditolak `bot.lock` | `pkill -f "src/main.js"` lalu start lagi |

## Lisensi

Apache-2.0 © [RyharDev](https://github.com/ryhardiyan)
