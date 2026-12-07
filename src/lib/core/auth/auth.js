import { initAuthCreds, makeCacheableSignalKeyStore } from "@whiskeysockets/baileys";
import db from "./core.js";

// Key types that represent the live Signal/Noise session with WhatsApp.
// Wiping these forces a fresh handshake while KEEPING the account logged in
// (creds.me + registration are untouched), so no re-pair is needed.
const SIGNAL_KEY_TYPES = ["pre-key", "session", "sender-key", "sender-key-memory"];

export function useJSONAuthState(_dbPath, options = {}) {
    let creds = db.getCreds();
    if (!creds || typeof creds !== "object") {
        creds = initAuthCreds();
        db.setCreds(creds);
    }

    const state = { creds, keys: null };

    const keysGet = async (type, ids) => {
        const result = {};
        for (const id of ids) {
            const val = db.getKey(type, id);
            if (val !== undefined && val !== null) {
                result[id] = val;
            }
        }
        return result;
    };

    const keysSet = async (data) => {
        if (!data || typeof data !== "object") return;
        for (const type in data) {
            const bucket = data[type];
            for (const id in bucket) {
                db.setKey(type, id, bucket[id]);
            }
        }
    };

    const keysClear = async () => {
        db.clearKeys();
    };

    const rawKeys = {
        get: keysGet,
        set: keysSet,
        clear: keysClear,
    };

    // The cacheable wrapper keeps a 5-minute in-memory cache. On reconnect the
    // cached entries can be stale (the server has rotated session state), which
    // is one of the causes of endless "Stream Errored (ack)" loops. Because the
    // wrapper below delegates to `cachedKeys` at call time, we can rebuild it
    // without replacing the `state` object that Baileys already holds.
    let cachedKeys = makeCacheableSignalKeyStore(rawKeys, options.logger || global.logger);

    state.keys = {
        get: (type, ids) => cachedKeys.get(type, ids),
        set: (data) => cachedKeys.set(data),
        clear: () => cachedKeys.clear(),
    };

    function saveCreds(nextCreds) {
        if (nextCreds && typeof nextCreds === "object") {
            Object.assign(creds, nextCreds);
        }
        if (creds && typeof creds === "object") {
            state.creds = creds;
            db.setCreds(creds);
            return true;
        }
        return false;
    }

    return {
        state,
        saveCreds,
        _flushNow: async () => {
            db.flush();
        },
        _resetSignalKeyCache: () => {
            cachedKeys = makeCacheableSignalKeyStore(
                rawKeys,
                options.logger || global.logger
            );
            return true;
        },
        _resetSignalKeys: () => {
            const removed = db.removeKeys(SIGNAL_KEY_TYPES);
            cachedKeys = makeCacheableSignalKeyStore(
                rawKeys,
                options.logger || global.logger
            );
            return removed;
        },
        _beforeReconnect: () => {
            // Always drop the in-memory key cache before a new socket starts.
            cachedKeys = makeCacheableSignalKeyStore(
                rawKeys,
                options.logger || global.logger
            );
        },
        _dispose: async () => {
            db.flush();
        },
    };
}

export const useSQLiteAuthState = useJSONAuthState;
