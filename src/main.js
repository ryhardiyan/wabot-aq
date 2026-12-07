import "./config.js";
import { serialize } from "#core/message.js";
import { useSQLiteAuthState } from "#auth";
import {
    Browsers,
    fetchLatestBaileysVersion,
    fetchLatestWaWebVersion,
} from "@whiskeysockets/baileys";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inspect } from "node:util";
import {
    closeSync,
    mkdirSync,
    openSync,
    readFileSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import {
    loadPlugins,
    EventManager,
    cleanupReconnect,
    reloadAllPlugins,
    reloadSinglePlugin,
} from "#core/connection.js";
import { createSocket } from "#core/socket.js";

// ---------------------------------------------------------------------------
// Decryption-noise filter
// WhatsApp can send messages that our device cannot decrypt (echoes from
// another device on the same account, stale pairwise sessions after the LID
// migration, etc). Baileys/libsignal log every single one, and they are not
// actionable. Suppress the per-message spam and report a periodic summary.
// ---------------------------------------------------------------------------
const DECRYPT_NOISE = [
    "failed to decrypt message",
    "Failed to decrypt message with any known session",
    "No matching sessions found for message",
    "Session error:",
    "Bad MAC",
    "MessageCounterError",
    "Key used already or never created",
    "Invalid PreKey ID",
    "Invalid Signed PreKey ID",
];

const isDecryptNoise = (text) =>
    typeof text === "string" && DECRYPT_NOISE.some((needle) => text.includes(needle));

let suppressedDecryptMsgs = 0;

const originalConsoleError = console.error.bind(console);
console.error = (...args) => {
    let text = "";
    try {
        text = args
            .map((arg) => {
                if (typeof arg === "string") return arg;
                if (arg instanceof Error) return `${arg.message}\n${arg.stack || ""}`;
                if (arg && typeof arg === "object") {
                    try {
                        return JSON.stringify(arg);
                    } catch {
                        return "";
                    }
                }
                return String(arg);
            })
            .join(" ");
    } catch {
        text = "";
    }

    if (isDecryptNoise(text)) {
        suppressedDecryptMsgs++;
        return;
    }

    originalConsoleError(...args);
};

setInterval(() => {
    if (suppressedDecryptMsgs > 0) {
        originalConsoleError(
            `[decrypt] ${suppressedDecryptMsgs} pesan tidak bisa didekripsi dalam 5 menit terakhir (diabaikan)`
        );
        suppressedDecryptMsgs = 0;
    }
}, 5 * 60_000).unref?.();

const getPairNum = () => global.config.pairingNumber;
const getPairCode = () => global.config.pairingCode;

let auth = null;
let isDown = false;

// ---------------------------------------------------------------------------
// Single-instance lock
// Two processes sharing src/database/database.json will fight over the same
// WhatsApp session (440 connectionReplaced / "ack" stream errors) and can
// corrupt the creds file. Refuse to start a second copy.
// ---------------------------------------------------------------------------
const LOCK_PATH = join(process.cwd(), "src", "database", "bot.lock");
let lockHeld = false;

const isPidAlive = (pid) => {
    if (!pid) return false;
    if (pid === process.pid) return true;
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return e?.code === "EPERM";
    }
};

// Guard against PID reuse: only treat the lock as active if that PID is
// actually another running copy of this bot.
const isBotProcess = (pid) => {
    try {
        const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf-8")
            .replace(/\0/g, " ")
            .trim();
        return /main\.js/.test(cmdline);
    } catch {
        return false;
    }
};

