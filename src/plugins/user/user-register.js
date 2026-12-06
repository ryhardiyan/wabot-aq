/**
 * @file User Registration Plugin
 * @module plugins/user/register
 * @description Handles user registration via Owner contact VCard verification and Google Contacts API.
 * Mendukung LID (angka acak WhatsApp) -> nomor telepon (PN) agar nomor yang tampil selalu 62xxx.
 * @license Apache-2.0
 */

import { userDb } from "../../lib/userDb.js";
import { googleContacts } from "../../lib/googleContacts.js";
import { lidResolver } from "../../lib/lidResolver.js";
import moment from "moment-timezone";

/**
 * Ambil semua kandidat nomor dari satu vcard (TEL & waid)
 * @param {string} vcard
 * @returns {string[]}
 */
function vcardPhones(vcard) {
    const list = [];
    if (!vcard || typeof vcard !== "string") return list;

    const telRe = /TEL[^\n:]*:(.+)/gi;
    let m;
    while ((m = telRe.exec(vcard))) {
        const val = m[1].replace(/\\[n,]/g, "").trim();
        const digits = val.replace(/\D/g, "");
        if (digits) list.push(digits);
    }

    const waid = vcard.match(/waid=(\d+)/i);
    if (waid) list.push(waid[1]);

    return list;
}

/**
 * Parse VCard text to extract name and phone number
 * @param {string} vcard
 * @returns {{ name: string, phone: string }|null}
 */
function parseVCard(vcard) {
    if (!vcard || typeof vcard !== "string") return null;

    const fnMatch = vcard.match(/FN[^\n:]*:(.+)/i);
    const name = fnMatch ? fnMatch[1].replace(/\\[n,]/g, " ").trim() : "";

    const candidates = vcardPhones(vcard);
    if (candidates.length === 0) return { name, phone: "" };

    // Prioritaskan nomor yang benar-benar terlihat seperti nomor telepon (bukan LID)
    const phone =
        candidates.find((n) => lidResolver.looksLikePhone(n)) ||
        candidates[0] ||
        "";

    return { name, phone: userDb.cleanNumber(phone) };
}

/**
 * Kumpulkan vcard dari pesan kontak
 * @param {Object} m
 * @returns {string[]}
 */
function collectVCards(m) {
    const msg = m?.message || {};
    const vcards = [];

    if (msg.contactMessage?.vcard) vcards.push(msg.contactMessage.vcard);

    if (Array.isArray(msg.contactsArrayMessage?.contacts)) {
        for (const c of msg.contactsArrayMessage.contacts) {
            if (c?.vcard) vcards.push(c.vcard);
        }
    }

    return vcards;
}

/**
 * Nama & nomor owner dari konfigurasi
 * @returns {{ number: string, name: string }}
 */
function ownerIdentity() {
    return {
        number: userDb.cleanNumber(process.env.OWNER_NUMBER || "082323780821"),
        name: "Rahardiyan",
    };
}

let lastNotified = { key: "", at: 0 };
const shouldNotify = (m, text) => {
    const key = `${m?.sender || ""}|${text}`;
    const now = Date.now();
    if (lastNotified.key === key && now - lastNotified.at < 15000) return false;
    lastNotified = { key, at: now };
    return true;
};

