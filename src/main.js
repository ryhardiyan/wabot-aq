/**
 * @file Liora bot core entry point and lifecycle manager
 * @module main
 * @description Main initialization file for Liora WhatsApp bot - handles
 * authentication, connection management, plugin loading, and graceful shutdown.
 * @license Apache-2.0
 * @author Naruya Izumi
 */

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
    loadPlugins,
    EventManager,
    cleanupReconnect,
    reloadAllPlugins,
    reloadSinglePlugin,
} from "#core/connection.js";
import { naruyaizumi } from "#core/socket.js";

const getPairNum = () => global.config.pairingNumber;
const getPairCode = () => global.config.pairingCode;

let auth = null;
let isDown = false;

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

            // Baileys kadang gagal menyelesaikan query awal (init queries)
            // karena jaringan lambat. Ini non-fatal dan otomatis di-retry,
            // jadi jangan kotori log dengan error yang tidak mengganggu bot.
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
    // WhatsApp rejects stale Web client versions (405 Connection Failure).
    // Prefer the live version served by web.whatsapp.com, then fall back
    // to the version from the Baileys repository.
    for (const fetchVersion of [fetchLatestWaWebVersion, fetchLatestBaileysVersion]) {
        try {
            const result = await fetchVersion();
            if (result?.version?.length) return result.version;
        } catch {
            // Try the next source
        }
    }
    return undefined;
}

async function pair(sock) {
    if (sock.authState?.creds?.registered) return;

    // Only request one pairing code per process so reconnects do not
    // invalidate the code that is currently being entered on the phone.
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
        // The next QR event will retry; requesting before the server is
        // ready makes WhatsApp terminate the connection (428).
        global.logger.error({ error: e }, "Pair error");
    } finally {
        global.__pairingState.pending = false;
    }
}

async function LIORA() {
    auth = useSQLiteAuthState();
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

    // Load plugin dulu, baru buka koneksi WhatsApp. Ini mencegah handshake
    // websocket keburu timeout (408) saat event loop sibuk memuat 50 plugin.
    await loadPlugins(plugDir);

    global.sock = naruyaizumi(opt);
    global.sock.isInit = false;

    // The pairing code is requested when the first QR event arrives:
    // WhatsApp closes the socket (428) if we ask before the server is ready.
    global.__pairHandler = pair;
    if (!state.creds.registered && getPairNum()) {
        global.sock.ev.on("connection.update", (update) => {
            if (update.qr && !global.sock?.authState?.creds?.registered) {
                pair(global.sock).catch(() => {});
            }
        });
    }

    global.reloadHandler = await evt.createReloadHandler(opt, saveCreds);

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

    global.logger.info(`Shutdown (${sig})...`);

    try {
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

        cleanupReconnect();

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

        global.logger.info("Shutdown ok");
    } catch (e) {
        global.logger.error({ error: e }, "Shutdown error");
    }
}

process.on("SIGTERM", async () => {
    await shutdown("SIGTERM");
    process.exit(0);
});

process.on("SIGINT", async () => {
    await shutdown("SIGINT");
    process.exit(0);
});

process.on("uncaughtException", async (e) => {
    global.logger.error({ error: e }, "Uncaught");
    await shutdown("uncaughtException");
    process.exit(1);
});

process.on("unhandledRejection", async (e) => {
    global.logger.error({ error: e }, "Unhandled");
    await shutdown("unhandledRejection");
    process.exit(1);
});

LIORA().catch(async (e) => {
    global.logger.fatal({ error: e }, "Fatal");
    await shutdown("fatal");
    process.exit(1);
});