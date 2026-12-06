import path from "path";

export const DEFAULT_DB = path.join(process.cwd(), "src", "database", "database.json");

export const makeKey = (type, id) => `${type}-${id}`;

export function validateKey(key) {
    return typeof key === "string" && key.length > 0 && key.length < 512;
}

export function validateValue(value) {
    return value !== undefined;
}

const signalHandlers = new Map();
let signalHandlersInitialized = false;
let isExiting = false;
let exitTimeout = null;

function exitHandler() {
    if (isExiting) return;
    isExiting = true;

    for (const [, handler] of signalHandlers) {
        try {
            handler();
        } catch {
        }
    }
}

function fullExitHandler(signal) {
    exitHandler();
    const code = signal === "SIGINT" ? 130 : 143;

    if (exitTimeout) {
        clearTimeout(exitTimeout);
    }

    exitTimeout = setTimeout(() => process.exit(code), 500);
    exitTimeout.unref?.();
}

export function initializeSignalHandlers() {
    if (signalHandlersInitialized) return;
    signalHandlersInitialized = true;

    try {
        process.once("exit", () => exitHandler());
        process.once("SIGINT", () => fullExitHandler("SIGINT"));
        process.once("SIGTERM", () => fullExitHandler("SIGTERM"));
        process.on("uncaughtException", () => {
        });

        process.on("unhandledRejection", () => {
        });
    } catch {
    }
}

export function registerSignalHandler(id, handler) {
    if (typeof handler !== "function" || !id) {
        return false;
    }
    signalHandlers.set(id, handler);
    return true;
}

export function unregisterSignalHandler(id) {
    return signalHandlers.delete(id);
}
