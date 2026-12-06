#!/usr/bin/env node
/**
 * @file Ambil GOOGLE_REFRESH_TOKEN dari OAuth Client (credentials.json)
 * @description Menjalankan alur OAuth2 "installed app" dan mencetak refresh token
 * yang siap ditempel ke .env bot.
 *
 * Pemakaian:
 *   node scripts/google-refresh-token.mjs                 # mode server lokal (port 8080)
 *   node scripts/google-refresh-token.mjs --port 3000
 *   node scripts/google-refresh-token.mjs --manual        # kalau browser & script beda perangkat
 *   node scripts/google-refresh-token.mjs --client-json ./credentials.json
 *   node scripts/google-refresh-token.mjs --write-env     # langsung tulis ke .env
 *
 * Tanpa --client-json, script mencari credentials.json / client_secret*.json
 * di folder kerja, atau memakai GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET dari .env.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { URL } from "node:url";

const SCOPE = "https://www.googleapis.com/auth/contacts";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(`--${name}`);
const getArg = (name, fallback = "") => {
    const idx = argv.indexOf(`--${name}`);
    return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : fallback;
};

const MANUAL = hasFlag("manual");
const WRITE_ENV = hasFlag("write-env");
const PORT = Number(getArg("port", "8080"));
const REDIRECT_URI = `http://localhost:${PORT}`;

/**
 * Baca client id/secret dari file JSON, .env, atau argumen
 * @returns {{ clientId: string, clientSecret: string }}
 */
function loadClient() {
    const explicit = getArg("client-json");
    const candidates = explicit
        ? [explicit]
        : [
              "credentials.json",
              ...fs
                  .readdirSync(".", { withFileTypes: true })
                  .filter((d) => d.isFile() && /^client_secret.*\.json$/i.test(d.name))
                  .map((d) => d.name),
          ];

    for (const file of candidates) {
        try {
            if (!file || !fs.existsSync(file)) continue;
            const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
            const conf = parsed.installed || parsed.web || parsed;
            if (conf?.client_id && conf?.client_secret) {
                return { clientId: conf.client_id, clientSecret: conf.client_secret, source: file };
            }
        } catch {
            // lanjut ke sumber berikutnya
        }
    }

    const envId = process.env.GOOGLE_CLIENT_ID || "";
    const envSecret = process.env.GOOGLE_CLIENT_SECRET || "";
    if (envId && envSecret) return { clientId: envId, clientSecret: envSecret, source: ".env" };

    // Fallback: baca langsung file .env (script tidak memuat dotenv)
    try {
        if (fs.existsSync(".env")) {
            const env = {};
            for (const line of fs.readFileSync(".env", "utf-8").split(/\r?\n/)) {
                const trimmed = line.trim();
                if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
                const idx = trimmed.indexOf("=");
                env[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
            }
            if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
                return { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET, source: ".env (file)" };
            }
        }
    } catch {
        // abaikan
    }

    throw new Error(
        "Client ID/Secret tidak ditemukan. Letakkan credentials.json di folder ini, " +
            "atau jalankan dengan --client-json <file>, atau isi GOOGLE_CLIENT_ID & GOOGLE_CLIENT_SECRET di .env"
    );
}

/**
 * Tukar authorization code menjadi refresh token
 * @param {{ clientId: string, clientSecret: string }} client
 * @param {string} code
 * @returns {Promise<Object>}
 */
async function exchangeCode(client, code) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: client.clientId,
            client_secret: client.clientSecret,
            code,
            grant_type: "authorization_code",
            redirect_uri: REDIRECT_URI,
        }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
        const err = data.error_description || data.error || `HTTP ${res.status}`;
        throw new Error(`Gagal menukar code: ${err}`);
    }
    return data;
}

/**
 * Uji token dengan memanggil Google People API
 * @param {string} accessToken
 * @returns {Promise<string>} ringkasan hasil
 */