let handler = async (m, { command }) => {
    const identity = lidResolver.resolveSender(m);
    const user = userDb.getUser(m.sender, {
        pushName: m.pushName,
        jid: identity.pn || undefined,
        lid: identity.lid || undefined,
    });
    const owner = ownerIdentity();

    if (command === "cekreg") {
        const statusStr = user.registered ? "✅ TERDAFTAR (REGISTERED)" : "❌ BELUM TERDAFTAR (UNREGISTERED)";
        const phoneStr = user.phone ? user.phone : "belum tersinkron (kirim kartu kontak Anda sendiri)";
        return m.reply(
            `📊 *STATUS REGISTRASI USER*\n\n` +
            `👤 *Nama:* ${user.name}\n` +
            `📱 *Nomor:* ${phoneStr}\n` +
            `🆔 *JID/LID:* ${user.jid || user.lid || "-"}\n` +
            `📅 *Tanggal Join:* ${user.join?.date || "-"} jam ${user.join?.time || "-"}\n` +
            `📌 *Status:* ${statusStr}`
        );
    }

    if (user.registered) {
        const nomor = user.phone ? `*${user.phone}*` : `*${user.lid || user.id}*`;
        return m.reply(`✅ Nomor Anda (${nomor}) sudah terdaftar di database bot!`);
    }

    return m.reply(
        `📱 *INSTRUKSI REGISTRASI USER*\n\n` +
        `Untuk mendaftar dan menggunakan bot, silakan ikuti langkah berikut:\n\n` +
        `1️⃣ Simpan nomor Owner bot di kontak HP Anda:\n` +
        `   👉 Nomor: *${owner.number}*\n` +
        `   👉 Wajib disimpan dengan nama: *${owner.name}*\n\n` +
        `2️⃣ Kirim *Kartu Kontak (Contact VCard) Owner* (kontak ${owner.name} yang tersimpan di HP Anda) ke chat ini.\n\n` +
        `3️⃣ Bot akan memverifikasi bahwa kontak yang Anda kirim adalah nomor Owner dan tersimpan dengan nama *${owner.name}*.\n\n` +
        `4️⃣ Jika nomor WhatsApp Anda belum terbaca, bot akan meminta Anda mengirim *kartu kontak Anda sendiri* agar nomor asli (62xxx) bisa disimpan.\n\n` +
        `5️⃣ Setelah verifikasi berhasil, nomor Anda otomatis disimpan ke Google Contacts Owner.\n\n` +
        `*Catatan:* Pastikan kontak yang Anda kirim adalah nomor Owner dengan nama *${owner.name}*.`
    );
};

/**
 * Simpan hasil registrasi (best-effort ke Google Contacts)
 * @param {Object} m
 * @param {Object} user
 * @param {string} phone - nomor telepon asli (62xxx)
 * @returns {Promise<void>}
 */
async function completeRegistration(m, user, phone) {
    const identity = lidResolver.resolveSender(m);
    const owner = ownerIdentity();
    const userName = user.name || m.pushName || `User ${phone}`;

    // Tautkan LID -> PN agar pesan berikutnya langsung memakai nomor asli
    if (identity.lid) lidResolver.recordMapping(identity.lid, phone);

    const now = moment().tz("Asia/Jakarta").format("DD/MM/YYYY HH:mm:ss");

    userDb.updateUser(m.sender, {
        name: userName,
        phone,
        registered: true,
        registeredAt: now,
        pendingOwner: false,
        jid: `${phone}@s.whatsapp.net`,
        lid: identity.lid || user.lid || userDb.getUser(m.sender)?.lid || "",
    });

    if (identity.lid && identity.lid !== phone) {
        const linked = userDb.linkLidToPn(identity.lid, phone);
        if (linked) linked.registered = true;
    }

    // Google Contacts bersifat opsional: kegagalan kredensial tidak boleh menggagalkan registrasi
    try {
        if (!googleContacts.hasCredentials()) {
            await m.reply(
                `✅ *REGISTRASI BERHASIL (LOKAL)*\n\n` +
                `👤 *Nama:* ${userName}\n` +
                `📱 *Nomor:* ${phone}\n` +
                `⏰ *Waktu:* ${now}\n\n` +
                `⚠️ Google Contacts belum dikonfigurasi, jadi nomor Anda belum disinkronkan ke Google Contacts Owner.`
            );
            return;
        }

        const res = await googleContacts.verifyAndSaveContact(userName, phone);
        if (res.success) {
            await m.reply(
                `✅ *VERIFIKASI REGISTRASI BERHASIL!*\n\n` +
                `👤 *Nama User:* ${userName}\n` +
                `📱 *Nomor User:* ${phone}\n` +
                `👑 *Verifikasi Owner:* Kontak Owner (${owner.number}) terverifikasi\n` +
                `⏰ *Waktu Verifikasi:* ${now}\n` +
                `📌 *Status:* Terdaftar (Registered)\n\n` +
                `🎉 Nomor Anda telah sukses tersimpan di Google Contacts owner dan akun bot Anda sudah aktif!`
            );
        } else {
            await m.reply(
                `✅ *REGISTRASI BERHASIL (LOKAL)*\n\n` +
                `📱 *Nomor:* ${phone}\n` +
                `⚠️ Nomor tersimpan di database bot, tetapi gagal diverifikasi di Google Contacts API.`
            );
        }
    } catch (err) {
        global.logger?.error?.(
            { command: "register", phone, error: err.message },
            "Google Contacts sync gagal saat registrasi"
        );

        const isOwnerSender = (global.config?.owner || []).some((id) => {
            const clean = userDb.cleanNumber(id);
            return clean && (clean === phone || clean === identity.phone || clean === identity.lid || clean === m.sender);
        });

        const detail = isOwnerSender ? `\n\`\`\`${err.message}\`\`\`` : "";

        await m.reply(
            `✅ *REGISTRASI BERHASIL (LOKAL)*\n\n` +
            `📱 *Nomor:* ${phone}\n` +
            `⏰ *Waktu:* ${now}\n\n` +
            `⚠️ *Sinkron Google Contacts gagal.*${detail}\n\n` +
            `Akun Anda tetap aktif di bot. Owner perlu memperbaiki kredensial Google Contacts.`
        );
    }
}

