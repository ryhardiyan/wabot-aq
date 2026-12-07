/**
 * @file Owner Backup & GitHub Push
 * @module plugins/owner/owner-backup
 * @description /backup membuat ZIP seluruh project (kecuali node_modules) lalu
 * mengirimnya ke PM owner. /push commit dan push otomatis ke GitHub memakai
 * kredensial dari .env.
 * @license Apache-2.0
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ZipArchive } from "archiver";
import { userDb } from "../../lib/userDb.js";
import { lidResolver } from "../../lib/lidResolver.js";

const ROOT = process.cwd();
const BACKUP_DIR = path.join(os.tmpdir(), "wabot-aq-backups");
const EXCLUDES = [
    "node_modules/**",
    ".git/**",
    "backups/**",
    "*.zip",
    "**/*.zip",
    "*.log",
    "**/*.log",
    ".DS_Store",
];

function env(name, fallback = "") {
    const value = process.env[name];
    return value && String(value).trim() ? String(value).trim() : fallback;
}

function run(command, args, options = {}) {
    return new Promise((resolve) => {
        const child = spawn(command, args, {
            cwd: ROOT,
            env: { ...process.env, ...(options.env || {}) },
            stdio: ["ignore", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), options.timeout || 180_000);

        child.stdout.on("data", (c) => (stdout += c.toString()));
        child.stderr.on("data", (c) => (stderr += c.toString()));
        child.on("error", (e) => {
            clearTimeout(timer);
            resolve({ code: -1, stdout, stderr: e.message });
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            resolve({ code, stdout, stderr });
        });
    });
}

function cleanNumber(input) {
    let num = String(input || "").replace(/\D/g, "");
    if (num.startsWith("0")) num = `62${num.slice(1)}`;
    return num;
}

function ownerJid(m) {
    const fromEnv = cleanNumber(env("OWNER_NUMBER"));
    if (fromEnv) return `${fromEnv}@s.whatsapp.net`;

    const pn = lidResolver.getPnForLid?.(m.sender);
    if (pn) return pn.includes("@") ? pn : `${pn}@s.whatsapp.net`;

    return m.sender;
}

function repoUrl() {
    const raw = env("GITHUB_REPO", "ryhardiyan/wabot-aq").replace(/\.git$/, "");
    if (/^https?:\/\//i.test(raw)) return raw;
    return `https://github.com/${raw.replace(/^\/+|\/+$/g, "")}`;
}

function repoSlug() {
    const raw = env("GITHUB_REPO", "ryhardiyan/wabot-aq").replace(/\.git$/, "");
    const match = raw.match(/github\.com[/:]([^/]+)\/([^/]+)/i);
    return match ? `${match[1]}/${match[2]}` : raw.replace(/^\/+|\/+$/g, "");
}

async function makeBackup() {
    if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const stamp = new Date()
        .toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" })
        .replace(/[-: ]/g, "")
        .slice(0, 14);
    const zipPath = path.join(BACKUP_DIR, `wabot-aq-backup-${stamp}.zip`);
    const output = fs.createWriteStream(zipPath);
    const archive = new ZipArchive({ zlib: { level: 9 } });

    const done = new Promise((resolve, reject) => {
        output.on("close", () => resolve(archive.pointer()));
        output.on("error", reject);
        archive.on("warning", (err) => {
            if (err.code !== "ENOENT") reject(err);
        });
        archive.on("error", reject);
    });

    archive.pipe(output);
    archive.glob("**/*", { cwd: ROOT, dot: true, ignore: EXCLUDES });
    await archive.finalize();
    const size = await done;
    return { zipPath, size };
}

async function sendBackup(m, sock) {
    const { zipPath, size } = await makeBackup();
    const buffer = fs.readFileSync(zipPath);
    const jid = ownerJid(m);

    await sock.sendMessage(jid, {
        document: buffer,
        mimetype: "application/zip",
        fileName: path.basename(zipPath),
        caption:
            `📦 *BACKUP BOT WHATSAPP*\n\n` +
            `├ File  : ${path.basename(zipPath)}\n` +
            `├ Ukuran: ${(size / 1024 / 1024).toFixed(2)} MB\n` +
            `├ Isi   : seluruh project kecuali node_modules\n` +
            `└ Waktu : ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" })} WIB`,
    });

    fs.rmSync(zipPath, { force: true });
    return { jid, size, name: path.basename(zipPath) };
}

function gitAsEnv(token, username) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wabot-git-"));
    const askpass = path.join(dir, "askpass.sh");
    fs.writeFileSync(
        askpass,
        `#!/bin/sh\ncase "$1" in\n  *Username*) printf '%s\\n' "$GIT_USERNAME" ;;\n  *Password*) printf '%s\\n' "$GIT_TOKEN" ;;\nesac\n`,
        { mode: 0o700 }
    );
    return {
        dir,
        env: {
            GIT_ASKPASS: askpass,
            GIT_TERMINAL_PROMPT: "0",
            GIT_USERNAME: username,
            GIT_TOKEN: token,
        },
        cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    };
}

function normalizeCommitMessage(input) {
    const text = String(input || "")
        // buang karakter kontrol & rapikan spasi/newline
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();

    return text.slice(0, 200);
}

async function pushToGitHub(commitMessage) {
    const token = env("GITHUB_TOKEN");
    if (!token) throw new Error("GITHUB_TOKEN tidak ada di .env");
    const username = env("GITHUB_USERNAME", "ryhardiyan");
    const email = env("GIT_EMAIL", env("GITHUB_EMAIL", "ryhardev@gmail.com"));
    const branch = env("GITHUB_BRANCH", "main");
    const url = repoUrl();

    const auth = gitAsEnv(token, username);
    try {
        const sensitive = [".env"];
        const dbDir = path.join(ROOT, "src", "database");
        if (fs.existsSync(dbDir)) {
            for (const file of fs.readdirSync(dbDir)) {
                if (file.endsWith(".json")) {
                    sensitive.push(path.join("src", "database", file));
                }
            }
        }

        const tracked = await run("git", ["ls-files", "--", ...sensitive]);
        const trackedFiles = tracked.stdout
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
        if (trackedFiles.length) {
            const untrack = await run("git", ["rm", "--cached", "--quiet", "--", ...trackedFiles]);
            if (untrack.code !== 0) {
                throw new Error(untrack.stderr || "git rm --cached gagal");
            }
        }

        const add = await run("git", ["add", "-A"]);
        if (add.code !== 0) throw new Error(add.stderr || add.stdout || "git add gagal");

        const status = await run("git", ["status", "--porcelain"]);
        if (!status.stdout.trim()) {
            return { changed: false, branch, url: repoSlug() };
        }

        const when = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
        const message =
            normalizeCommitMessage(commitMessage) ||
            `chore: backup from WhatsApp bot (${when} WIB)`;

        const commit = await run(
            "git",
            [
                "-c",
                `user.name=${username}`,
                "-c",
                `user.email=${email}`,
                "commit",
                "-m",
                message,
            ],
            { env: auth.env }
        );
        if (commit.code !== 0) {
            throw new Error(commit.stderr || commit.stdout || "git commit gagal");
        }

        let push = await run("git", ["push", url, `HEAD:${branch}`], {
            env: auth.env,
            timeout: 180_000,
        });

        let rebased = false;

        // Kalau remote sudah berubah (misalnya plugin dihapus dari GitHub),
        // tarik dulu perubahan remote lalu replay commit lokal di atasnya.
        if (
            push.code !== 0 &&
            /non-fast-forward|fetch first|rejected|behind its remote/i.test(
                `${push.stdout}\n${push.stderr}`
            )
        ) {
            const fetch = await run("git", ["fetch", url, branch], {
                env: auth.env,
                timeout: 120_000,
            });
            if (fetch.code !== 0) {
                throw new Error(fetch.stderr || fetch.stdout || "git fetch gagal");
            }

            const rebase = await run("git", ["rebase", "FETCH_HEAD"], {
                env: auth.env,
                timeout: 120_000,
            });
            if (rebase.code !== 0) {
                await run("git", ["rebase", "--abort"], { env: auth.env });
                throw new Error(
                    "Push ditolak dan rebase otomatis gagal (konflik). " +
                        (rebase.stderr || rebase.stdout || "Perlu resolve manual.")
                );
            }

            rebased = true;
            push = await run("git", ["push", url, `HEAD:${branch}`], {
                env: auth.env,
                timeout: 180_000,
            });
        }

        if (push.code !== 0) {
            throw new Error(push.stderr || push.stdout || "git push gagal");
        }

        const full = await run("git", ["rev-parse", "HEAD"]);
        const fullHash = full.stdout.trim();
        const shortHash = fullHash.slice(0, 7);

        return {
            changed: true,
            rebased,
            hash: shortHash,
            fullHash,
            commitUrl: `https://github.com/${repoSlug()}/commit/${fullHash}`,
            branch,
            message,
            url: `https://github.com/${repoSlug()}`,
            output: `${push.stdout}\n${push.stderr}`.trim(),
        };
    } finally {
        auth.cleanup();
    }
}

// ==================== [ HANDLER ] ====================

let handler = async (m, { sock, command, text, isOwner }) => {
    if (!isOwner) return m.reply("❌ Fitur ini khusus owner.");

    if (command === "backup") {
        await m.reply("📦 Membuat backup ZIP...");
        try {
            const result = await sendBackup(m, sock);
            await m.reply(
                `✅ *Backup selesai.*\n\n` +
                    `├ File  : ${result.name}\n` +
                    `├ Ukuran: ${(result.size / 1024 / 1024).toFixed(2)} MB\n` +
                    `└ Dikirim ke PM: ${result.jid}`
            );
        } catch (e) {
            await m.reply(`❌ Backup gagal: ${e.message}`);
        }
        return;
    }

    if (command === "push") {
        const custom = normalizeCommitMessage(text);
        await m.reply(
            custom
                ? `🚀 Commit & push ke GitHub...\n📝 Pesan: ${custom}`
                : "🚀 Commit & push ke GitHub..."
        );
        try {
            const result = await pushToGitHub(custom);
            if (!result.changed) {
                return m.reply("✅ Tidak ada perubahan. Repository sudah up-to-date.");
            }
            await m.reply(
                `✅ *Push berhasil.*\n\n` +
                    `├ Hash   : ${result.hash}\n` +
                    `├ Pesan  : ${result.message}\n` +
                    `├ Branch : ${result.branch}\n` +
                    `${result.rebased ? "├ Sync   : remote diperbarui (rebase)\n" : ""}` +
                    `├ Repo   : ${result.url}\n` +
                    `└ Commit : ${result.commitUrl}`
            );
        } catch (e) {
            await m.reply(`❌ Push gagal: ${e.message}`);
        }
    }
};

handler.help = ["backup", "push"];
handler.tags = ["owner"];
handler.command = /^(backup|push)$/i;
handler.owner = true;

export default handler;
