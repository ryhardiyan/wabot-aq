<div align="center">

# 💬 MyWa-Luoyisse

### WhatsApp Bot • Baileys • Node.js • Plugin Modular

<p>
  <img alt="Version" src="https://img.shields.io/badge/version-11.0.0-7C3AED?style=for-the-badge&logo=semantic-release&logoColor=white">
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-20%20%7C%2022%20%7C%2024-339933?style=for-the-badge&logo=node.js&logoColor=white">
  <img alt="Baileys" src="https://img.shields.io/badge/Baileys-6.7.x-25D366?style=for-the-badge&logo=whatsapp&logoColor=white">
  <img alt="License" src="https://img.shields.io/badge/License-Apache--2.0-F59E0B?style=for-the-badge&logo=apache&logoColor=white">
</p>

<p>
  <img alt="Ubuntu" src="https://img.shields.io/badge/Ubuntu-22.04%20%7C%2024.04-E95420?style=for-the-badge&logo=ubuntu&logoColor=white">
  <img alt="VPS" src="https://img.shields.io/badge/VPS-Ready-0EA5E9?style=for-the-badge&logo=linux&logoColor=white">
  <img alt="PM2" src="https://img.shields.io/badge/PM2-Process%20Manager-2B037A?style=for-the-badge&logo=pm2&logoColor=white">
  <img alt="JSON DB" src="https://img.shields.io/badge/Storage-JSON%20File-EC4899?style=for-the-badge&logo=json&logoColor=white">
</p>

<p>
  <img alt="Plugins" src="https://img.shields.io/badge/Plugins-49%20Loaded-22C55E?style=flat-square">
  <img alt="Language" src="https://img.shields.io/badge/Language-Indonesia-DC2626?style=flat-square">
  <img alt="Status" src="https://img.shields.io/badge/Status-Maintained-06B6D4?style=flat-square">
  <img alt="PRs" src="https://img.shields.io/badge/PRs-Welcome-8B5CF6?style=flat-square">
</p>

**Bot WhatsApp berbasis Baileys dengan sistem plugin modular, penyimpanan JSON, pairing code, dan dukungan multi-fitur untuk kebutuhan grup maupun pribadi.**

</div>

---

> [!IMPORTANT]
> File `.env` dan database sesi WhatsApp **tidak** disimpan di repository (sudah diabaikan `.gitignore`). Gunakan `.env.example` sebagai template, lalu salin menjadi `.env` di server. Jangan pernah membagikan isi `.env`, `database.json`, atau token apa pun kepada orang lain.

> [!WARNING]
> Gunakan bot secara bijak. Spam, broadcast massal, scraping berlebihan, dan aktivitas yang melanggar ketentuan WhatsApp dapat menyebabkan nomor dibanned. Risiko penggunaan sepenuhnya menjadi tanggung jawab pemilik nomor.

---

## 📚 Daftar Isi

