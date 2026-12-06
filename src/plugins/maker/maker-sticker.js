/**
 * @file Sticker command handler
 * @module plugins/maker/sticker
 * @license Apache-2.0
 * @author Naruya Izumi
 */

import { sticker, DEFAULT_MAX_DURATION } from "#lib/sticker.js";

let handler = async (m, { sock, args, usedPrefix, command }) => {
    try {
        const q = m.quoted ?? m;
        const mime = (q.msg || q).mimetype || q.mediaType || "";

        if (!mime && !args[0]) {
            return m.reply(`*Sticker Maker*

*Usage:*
• ${usedPrefix + command}
• ${usedPrefix + command} pack|author
• ${usedPrefix + command} <url>

*Note:* Reply media or provide URL`);
        }

        await global.loading(m, sock);

        let packName = global.config.stickpack;
        let authorName = global.config.stickauth;
        let custom = false;

        const allArgs = args.join(" ").trim();

        if (allArgs.includes("|")) {
            const i = allArgs.indexOf("|");
            packName = allArgs.slice(0, i).trim() || packName;
            authorName = allArgs.slice(i + 1).trim() || authorName;
            custom = true;
        }

        let buf;
        if (allArgs && !allArgs.includes("|") && isUrl(allArgs)) {
            const res = await fetch(allArgs);
            if (!res.ok) throw new Error("Fetch failed");
            buf = Buffer.from(await res.arrayBuffer());
        } else {
            const media = await q.download?.();
            if (!media) return m.reply("Download failed");
            buf = Buffer.isBuffer(media)
                ? media
                : media.data
                ? Buffer.from(media.data)
                : null;
        }

        if (!buf?.length) throw new Error("Empty buffer");

        const stc = await sticker(buf, {
            maxDuration: DEFAULT_MAX_DURATION,
            // Sticker yang dikirim ulang tetap memakai watermark aslinya,
            // kecuali user menulis "pack|author" sendiri.
            packname: custom ? packName : undefined,
            author: custom ? authorName : undefined,
        });

        await sock.sendMessage(m.chat, { sticker: stc }, { quoted: m });
        m.reply(`Merasa terbantu dengan bot ini?\n\nDukung kami untuk terus berkembang dan menjaga server tetap selalu aktif\nhttps://payment.lumiskin.lol\n\nTerimakasih ❤️`)
    } catch (e) {
        sock.logger?.error?.(e);
        m.reply(`Error: ${e.message}`);
    } finally {
        await global.loading(m, sock, true);
    }
};

/**
 * URL checker
 */
const isUrl = (txt) =>
    /^https?:\/\/.+\.(jpe?g|png|gif|mp4|webm|mkv|mov|webp)$/i.test(txt);

handler.help = ["sticker"];
handler.tags = ["maker"];
handler.command = /^(s(tic?ker)?)$/i;

export default handler;
