import { readdir, stat } from "node:fs/promises";
import { join, relative, normalize } from "node:path";
import { createSocket } from "./socket.js";
import { DisconnectReason } from "@whiskeysockets/baileys";

export async function getAllPlugins(dir) {
    const results = [];

    try {
        const files = await readdir(dir);

        for (const file of files) {
            const filepath = join(dir, file);

            try {
                const stats = await stat(filepath);

                if (stats.isDirectory()) {
                    const nested = await getAllPlugins(filepath);
                    results.push(...nested);
                } else if (file.endsWith(".js")) {
                    results.push(filepath);
                }
            } catch {
            }
        }
    } catch {
    }

    return results;
}

export async function loadPlugins(pluginFolder) {
    let success = 0, failed = 0;

    const oldPlugins = global.plugins || {};
    for (const plugin of Object.values(oldPlugins)) {
        if (typeof plugin.cleanup === "function") {
            try {
                await plugin.cleanup();
            } catch {
            }
        }
    }

    global.plugins = {};

    const files = await getAllPlugins(pluginFolder);

    for (const filepath of files) {
        const filename = normalize(relative(pluginFolder, filepath)).replace(/\\/g, "/");

        try {
            const module = await import(`${filepath}?init=${Date.now()}`);

            if (typeof module.default?.init === "function") {
                await module.default.init();
            } else if (typeof module.init === "function") {
                await module.init();
            }

            global.plugins[filename] = module.default || module;
            success++;
        } catch (e) {
            global.logger?.error({ file: filename, error: e }, "Plugin failed to load");
            delete global.plugins[filename];
            failed++;
        }
    }

    global.logger?.info({ success, failed }, "Plugins loaded");

    return { success, failed };
}

export class EventManager {
    constructor() {
        this.eventHandlers = new Map();
        this.isInit = true;
        this.currentHandler = null;
    }

    clear() {
        this.eventHandlers.clear();
    }

    setHandler(handler) {
        this.currentHandler = handler;
    }

    registerHandlers(sock, handler, saveCreds) {
        const messageHandler = handler?.handler?.bind(sock) || (() => {});
        const connectionHandler = handleDisconnect.bind(sock);
        const credsHandler = saveCreds?.bind(sock) || (() => {});

        sock.handler = messageHandler;
        sock.connectionUpdate = connectionHandler;
        sock.credsUpdate = credsHandler;

        if (sock?.ev) {
            const handlers = [
                { event: "messages.upsert", handler: messageHandler },
                { event: "connection.update", handler: connectionHandler },
                { event: "creds.update", handler: credsHandler },
            ];

            for (const { event, handler: hdlr } of handlers) {
                if (typeof hdlr === "function") {
                    sock.ev.on(event, hdlr);
                    this.eventHandlers.set(event, hdlr);
                }
            }
        }
    }

    unregisterHandlers(sock) {
        if (sock?.ev) {
            for (const [event, handler] of this.eventHandlers) {
                try {
                    sock.ev.off(event, handler);
                } catch {
                }
            }
        }
        this.clear();
    }

    async createReloadHandler(connectionOptions, saveCreds, authController) {
        const eventManager = this;
        const handlerPath = join(process.cwd(), "src", "handler.js");

        return async function (restartsock = false) {
            let handler = eventManager.currentHandler;

            try {
                const HandlerModule = await import(`${handlerPath}?update=${Date.now()}`);
                if (HandlerModule && typeof HandlerModule.handler === "function") {
                    handler = HandlerModule;
                    eventManager.setHandler(handler);
                }
            } catch {
            }

            if (!handler) return false;

            if (restartsock) {
                const old = global.sock;

                eventManager.unregisterHandlers(old);
                global.sock = null;

                try {
                    old?.ev?.removeAllListeners?.();
                } catch {
                }

                try {
                    if (typeof old?.end === "function") {
                        old.end(undefined);
                    } else if (typeof old?.ws?.close === "function") {
                        old.ws.close();
                    }
                } catch {
                }

                try {
                    authController?._beforeReconnect?.();
                } catch {
                }

                await new Promise((resolve) => setTimeout(resolve, 100));

                if (typeof global.gc === "function") {
                    global.gc();
                }

                global.sock = createSocket(connectionOptions);
                eventManager.isInit = true;
            }

            eventManager.registerHandlers(global.sock, handler, saveCreds);

            eventManager.isInit = false;
            return true;
        };
    }
}