async function verifyToken(accessToken) {
    const res = await fetch(
        "https://people.googleapis.com/v1/people/me/connections?pageSize=1&personFields=names",
        { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return `People API menolak token: ${data?.error?.message || res.status}`;
    const total = data.totalPeople ?? data.totalItems ?? 0;
    const sample = data.connections?.[0]?.names?.[0]?.displayName || "";
    return `People API OK — ${total} kontak terbaca${sample ? ` (contoh: ${sample})` : ""}`;
}

/**
 * Tulis nilai ke .env (ganti baris yang ada, tambahkan jika belum ada)
 * @param {Record<string,string>} values
 */
function writeEnv(values) {
    const envPath = path.resolve(".env");
    let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf-8") : "";

    for (const [key, value] of Object.entries(values)) {
        if (!value) continue;
        const line = `${key}=${value}`;
        const re = new RegExp(`^${key}=.*$`, "m");
        if (re.test(content)) content = content.replace(re, line);
        else content = `${content.replace(/\s*$/, "")}\n${line}\n`;
    }

    fs.writeFileSync(envPath, content, "utf-8");
    console.log(`\n✅ Ditulis ke ${envPath}`);
}

/**
 * Jalankan server callback lokal dan tunggu authorization code
 * @param {string} authUrl
 * @returns {Promise<string>}
 */
function waitForCallback(authUrl) {
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            try {
                const url = new URL(req.url, `http://localhost:${PORT}`);
                const code = url.searchParams.get("code");
                const error = url.searchParams.get("error");

                if (error) {
                    res.writeHead(400, { "Content-Type": "text/plain" });
                    res.end(`OAuth error: ${error}`);
                    cleanup();
                    reject(new Error(`OAuth ditolak: ${error}`));
                    return;
                }

                if (!code) {
                    res.writeHead(400, { "Content-Type": "text/plain" });
                    res.end("Kode tidak ditemukan.");
                    return;
                }

                res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
                res.end("<h2>Berhasil! Kembali ke terminal.</h2>");
                cleanup();
                resolve(code);
            } catch (e) {
                cleanup();
                reject(e);
            }
        });

        const cleanup = () => {
            clearTimeout(timer);
            server.close();
        };

        const timer = setTimeout(() => {
            cleanup();
            reject(new Error("Timeout menunggu callback (5 menit)."));
        }, 5 * 60 * 1000);
        timer.unref?.();

        server.on("error", (e) => {
            if (e.code === "EADDRINUSE") {
                reject(new Error(`Port ${PORT} sedang dipakai. Coba --port 3000 atau --manual.`));
            } else {
                reject(e);
            }
        });

        server.listen(PORT, "127.0.0.1", () => {
            console.log(`\n1) Buka URL berikut di browser:\n\n${authUrl}\n`);
            console.log(`2) Setujui akses. Browser akan diarahkan ke ${REDIRECT_URI}?code=...`);
            console.log("3) Jangan tutup terminal ini sampai muncul pesan 'Berhasil'.\n");
        });
    });
}

/**
 * Mode --verify: tukar refresh token di .env menjadi access token lalu uji People API
 */
async function verifyOnly() {
    const client = loadClient();

    let refresh = process.env.GOOGLE_REFRESH_TOKEN || "";
    if (!refresh && fs.existsSync(".env")) {
        for (const line of fs.readFileSync(".env", "utf-8").split(/\r?\n/)) {
            const trimmed = line.trim();
            if (trimmed.startsWith("GOOGLE_REFRESH_TOKEN=")) {
                refresh = trimmed.slice(trimmed.indexOf("=") + 1).trim().replace(/^["']|["']$/g, "");
                break;
            }
        }
    }
    if (!refresh) throw new Error("GOOGLE_REFRESH_TOKEN tidak ditemukan di .env");

    const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            client_id: client.clientId,
            client_secret: client.clientSecret,
            refresh_token: refresh,
            grant_type: "refresh_token",
        }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
        throw new Error(`OAuth gagal: ${data.error_description || data.error || `HTTP ${res.status}`}`);
    }

    console.log("✅ Refresh token valid, access token didapat.");
    console.log(`🔎 ${await verifyToken(data.access_token)}`);
}

async function main() {
    if (hasFlag("verify")) return verifyOnly();

    const client = loadClient();
    console.log(`🔑 Client source : ${client.source}`);
    console.log(`   Client ID    : ${client.clientId}`);

    const authUrl =
        `${AUTH_URL}?` +
        new URLSearchParams({
            client_id: client.clientId,
            redirect_uri: REDIRECT_URI,
            response_type: "code",
            scope: SCOPE,
            access_type: "offline",
            prompt: "consent",
        }).toString();

    let code;
    if (MANUAL) {
        console.log(`\n1) Buka URL ini di browser (boleh di perangkat lain):\n\n${authUrl}\n`);
        console.log("2) Setujui akses. Setelah redirect, salin SELURUH URL dari address bar\n   (contoh: http://localhost:8080/?code=4/0Ab...&scope=...).\n");

        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        const answer = (await rl.question("Tempel URL atau code di sini: ")).trim();
        rl.close();

        if (answer.includes("code=")) {
            try {
                code = new URL(answer).searchParams.get("code");
            } catch {
                code = answer.split("code=")[1]?.split("&")[0] || "";
            }
        } else {
            code = answer;
        }
    } else {
        code = await waitForCallback(authUrl);
    }

    if (!code) throw new Error("Authorization code kosong.");

    console.log("\n⏳ Menukar code menjadi token...");
    const token = await exchangeCode(client, code);

    console.log(`\n🔎 ${await verifyToken(token.access_token)}`);

    if (token.refresh_token) {
        console.log("\n✅ REFRESH TOKEN berhasil dibuat:\n");
        console.log(`GOOGLE_REFRESH_TOKEN=${token.refresh_token}\n`);
    } else {
        console.log(
            "\n⚠️ Respons tidak berisi refresh_token.\n" +
                "   Cabut akses lama di https://myaccount.google.com/permissions lalu jalankan ulang script ini.\n"
        );
    }

    if (WRITE_ENV) {
        writeEnv({
            GOOGLE_CLIENT_ID: client.clientId,
            GOOGLE_CLIENT_SECRET: client.clientSecret,
            GOOGLE_REFRESH_TOKEN: token.refresh_token || "",
        });
    }
}

main().catch((e) => {    console.error(`\n❌ ${e.message}`);
    process.exit(1);
});
