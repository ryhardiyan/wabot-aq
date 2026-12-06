/**
 * @file Group chat statistics store
 * @module lib/groupStats
 * @description Menyimpan statistik chat per grup (total pesan, top pengirim,
 * aktivitas harian) ke file JSON: src/database/group-stats.json.
 * @license Apache-2.0
 */

import fs from "node:fs";
import path from "node:path";
import moment from "moment-timezone";

const DB_PATH = path.resolve("./src/database/group-stats.json");
const TZ = "Asia/Jakarta";
const SAVE_DELAY = 1500;
const MAX_DAYS = 60;

const todayKey = (ts = Date.now()) => moment(ts).tz(TZ).format("YYYY-MM-DD");

class GroupStats {
    constructor() {
        this.data = { groups: {} };
        this.saveTimer = null;
        this.load();
    }

    load() {
        try {
            if (!fs.existsSync(DB_PATH)) return;
            const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf-8"));
            this.data = {
                groups: parsed.groups && typeof parsed.groups === "object" ? parsed.groups : {},
            };
        } catch (e) {
            console.error("❌ Failed to load group stats database:", e.message);
            this.data = { groups: {} };
        }
    }

    save() {
        if (this.saveTimer) return;
        this.saveTimer = setTimeout(() => {
            this.saveTimer = null;
            this.flush();
        }, SAVE_DELAY);
        this.saveTimer.unref?.();
    }

    flush() {
        try {
            const dir = path.dirname(DB_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(DB_PATH, JSON.stringify(this.data, null, 2), "utf-8");
        } catch (e) {
            console.error("❌ Failed to save group stats database:", e.message);
        }
    }

    ensureGroup(groupJid) {
        if (!this.data.groups[groupJid]) {
            this.data.groups[groupJid] = {
                total: 0,
                users: {},
                daily: {},
                updatedAt: null,
            };
        }
        const group = this.data.groups[groupJid];
        group.users ||= {};
        group.daily ||= {};
        return group;
    }

    /**
     * Catat satu pesan masuk.
     * @param {string} groupJid
     * @param {{id?:string,name?:string,jid?:string,lid?:string}} user
     * @param {{name?:string,jid?:string,lid?:string,timestamp?:number}} [meta]
     */
    record(groupJid, user, meta = {}) {
        if (!groupJid || !groupJid.endsWith("@g.us")) return;
        const userId = String(user?.id || meta.jid || "").trim();
        if (!userId) return;

        const group = this.ensureGroup(groupJid);
        const now = Number(meta.timestamp) || Date.now();
        const date = todayKey(now);

        group.total = (group.total || 0) + 1;
        group.updatedAt = new Date(now).toISOString();

        const entry = group.users[userId] || {
            id: userId,
            name: "",
            jid: "",
            lid: "",
            count: 0,
            lastSeen: 0,
        };

        entry.count += 1;
        entry.lastSeen = now;
        if (meta.name || user?.name) {
            const name = String(meta.name || user.name).trim();
            if (name && (!entry.name || entry.name === "User")) entry.name = name;
        }
        if (meta.jid || user?.jid) entry.jid = meta.jid || user.jid;
        if (meta.lid || user?.lid) entry.lid = meta.lid || user.lid;

        group.users[userId] = entry;
        group.daily[date] = (group.daily[date] || 0) + 1;

        // Buang data harian yang terlalu lama agar file tidak terus membesar.
        const cutoff = moment(now).tz(TZ).subtract(MAX_DAYS, "days").format("YYYY-MM-DD");
        for (const key of Object.keys(group.daily)) {
            if (key < cutoff) delete group.daily[key];
        }

        this.save();
    }

    get(groupJid) {
        return this.data.groups[groupJid] || null;
    }

    /**
     * Daftar pengirim teratas di satu grup.
     * @param {string} groupJid
     * @param {number} [limit]
     */
    top(groupJid, limit = 5) {
        const group = this.get(groupJid);
        if (!group) return [];

        return Object.values(group.users || {})
            .filter((u) => (u.count || 0) > 0)
            .sort((a, b) => b.count - a.count)
            .slice(0, limit);
    }

    activeUsers(groupJid) {
        const group = this.get(groupJid);
        if (!group) return 0;
        return Object.values(group.users || {}).filter((u) => (u.count || 0) > 0).length;
    }

    /**
     * Aktivitas 7 hari terakhir, urut dari paling lama ke hari ini.
     * @param {string} groupJid
     * @param {number} [days]
     * @returns {{labels:string[], values:number[]}}
     */
    activity(groupJid, days = 7) {
        const group = this.get(groupJid);
        const daily = group?.daily || {};
        const labels = [];
        const values = [];

        const dayNames = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

        for (let i = days - 1; i >= 0; i--) {
            const day = moment().tz(TZ).subtract(i, "days");
            labels.push(dayNames[day.day()]);
            values.push(daily[day.format("YYYY-MM-DD")] || 0);
        }

        return { labels, values };
    }

    reset(groupJid) {
        if (groupJid) delete this.data.groups[groupJid];
        else this.data.groups = {};
        this.save();
    }
}

export const groupStats = new GroupStats();
export default groupStats;