// Listener for contact VCard messages sent by users
handler.all = async function (m) {
    if (!m || !m.message) return;

    const msgType = m.mtype || Object.keys(m.message)[0];
    if (msgType !== "contactMessage" && msgType !== "contactsArrayMessage") return;

    const identity = lidResolver.resolveSender(m);
    const user = userDb.getUser(m.sender, {
        pushName: m.pushName,
        jid: identity.pn || undefined,
        lid: identity.lid || undefined,
    });

    if (user.registered) return;

    const owner = ownerIdentity();
    const vcards = collectVCards(m);
    if (vcards.length === 0) return;

    const cards = vcards.map(parseVCard).filter(Boolean);
    if (cards.length === 0) {
        return m.reply("❌ Gagal membaca data kartu kontak yang Anda kirim.");
    }

    // Step 1: Cari kartu kontak Owner (nomor + nama harus sesuai)
    const ownerCard = cards.find(
        (c) =>
            c.phone === owner.number &&
            new RegExp(owner.name, "i").test(c.name || "")
    );

    const ownerNumberCard = cards.find((c) => c.phone === owner.number);

    // Step 2: Nomor milik pengirim (dari kartu non-owner yang dikirim)
    const ownCard = cards.find(
        (c) => c.phone && c.phone !== owner.number && lidResolver.looksLikePhone(c.phone)
    );

    // Nomor asli pengirim bisa berasal dari pemetaan LID -> PN yang sudah diketahui
    const knownPhone = identity.phone || (user.phone && lidResolver.looksLikePhone(user.phone) ? user.phone : "");

    if (ownerCard) {
        const phone = knownPhone || ownCard?.phone || "";
        if (phone) {
            return completeRegistration(m, user, phone);
        }

        userDb.updateUser(m.sender, { pendingOwner: true });

        if (shouldNotify(m, "need-own-vcard")) {
            await m.reply(
                `⏳ *Verifikasi kontak Owner berhasil!*\n\n` +
                `Namun nomor WhatsApp Anda belum terbaca oleh bot (akun Anda terdaftar sebagai LID: *${identity.lid || m.sender}*).\n\n` +
                `📇 Silakan kirim *kartu kontak Anda sendiri* (kontak dengan nomor Anda, bukan kontak Owner) ke chat ini sekali lagi agar nomor asli *62xxx* bisa disimpan.`
            );
        }
        return;
    }

    if (ownerNumberCard) {
        return m.reply(
            `⚠️ *VERIFIKASI GAGAL!*\n\n` +
            `Nomor Owner benar, tetapi nama kontak yang Anda simpan adalah "*${ownerNumberCard.name || "-"}*".\n` +
            `Syarat verifikasi: Kontak Owner di HP Anda WAJIB disimpan dengan nama *${owner.name}*.\n\n` +
            `Silakan edit nama kontak Owner menjadi *${owner.name}*, lalu kirim ulang kartu kontaknya!`
        );
    }

    // Pengirim mengirim kartu kontak dirinya sendiri setelah verifikasi owner
    if (ownCard && (user.pendingOwner || knownPhone)) {
        return completeRegistration(m, user, knownPhone || ownCard.phone);
    }

    return m.reply(
        `⚠️ *VERIFIKASI GAGAL!*\n\n` +
        `Kontak yang Anda kirim (*${cards[0].phone || "-"}*) bukan merupakan nomor Owner bot (*${owner.number}*).\n\n` +
        `Silakan kirim Kartu Kontak *Owner* yang tersimpan di HP Anda (simpan dengan nama *${owner.name}*).`
    );
};

handler.help = ["register", "reg", "daftar", "cekreg"];
handler.tags = ["user"];
handler.command = /^(register|reg|daftar|cekreg)$/i;

export default handler;