const acquireInstanceLock = () => {
    try {
        mkdirSync(dirname(LOCK_PATH), { recursive: true });
    } catch {
    }

    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const fd = openSync(LOCK_PATH, "wx");
            writeFileSync(fd, JSON.stringify({ pid: process.pid, startedAt: Date.now() }));
            closeSync(fd);
            lockHeld = true;
            return true;
        } catch (e) {
            if (e?.code !== "EEXIST") {
                global.logger?.warn({ error: e }, "Tidak bisa membuat lock file");
                return true;
            }

            let info = null;
            try {
                info = JSON.parse(readFileSync(LOCK_PATH, "utf-8"));
            } catch {
            }

            const active =
                info?.pid && isPidAlive(info.pid) && isBotProcess(info.pid);

            if (active) {
                if (process.env.FORCE_START === "true") {
                    global.logger?.warn(
                        { pid: info.pid },
                        "FORCE_START=true - mengabaikan lock instance lain"
                    );
                } else {
                    global.logger?.fatal(
                        { pid: info.pid, file: LOCK_PATH },
                        "Instance bot lain masih berjalan dengan sesi yang sama. Hentikan dulu, atau jalankan dengan FORCE_START=true"
                    );
                    return false;
                }
            }

            try {
                unlinkSync(LOCK_PATH);
            } catch {
            }
        }
    }

    return true;
};

const releaseInstanceLock = () => {
    if (!lockHeld) return;
    try {
        unlinkSync(LOCK_PATH);
    } catch {
    }
    lockHeld = false;
};

const logger = () => {
    const LVL = {
        fatal: 60,
        error: 50,
        warn: 40,
        info: 30,
        debug: 20,
        trace: 10,
    };

    const curLvl = LVL[process.env.BAILEYS_LOG_LEVEL?.toLowerCase() || "silent"];
    const should = (lvl) => LVL[lvl] >= curLvl;

    const C = {
        reset: "\x1b[0m",
        bold: "\x1b[1m",
        red: "\x1b[91m",
        green: "\x1b[92m",
        yellow: "\x1b[93m",
        blue: "\x1b[94m",
        magenta: "\x1b[95m",
        cyan: "\x1b[96m",
        white: "\x1b[97m",
        gray: "\x1b[90m",
    };

    const LEVEL_COLOR = {
        fatal: C.magenta,
        error: C.red,
        warn: C.yellow,
        info: C.cyan,
        debug: C.green,
        trace: C.gray,
    };

    const useColor = !process.env.NO_COLOR;

    const color = (code, text) => (useColor ? `${code}${text}${C.reset}` : String(text));

    const fmtError = (err, depth = 0) => {
        if (!(err instanceof Error) || depth > 4) return String(err);

        const lines = [`${err.name || "Error"}: ${err.message || err}`];
        for (const key of ["code", "errno", "syscall", "hostname", "address", "port", "status"]) {
            if (err[key] !== undefined) lines.push(`${key}: ${err[key]}`);
        }

        if (Array.isArray(err.errors) && err.errors.length) {
            lines.push("errors:");
            for (const child of err.errors) {
                lines.push(
                    fmtError(child, depth + 1)
                        .split("\n")
                        .map((l) => `  ${l}`)
                        .join("\n")
                );
            }
        }

        if (err.cause) {
            lines.push("cause:");
            lines.push(
                fmtError(err.cause, depth + 1)
                    .split("\n")
                    .map((l) => `  ${l}`)
                    .join("\n")
            );
        }

        if (err.stack) {
            lines.push("stack:");
            lines.push(
                String(err.stack)
                    .split("\n")
                    .map((l) => `  ${l}`)
                    .join("\n")
            );
        }

        return lines.join("\n");
    };

    const fmt = (val) => {
        if (val === null) return "null";
        if (val === undefined) return "undefined";
        if (val instanceof Error) return fmtError(val);
        if (typeof val === "object") {
            return inspect(val, { colors: useColor, depth: 3 });
        }
        return String(val);
    };

    const fmtLog = (lvl, ...args) => {
        const time = new Date().toTimeString().slice(0, 8);
        const lvlName = lvl.toUpperCase();
        const fmtArgs = args.map((arg) => fmt(arg));

        let obj = null;
        let msg;

        if (args.length > 0 && typeof args[0] === "object" && args[0] !== null) {
            obj = args[0];
            msg = fmtArgs.slice(1).join(" ");
        } else {
            msg = fmtArgs.join(" ");
        }

        const prefix = `${color(C.cyan, `[${time}]`)} ${color(
            LEVEL_COLOR[lvl] || C.white,
            `${C.bold}${lvlName}${C.reset}`
        )}`;

        if (obj && Object.keys(obj).length > 0) {
            const lines = Object.entries(obj)
                .map(([k, v]) => `    ${color(C.gray, `${k}:`)} ${color(C.white, fmt(v))}`)
                .join("\n");
            return `${prefix} ${color(C.white, msg)}\n${lines}`;
        }
        return `${prefix} ${color(C.white, msg)}`;
    };

    return {
        level: "silent",
        fatal: (...args) => {
            if (should("fatal")) console.error(fmtLog("fatal", ...args));
        },
        error: (...args) => {
            if (!should("error")) return;

            const text = args
                .map((arg) =>
                    typeof arg === "object" && arg !== null
                        ? inspect(arg, { colors: false, depth: 3 })
                        : String(arg)
                )
                .join(" ");
            if (
                text.includes("unexpected error in 'init queries'") &&
                /Timed Out/i.test(text)
            ) {
                return;
            }

            console.error(fmtLog("error", ...args));
        },
        warn: (...args) => {
            if (should("warn")) console.warn(fmtLog("warn", ...args));
        },
        info: (...args) => {
            if (should("info")) console.log(fmtLog("info", ...args));
        },
        debug: (...args) => {
            if (should("debug")) console.debug(fmtLog("debug", ...args));
        },
        trace: (...args) => {
            if (should("trace")) console.trace(fmtLog("trace", ...args));
        },
        child: () => logger(),
    };
};

