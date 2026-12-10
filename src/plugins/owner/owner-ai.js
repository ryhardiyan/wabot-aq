/**
 * @file AI Agent (Owner Only)
 * @module plugins/owner/owner-ai
 * @description Agen AI dengan akses penuh ke VPS: shell, baca/tulis/edit/hapus
 * file. Konfigurasi API diambil dari opencode.json. Memori disimpan di
 * src/database/ai.json.
 * @license Apache-2.0
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { Agent, fetch as undiciFetch } from "undici";

const DB_PATH = path.resolve("./src/database/ai.json");
const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000;
const MAX_STEPS = 30;
const MAX_TOOL_OUTPUT = 16000;
const MAX_HISTORY = 40;

// ==================== [ MEMORY ] ====================

function loadMemory() {
    try {
        if (!fs.existsSync(DB_PATH)) return { chats: {} };
        const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf-8"));
        return { chats: parsed?.chats && typeof parsed.chats === "object" ? parsed.chats : {} };
    } catch (e) {
        console.error("[ai] gagal memuat ai.json:", e.message);
        return { chats: {} };
    }
}

let memory = loadMemory();

function saveMemory() {
    try {
        const dir = path.dirname(DB_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(DB_PATH, JSON.stringify(memory, null, 2), "utf-8");
    } catch (e) {
        console.error("[ai] gagal menyimpan ai.json:", e.message);
    }
}

function getHistory(chatId) {
    return Array.isArray(memory.chats[chatId]?.messages) ? memory.chats[chatId].messages : [];
}

function appendHistory(chatId, role, content) {
    if (!content || typeof content !== "string") return;
    const entry = { role, content: content.slice(0, 12000), at: Date.now() };
    const list = getHistory(chatId).concat(entry).slice(-MAX_HISTORY);
    memory.chats[chatId] = { messages: list, updatedAt: Date.now() };
    saveMemory();
}

function resetMemory(chatId) {
    if (chatId) {
        delete memory.chats[chatId];
        saveMemory();
        return;
    }
    memory = { chats: {} };
    try {
        if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);
    } catch (e) {
        console.error("[ai] gagal menghapus ai.json:", e.message);
    }
}

// ==================== [ OPENCODE CONFIG ] ====================

function configCandidates() {
    const envPath = process.env.OPENCODE_CONFIG;
    return [
        envPath,
        path.join(os.homedir(), ".config", "opencode", "opencode.json"),
        path.resolve("./opencode.json"),
    ].filter(Boolean);
}

function readOpenCodeConfig() {
    for (const file of configCandidates()) {
        try {
            if (!fs.existsSync(file)) continue;
            const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
            if (parsed?.providers) return { config: parsed, source: file };
        } catch (e) {
            console.warn(`[ai] gagal membaca ${file}:`, e.message);
        }
    }
    throw new Error("opencode.json tidak ditemukan / tidak valid.");
}

function resolveAIConfig() {
    const { config, source } = readOpenCodeConfig();
    const providers = config.providers || {};

    for (const [providerId, provider] of Object.entries(providers)) {
        const settings = provider?.settings || provider?.options || {};
        const baseURL = settings.baseURL || settings.baseUrl || settings.url;
        const apiKey = settings.apiKey || settings.api_key || settings.key;
        if (!baseURL || !apiKey) continue;

        const models = provider.models || {};
        // opencode.json memakai format: key map = model id, `name` = nama tampilan.
        // Sebagian konfigurasi tidak mengisi modelID/id, jadi key map dijadikan fallback.
        const entries = Object.entries(models).filter(([key, m]) => {
            if (m?.modelID || m?.id) return true;
            return Boolean(key) && m && typeof m === "object";
        });
        if (!entries.length) continue;

        const score = ([id, m]) => {
            const text = `${id} ${m?.name || ""}`.toLowerCase();
            let value = 0;
            if (m?.capabilities?.tools) value += 10;
            if (text.includes("unlimited")) value += 5;
            if (text.includes("vision")) value += 2;
            return value;
        };

        const sorted = entries
            .map(([key, m]) => {
                const info = {
                    model: m?.modelID || m?.id || key,
                    name: m?.name || key,
                };
                return { ...info, key, raw: m, score: score([key, m]) };
            })
            .sort((a, b) => b.score - a.score);

        const url = /\/chat\/completions\/?$/.test(baseURL)
            ? baseURL.replace(/\/+$/, "")
            : `${baseURL.replace(/\/+$/, "")}/chat/completions`;

        return {
            source,
            provider: providerId,
            name: sorted[0].name,
            model: sorted[0].model,
            models: sorted.map(({ model, name }) => ({ model, name })),
            baseURL: url,
            apiKey,
            timeoutMs: Math.max(
                60_000,
                Number(process.env.AI_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS
            ),
        };
    }

    throw new Error("Tidak ada provider dengan baseURL + apiKey + model di opencode.json.");
}

// ==================== [ TOOLS ] ====================

const TOOL_DEFS = [
    {
        type: "function",
        function: {
            name: "shell",
            description:
                "Jalankan perintah shell di VPS sebagai root. Gunakan untuk eksekusi, instalasi, git, pm2, cek proses, grep, dan lainnya.",
            parameters: {
                type: "object",
                properties: {
                    command: { type: "string", description: "Perintah bash yang akan dijalankan." },
                    cwd: { type: "string", description: "Direktori kerja (opsional)." },
                    timeout: {
                        type: "number",
                        description: "Timeout dalam milidetik (default 120000, maksimal 600000).",
                    },
                },
                required: ["command"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "read_file",
            description: "Baca isi file teks. Mendukung offset baris dan limit jumlah baris.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Path file (relatif ke project atau absolut)." },
                    offset: { type: "number", description: "Baris awal (1-based)." },
                    limit: { type: "number", description: "Maksimal baris yang dibaca (default 2000)." },
                },
                required: ["path"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "write_file",
            description: "Buat file baru atau timpa seluruh isi file. Folder induk dibuat otomatis.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Path file." },
                    content: { type: "string", description: "Isi file yang akan ditulis." },
                },
                required: ["path", "content"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "edit_file",
            description:
                "Edit file dengan mengganti teks lama menjadi teks baru. oldString harus unik kecuali replaceAll=true.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Path file." },
                    oldString: { type: "string", description: "Teks yang dicari." },
                    newString: { type: "string", description: "Teks pengganti." },
                    replaceAll: { type: "boolean", description: "Ganti semua kemunculan." },
                },
                required: ["path", "oldString", "newString"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "list_dir",
            description: "Lihat daftar file/folder dalam sebuah direktori.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Path direktori." },
                },
                required: ["path"],
            },
        },
    },
    {
        type: "function",
        function: {
            name: "delete_path",
            description: "Hapus file atau folder (rekursif) dari VPS.",
            parameters: {
                type: "object",
                properties: {
                    path: { type: "string", description: "Path file/folder yang dihapus." },
                },
                required: ["path"],
            },
        },
    },
];

function resolvePath(input) {
    if (!input || typeof input !== "string") throw new Error("path wajib diisi");
    return path.isAbsolute(input) ? input : path.resolve(process.cwd(), input);
}

function truncate(text, max = MAX_TOOL_OUTPUT) {
    const str = String(text ?? "");
    return str.length > max ? `${str.slice(0, max)}\n\n...[terpotong ${str.length - max} karakter]` : str;
}

function runShell(args) {
    const command = String(args.command || "").trim();
    if (!command) throw new Error("command wajib diisi");

    const cwd = args.cwd ? resolvePath(args.cwd) : process.cwd();
    const timeout = Math.min(Math.max(Number(args.timeout) || 120_000, 1000), 600_000);

    return new Promise((resolve) => {
        const child = spawn("/bin/bash", ["-lc", command], {
            cwd,
            env: process.env,
            stdio: ["ignore", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        let total = 0;
        let truncated = false;

        const collect = (chunk, target) => {
            if (truncated) return;
            const text = chunk.toString();
            total += text.length;
            target.push(text);
            if (total > MAX_TOOL_OUTPUT * 2) {
                truncated = true;
                child.kill("SIGKILL");
            }
        };

        const out = [];
        const err = [];
        child.stdout.on("data", (c) => collect(c, out));
        child.stderr.on("data", (c) => collect(c, err));

        const timer = setTimeout(() => {
            truncated = true;
            child.kill("SIGKILL");
        }, timeout);

        child.on("error", (e) => {
            clearTimeout(timer);
            resolve(`ERROR: ${e.message}`);
        });

        child.on("close", (code) => {
            clearTimeout(timer);
            stdout = out.join("");
            stderr = err.join("");
            const parts = [`exit_code: ${code}`, `cwd: ${cwd}`];
            if (stdout) parts.push(`stdout:\n${stdout}`);
            if (stderr) parts.push(`stderr:\n${stderr}`);
            if (truncated) parts.push("[output terpotong]");
            resolve(truncate(parts.join("\n\n")));
        });
    });
}

function readFileTool(args) {
    const file = resolvePath(args.path);
    if (!fs.existsSync(file)) throw new Error(`File tidak ditemukan: ${file}`);
    const stat = fs.statSync(file);
    if (stat.isDirectory()) throw new Error("Path adalah direktori, gunakan list_dir.");
    if (stat.size > 2 * 1024 * 1024) throw new Error("File terlalu besar (>2 MB).");

    const buf = fs.readFileSync(file);
    if (buf.includes(0)) return `[binary file] ${file} (${stat.size} bytes)`;

    const lines = buf.toString("utf-8").split(/\r?\n/);
    const offset = Math.max(1, Number(args.offset) || 1);
    const limit = Math.min(Math.max(Number(args.limit) || 2000, 1), 10_000);
    const slice = lines.slice(offset - 1, offset - 1 + limit);
    return truncate(
        `path: ${file}\ntotal_lines: ${lines.length}\n\n${slice.join("\n")}`
    );
}

function writeFileTool(args) {
    const file = resolvePath(args.path);
    const dir = path.dirname(file);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, String(args.content ?? ""), "utf-8");
    return `OK: ${file} (${Buffer.byteLength(String(args.content ?? ""))} bytes)`;
}

function editFileTool(args) {
    const file = resolvePath(args.path);
    if (!fs.existsSync(file)) throw new Error(`File tidak ditemukan: ${file}`);
    const oldString = String(args.oldString ?? "");
    const newString = String(args.newString ?? "");
    if (!oldString) throw new Error("oldString tidak boleh kosong");

    const content = fs.readFileSync(file, "utf-8");
    const count = content.split(oldString).length - 1;
    if (count === 0) throw new Error("oldString tidak ditemukan di file.");
    if (count > 1 && !args.replaceAll) {
        throw new Error(`oldString muncul ${count} kali. Set replaceAll=true atau perjelas teksnya.`);
    }

    const updated = args.replaceAll
        ? content.split(oldString).join(newString)
        : content.replace(oldString, newString);
    fs.writeFileSync(file, updated, "utf-8");
    return `OK: ${file} (${count} penggantian)`;
}

function listDirTool(args) {
    const dir = resolvePath(args.path || ".");
    if (!fs.existsSync(dir)) throw new Error(`Direktori tidak ditemukan: ${dir}`);
    const entries = fs
        .readdirSync(dir, { withFileTypes: true })
        .slice(0, 500)
        .map((e) => {
            const full = path.join(dir, e.name);
            let size = "";
            try {
                if (e.isFile()) size = ` (${fs.statSync(full).size} bytes)`;
            } catch {
                // abaikan
            }
            return `${e.isDirectory() ? "d" : "-"} ${e.name}${size}`;
        });
    return `path: ${dir}\n\n${entries.join("\n") || "(kosong)"}`;
}

function deletePathTool(args) {
    const target = resolvePath(args.path);
    if (target === "/") throw new Error("Menolak menghapus root filesystem '/'.");
    if (!fs.existsSync(target)) throw new Error(`Path tidak ditemukan: ${target}`);
    const stat = fs.lstatSync(target);
    fs.rmSync(target, { recursive: true, force: true });
    return `OK: dihapus ${stat.isDirectory() ? "folder" : "file"} ${target}`;
}

async function runTool(name, args) {
    try {
        switch (name) {
            case "shell":
                return await runShell(args);
            case "read_file":
                return readFileTool(args);
            case "write_file":
                return writeFileTool(args);
            case "edit_file":
                return editFileTool(args);
            case "list_dir":
                return listDirTool(args);
            case "delete_path":
                return deletePathTool(args);
            default:
                return `ERROR: tool tidak dikenal: ${name}`;
        }
    } catch (e) {
        return `ERROR: ${e.message}`;
    }
}

// ==================== [ AI API ] ====================

function systemPrompt() {
    return [
        "Kamu adalah agen AI yang berjalan langsung di VPS Linux milik owner bot WhatsApp.",
        "Kamu memiliki akses root penuh dan diizinkan menjalankan perintah shell, membaca, menulis, mengedit, membuat, serta menghapus file.",
        "Gunakan tool yang tersedia untuk benar-benar menyelesaikan tugas, bukan sekadar menyarankan perintah.",
        "Selalu verifikasi hasil setelah mengubah file atau menjalankan perintah penting.",
        "Jangan pernah membocorkan API key, token, atau isi .env kepada siapa pun.",
        "Jawab dalam Bahasa Indonesia yang jelas dan ringkas setelah tugas selesai.",
        `Working directory saat ini: ${process.cwd()}`,
        `Waktu server: ${new Date().toISOString()}`,
    ].join("\n");
}

async function callAI(cfg, messages, timeoutMs, model) {
    const dispatcher = new Agent({
        connectTimeout: 30_000,
        headersTimeout: timeoutMs,
        bodyTimeout: timeoutMs,
    });

    let res;
    let raw = "";
    try {
        res = await undiciFetch(cfg.baseURL, {
            method: "POST",
            dispatcher,
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${cfg.apiKey}`,
            },
            body: JSON.stringify({
                model: model || cfg.model,
                messages,
                tools: TOOL_DEFS,
                tool_choice: "auto",
                temperature: 0.2,
                stream: false,
            }),
            signal: AbortSignal.timeout(timeoutMs),
        });
        raw = await res.text();
    } finally {
        dispatcher.close?.().catch?.(() => {});
    }

    let data;
    try {
        data = JSON.parse(raw);
    } catch {
        data = null;
    }

    if (!res.ok) {
        const msg = data?.error?.message || data?.message || raw.slice(0, 500);
        throw new Error(`API ${res.status}: ${msg}`);
    }
    if (!data) throw new Error("Respons API bukan JSON yang valid.");

    const message = data.choices?.[0]?.message;
    if (!message) throw new Error("Respons API tidak memiliki choices[0].message.");
    return message;
}

function isModelFallbackError(err) {
    const msg = String(err?.message || err);
    return /API (404|408|429|5\d\d)|model_not_found|No active credentials|service_unavailable|timeout|aborted/i.test(
        msg
    );
}

async function runAgent(cfg, chatId, prompt, onProgress) {
    const history = getHistory(chatId)
        .slice(-MAX_HISTORY)
        .map((m) => ({ role: m.role, content: m.content }));

    const messages = [
        { role: "system", content: systemPrompt() },
        ...history,
        { role: "user", content: prompt },
    ];

    const models = cfg.models?.length ? cfg.models : [{ model: cfg.model, name: cfg.name }];
    let activeModel = 0;

    let steps = 0;
    while (steps < MAX_STEPS) {
        steps++;
        await onProgress(`🧠 AI sedang berpikir... (langkah ${steps})`);

        let msg = null;
        let lastError = null;
        for (let i = activeModel; i < models.length; i++) {
            try {
                msg = await callAI(cfg, messages, cfg.timeoutMs, models[i].model);
                activeModel = i;
                break;
            } catch (e) {
                lastError = e;
                if (!isModelFallbackError(e) || i === models.length - 1) throw e;
                await onProgress(
                    `⚠️ ${models[i].name} gagal, mencoba ${models[i + 1].name}...`
                );
            }
        }
        if (!msg) throw lastError || new Error("Tidak ada model AI yang merespons.");

        const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];

        if (!toolCalls.length) {
            const content = Array.isArray(msg.content)
                ? msg.content.map((c) => c?.text || "").join("\n")
                : String(msg.content || "").trim();
            return content || "✅ Selesai, tetapi AI tidak mengirim teks jawaban.";
        }

        messages.push({
            role: "assistant",
            content: msg.content || "",
            tool_calls: toolCalls,
        });

        for (const call of toolCalls) {
            const name = call?.function?.name || "unknown";
            let args = {};
            try {
                args = JSON.parse(call?.function?.arguments || "{}");
            } catch {
                args = {};
            }

            const hint =
                name === "shell"
                    ? String(args.command || "").slice(0, 80)
                    : String(args.path || "").slice(0, 80);
            await onProgress(`🔧 Menjalankan ${name}${hint ? `: ${hint}` : ""}`);

            const result = await runTool(name, args);
            messages.push({
                role: "tool",
                tool_call_id: call.id,
                content: truncate(result),
            });
        }
    }

    throw new Error(`Batas maksimal ${MAX_STEPS} langkah agent tercapai.`);
}

// ==================== [ WHATSAPP HELPERS ] ====================

function splitText(text, max = 3500) {
    const chunks = [];
    let rest = String(text || "");
    while (rest.length > max) {
        let cut = rest.lastIndexOf("\n", max);
        if (cut < max * 0.5) cut = max;
        chunks.push(rest.slice(0, cut));
        rest = rest.slice(cut).replace(/^\n+/, "");
    }
    if (rest) chunks.push(rest);
    return chunks;
}

function humanError(e) {
    const msg = String(e?.message || e);
    if (/aborted|timeout|timed out/i.test(msg)) {
        return `⏱️ AI timeout / tidak merespons dalam batas waktu.`;
    }
    return `❌ AI gagal: ${msg}`.slice(0, 1500);
}

// ==================== [ HANDLER ] ====================

const aiActive = new Map();
const aiSeen = new Map();

let handler = async (m, { sock, text, isOwner }) => {
    if (!isOwner) return m.reply("❌ Fitur ini khusus owner.");

    // Cegah pesan yang sama dieksekusi dua kali oleh event WhatsApp.
    const msgKey = m.key?.id ? `${m.chat}:${m.key.id}` : "";
    if (msgKey) {
        if (aiSeen.has(msgKey)) return;
        aiSeen.set(msgKey, Date.now());
        const cleanup = setTimeout(() => aiSeen.delete(msgKey), 10 * 60_000);
        cleanup.unref?.();
    }

    if (!text || !text.trim()) {
        return m.reply(
            `*🤖 AI AGENT (OWNER ONLY)*\n\n` +
                `├ /ai <perintah> — suruh AI mengerjakan sesuatu\n` +
                `├ /ai -delete — hapus seluruh database ai.json\n` +
                `└ /ai -reset — hapus memori percakapan chat ini\n\n` +
                `Contoh:\n/ai cek proses node dan kalau mati hidupkan pakai pm2`
        );
    }

    const prompt = text.trim();

    if (/^-(delete|hapus)$/i.test(prompt)) {
        resetMemory();
        return m.reply("🗑️ Database `src/database/ai.json` berhasil dihapus.");
    }

    if (/^-(reset|clear)$/i.test(prompt)) {
        resetMemory(m.chat);
        return m.reply("🧹 Memori percakapan AI di chat ini berhasil dihapus.");
    }

    let cfg;
    try {
        cfg = resolveAIConfig();
    } catch (e) {
        return m.reply(`❌ Konfigurasi AI tidak ditemukan.\n\n${e.message}`);
    }

    if (/^-(info|status)$/i.test(prompt)) {
        return m.reply(
            `*🤖 AI CONFIG*\n\n` +
                `├ Provider : ${cfg.provider}\n` +
                `├ Model    : ${cfg.model}\n` +
                `├ Nama     : ${cfg.name}\n` +
                `├ Endpoint : ${cfg.baseURL}\n` +
                `├ Config   : ${cfg.source}\n` +
                `├ Timeout  : ${Math.round(cfg.timeoutMs / 60000)} menit\n` +
                `└ Memori   : ${getHistory(m.chat).length} pesan`
        );
    }

    const runningSince = aiActive.get(m.chat);
    if (runningSince) {
        const sec = Math.round((Date.now() - runningSince) / 1000);
        return m.reply(
            `⏳ *AI masih mengerjakan perintah sebelumnya.*\n\n` +
                `├ Berjalan : ${sec}s\n` +
                `└ Tunggu sampai selesai agar tidak dobel.`
        );
    }
    aiActive.set(m.chat, Date.now());

    const statusMsg = await sock
        .sendMessage(
            m.chat,
            { text: `🤖 *AI Agent*\n\n⏳ Menghubungi ${cfg.name}...\nMohon tunggu, model bisa lambat.` },
            { quoted: m }
        )
        .catch(() => null);
    const statusKey = statusMsg?.key || null;
    let lastStatus = "";
    let editing = false;

    const editStatus = async (content) => {
        if (!statusKey || editing) return;
        const clean = String(content || "").trim();
        if (!clean || clean === lastStatus) return;
        editing = true;
        try {
            await sock.sendMessage(m.chat, { text: clean.slice(0, 4000), edit: statusKey });
            lastStatus = clean;
        } catch {
            // edit bisa gagal jika pesan terlalu lama / koneksi putus
        } finally {
            editing = false;
        }
    };

    const started = Date.now();
    const timer = setInterval(() => {
        const sec = Math.round((Date.now() - started) / 1000);
        editStatus(`⏳ *AI masih bekerja...*\n\n├ Model : ${cfg.name}\n├ Waktu : ${sec}s\n└ Mohon tunggu, jangan spam.`);
    }, 15_000);
    timer.unref?.();

    try {
        const answer = await runAgent(cfg, m.chat, prompt, editStatus);
        clearInterval(timer);

        appendHistory(m.chat, "user", prompt);
        appendHistory(m.chat, "assistant", answer);

        const chunks = splitText(answer, 3500);
        let edited = false;
        if (statusKey) {
            edited = await sock
                .sendMessage(m.chat, { text: chunks[0], edit: statusKey })
                .then(() => true)
                .catch(() => false);
        }
        if (!edited) await m.reply(chunks[0]);
        for (const chunk of chunks.slice(1)) {
            await sock.sendMessage(m.chat, { text: chunk }).catch(() => {});
        }
    } catch (e) {
        clearInterval(timer);
        global.logger?.error(
            {
                feature: "owner-ai",
                chat: m.chat,
                user: m.sender,
                error: e,
            },
            "AI request failed"
        );
        const msg = humanError(e);
        let edited = false;
        if (statusKey) {
            edited = await sock
                .sendMessage(m.chat, { text: msg, edit: statusKey })
                .then(() => true)
                .catch(() => false);
        }
        if (!edited) await m.reply(msg);
    } finally {
        aiActive.delete(m.chat);
    }
};

handler.help = ["ai"];
handler.tags = ["owner"];
handler.command = /^ai$/i;
handler.owner = true;

export default handler;