| No | Bagian | No | Bagian |
|---:|:---||---:|:---|
| 1 | [Tentang Bot](#-tentang-bot) | 9 | [Menjalankan Bot](#-menjalankan-bot) |
| 2 | [Fitur Utama](#-fitur-utama) | 10 | [Pairing Code](#-pairing-code) |
| 3 | [Arsitektur](#-arsitektur) | 11 | [Struktur Project](#-struktur-project) |
| 4 | [Spesifikasi VPS](#-spesifikasi-vps) | 12 | [Database](#-database) |
| 5 | [Persiapan Sistem](#-persiapan-sistem) | 13 | [Troubleshooting](#-troubleshooting) |
| 6 | [Instalasi di VPS Linux](#-instalasi-di-vps-linux) | 14 | [Update Bot](#-update-bot) |
| 7 | [Instalasi di Windows RDP](#-instalasi-di-windows-rdp) | 15 | [Keamanan](#-keamanan) |
| 8 | [Konfigurasi .env](#-konfigurasi-env) | 16 | [Lisensi & Kredit](#-lisensi--kredit) |

---

## 🌟 Tentang Bot

**MyWa-Luoyisse** adalah bot WhatsApp yang dibangun menggunakan:

- 🟢 **Node.js** — runtime JavaScript modern
- 💚 **Baileys** — library WhatsApp Web multi-device
- 🧩 **Plugin System** — fitur dipisah per file agar mudah dikembangkan
- 🗂️ **JSON Storage** — tidak membutuhkan MySQL, MongoDB, atau SQLite
- 🔐 **Pairing Code** — login tanpa scan QR
- 🎨 **Canvas & FFmpeg** — pembuatan sticker, kartu, dan manipulasi media

Bot ini dirancang untuk berjalan 24 jam di **VPS**, **RDP**, **Pterodactyl Panel**, atau komputer pribadi.

<div align="center">

```text
┌──────────────────────────────────────────────┐
│  WhatsApp  ──►  Baileys  ──►  Handler          │
│                                  │            │
│                                  ▼            │
│                            Plugin Manager     │
│                                  │            │
│          ┌───────────┬───────────┼───────────┐│
│          ▼           ▼           ▼           ▼│
│      Downloader    Group       Maker       Tools│
└──────────────────────────────────────────────┘
```

</div>

---

## ✨ Fitur Utama

<div align="center">

| Kategori | Warna | Contoh Fitur |
|:---|:---:|:---|
| ⬇️ **Downloader** | 🟦 | TikTok, YouTube, Spotify, Twitter/X, Pinterest, MediaFire, XiaoHongShu |
| 👥 **Group** | 🟩 | Hidetag, setting grup, statistik grup |
| ℹ️ **Info** | 🟨 | Menu, ping, cek ganda, enka |
| 🌐 **Internet** | 🟦 | Cloudflare, translate, track paket, carbon, Perplexity, ThreeCheck |
| 🎨 **Maker** | 🟪 | Sticker, audio sticker, Brat, QC, card generator |
| 👑 **Owner** | 🟥 | AI Agent (root), backup ZIP, push GitHub, eval, exec, file manager, user manager, group status |
| 🔎 **Stalk** | 🟧 | GitHub, Roblox, TikTok, kontak, profil |
| 🛠️ **Tools** | 🟦 | Upload, fetch, HD video, upscale, view-once, whatmusic |
| 👤 **User** | 🟩 | Registrasi user, verifikasi kontak Google |

</div>

### 🧩 Detail Fitur

<details>
<summary><b>⬇️ Downloader & Media</b></summary>

- Download video TikTok tanpa watermark
- Download audio/video YouTube
- YouTube Play
- Spotify download
- Twitter/X media download
- Pinterest image/video
- MediaFire downloader
- XiaoHongShu downloader
- Konversi media
- Upload media ke URL
- Upload media ke GitHub

</details>

<details>
<summary><b>👥 Group Management</b></summary>

- Hidetag seluruh member
- Buka/tutup grup
- Anti-link dan pengaturan grup
- Statistik aktivitas grup
- Group status
- Manajemen member

</details>

<details>
<summary><b>🎨 Maker & Sticker</b></summary>

- Image/video ke sticker WebP
- Sticker dengan metadata pack & author
- Audio sticker dari video MP4 (`/sa`, min. 5 detik)
- Brat sticker
- Quote card / QC
- Card generator
- Upscale gambar
- HD video

</details>

<details>
<summary><b>🌐 Internet & Utility</b></summary>

- Translate teks
- Track paket
- Cloudflare management
- Carbon code image
- Perplexity AI
- ThreeCheck nomor
- Fetch URL
- Read view-once
- What music / identify song

</details>

<details>
<summary><b>👑 Owner & User</b></summary>

- Evaluasi kode JavaScript
- Exec command
- File manager
- AI Agent dengan akses root VPS (`/ai`)
- Backup ZIP seluruh project ke PM owner (`/backup`)
- Commit & push otomatis ke GitHub (`/push`)
- User management
- Registrasi user
- Verifikasi Google Contacts (opsional)
- Deposit & order stars

</details>

---

## 🏗️ Arsitektur

```mermaid
flowchart TD
    A[WhatsApp Server] -->|WebSocket| B[Baileys Socket]
    B --> C[Connection Manager]
    B --> D[Message Handler]
    C -->|reconnect / pairing| B
    D --> E[Plugin Manager]
    E --> F[Downloader]
    E --> G[Group]
    E --> H[Maker]
    E --> I[Internet]
    E --> J[Owner]
    E --> K[Stalk]
    E --> L[Tools]
    E --> M[User]
    D --> N[(JSON Database)]
    N --> N1[database.json]
    N --> N2[users.json]
    N --> N3[lid-pn.json]
```

### 🔄 Alur Koneksi

```mermaid
sequenceDiagram
    participant Bot
    participant WA as WhatsApp
    participant User as Nomor Bot

    Bot->>WA: Buka WebSocket
    WA-->>Bot: Event QR / siap pairing
    Bot->>WA: requestPairingCode()
    WA-->>Bot: Kode pairing
    Bot-->>User: Tampilkan kode di terminal
    User->>WA: Masukkan kode di Linked Devices
    WA-->>Bot: pair-success
    Bot->>WA: Reconnect dengan credentials baru
    WA-->>Bot: Connection open ✅
```

---

## 💻 Spesifikasi VPS

<div align="center">

| Komponen | 🟡 Minimal | 🟢 Rekomendasi | 🔵 Produksi |
|:---|:---:|:---:|:---:|
| **CPU** | 1 vCPU | 2 vCPU | 2–4 vCPU |
| **RAM** | 1 GB | 2 GB | 4 GB |
| **Disk** | 10 GB | 20 GB SSD | 40 GB NVMe |
| **Bandwidth** | 1 Mbps | 10 Mbps | 100 Mbps |
| **OS** | Ubuntu 22.04 | Ubuntu 24.04 | Ubuntu 24.04 LTS |
| **Node.js** | 20 LTS | 22 LTS | 22 / 24 |
| **Arsitektur** | 64-bit | 64-bit | 64-bit |

</div>

> [!TIP]
> Untuk bot yang hanya melayani beberapa grup, **1 vCPU / 1 GB RAM** sudah cukup. Gunakan **2 GB RAM** jika sering memproses video, sticker, atau canvas dalam jumlah banyak.

### 📦 Perangkat Lunak Wajib

| Tools | Fungsi | Versi Disarankan |
|:---|:---|:---|
| **Node.js** | Runtime bot | 20 / 22 LTS |
| **npm** | Install dependency | Bawaan Node.js |
| **Git** | Clone & update repo | Terbaru |
| **FFmpeg** | Sticker & video | 5.x / 6.x / 7.x |
| **build-essential** | Build native module | Terbaru |
| **Python 3** | Build helper | 3.10+ |
| **curl** | Download installer | Terbaru |
| **PM2** | Menjaga bot tetap hidup | Terbaru |

---

## 🧰 Persiapan Sistem

### 🐧 Ubuntu / Debian

```bash
sudo apt update && sudo apt upgrade -y

sudo apt install -y \
  git curl wget ffmpeg build-essential python3 \
  ca-certificates gnupg unzip nano htop
```

Cek instalasi:

```bash
git --version
ffmpeg -version
python3 --version
```

### 🪟 Windows RDP

Install melalui **PowerShell sebagai Administrator**:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install Gyan.FFmpeg
```

Atau download manual:

- Node.js: <https://nodejs.org/>
- Git: <https://git-scm.com/download/win>
- FFmpeg: <https://www.gyan.dev/ffmpeg/builds/>

Pastikan `ffmpeg` bisa dipanggil:

```powershell
ffmpeg -version
```

---

## 🚀 Instalasi di VPS Linux

### 1️⃣ Update Sistem

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git curl ffmpeg build-essential python3
```

### 2️⃣ Install Node.js via NVM

> [!NOTE]
> Disarankan memakai **NVM** agar versi Node.js mudah diganti dan tidak bentrok dengan paket bawaan Ubuntu.

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
source ~/.bashrc
```

Install Node.js LTS:

```bash
nvm install 22
nvm use 22
nvm alias default 22
```

Verifikasi:

```bash
node -v
npm -v
```

Contoh output:

```text
v22.x.x
10.x.x
```

### 3️⃣ Clone Repository

Karena repository **private**, gunakan Personal Access Token (PAT):

```bash
cd ~
git clone https://github.com/ryhardiyan/wabot-aq.git
cd wabot-aq
```

Jika diminta password, masukkan **GitHub Personal Access Token**, bukan password akun.

### 4️⃣ Install Dependency

```bash
npm install
```

Atau jika `package-lock.json` tersedia:

```bash
npm ci
```

> [!TIP]
> Jika muncul error saat build native module, install ulang build tools:
> ```bash
> sudo apt install -y build-essential python3
> npm rebuild
> ```

### 5️⃣ Konfigurasi `.env`

Salin template `.env.example` menjadi `.env`, lalu sesuaikan nilainya:

```bash
cp .env.example .env
nano .env
```

Minimal yang wajib diperiksa:

```env
OWNERS=["LID_OWNER"]
PAIRING_NUMBER=628xxxxxxxxxx
PAIRING_CODE=
```

Simpan dengan `CTRL + O`, lalu `CTRL + X`.

### 6️⃣ Jalankan Bot

```bash
npm start
```

Jika berhasil, terminal akan menampilkan:

```text
INFO: Baileys version loaded
INFO: Plugins loaded
    success : 49
    failed  : 0

========================================
  YOUR PAIRING CODE: XXXX-XXXX
========================================
```

### 7️⃣ Jalankan 24 Jam dengan PM2

```bash
sudo npm install -g pm2

pm2 start src/main.js --name luoyisse-bot
pm2 save
pm2 startup
```

Ikuti perintah `pm2 startup` yang muncul, lalu:

```bash
pm2 status
pm2 logs luoyisse-bot
pm2 restart luoyisse-bot
```

### 8️⃣ Opsional: Systemd Service

Buat file service:

```bash
sudo nano /etc/systemd/system/luoyisse-bot.service
```

Isi:

```ini
[Unit]
Description=Luoyisse WhatsApp Bot
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/root/wabot-aq
ExecStart=/root/.nvm/versions/node/v22.*/bin/node /root/wabot-aq/src/main.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

Aktifkan:

```bash
sudo systemctl daemon-reload
sudo systemctl enable luoyisse-bot
sudo systemctl start luoyisse-bot
sudo systemctl status luoyisse-bot
```

---

## 🪟 Instalasi di Windows RDP

### 1️⃣ Install Tools

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
winget install Gyan.FFmpeg
```

Tutup dan buka ulang PowerShell, lalu cek:

```powershell
node -v
npm -v
git --version
ffmpeg -version
```

### 2️⃣ Clone Repository

```powershell
cd C:\
git clone https://github.com/ryhardiyan/wabot-aq.git
cd wabot-aq
```

### 3️⃣ Install Dependency

```powershell
npm install
```

### 4️⃣ Konfigurasi `.env`

```powershell
Copy-Item .env.example .env
notepad .env
```

Sesuaikan `PAIRING_NUMBER`, `OWNERS`, dan konfigurasi lain.

### 5️⃣ Jalankan Bot

```powershell
npm start
```

### 6️⃣ Agar Tetap Hidup Setelah RDP Ditutup

Gunakan **PM2**:

```powershell
npm install -g pm2
pm2 start src/main.js --name luoyisse-bot
pm2 save
```

Atau gunakan **NSSM** / **Task Scheduler** untuk menjalankan `node src/main.js` otomatis saat Windows menyala.

> [!WARNING]
> Jika RDP dimatikan, proses yang berjalan di sesi RDP bisa ikut berhenti. Gunakan PM2, NSSM, atau Windows Service agar bot tetap berjalan.

---

## ⚙️ Konfigurasi `.env`

<div align="center">

| Variabel | Wajib | Contoh | Keterangan |
|:---|:---:|:---|:---|
| `OWNERS` | ✅ | `["123456789"]` | Daftar LID owner, format JSON array |
| `OWNER_NUMBER` | ✅ | `628xxxxxxxxxx` | Nomor owner utama |
| `PAIRING_NUMBER` | ✅ | `628xxxxxxxxxx` | Nomor WhatsApp bot, tanpa `+` |
| `PAIRING_CODE` | ❌ | `LUOYISSE` | Kode kustom 8 karakter; kosongkan untuk acak |
| `WATERMARK` | ❌ | `Luoyisse` | Watermark pesan |
| `AUTHOR` | ❌ | `RyharDev` | Nama author bot |
| `STICKPACK` | ❌ | `Luoyisse` | Nama pack sticker |
| `STICKAUTH` | ❌ | `Luoyisse` | Author sticker |
| `THUMBNAIL_URL` | ❌ | `https://...` | Thumbnail default |
| `SELF` | ❌ | `false` | Mode self / hanya owner |
| `LOG_LEVEL` | ❌ | `info` | Level log bot |
| `BAILEYS_LOG_LEVEL` | ❌ | `error` | Level log Baileys |
| `GITHUB_TOKEN` | ❌ | `ghp_...` | Token untuk `/push` & upload GitHub |
| `GITHUB_USERNAME` | ❌ | `ryhardiyan` | Username GitHub untuk `/push` |
| `GITHUB_REPO` | ❌ | `ryhardiyan/wabot-aq` | Repository tujuan `/push` |
| `GIT_EMAIL` | ❌ | `ryhardev@gmail.com` | Email commit Git |
| `GITHUB_BRANCH` | ❌ | `main` | Branch tujuan push |
| `GOOGLE_CLIENT_ID` | ❌ | `...` | Google Contacts API |
| `GOOGLE_CLIENT_SECRET` | ❌ | `...` | Google Contacts API |
| `GOOGLE_REFRESH_TOKEN` | ❌ | `...` | Google Contacts API |
| `AI_TIMEOUT_MS` | ❌ | `900000` | Batas tunggu AI Agent (default 15 menit) |

</div>

> [!CAUTION]
> `PAIRING_NUMBER` harus berupa digit saja. Jangan memakai `+`, spasi, tanda kurung, atau strip.
>
> Contoh benar: `6281234567890`
>
> Contoh salah: `+62 812-3456-7890`

### 🔑 Format `OWNERS`

```env
OWNERS=["110484275654729","987654321098765"]
```

Gunakan **LID**, bukan nomor telepon biasa, jika bot meminta format LID.

---

## ▶️ Menjalankan Bot

### Mode Langsung

```bash
npm start
```

### Mode Development

```bash
node src/main.js
```

### Mode PM2 (disarankan untuk 24/7)

```bash
pm2 start ecosystem.config.cjs
pm2 logs luoyisse-bot
pm2 restart luoyisse-bot
pm2 stop luoyisse-bot
pm2 delete luoyisse-bot
pm2 save && pm2 startup   # agar otomatis hidup lagi setelah VPS reboot
```

`ecosystem.config.cjs` sudah mengatur:

- `--max-old-space-size=448` supaya tidak OOM di RAM 1 GB
- `max_memory_restart` 600 MB
- restart otomatis dengan backoff kalau proses mati

### Mode Supervisor Tanpa PM2

Kalau PM2 tidak mau dipasang, pakai loop supervisor bawaan:

```bash
npm run start:prod
# atau
bash scripts/run-forever.sh
```

Script ini menjalankan ulang bot otomatis setiap kali proses berhenti, dengan heap
dibatasi lewat `NODE_HEAP_MB` (default 448 MB).

### Cek Status

```bash
pm2 status
```

### Lihat Log

```bash
pm2 logs luoyisse-bot --lines 100
```

---

## 📱 Pairing Code

1. Jalankan bot:

   ```bash
   npm start
   ```

2. Tunggu sampai muncul:

   ```text
   ========================================
     YOUR PAIRING CODE: XXXX-XXXX
   ========================================
   ```

3. Buka WhatsApp di HP nomor bot.

4. Masuk ke:

   ```text
   Settings → Linked Devices → Link a Device
   ```

5. Pilih:

   ```text
   Link with phone number instead
   ```

6. Masukkan kode pairing.

7. Tunggu hingga terminal menampilkan:

   ```text
   Connected successfully!
   ```

> [!NOTE]
> Jika `PAIRING_CODE` kosong, bot akan membuat kode acak. Jika memakai kode kustom, gunakan **8 karakter alfanumerik uppercase**, contoh: `LUOYISSE`.

> [!TIP]
> Jika pairing gagal terus, hapus sesi lama lalu ulangi:
> ```bash
> rm -f src/database/database.json
> npm start
> ```

---

## 🤖 AI Agent (`/ai`)

Fitur **khusus owner** untuk menyuruh AI mengerjakan tugas langsung di VPS.

### Konfigurasi

API URL, model, dan key dibaca otomatis dari:

```text
/root/.config/opencode/opencode.json
```

Urutan pencarian:

1. `OPENCODE_CONFIG` (jika diisi)
2. `~/.config/opencode/opencode.json`
3. `./opencode.json`

Contoh struktur:

```json
{
  "providers": {
    "member": {
      "settings": {
        "baseURL": "https://ai.toolwiz.id/v1",
        "apiKey": "xxxxxxxx"
      },
      "models": {
        "deepseek-v4.1-flash-unli": {
          "modelID": "member/deepseek-v4.1-flash-unli"
        }
      }
    }
  }
}
```

### Perintah

```text
/ai <perintah>
/ai -info       # lihat model, endpoint, dan konfigurasi aktif
/ai -reset      # hapus memori percakapan di chat ini
/ai -delete     # hapus seluruh database src/database/ai.json
```

Contoh:

```text
/ai cek proses node, kalau mati hidupkan pakai pm2
/ai baca src/main.js lalu jelaskan alurnya
/ai buat file /root/test.txt isinya hello
/ai hapus folder /root/tmp-lama
```

### Kemampuan

Dengan akses **root penuh**, AI dapat:

| Tool | Fungsi |
|:---|:---|
| `shell` | Menjalankan perintah bash di VPS |
| `read_file` | Membaca file |
| `write_file` | Membuat / menimpa file |
| `edit_file` | Mengedit teks tertentu |
| `list_dir` | Melihat isi folder |
| `delete_path` | Menghapus file / folder |

### Memori

Riwayat percakapan disimpan di:

```text
src/database/ai.json
```

`/ai -delete` akan menghapus file tersebut. `/ai -reset` hanya menghapus memori chat yang sedang dipakai.

> [!CAUTION]
> Fitur ini memberi AI akses **root penuh** ke VPS. Hanya owner yang dapat mengaksesnya. Pastikan repository dan nomor owner aman.
>
> Model AI bisa lambat merespons. Bot menunggu hingga **15 menit** secara default. Ubah dengan:
> ```env
> AI_TIMEOUT_MS=900000
> ```

---

## 📦 Backup & Push GitHub

Dua fitur khusus owner untuk menjaga project tetap aman.

### `/backup`

Membuat file **ZIP seluruh project** lalu mengirimkannya ke **PM owner**.

```text
/backup
```

Yang ikut dibackup:

- ✅ Seluruh source `src/`
- ✅ `.env`
- ✅ `src/database/*.json`
- ✅ `scripts/`
- ✅ `package.json`, `package-lock.json`, `README.md`
- ❌ `node_modules/` (dikecualikan)
- ❌ `.git/` (dikecualikan)
- ❌ file `*.zip` dan `*.log`

File ZIP disimpan sementara di:

```text
/tmp/wabot-aq-backups/
```

Setelah terkirim, file ZIP otomatis dihapus dari server.

### `/push`

Commit semua perubahan lalu push otomatis ke GitHub.

```text
/push
```

Konfigurasi di `.env`:

```env
GITHUB_TOKEN=ghp_xxxxxxxx
GITHUB_USERNAME=ryhardiyan
GITHUB_REPO=ryhardiyan/wabot-aq
GIT_EMAIL=ryhardev@gmail.com
GITHUB_BRANCH=main
```

Perilaku:

- `git add -A`
- `.env` dan database JSON di `src/database/` tidak pernah ikut di-commit (otomatis di-untrack)
- Commit otomatis dengan pesan waktu
- Push ke branch `main`
- Kalau remote sudah berubah, otomatis `fetch` + `rebase` lalu push ulang
- Kalau rebase konflik, bot membatalkan rebase dan melaporkan error
- Kalau tidak ada perubahan, bot membalas **up-to-date**

> [!WARNING]
> `.env` dan database sesi WhatsApp sudah diabaikan `.gitignore`, jadi `/push` hanya mengunggah kode. Pastikan tetap tidak membagikan isi `.env` atau `database.json` secara manual.

---

## 🗂️ Struktur Project

```text
wabot-aq/
├── 📁 scripts/
│   └── google-refresh-token.mjs      # Generator Google Refresh Token
├── 📁 src/
│   ├── 📁 database/                  # Database JSON bot
│   │   ├── database.json             # Sesi WhatsApp
│   │   ├── users.json                # Data user
│   │   ├── lid-pn.json               # Mapping LID ↔ PN
│   │   ├── group-stats.json          # Statistik chat grup
│   │   ├── ai.json                   # Memori AI Agent
│   │   ├── userConfig.json           # Config Cloudflare (otomatis)
│   │   └── sharedAccess.json         # Shared access (otomatis)
│   ├── 📁 lib/
│   │   ├── 📁 core/
│   │   │   ├── 📁 auth/              # Auth state JSON
│   │   │   ├── connection.js         # Reconnect & lifecycle
│   │   │   ├── socket.js             # Wrapper Baileys
│   │   │   └── ...
│   │   ├── googleContacts.js         # Google People API
│   │   ├── groupStats.js             # Statistik chat grup
│   │   ├── lidResolver.js            # Resolver LID/PN
│   │   ├── sticker.js                # FFmpeg sticker
│   │   └── userDb.js                 # User database
│   ├── 📁 plugins/                   # 49 plugin
│   │   ├── downloader/
│   │   ├── group/
│   │   ├── info/
│   │   ├── internet/
│   │   ├── maker/
│   │   ├── owner/
│   │   ├── stalk/
│   │   ├── tools/
│   │   └── user/
│   ├── config.js
│   ├── handler.js
│   └── main.js
├── .env                              # Konfigurasi lokal (diabaikan git)
├── .env.example                      # Template konfigurasi
├── .gitignore
├── package.json
├── package-lock.json
└── README.md
```

### 🧩 Menambah Plugin Baru

1. Buat file di `src/plugins/<kategori>/<nama-plugin>.js`.
2. Export `default` dengan struktur plugin yang digunakan bot.
3. Restart bot atau gunakan fitur reload plugin.
4. Pastikan tidak ada error saat `Plugins loaded`.

---

## 🗄️ Database

Bot ini **tidak memakai MySQL, MongoDB, PostgreSQL, atau SQLite**. Semua data disimpan sebagai **file JSON**.

<div align="center">

| File | Isi | Pengelola |
|:---|:---|:---|
| `src/database/database.json` | Sesi WhatsApp (`creds` + Signal keys) | `src/lib/core/auth/` |
| `src/database/users.json` | User, `jidMap`, `lidMap` | `src/lib/userDb.js` |
| `src/database/lid-pn.json` | Mapping LID ↔ nomor telepon | `src/lib/lidResolver.js` |
| `src/database/group-stats.json` | Statistik chat per grup untuk `.statsgc` | `src/lib/groupStats.js` |
| `src/database/ai.json` | Memori percakapan AI Agent | `owner-ai.js` |
| `src/database/userConfig.json` | Config plugin Cloudflare | `internet-cloudflare.js` |
| `src/database/sharedAccess.json` | Shared access Cloudflare | `internet-cloudflare.js` |

</div>

> [!NOTE]
> `database.json` adalah **sesi login**. Jika file ini dihapus, bot harus pairing ulang. Backup file ini sebelum menghapus.

### 💾 Backup Manual

```bash
cp src/database/database.json \
   src/database/database.json.bak-$(date +%Y%m%d-%H%M%S)
```

### ♻️ Reset Sesi

```bash
rm -f src/database/database.json
npm start
```

---

## 🔁 Stabilitas & Reconnect 24/7

### Kenapa dulu bot disconnect lalu minta pairing ulang?

Log seperti ini:

```text
WARN: Connection closed
    statusCode : 500
    error : Stream Errored (ack)
ERROR: Session invalid - please re-authenticate
```

Bukan berarti sesi benar-benar mati. Baileys memetakan **semua** `stream:error`
yang tidak membawa `code` (termasuk `<ack class="status" type="text">`) menjadi
`DisconnectReason.badSession` (`500`). Kode lama memperlakukan `500` sama seperti
`401 loggedOut`, yaitu berhenti total dan meminta pairing ulang. Padahal `ack`
adalah gangguan stream sementara dari server WhatsApp.

### Perbaikan yang sekarang dipakai

| Masalah lama | Perbaikan |
|:---|:---|
| `500` / `ack` dianggap sesi mati | `500` sekarang **reconnect otomatis**, akun tetap login |
| Signal session korup bikin `ack` berulang | Key `pre-key`/`session`/`sender-key` di-reset saat sesi terdeteksi korup, **creds tetap disimpan** (tanpa pairing ulang) |
| Setelah 6 percobaan berhenti permanen | Backoff eksponensial sampai 120 detik, **tidak pernah menyerah** |
| Cache signal key basi setelah reconnect | Cache dibersihkan setiap socket baru dibuat |
| Dua proses memakai `database.json` yang sama (`440`/`ack`) | `bot.lock` mencegah instance kedua start |
| Event `close` dari socket lama memicu loop | Event dari socket usang diabaikan |
| Reconnect menggantung (socket tidak pernah `open`) | Connect-guard 90 detik memaksa percobaan ulang |
| `unhandledRejection` mematikan proses | Hanya dicatat, bot tetap jalan |
| Queue pesan lama ikut terbawa ke socket baru | Queue dibuat per-socket |

Pairing ulang **hanya** diperlukan kalau muncul:

- `401 loggedOut` — sesi di-logout dari HP / kredensial dicabut
- `403 forbidden` — akun diblokir WhatsApp
- `database.json` rusak atau terhapus

### Rekomendasi hosting (VPS 1 vCPU / 1 GB)

```bash
# Tambah swap 1 GB agar tidak OOM saat ffmpeg/canvas bekerja
sudo fallocate -l 1G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

- Jalankan **satu instance saja** (`npm run start:prod` atau PM2). Jangan start
  dua kali di terminal berbeda — `440 connectionReplaced` dan `ack` akan muncul.
- Backdate/backup `src/database/database.json` secara berkala; file ini adalah
  sesi login, bukan sekadar cache.
- Set `BAILEYS_LOG_LEVEL=error` (sudah default di `.env`) agar log tidak membanjiri
  disk di VPS kecil.

---

## 🩺 Troubleshooting

<div align="center">

| Masalah | Penyebab | Solusi |
|:---|:---|:---|
| `Cannot find module` | Dependency/path salah | `npm install`, cek path import |
| `405 Connection Failure` | Versi WhatsApp Web kedaluwarsa | Update bot; bot memakai versi live |
| `408` / `Connection closed` | Koneksi terputus sementara | Normal, bot reconnect otomatis |
| `428` setelah pairing | Server meminta restart koneksi | Tunggu reconnect / restart bot |
| `500` / `Stream Errored (ack)` | Gangguan stream sementara, bukan sesi mati | Bot reconnect otomatis; tidak perlu pairing ulang |
| `440 connectionReplaced` | Ada instance/proses lain memakai sesi sama | Pastikan hanya satu bot berjalan (`ps aux \| grep node`) |
| `401 loggedOut` | Sesuai di-logout dari HP | Hapus `database.json`, pairing ulang |
| Pairing code tidak muncul | Nomor salah / sesi sudah registered | Cek `PAIRING_NUMBER`, hapus sesi |
| `ffmpeg: not found` | FFmpeg belum terpasang | `sudo apt install ffmpeg` |
| Sticker gagal | FFmpeg / WebP bermasalah | Cek `ffmpeg -version`, rebuild |
| Canvas error | Native module gagal | `npm rebuild @napi-rs/canvas` |
| Bot mati saat RDP ditutup | Proses ikut sesi RDP | Gunakan PM2 / NSSM / Service |
| Google Contacts gagal | Token tidak valid | Generate ulang via script |
| AI tidak merespons | Model lambat / key salah | Cek `/ai -info`, tunggu / perbaiki opencode.json |
| `EADDRINUSE` | Port dipakai proses lain | Hentikan proses lain / ganti port |

</div>

### 🔍 Cek Proses Node

```bash
ps aux | grep node
```

### 🔍 Cek Port

```bash
sudo ss -tulpn | grep node
```

### 🔍 Cek Log PM2

```bash
pm2 logs luoyisse-bot --lines 200
```

### 🔄 Regenerate Google Token

```bash
node scripts/google-refresh-token.mjs --write-env
pm2 restart luoyisse-bot
```

> [!IMPORTANT]
> `--write-env` hanya memperbarui `.env`. Bot **tetap harus di-restart** agar nilai baru terbaca.

---

## 🔄 Update Bot

```bash
cd ~/wabot-aq

git pull origin main
npm install
pm2 restart luoyisse-bot
```

Jika ada perubahan dependency:

```bash
npm ci
pm2 restart luoyisse-bot
```

> [!CAUTION]
> Backup dulu `src/database/` sebelum update besar:
> ```bash
> tar -czf backup-db-$(date +%F).tar.gz src/database
> ```

---

## 🔐 Keamanan

<div align="center">

| ✅ Lakukan | ❌ Jangan |
|:---|:---|
| Simpan repo tetap **private** | Membuat repo menjadi public |
| Ganti token jika bocor | Commit token ke repo public |
| Backup `.env` & database | Membagikan `database.json` |
| Gunakan HTTPS/SSH | Memakai password lemah |
| Batasi akses VPS | Membuka port tanpa perlu |

</div>

### 🛡️ Rekomendasi

- Gunakan **GitHub PAT** dengan scope minimal.
- Aktifkan **2FA** di GitHub.
- Jangan pernah mengirim isi `.env` ke chat publik.
- Rotasi `GITHUB_TOKEN`, `GOOGLE_CLIENT_SECRET`, dan `GOOGLE_REFRESH_TOKEN` secara berkala.
- Batasi akses SSH menggunakan key, bukan password.
- Aktifkan firewall:

```bash
sudo ufw allow OpenSSH
sudo ufw enable
sudo ufw status
```

---

## 🧪 Checklist Setelah Instalasi

- [ ] Node.js dan npm terpasang
- [ ] Git terpasang
- [ ] FFmpeg terpasang
- [ ] `npm install` selesai tanpa error
- [ ] `.env` sudah dikonfigurasi
- [ ] `PAIRING_NUMBER` benar
- [ ] Pairing berhasil
- [ ] Muncul `Connected successfully!`
- [ ] `Plugins loaded: 49, failed: 0`
- [ ] Bot merespons command
- [ ] PM2 aktif dan `pm2 save` sudah dijalankan

---

## 📄 Lisensi & Kredit

<div align="center">

**License:** Apache-2.0

**Author:** RyharDev

**Repository:** [ryhardiyan/wabot-aq](https://github.com/ryhardiyan/wabot-aq)

**Core:** [@whiskeysockets/baileys](https://github.com/WhiskeySockets/Baileys)

</div>

---

<div align="center">

### 💚 Terima kasih sudah menggunakan MyWa-Luoyisse

**Dibuat dengan ❤️ + ☕ + 🟢 Node.js**

<img alt="Footer" src="https://img.shields.io/badge/Keep%20Coding-Keep%20Growing-22C55E?style=for-the-badge&logo=github&logoColor=white">

</div>
# wabot-aq
