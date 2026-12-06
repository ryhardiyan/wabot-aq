import { inspect } from "node:util";
import { readFileSync, existsSync } from "node:fs";

try {
    if (existsSync(".env")) {
        if (typeof process.loadEnvFile === "function") {
            process.loadEnvFile(".env");
        } else {
            const envLines = readFileSync(".env", "utf-8").split(/\r?\n/);
            for (const line of envLines) {
                const trimmed = line.trim();
                if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
                    const idx = trimmed.indexOf("=");
                    const k = trimmed.slice(0, idx).trim();
                    const v = trimmed.slice(idx + 1).trim();
                    if (k && !process.env[k]) {
                        process.env[k] = v.replace(/^["']|["']$/g, "");
                    }
                }
            }
        }
    }
} catch {
}

const sanitizeUrl = (url, fallback) => {
    try {
        if (!url) return fallback;
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return fallback;
        return url;
    } catch {
        return fallback;
    }
};

const generatePairingCode = () => {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let code = "";
    for (let i = 0; i < 8; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
};

const parseBoolean = (value, defaultValue) => {
    if (value === undefined || value === null) return defaultValue;
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
        const lower = value.toLowerCase();
        if (lower === "true") return true;
        if (lower === "false") return false;
    }
    return defaultValue;
};

const initializeLogger = () => {
    if (globalThis.logger) return globalThis.logger;

    const logLevel = (process.env.LOG_LEVEL || "info").toLowerCase();
    const usePretty = parseBoolean(process.env.LOG_PRETTY, true);

    const LEVEL_NUMBERS = {
        fatal: 60,
        error: 50,
        warn: 40,
        info: 30,
        debug: 20,
        trace: 10,
    };

    const COLORS = {
        reset: "\x1b[0m",
        bright: "\x1b[1m",
        red: "\x1b[31m",
        green: "\x1b[32m",
        yellow: "\x1b[33m",
        blue: "\x1b[34m",
        cyan: "\x1b[36m",
        gray: "\x1b[90m",
        magenta: "\x1b[35m",
    };

    const LEVEL_COLORS = {
        fatal: `${COLORS.bright}${COLORS.red}`,
        error: COLORS.red,
        warn: COLORS.yellow,
        info: COLORS.green,
        debug: COLORS.cyan,
        trace: COLORS.gray,
    };

    const LEVEL_NAMES = {
        fatal: "FATAL",
        error: "ERROR",
        warn: "WARN",
        info: "INFO",
        debug: "DEBUG",
        trace: "TRACE",
    };

    const currentLevelNumber =
        logLevel === "silent" ? 100 : LEVEL_NUMBERS[logLevel] || LEVEL_NUMBERS.info;

    const formatTime = () => {
        const now = new Date();
        return now.toTimeString().slice(0, 5);
    };

    const formatObject = (obj, indent = "    ") => {
        const lines = [];
        for (const [key, value] of Object.entries(obj)) {
            let formattedValue = value;

            if (value === null) formattedValue = "null";
            else if (value === undefined) formattedValue = "undefined";
            else if (typeof value === "object") {
                formattedValue = inspect(value, { colors: false, depth: 1 });
            } else if (typeof value === "boolean") {
                formattedValue = value ? "true" : "false";
            } else if (typeof value === "number") {
                formattedValue = value.toString();
            }

            lines.push(`${indent}${COLORS.magenta}${key}${COLORS.reset} : ${formattedValue}`);
        }
        return lines.join("\n");
    };

    const formatPretty = (level, args) => {
        const timeStr = `${COLORS.gray}[${formatTime()}]${COLORS.reset}`;
        const levelColor = LEVEL_COLORS[level] || COLORS.reset;
        const levelName = LEVEL_NAMES[level] || level.toUpperCase();

        let message;
        let objectLines = "";

        const strings = [];
        let object = null;

        for (const arg of args) {
            if (typeof arg === "object" && arg !== null && !(arg instanceof Error)) {
                object = arg;
            } else {
                strings.push(String(arg));
            }
        }

        message = strings.join(" ");

        if (object) {
            objectLines = "\n" + formatObject(object);
        }

        return `${timeStr} ${levelColor}${levelName}${COLORS.reset}: ${message}${objectLines}`;
    };

    const formatJson = (level, args) => {
        let message = "";
        const extraFields = [];

        for (const arg of args) {
            if (typeof arg === "object" && arg !== null && !(arg instanceof Error)) {
                for (const [key, value] of Object.entries(arg)) {
                    extraFields.push(
                        `"${key}":${typeof value === "string" ? `"${value}"` : value}`
                    );
                }
            } else {
                message += String(arg) + " ";
            }
        }

        const fields = [
            `"level":${LEVEL_NUMBERS[level]}`,
            `"time":${Date.now()}`,
            `"msg":"${message.trim()}"`,
            `"pid":${process.pid}`,
            ...extraFields,
        ];

        return `{${fields.join(",")}}`;
    };

    const log = (level, ...args) => {
        const levelNumber = LEVEL_NUMBERS[level];
        if (levelNumber === undefined || levelNumber < currentLevelNumber) return;
        if (logLevel === "silent") return;

        const logMessage = usePretty ? formatPretty(level, args) : formatJson(level, args);
        console.log(logMessage);
    };

    const logger = {
        fatal: (...args) => log("fatal", ...args),
        error: (...args) => log("error", ...args),
        warn: (...args) => log("warn", ...args),
        info: (...args) => log("info", ...args),
        debug: (...args) => log("debug", ...args),
        trace: (...args) => log("trace", ...args),

        child: (bindings) => {
            const childLogger = {
                fatal: (...args) => log("fatal", bindings, ...args),
                error: (...args) => log("error", bindings, ...args),
                warn: (...args) => log("warn", bindings, ...args),
                info: (...args) => log("info", bindings, ...args),
                debug: (...args) => log("debug", bindings, ...args),
                trace: (...args) => log("trace", bindings, ...args),
                child: (additionalBindings) => logger.child({ ...bindings, ...additionalBindings }),
                level: logLevel,
                isLevelEnabled: (level) => {
                    const levelKey = level.toLowerCase();
                    const levelNum = LEVEL_NUMBERS[levelKey];
                    return levelNum !== undefined && levelNum >= currentLevelNumber;
                },
            };

            return childLogger;
        },

        isLevelEnabled: (level) => {
            const levelKey = level.toLowerCase();
            const levelNum = LEVEL_NUMBERS[levelKey];
            return levelNum !== undefined && levelNum >= currentLevelNumber;
        },

        level: logLevel,
    };

    globalThis.logger = logger;
    return logger;
};

const logger = initializeLogger();

const initializeConfig = () => {
    const ownersEnv = (process.env.OWNERS || "").trim();
    let owners = [];

    if (ownersEnv) {
        if (ownersEnv.includes(",")) {
            owners = ownersEnv
                .split(",")
                .map((o) => o.trim())
                .filter(Boolean);
        } else if (ownersEnv.startsWith("[")) {
            try {
                const parsed = JSON.parse(ownersEnv);
                if (Array.isArray(parsed)) {
                    owners = parsed.filter((o) => typeof o === "string" && o.trim());
                }
            } catch {
                logger.warn("Invalid OWNERS format, use comma-separated values");
            }
        } else {
            owners = [ownersEnv];
        }
    }

    const config = {
        owner: owners,
        pairingNumber: (process.env.PAIRING_NUMBER || "").trim(),
        pairingCode: (process.env.PAIRING_CODE || "").trim().toUpperCase() || generatePairingCode(),
        watermark: process.env.WATERMARK || "Luoyisse",
        author: process.env.AUTHOR || "RyharDev",
        stickpack: process.env.STICKPACK || "Luoyisse",
        stickauth: process.env.STICKAUTH || "© RyharDev",
        thumbnailUrl: sanitizeUrl(process.env.THUMBNAIL_URL),
        self: parseBoolean(process.env.SELF, false),
    };

    if (config.pairingCode.length !== 8 || !/^[A-Z0-9]{8}$/.test(config.pairingCode)) {
        logger.warn("Invalid PAIRING_CODE format, generating new one");
        config.pairingCode = generatePairingCode();
    }

    return config;
};

global.config = initializeConfig();

global.timestamp = { start: new Date() };

global.loading = async (m, sock, back = false) => {
    if (!sock || !m || !m.chat || !m.key) return;

    try {
        if (back) {
            await sock.sendMessage(m.chat, {
                react: {
                    text: '',
                    key: m.key
                }
            });
        } else {
            await sock.sendMessage(m.chat, {
                react: {
                    text: '🍥',
                    key: m.key
                }
            });
        }
    } catch (e) {
        global.logger?.error({ error: e.message }, "Loading reaction error");
    }
};

const FAILURE_MESSAGES = {
    owner: {
        title: "[ACCESS DENIED]",
        body: "This command is restricted to the system owner only.\nContact the administrator for permission.",
    },
    group: {
        title: "[ACCESS DENIED]",
        body: "This command can only be executed within a group context.",
    },
    admin: {
        title: "[ACCESS DENIED]",
        body: "You must be a group administrator to perform this action.",
    },
    botAdmin: {
        title: "[ACCESS DENIED]",
        body: "System privileges insufficient.\nGrant admin access to the bot to continue.",
    },
    restrict: {
        title: "[ACCESS BLOCKED]",
        body: "This feature is currently restricted or disabled by configuration.",
    },
    self: {
        title: "[SELF MODE ENABLED]",
        body: "This bot is currently in self mode.\nOnly the owner can use commands.",
    },
};

global.dfail = async (type, m, sock) => {
    if (!type || !m || !sock || !m.chat) return;

    const failureConfig = FAILURE_MESSAGES[type];
    if (!failureConfig) return;

    const messageText = `\`\`\`\n${failureConfig.title}\n${failureConfig.body}\n\`\`\``;

    try {
        await sock.sendMessage(
            m.chat,
            {
                text: messageText,
                contextInfo: {
                    externalAdReply: {
                        title: "ACCESS CONTROL SYSTEM",
                        body: global.config.watermark,
                        mediaType: 1,
                        thumbnailUrl: global.config.thumbnailUrl,
                        renderLargerThumbnail: true,
                    },
                },
            },
            { quoted: m }
        );
    } catch {
        await sock.sendMessage(m.chat, { text: messageText }, { quoted: m });
    }
};
