import fs from "node:fs";
import path from "node:path";

const DB_PATH = path.resolve("./src/database/lid-pn.json");
const SAVE_DELAY = 1500;

const lidToPn = new Map();
const pnToLid = new Map();

const digits = (value) => String(value ?? "").replace(/\D/g, "");
const userPart = (jid) => String(jid ?? "").trim().split("@")[0].split(":")[0];

const isLid = (jid) => typeof jid === "string" && jid.endsWith("@lid");
const isPn = (jid) => typeof jid === "string" && jid.endsWith("@s.whatsapp.net");

export function toPnUser(value) {
    let num = digits(userPart(value));
    if (!num) return "";
    if (num.startsWith("0")) num = `62${num.slice(1)}`;
    return num;
}

export function toLidUser(value) {
    return digits(userPart(value));
}

export function toPnJid(value) {
    const num = toPnUser(value);
    return num ? `${num}@s.whatsapp.net` : "";
}

export function toLidJid(value) {
    const num = toLidUser(value);
    return num ? `${num}@lid` : "";
}

export function looksLikePhone(value) {
    const num = toPnUser(value);
    if (!num) return false;
    if (lidToPn.has(num)) return false;
    return num.length >= 10 && num.length <= 15 && num.startsWith("62");
}

function load() {
    try {
        if (!fs.existsSync(DB_PATH)) return;
        const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf-8"));
        for (const [lid, pn] of Object.entries(parsed.lidToPn || {})) {
            if (!lid || !pn) continue;
            lidToPn.set(String(lid), String(pn));
            pnToLid.set(String(pn), String(lid));
        }
    } catch (e) {
        global.logger?.warn?.({ error: e.message }, "Gagal memuat database LID-PN");
    }
}

let saveTimer = null;
function save() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(
                DB_PATH,
                JSON.stringify({ lidToPn: Object.fromEntries(lidToPn) }, null, 2),
                "utf-8"
            );
        } catch (e) {
            global.logger?.warn?.({ error: e.message }, "Gagal menyimpan database LID-PN");
        }
    }, SAVE_DELAY);
    saveTimer.unref?.();
}

load();

export function recordMapping(lid, pn) {
    const lidUser = toLidUser(lid);
    const pnUser = toPnUser(pn);
    if (!lidUser || !pnUser) return false;
    if (lidUser === pnUser) return false;

    const changed = lidToPn.get(lidUser) !== pnUser;
    lidToPn.set(lidUser, pnUser);
    pnToLid.set(pnUser, lidUser);
    if (changed) save();
    return changed;
}

export function getPnForLid(lid) {
    const lidUser = toLidUser(lid);
    if (!lidUser) return null;
    const pnUser = lidToPn.get(lidUser);
    return pnUser ? `${pnUser}@s.whatsapp.net` : null;
}

export function getLidForPn(pn) {
    const pnUser = toPnUser(pn);
    if (!pnUser) return null;
    const lidUser = pnToLid.get(pnUser);
    return lidUser ? `${lidUser}@lid` : null;
}

export function hasMapping(lid) {
    return !!getPnForLid(lid);
}

export function resolveSender(m) {
    const key = m?.key || {};
    const raw = m?.sender || key.participant || key.remoteJid || "";

    let lid = null;
    let pn = null;

    if (isLid(raw)) lid = raw;
    else if (isPn(raw)) pn = raw;

    const hints = [
        key.senderPn,
        key.participantAlt,
        key.remoteJidAlt,
        key.senderLid,
        key.participantPn,
        m?.senderPn,
        m?.participantAlt,
        m?.remoteJidAlt,
    ].filter(Boolean);

    for (const hint of hints) {
        if (!pn && (isPn(hint) || looksLikePhone(hint))) pn = toPnJid(hint);
        else if (!lid && isLid(hint)) lid = hint;
    }

    if (lid && !pn) pn = getPnForLid(lid);
    if (pn && !lid) lid = getLidForPn(pn);

    if (lid && pn) recordMapping(lid, pn);

    return {
        jid: pn || lid || raw,
        phone: pn ? toPnUser(pn) : null,
        lid: lid || null,
        pn: pn || null,
        isLid: !!lid && !pn,
    };
}

export function resolvePhone(id) {
    if (!id) return null;
    if (isLid(id)) return getPnForLid(id);
    if (isPn(id)) return id;
    const fromLid = getPnForLid(id);
    if (fromLid) return fromLid;
    const pnUser = toPnUser(id);
    return pnToLid.has(pnUser) ? `${pnUser}@s.whatsapp.net` : null;
}

export function rememberContacts(contacts) {
    if (!Array.isArray(contacts)) return;
    for (const contact of contacts) {
        if (!contact?.id || !contact?.lid) continue;
        if (isLid(contact.id)) recordMapping(contact.id, contact.lid);
        else if (isPn(contact.id)) recordMapping(contact.lid, contact.id);
        else if (looksLikePhone(contact.id)) recordMapping(contact.lid, contact.id);
    }
}

export function rememberGroupParticipants(metadata) {
    const participants = metadata?.participants;
    if (!Array.isArray(participants)) return;
    for (const p of participants) {
        if (!p) continue;
        const pn = p.phoneNumber || (isPn(p.id) ? p.id : "");
        const lid = isLid(p.id) ? p.id : p.lid || "";
        if (pn && lid) recordMapping(lid, pn);
    }
}

export function bindLidResolver(sock) {
    if (!sock?.ev?.on) return;

    sock.ev.on("contacts.upsert", rememberContacts);
    sock.ev.on("contacts.update", rememberContacts);
    sock.ev.on("messaging-history.set", (data) => rememberContacts(data?.contacts));

    sock.ev.on("chats.phoneNumberShare", ({ lid, jid }) => {
        if (lid && jid) recordMapping(lid, jid);
    });

    sock.ev.on("groups.update", (updates) => {
        for (const update of updates || []) rememberGroupParticipants(update);
    });

    sock.ev.on("group-participants.update", (update) => rememberGroupParticipants(update));

    const rememberSelf = () => {
        if (sock.user?.lid && sock.user?.id) recordMapping(sock.user.lid, sock.user.id);
    };

    rememberSelf();
    sock.ev.on("connection.update", ({ connection }) => {
        if (connection === "open") rememberSelf();
    });
}

export const lidResolver = {
    recordMapping,
    getPnForLid,
    getLidForPn,
    resolvePhone,
    resolveSender,
    rememberContacts,
    rememberGroupParticipants,
    bindLidResolver,
    looksLikePhone,
    toPnUser,
    toLidUser,
    toPnJid,
    toLidJid,
    hasMapping,
};

export default lidResolver;
