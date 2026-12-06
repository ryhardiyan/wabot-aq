/**
 * @file Audio Sticker (video → sticker + audio)
 * @module plugins/maker/maker-audiosticker
 * @description Video MP4 → sticker audio native WhatsApp.
 * @license Apache-2.0
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { proto, prepareWAMessageMedia } from "@whiskeysockets/baileys";
import { addExif } from "../../lib/sticker.js";

const MIN_SECONDS = 5;
const CLIP_SECONDS = 6;

function varint(n) {
    let v = BigInt(n);
    const out = [];
    while (v > 127n) {
        out.push(Number((v & 127n) | 128n));
        v >>= 7n;
    }
    out.push(Number(v));
    return Buffer.from(out);
}

function ld(field, body) {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(body);
    return Buffer.concat([varint((field << 3) | 2), varint(buf.length), buf]);
}

function toBufStrict(val) {
    if (!val) return Buffer.alloc(0);
    if (Buffer.isBuffer(val)) return val;
    if (val instanceof Uint8Array) return Buffer.from(val);
    return Buffer.from(String(val), "base64");
}

function mediaDomainInfo(keyBuf) {
    return ld(74, Buffer.concat([Buffer.from([0x08, 0x01]), ld(2, keyBuf)]));
}

function parseWebp(b) {
    if (
        b.length < 30 ||
        b.toString("ascii", 0, 4) !== "RIFF" ||
        b.toString("ascii", 8, 12) !== "WEBP"
    ) {
        throw new Error("Invalid WebP");
    }
    const c = b.toString("ascii", 12, 16);
    if (c === "VP8 ") {
        return {
            width: b.readUInt16LE(26) & 0x3fff,
            height: b.readUInt16LE(28) & 0x3fff,
            isAnimated: false,
        };
    }
    if (c === "VP8L") {
        return {
            width: 1 + (b[21] | ((b[22] & 0x3f) << 8)),
            height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)),
            isAnimated: false,
        };
    }
    if (c === "VP8X") {
        return {
            width: 1 + b.readUIntLE(24, 3),
            height: 1 + b.readUIntLE(27, 3),
            isAnimated: (b[20] & 2) !== 0,
        };
    }
    throw new Error("Unsupported WebP chunk");
}

function run(bin, args, timeout = 120_000) {
    return new Promise((resolve, reject) => {
        const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => child.kill("SIGKILL"), timeout);

        child.stdout.on("data", (c) => (stdout += c.toString()));
        child.stderr.on("data", (c) => (stderr += c.toString()));
        child.on("error", (e) => {
            clearTimeout(timer);
            reject(e);
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            if (code === 0) resolve({ stdout, stderr });
            else reject(new Error(stderr.trim() || `${bin} exited with ${code}`));
        });
    });
}

async function makeSticker(input, outDir) {
    const out = path.join(outDir, "sticker.webp");
    const attempts = [
        { q: 45, fps: 12, seconds: CLIP_SECONDS },
        { q: 35, fps: 10, seconds: CLIP_SECONDS },
        { q: 25, fps: 8, seconds: CLIP_SECONDS },
        { q: 20, fps: 8, seconds: 5 },
    ];

    let last = null;
    for (const attempt of attempts) {
        await run("ffmpeg", [
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-i",
            input,
            "-vcodec",
            "libwebp",
            "-vf",
            `scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,fps=fps=${attempt.fps},split[a][b];[a]palettegen=reserve_transparent=on:transparency_color=ffffff[p];[b][p]paletteuse`,
            "-lossless",
            "0",
            "-compression_level",
            "6",
            "-q:v",
            String(attempt.q),
            "-preset",
            "default",
            "-loop",
            "0",
            "-an",
            "-vsync",
            "0",
            "-t",
            String(attempt.seconds),
            "-f",
            "webp",
            out,
        ]);
        last = fs.readFileSync(out);
        if (last.length && last.length <= 480 * 1024) return last;
    }

    if (!last?.length) throw new Error("Sticker kosong.");
    throw new Error(`Sticker masih ${(last.length / 1024).toFixed(0)} KB setelah dikompres.`);
}

async function extractAudio(input, outDir) {
    const out = path.join(outDir, "audio.ogg");
    await run("ffmpeg", [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        input,
        "-map",
        "0:a:0",
        "-vn",
        "-map_metadata",
        "-1",
        "-c:a",
        "libopus",
        "-b:a",
        "64k",
        "-ac",
        "1",
        "-ar",
        "48000",
        "-t",
        String(CLIP_SECONDS),
        "-application",
        "audio",
        "-f",
        "ogg",
        out,
    ]);
    const buffer = fs.readFileSync(out);
    if (!buffer.length) throw new Error("Audio hasil ekstraksi kosong.");
    return buffer;
}

async function probeDuration(input) {
    const { stdout } = await run("ffprobe", [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=nw=1:nk=1",
        input,
    ]);
    return Number(String(stdout).trim());
}

async function sendNativeAudioSticker(sock, chatId, audioBuf, stickerBuf) {
    const MessageProto = proto?.Message;
    if (!MessageProto?.AudioMessage || !MessageProto?.StickerMessage) {
        throw new Error("Encoder AudioMessage/StickerMessage tidak ditemukan di Baileys.");
    }

    const webp = parseWebp(stickerBuf);

    const [a, s] = await Promise.all([
        prepareWAMessageMedia(
            { audio: audioBuf, mimetype: "audio/ogg; codecs=opus" },
            { upload: sock.waUploadToServer, logger: global.logger }
        ),
        prepareWAMessageMedia(
            { sticker: stickerBuf },
            { upload: sock.waUploadToServer, logger: global.logger }
        ),
    ]);

    const audioMsg = a.audioMessage;
    const stickerMsg = s.stickerMessage;
    const aKey = toBufStrict(audioMsg.mediaKey);
    const sKey = toBufStrict(stickerMsg.mediaKey);

    const audioBytes = Buffer.concat([
        Buffer.from(
            MessageProto.AudioMessage.encode({
                url: audioMsg.url,
                mimetype: "audio/ogg; codecs=opus",
                fileSha256: toBufStrict(audioMsg.fileSha256),
                fileEncSha256: toBufStrict(audioMsg.fileEncSha256),
                fileLength: audioMsg.fileLength ?? audioBuf.length,
                mediaKey: aKey,
                directPath: audioMsg.directPath,
                mediaKeyTimestamp:
                    audioMsg.mediaKeyTimestamp || Math.floor(Date.now() / 1000),
            }).finish()
        ),
        ld(17, mediaDomainInfo(aKey)),
    ]);

    const stickerBase = Buffer.concat([
        Buffer.from(
            MessageProto.StickerMessage.encode({
                url: stickerMsg.url,
                fileSha256: toBufStrict(stickerMsg.fileSha256),
                fileEncSha256: toBufStrict(stickerMsg.fileEncSha256),
                mediaKey: sKey,
                mimetype: "image/webp",
                height: webp.height,
                width: webp.width,
                directPath: stickerMsg.directPath,
                fileLength: stickerMsg.fileLength ?? stickerBuf.length,
                mediaKeyTimestamp:
                    stickerMsg.mediaKeyTimestamp || Math.floor(Date.now() / 1000),
                isAnimated: webp.isAnimated,
                stickerSentTs: Date.now(),
            }).finish()
        ),
        ld(
            17,
            Buffer.concat([mediaDomainInfo(sKey), ld(82, varint(13001))])
        ),
    ]);

    // FutureProofMessage { message { StickerMessage { audioMessage } } }
    const futureProofBody = ld(
        1,
        ld(26, Buffer.concat([stickerBase, ld(26, audioBytes)]))
    );
    const secret = randomBytes(32);
    const secretHex = secret.toString("hex");

    const payload = {
        extendedTextMessage: { text: " " },
        messageContextInfo: { messageSecret: secret },
    };

    const originalEncode = MessageProto.encode;
    MessageProto.encode = function (msg, w) {
        const msgSecret = msg?.messageContextInfo?.messageSecret;
        if (msgSecret && toBufStrict(msgSecret).toString("hex") === secretHex) {
            const cleanMsg = { messageContextInfo: msg.messageContextInfo };
            const out = originalEncode.call(this, cleanMsg, w);
            if (out && typeof out.uint32 === "function") {
                out.uint32((134 << 3) | 2).bytes(futureProofBody);
                return out;
            }
            return out;
        }
        return originalEncode.call(this, msg, w);
    };

    try {
        await sock.relayMessage(chatId, payload, {
            additionalAttributes: { type: "text" },
        });
    } finally {
        MessageProto.encode = originalEncode;
    }
}

let handler = async (m, { sock, usedPrefix, command }) => {
    const q = m.quoted ? m.quoted : m;
    const mime = (q.msg || q).mimetype || q.mimetype || "";
    const usage =
        `*🎵 AUDIO STICKER*\n\n` +
        `Reply video MP4 dengan caption *${usedPrefix}${command}*.\n\n` +
        `├ Format : video/mp4\n` +
        `├ Durasi : minimal ${MIN_SECONDS} detik\n` +
        `├ Potong : otomatis ${CLIP_SECONDS} detik pertama\n` +
        `└ Audio  : wajib ada\n\n` +
        `Contoh: reply video 5-7 detik → ketik *${usedPrefix}${command}*`;

    if (!/^video\/mp4$/i.test(mime)) {
        return m.reply(
            `❌ *Media tidak support.*\n\n` +
                `Kirim/reply video *MP4*, bukan gambar, audio, atau dokumen.\n\n` +
                usage
        );
    }

    if (typeof global.loading === "function") await global.loading(m, sock);
    else await sock.sendMessage(m.chat, { react: { text: "⏳", key: m.key } });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "audiosticker-"));
    let ok = false;
    try {
        const buffer = await q.download();
        if (!buffer?.length) throw new Error("Gagal mengunduh video dari WhatsApp.");

        const input = path.join(dir, "input.mp4");
        fs.writeFileSync(input, buffer);

        const duration = await probeDuration(input).catch(() => 0);
        if (!Number.isFinite(duration) || duration < MIN_SECONDS) {
            throw new Error(
                `Durasi video ${Number.isFinite(duration) ? duration.toFixed(1) : "?"} detik. ` +
                    `Minimal ${MIN_SECONDS} detik.`
            );
        }

        const [stickerBuffer, audioBuffer] = await Promise.all([
            makeSticker(input, dir),
            extractAudio(input, dir),
        ]);

        if (!stickerBuffer?.length) throw new Error("Gagal membuat sticker.");
        if (!audioBuffer?.length) throw new Error("Video tidak memiliki audio.");

        const stickerWithExif = await addExif(stickerBuffer, {
            packName: global.config?.stickpack || "My Sticker",
            packPublish: global.config?.stickauth || "© Luoyisse Bot",
        });

        await sendNativeAudioSticker(sock, m.chat, audioBuffer, stickerWithExif);

        ok = true;
    } catch (e) {
        await m.reply(`❌ Gagal membuat sticker audio.\n\n${e.message}`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        if (typeof global.loading === "function") await global.loading(m, sock, true);
        else await sock.sendMessage(m.chat, { react: { text: ok ? "✅" : "❌", key: m.key } }).catch(() => {});
    }
};

handler.help = ["sa", "audiosticker", "stickeraudio", "stikaudio"];
handler.tags = ["maker"];
handler.command = /^(sa|audiosticker|stickeraudio|stikaudio)$/i;

export default handler;
