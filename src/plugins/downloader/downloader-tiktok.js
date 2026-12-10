/**
 * @file TikTok Downloader (Video & Slide)
 * @module plugins/downloader/tiktok
 * @license Apache-2.0
 * @author RyharDev (Scraper)
 */

import { tt, fetchMediaBuffer } from "#lib/downloader.js";

const TT_REGEX = /https?:\/\/(www\.|v[tm]\.)?tiktok\.com\/[\S]+/i;

let handler = async (m, { sock, args, usedPrefix, command }) => {
    let text = args.join(" ").trim();

    // Input handling: from args or quoted message
    if (!text && m.quoted?.text) text = m.quoted.text.trim();

    const url = text.match(TT_REGEX)?.[0];
    if (!url) {
        return m.reply(
            `*Tiktok Downloader*\n\n*Gunakan:* ${usedPrefix + command} <url>\n` +
                `*Contoh:* ${usedPrefix + command} https://vm.tiktok.com/ZS9FGkVqAk61T-DUM4J/`
        );
    }

    await global.loading(m, sock);

    try {
        const result = await tt(url);
        if (!result) throw new Error("Gagal mengambil data. Pastikan URL valid.");

        const title = (result.title || "TikTok Video").trim().slice(0, 900);
        const author = result.author || {};
        const stats = result.stats || {};

        let caption = `*TIKTOK DOWNLOADER*\n\n📝 *Caption:* ${title}`;

        if (author.nickname || author.username) {
            caption += `\n👤 *Author:* ${author.nickname || author.username}`;
            if (author.nickname && author.username) caption += ` (@${author.username})`;
        }

        if (stats.like || stats.comment) {
            caption += `\n📊 *Stats:* ${stats.like || 0} Like, ${stats.comment || 0} Komentar`;
        }

        if (result.type === "video") {
            // Unduh dulu dengan cookie/referer dari halaman TikTok. Kalau
            // langsung pakai { url }, CDN sering menolak (403 / bukan video).
            const buffer = await fetchMediaBuffer(result.data, result.headers);

            await sock.sendMessage(
                m.chat,
                {
                    video: buffer,
                    caption,
                    mimetype: "video/mp4",
                },
                { quoted: m }
            );

            await m.reply(
                `Merasa terbantu dengan bot ini?\n\nDukung kami untuk terus berkembang dan menjaga server tetap selalu aktif\nhttps://payment.lumiskin.lol\n\nTerimakasih ❤️`
            );
        } else {
            const images = result.data || [];
            if (!images.length) throw new Error("Tidak ada foto pada postingan ini.");

            await m.reply(`Ditemukan ${images.length} foto. Mengirim gambar...`);

            for (const imageUrl of images) {
                const buffer = await fetchMediaBuffer(imageUrl, result.headers, {
                    timeoutMs: 30_000,
                    maxBytes: 15 * 1024 * 1024,
                });

                await sock.sendMessage(
                    m.chat,
                    { image: buffer, caption },
                    { quoted: m }
                );
            }
        }
    } catch (e) {
        console.error(e);
        await m.reply(`⚠️ *Error:* ${e.message}`);
    } finally {
        await global.loading(m, sock, true);
    }
};

handler.help = ["tiktok"];
handler.tags = ["downloader"];
handler.command = /^(tt|tiktok)$/i;

export default handler;