const reconnectBaseDelay = (reason) => {
    switch (reason) {
        case DisconnectReason.restartRequired:
            return 2_000;
        case DisconnectReason.connectionClosed:
            return 3_000;
        case DisconnectReason.connectionLost:
        case DisconnectReason.timedOut:
            return 5_000;
        case DisconnectReason.badSession:
            return 5_000;
        case DisconnectReason.multideviceMismatch:
            return 5_000;
        case DisconnectReason.unavailableService:
            return 15_000;
        case DisconnectReason.connectionReplaced:
            // Another client/instance is using this session. Do not fight it.
            return 20_000;
        default:
            return 3_000;
    }
};

const makeReconnectState = () => ({
    attempts: 0,
    lastAt: 0,
    cooldownUntil: 0,
    inflight: false,
    timer: null,
    keepAliveTimer: null,
    connectGuard: null,
    softResets: 0,
    lastSoftResetAt: 0,
    openedAt: 0,
});

export async function handleDisconnect({ lastDisconnect, isNewLogin, connection, qr }) {
    // Ignore late events fired by a socket that has already been replaced.
    // Without this, a dying socket can trigger an endless recreate loop.
    if (global.sock && this && this !== global.sock) {
        return;
    }

    const st = (global.__reconnect ??= makeReconnectState());
    for (const [key, value] of Object.entries(makeReconnectState())) {
        st[key] ??= value;
    }

    const statusCode = lastDisconnect?.error?.output?.statusCode;
    const reason = statusCode || 0;
    const errorMessage = String(lastDisconnect?.error?.message || "");

    const startKeepAlive = () => {
        if (st.keepAliveTimer) return;
        st.keepAliveTimer = setInterval(() => {
            try {
                global.timestamp.lastTick = Date.now();
            } catch {
            }
        }, 45_000);
        st.keepAliveTimer.unref?.();
    };

    const stopKeepAlive = () => {
        if (st.keepAliveTimer) {
            clearInterval(st.keepAliveTimer);
            st.keepAliveTimer = null;
        }
    };

    const clearConnectGuard = () => {
        if (st.connectGuard) {
            clearTimeout(st.connectGuard);
            st.connectGuard = null;
        }
    };

    // If the freshly created socket never reaches "open" and never fires
    // "close" (can happen on a tiny VPS / flaky network), force another try.
    const armConnectGuard = () => {
        clearConnectGuard();
        st.connectGuard = setTimeout(() => {
            st.connectGuard = null;
            let open = false;
            try {
                open = !!global.sock?.ws?.isOpen;
            } catch {
            }
            if (open) return;

            if (st.inflight || st.timer) {
                armConnectGuard();
                return;
            }

            global.logger?.warn("Socket belum terbuka setelah reconnect - mencoba lagi");
            scheduleRecover(DisconnectReason.connectionLost, "connect-guard");
        }, 90_000);
    };

    const scheduleRecover = (code, source) => {
        if (global.__shuttingDown) return;
        if (st.inflight || st.timer) return;

        st.inflight = true;
        st.attempts += 1;

        const base = reconnectBaseDelay(code);
        const exp = Math.min(120_000, Math.round(base * Math.pow(1.7, Math.max(0, st.attempts - 1))));
        const jitter = Math.round(exp * Math.random() * 0.25);
        const delay = Math.max(1_000, Math.min(120_000, exp + jitter));

        global.logger?.warn(
            { statusCode: code || undefined, attempt: st.attempts, delayMs: delay, source },
            "Menjadwalkan reconnect otomatis"
        );

        st.timer = setTimeout(async () => {
            st.timer = null;
            try {
                if (typeof global.reloadHandler === "function") {
                    await global.reloadHandler(true);
                } else if (typeof global.sock?.ws?.close === "function") {
                    global.sock.ws.close();
                }
                st.lastAt = Date.now();
            } catch (e) {
                global.logger?.error({ error: e }, "Reconnect gagal");
            } finally {
                st.inflight = false;
                armConnectGuard();
            }
        }, delay);
    };

    if (isNewLogin) global.sock.isInit = true;

    if (
        qr &&
        !this?.authState?.creds?.registered &&
        typeof global.__pairHandler === "function"
    ) {
        global.__pairHandler(this).catch(() => {});
    }

    switch (connection) {
        case "connecting":
            global.logger?.info("Connecting to WhatsApp...");
            break;

        case "open":
            st.attempts = 0;
            st.cooldownUntil = 0;
            st.inflight = false;
            st.softResets = 0;
            st.openedAt = Date.now();
            global.__everConnected = true;
            global.__needsRepair = false;
            clearConnectGuard();
            startKeepAlive();
            global.timestamp.connect = new Date();
            global.logger?.info("Connected successfully!");
            return;

        case "close": {
            stopKeepAlive();
            const startupTransient =
                !global.__everConnected &&
                (reason === 0 ||
                    reason === DisconnectReason.timedOut ||
                    reason === DisconnectReason.restartRequired);
            if (startupTransient) {
                global.logger?.debug(
                    { statusCode: reason || undefined },
                    "Transient startup disconnect - reconnecting"
                );
            } else {
                global.logger?.warn(
                    { statusCode: reason || undefined, error: lastDisconnect?.error?.message },
                    "Connection closed"
                );
            }
            break;
        }
    }

    if (!lastDisconnect?.error) {
        if (connection === "close") scheduleRecover(0, "close-without-error");
        return;
    }

    // Only these two mean the credentials themselves are gone. Everything
    // else (including 500/"ack" which Baileys maps from any unknown stream
    // error) is recoverable without re-pairing.
    const isLoggedOut = reason === DisconnectReason.loggedOut;
    const isForbidden = reason === DisconnectReason.forbidden;

    if (isLoggedOut || isForbidden) {
        st.attempts = 0;
        st.cooldownUntil = 0;
        clearConnectGuard();
        stopKeepAlive();
        global.__needsRepair = true;
        global.logger?.error(
            { statusCode: reason },
            isForbidden
                ? "Akun diblokir/dilarang WhatsApp (403) - reconnect otomatis dihentikan"
                : "Sesi tidak valid (401 loggedOut) - perlu pairing ulang"
        );
        return;
    }

    const sessionLooksCorrupt =
        reason === DisconnectReason.badSession ||
        /ack|bad mac|bad session|stream errored/i.test(errorMessage);

    // IMPORTANT: only refresh the in-memory cache here. Do NOT wipe stored
    // session/pre-key material automatically: deleting sessions (especially
    // pre-keys) is exactly what produces "No matching sessions found" and
    // "Bad MAC" floods afterwards. The cache refresh is non-destructive and
    // is enough for the reconnect handshake.
    if (sessionLooksCorrupt && this?.authState?.creds?.registered) {
        const now = Date.now();
        const sinceRefresh = now - (st.lastSoftResetAt || 0);

        if (sinceRefresh > 60_000) {
            st.lastSoftResetAt = now;
            try {
                global.__authController?._resetSignalKeyCache?.();
                global.logger?.warn("Cache Signal di-refresh (tanpa menghapus key sesi)");
            } catch (e) {
                global.logger?.error({ error: e }, "Gagal refresh cache signal");
            }
        }
    }

    scheduleRecover(reason, sessionLooksCorrupt ? "bad-session" : "disconnect");
    global.timestamp.connect = new Date();
}