async function resolveWaVersion() {
    for (const fetchVersion of [fetchLatestWaWebVersion, fetchLatestBaileysVersion]) {
        try {
            const result = await fetchVersion();
            if (result?.version?.length) return result.version;
        } catch {
        }
    }
    return undefined;
}

async function pair(sock) {
    if (sock.authState?.creds?.registered) return;

    global.__pairingState ??= { issued: false, pending: false };
    if (global.__pairingState.issued || global.__pairingState.pending) return;

    const pNum = getPairNum();
    const pCode = getPairCode();

    if (!pNum) {
        global.logger.warn("PAIRING_NUMBER is empty in .env file!");
        return;
    }

    const validCode = /^[A-Z0-9]{8}$/.test(pCode || "") ? pCode : undefined;
    if (pCode && !validCode) {
        global.logger.warn("PAIRING_CODE must be exactly 8 alphanumeric characters, using random code");
    }

    global.__pairingState.pending = true;
    try {
        let code = await sock.requestPairingCode(pNum, validCode);
        code = code?.match(/.{1,4}/g)?.join("-") || code;
        console.log(`\n========================================`);
        console.log(`  YOUR PAIRING CODE: ${code}`);
        console.log(`========================================\n`);
        global.logger.info(`Pair code: ${code}`);
        global.__pairingState.issued = true;
    } catch (e) {
        global.logger.error({ error: e }, "Pair error");
    } finally {
        global.__pairingState.pending = false;
    }
}

