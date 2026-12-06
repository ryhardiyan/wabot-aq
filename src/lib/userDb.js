/**
 * @file User Database Manager
 * @module lib/userDb
 * @description Manages user records, registration status, join timestamps, and JID/LID mapping to avoid duplicate entries.
 * @license Apache-2.0
 */

import fs from "node:fs";
import path from "node:path";
import moment from "moment-timezone";
import { lidResolver } from "./lidResolver.js";

const DB_PATH = path.resolve("./src/database/users.json");

class UserDatabase {
    constructor() {
        this.data = {
            users: {},   // Keyed by primary ID (e.g., "6282323780821")
            jidMap: {},  // Maps JID -> primary ID
            lidMap: {},  // Maps LID -> primary ID
        };
        this.load();
    }

    /**
     * Load database from file
     */
    load() {
        try {
            if (fs.existsSync(DB_PATH)) {
                const raw = fs.readFileSync(DB_PATH, "utf-8");
                const parsed = JSON.parse(raw);
                this.data = {
                    users: parsed.users || {},
                    jidMap: parsed.jidMap || {},
                    lidMap: parsed.lidMap || {},
                };
            } else {
                this.save();
            }
        } catch (e) {
            console.error("❌ Failed to load user database:", e.message);
        }
    }

    /**
     * Save database to file
     */
    save() {
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(DB_PATH, JSON.stringify(this.data, null, 2), "utf-8");
        } catch (e) {
            console.error("❌ Failed to save user database:", e.message);
        }
    }

    /**
     * Clean/normalize phone numbers or identifiers
     * Converts "08..." -> "628..."
     * @param {string} input
     * @returns {string}
     */
    cleanNumber(input) {
        if (!input) return "";
        let str = String(input).trim().split("@")[0].split(":")[0];
        const digitsOnly = str.replace(/\D/g, "");
        if (digitsOnly.length >= 8) {
            let phone = digitsOnly;
            if (phone.startsWith("0")) {
                phone = "62" + phone.slice(1);
            }
            return phone;
        }
        return str;
    }

    /**
     * Resolve sender JID or LID or extra parameters to primary User ID
     * @param {string} sender
     * @param {Object} [extra]
     * @returns {string}
     */
    resolveId(sender, extra = {}) {
        if (!sender) return "";
        const clean = String(sender).trim();
        const rawId = clean.split("@")[0].split(":")[0];

        if (this.data.jidMap[clean]) return this.data.jidMap[clean];
        if (this.data.jidMap[rawId]) return this.data.jidMap[rawId];
        if (this.data.lidMap[clean]) return this.data.lidMap[clean];
        if (this.data.lidMap[rawId]) return this.data.lidMap[rawId];

        for (const candidate of [extra.jid, extra.lid]) {
            if (!candidate) continue;
            const c = String(candidate).trim();
            const cRaw = c.split("@")[0].split(":")[0];
            if (this.data.jidMap[c]) return this.data.jidMap[c];
            if (this.data.jidMap[cRaw]) return this.data.jidMap[cRaw];
            if (this.data.lidMap[c]) return this.data.lidMap[c];
            if (this.data.lidMap[cRaw]) return this.data.lidMap[cRaw];
        }

        // Gunakan pemetaan LID <-> PN yang sudah diketahui (jangan pernah menganggap LID sebagai nomor)
        const mappedPn = lidResolver.resolvePhone(extra.jid || extra.lid || clean);
        if (mappedPn) return this.cleanNumber(mappedPn);

        if (clean.endsWith("@s.whatsapp.net")) {
            return this.cleanNumber(rawId);
        }

        return this.cleanNumber(rawId);
    }

    /**
     * Gabungkan record lama yang tersimpan dengan LID menjadi record berbasis nomor (PN)
     * @param {string} lid
     * @param {string} pn
     * @returns {Object|null} User record setelah digabung
     */
    linkLidToPn(lid, pn) {
        const lidId = this.cleanNumber(lid);
        const pnId = this.cleanNumber(pn);
        if (!lidId || !pnId || lidId === pnId) return this.data.users[pnId] || null;

        const lidUser = this.data.users[lidId];
        if (!lidUser) return this.data.users[pnId] || null;

        let target = this.data.users[pnId];

        if (!target) {
            delete this.data.users[lidId];
            target = lidUser;
            target.id = pnId;
            target.phone = pnId;
            target.jid = pnId + "@s.whatsapp.net";
            target.lid = target.lid || lidId + "@lid";
            this.data.users[pnId] = target;
        } else {
            target.registered = !!(target.registered || lidUser.registered);
            target.registeredAt = target.registeredAt || lidUser.registeredAt || null;
            if (!target.lid) target.lid = lidUser.lid || lidId + "@lid";
            if (!target.jid) target.jid = pnId + "@s.whatsapp.net";
            if ((!target.name || target.name === "User") && lidUser.name) target.name = lidUser.name;
            target.phone = pnId;
            delete this.data.users[lidId];
        }

        for (const key of Object.keys(this.data.jidMap)) {
            if (this.data.jidMap[key] === lidId) this.data.jidMap[key] = pnId;
        }
        for (const key of Object.keys(this.data.lidMap)) {
            if (this.data.lidMap[key] === lidId) this.data.lidMap[key] = pnId;
        }
        this.data.lidMap[lidId] = pnId;
        this.data.lidMap[lidId + "@lid"] = pnId;
        this.save();

        return target;
    }

    /**
     * Get or auto-create a user record in DB
     * @param {string} sender - JID or LID of user
     * @param {Object} [extra] - Additional context like pushName, jid, lid
     * @returns {Object} User record
     */
    getUser(sender, extra = {}) {
        if (!sender) return null;

        const senderStr = String(sender).trim();
        let lidJid = senderStr.endsWith("@lid") ? senderStr : (extra.lid || "");
        let pnJid = senderStr.endsWith("@s.whatsapp.net") ? senderStr : (extra.jid || "");

        if (!pnJid && !lidJid && lidResolver.looksLikePhone(senderStr)) {
            pnJid = lidResolver.toPnJid(senderStr);
        }

        // Lengkapi pasangan LID <-> PN dari cache pemetaan bila memungkinkan
        if (!pnJid && lidJid) pnJid = lidResolver.getPnForLid(lidJid) || "";
        if (!lidJid && pnJid) lidJid = lidResolver.getLidForPn(pnJid) || "";

        if (lidJid && pnJid) {
            lidResolver.recordMapping(lidJid, pnJid);
            this.linkLidToPn(lidJid, pnJid);
        }

        const isLid = senderStr.endsWith("@lid");
        const isJid = senderStr.endsWith("@s.whatsapp.net");

        let primaryId = this.resolveId(senderStr, { jid: pnJid, lid: lidJid });
        if (!primaryId) {
            primaryId = this.cleanNumber(senderStr);
        }

        const phone = pnJid ? this.cleanNumber(pnJid) : "";
        const now = moment().tz("Asia/Jakarta");
        const tanggal = now.format("DD/MM/YYYY");
        const jam = now.format("HH:mm:ss");

        let user = this.data.users[primaryId];

        if (!user) {
            user = {
                id: primaryId,
                jid: pnJid || (isJid ? senderStr : ""),
                lid: lidJid || (isLid ? senderStr : ""),
                phone,
                name: extra.pushName || extra.name || "User",
                registered: false,
                join: {
                    date: tanggal,
                    time: jam,
                },
                registeredAt: null,
            };
            this.data.users[primaryId] = user;
        }

        // Jangan biarkan LID tersimpan sebagai "nomor telepon"
        if (phone && user.phone !== phone) user.phone = phone;
        if (!phone && user.phone) {
            const lidDigits = user.lid ? this.cleanNumber(user.lid) : "";
            if (lidDigits && user.phone === lidDigits) user.phone = "";
        }

        // Link JID and LID to prevent double entries in DB
        if (isJid || pnJid) {
            const jidKey = pnJid || senderStr;
            const jidRaw = jidKey.split("@")[0].split(":")[0];
            this.data.jidMap[jidKey] = primaryId;
            this.data.jidMap[jidRaw] = primaryId;
            if (!user.jid) user.jid = jidKey;
        }

        if (isLid || lidJid) {
            const lidKey = lidJid || senderStr;
            const lidRaw = lidKey.split("@")[0].split(":")[0];
            this.data.lidMap[lidKey] = primaryId;
            this.data.lidMap[lidRaw] = primaryId;
            if (!user.lid) user.lid = lidKey;
        }

        if (extra.pushName && (!user.name || user.name === "User")) {
            user.name = extra.pushName;
        }

        this.save();
        return user;
    }

    /**
     * Update user details
     * @param {string} sender
     * @param {Object} updates
     * @returns {Object|null}
     */
    updateUser(sender, updates = {}) {
        const user = this.getUser(sender);
        if (!user) return null;

        Object.assign(user, updates);
        this.data.users[user.id] = user;
        this.save();
        return user;
    }

    /**
     * Check if user is registered
     * @param {string} sender
     * @returns {boolean}
     */
    isRegistered(sender) {
        const user = this.getUser(sender);
        return user ? !!user.registered : false;
    }

    /**
     * List all users
     * @returns {Array<Object>}
     */
    getAllUsers() {
        return Object.values(this.data.users);
    }
}

export const userDb = new UserDatabase();
export default userDb;
