/**
 * @file LID <-> PN (phone number) mapping resolver
 * @module lib/lidResolver
 * @description WhatsApp sekarang memakai dua jenis identitas: JID nomor telepon (PN, `62xxx@s.whatsapp.net`)
 * dan LID (`2659xxx@lid`, angka acak yang TIDAK ada hubungannya dengan nomor telepon).
 * Modul ini menyimpan pemetaan LID -> PN dari sumber resmi WhatsApp (contacts sync,
 * `chats.phoneNumberShare`, metadata grup) dan menyediakan helper untuk menampilkan
 * nomor asli alih-alih angka LID.
 * @license Apache-2.0
 */

import fs from "node:fs";
import path from "node:path";

const DB_PATH = path.resolve("./src/database/lid-pn.json");
const SAVE_DELAY = 1500;

const lidToPn = new Map(); // "2659xxx" -> "6282xxx"
const pnToLid = new Map(); // "6282xxx" -> "2659xxx"

const digits = (value) => String(value ?? "").replace(/\D/g, "");
const userPart = (jid) => String(jid ?? "").trim().split("@")[0].split(":")[0];

const isLid = (jid) => typeof jid === "string" && jid.endsWith("@lid");
const isPn = (jid) => typeof jid === "string" && jid.endsWith("@s.whatsapp.net");

/**
 * Normalisasi input apa pun menjadi user PN (hanya angka, "08" -> "628")
 * @param {string} value
 * @returns {string}
 */
export function toPnUser(value) {
    let num = digits(userPart(value));
    if (!num) return "";
    if (num.startsWith("0")) num = `62${num.slice(1)}`;
    return num;
}

/**
 * Normalisasi input apa pun menjadi user LID (hanya angka)
 * @param {string} value
 * @returns {string}
 */
export function toLidUser(value) {
    return digits(userPart(value));
}

/**
 * JID PN lengkap dari sebuah nomor/jid
 * @param {string} value
 * @returns {string}
 */
export function toPnJid(value) {
    const num = toPnUser(value);
    return num ? `${num}@s.whatsapp.net` : "";
}

/**
 * JID LID lengkap dari sebuah lid/nomor lid
 * @param {string} value
 * @returns {string}
 */
export function toLidJid(value) {
    const num = toLidUser(value);
    return num ? `${num}@lid` : "";
}

/**
 * Apakah nilai ini terlihat seperti nomor telepon yang valid (bukan LID)?
 * Nomor Indonesia minimal 10 digit dan diawali 62 setelah normalisasi.
 * @param {string} value
 * @returns {boolean}
 */
export function looksLikePhone(value) {
    const num = toPnUser(value);
    if (!num) return false;
    if (lidToPn.has(num)) return false; // angka ini sudah dikenal sebagai LID, bukan nomor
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

/**
 * Simpan pemetaan LID -> PN
 * @param {string} lid - JID LID atau user LID
 * @param {string} pn - JID PN atau nomor telepon
 * @returns {boolean} true jika pemetaan baru/berubah
 */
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

/**
 * Ambil JID PN dari sebuah LID
 * @param {string} lid
 * @returns {string|null}
 */
export function getPnForLid(lid) {
    const lidUser = toLidUser(lid);
    if (!lidUser) return null;
    const pnUser = lidToPn.get(lidUser);
    return pnUser ? `${pnUser}@s.whatsapp.net` : null;
}

/**
 * Ambil JID LID dari sebuah PN
 * @param {string} pn
 * @returns {string|null}
 */
export function getLidForPn(pn) {
    const pnUser = toPnUser(pn);
    if (!pnUser) return null;
    const lidUser = pnToLid.get(pnUser);
    return lidUser ? `${lidUser}@lid` : null;
}

/**
 * Apakah kita sudah punya pemetaan untuk LID ini
 * @param {string} lid
 * @returns {boolean}
 */
export function hasMapping(lid) {
    return !!getPnForLid(lid);
}

/**
 * Resolve identitas pengirim pesan menjadi { jid, phone, lid, pn }.
 * `phone` bernilai null jika nomor asli belum diketahui (jangan pernah menganggap LID sebagai nomor).
 * @param {Object} m - Pesan (hasil serialisasi)
 * @returns {{ jid: string, phone: string|null, lid: string|null, pn: string|null, isLid: boolean }}
 */
export function resolveSender(m) {
    const key = m?.key || {};
    const raw = m?.sender || key.participant || key.remoteJid || "";

    let lid = null;
    let pn = null;

    if (isLid(raw)) lid = raw;
    else if (isPn(raw)) pn = raw;

    // Petunjuk dari Baileys versi baru (v7 / build dengan dukungan LID penuh)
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

/**
 * Ambil nomor telepon (PN) dari JID/user apa pun di database & cache
 * @param {string} id
 * @returns {string|null}
 */
export function resolvePhone(id) {
    if (!id) return null;
    if (isLid(id)) return getPnForLid(id);
    if (isPn(id)) return id;
    const fromLid = getPnForLid(id);
    if (fromLid) return fromLid;
    const pnUser = toPnUser(id);
    return pnToLid.has(pnUser) ? `${pnUser}@s.whatsapp.net` : null;
}

/**
 * Simpan pemetaan dari daftar kontak WhatsApp (contacts sync / history sync)
 * @param {Array<Object>} contacts
 */
export function rememberContacts(contacts) {
    if (!Array.isArray(contacts)) return;
    for (const contact of contacts) {
        if (!contact?.id || !contact?.lid) continue;
        if (isLid(contact.id)) recordMapping(contact.id, contact.lid);
        else if (isPn(contact.id)) recordMapping(contact.lid, contact.id);
        else if (looksLikePhone(contact.id)) recordMapping(contact.lid, contact.id);
    }
}

/**
 * Simpan pemetaan dari metadata grup (peserta grup LID membawa phoneNumber)
 * @param {Object} metadata
 */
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

/**
 * Pasang listener event WhatsApp untuk mengumpulkan pemetaan LID -> PN
 * @param {Object} sock - Socket Baileys
 */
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