async function startBot() {
    if (!acquireInstanceLock()) {
        process.exit(0);
    }

    auth = useSQLiteAuthState();
    global.__authController = auth;
    const { state, saveCreds } = auth;

    const v = await resolveWaVersion();

    if (v) {
        global.logger.info({ version: v.join(".") }, "Baileys version loaded");
    } else {
        global.logger.warn("Could not resolve WhatsApp Web version, using Baileys default");
    }

    const opt = {
        ...(v ? { version: v } : {}),
        logger: logger(),
        browser: Browsers.ubuntu("Chrome"),
        auth: state,
        markOnlineOnConnect: true,
        generateHighQualityLinkPreview: true,
        connectTimeoutMs: 60_000,
        defaultQueryTimeoutMs: 60_000,
        getMessage: async (key) => {
            try {
                const chat = await global.sock?.getChat?.(key.remoteJid);
                return chat?.messages?.[key.id]?.message || undefined;
            } catch {
                return undefined;
            }
        },
    };

    const evt = new EventManager();

    const hdl = await import("./handler.js");
    evt.setHandler(hdl);

    const file = fileURLToPath(import.meta.url);
    const src = dirname(file);
    const plugDir = join(src, "./plugins");

    await loadPlugins(plugDir);

    global.sock = createSocket(opt);
    global.sock.isInit = false;

    global.__pairHandler = pair;
    if (!state.creds.registered && getPairNum()) {
        global.sock.ev.on("connection.update", (update) => {
            if (update.qr && !global.sock?.authState?.creds?.registered) {
                pair(global.sock).catch(() => {});
            }
        });
    }

    global.reloadHandler = await evt.createReloadHandler(opt, saveCreds, auth);

    global.pluginFolder = plugDir;

    global.reloadAllPlugins = async () => {
        return reloadAllPlugins(plugDir);
    };

    global.reloadSinglePlugin = async (fp) => {
        return reloadSinglePlugin(fp, plugDir);
    };

    await global.reloadHandler();

    serialize();
}

async function shutdown(sig) {
    if (isDown) return;
    isDown = true;
    global.__shuttingDown = true;

    global.logger.info(`Shutdown (${sig})...`);

    try {
        cleanupReconnect();

        try {
            const sock = global.sock;
            if (typeof sock?.end === "function") {
                await Promise.race([
                    sock.end(undefined),
                    new Promise((resolve) => setTimeout(resolve, 3000)),
                ]);
            } else if (typeof sock?.ws?.close === "function") {
                sock.ws.close();
            }
        } catch {
        }

        if (auth && typeof auth._dispose === "function") {
            try {
                await Promise.race([
                    auth._dispose(),
                    new Promise((_, rej) =>
                        setTimeout(() => rej(new Error("Dispose timeout")), 5000)
                    ),
                ]);
                auth = null;
                global.logger.debug("Auth disposed");
            } catch (e) {
                global.logger.error({ error: e }, "Auth dispose error");
            }
        }

        releaseInstanceLock();
        global.logger.info("Shutdown ok");
    } catch (e) {
        releaseInstanceLock();
        global.logger.error({ error: e }, "Shutdown error");
    }
}

process.on("exit", releaseInstanceLock);

process.on("SIGTERM", async () => {
    await shutdown("SIGTERM");
    process.exit(0);
});

process.on("SIGINT", async () => {
    await shutdown("SIGINT");
    process.exit(0);
});

let uncaughtCount = 0;
let uncaughtWindowStart = 0;
const MAX_UNCAUGHT = 5;

process.on("uncaughtException", async (e) => {
    const now = Date.now();
    if (now - uncaughtWindowStart > 60_000) {
        uncaughtWindowStart = now;
        uncaughtCount = 0;
    }
    uncaughtCount++;

    global.logger.error({ error: e }, "Uncaught exception");

    // A single unexpected throw should not take the bot offline forever.
    // Only give up if it keeps happening (likely a broken state).
    if (uncaughtCount >= MAX_UNCAUGHT) {
        global.logger.error("Terlalu banyak uncaught exception berturut-turut - keluar");
        await shutdown("uncaughtException");
        process.exit(1);
    }

    try {
        if (!global.sock?.ws?.isOpen && typeof global.reloadHandler === "function") {
            if (!global.__reconnect) {
                global.__reconnect = {
                    attempts: 0,
                    lastAt: 0,
                    cooldownUntil: 0,
                    inflight: false,
                    timer: null,
                    keepAliveTimer: null,
                };
            }
            global.__reconnect.inflight = false;
            global.__reconnect.timer = null;
            await global.reloadHandler(true);
        }
    } catch {
    }
});

process.on("unhandledRejection", (e) => {
    // Plugin / network promises reject all the time; exiting here would make
    // the bot die in the middle of the night. Just log it.
    global.logger.error({ error: e }, "Unhandled rejection");
});

startBot().catch(async (e) => {
    global.logger.fatal({ error: e }, "Fatal");
    await shutdown("fatal");
    process.exit(1);
});