export function cleanupReconnect() {
    if (!global.__reconnect) {
        global.__reconnect = makeReconnectState();
        return;
    }

    if (global.__reconnect.timer) {
        clearTimeout(global.__reconnect.timer);
        global.__reconnect.timer = null;
    }

    if (global.__reconnect.connectGuard) {
        clearTimeout(global.__reconnect.connectGuard);
        global.__reconnect.connectGuard = null;
    }

    if (global.__reconnect.keepAliveTimer) {
        clearInterval(global.__reconnect.keepAliveTimer);
        global.__reconnect.keepAliveTimer = null;
    }

    Object.assign(global.__reconnect, makeReconnectState());
}

export async function reloadSinglePlugin(filepath, pluginFolder) {
    try {
        const filename = normalize(relative(pluginFolder, filepath)).replace(/\\/g, "/");
        const oldPlugin = global.plugins[filename];

        if (oldPlugin && typeof oldPlugin.cleanup === "function") {
            try {
                await oldPlugin.cleanup();
            } catch {
            }
        }

        const module = await import(`${filepath}?reload=${Date.now()}`);

        if (typeof module.default?.init === "function") {
            await module.default.init();
        } else if (typeof module.init === "function") {
            await module.init();
        }

        global.plugins[filename] = module.default || module;
        return true;
    } catch {
        return false;
    }
}

export async function reloadAllPlugins(pluginFolder) {
    return loadPlugins(pluginFolder);
}
