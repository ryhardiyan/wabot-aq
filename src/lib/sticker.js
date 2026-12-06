import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileTypeFromBuffer } from "file-type";
import webp from "node-webpmux";

const ANIMATED_STICKER_MAX = 1024 * 1024 - 24 * 1024;
const STATIC_STICKER_MAX = 1024 * 1024 - 24 * 1024;

export const DEFAULT_MAX_DURATION = 7;

const EXIF_ATTR = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
]);

export function isWebp(buffer) {
    return (
        Buffer.isBuffer(buffer) &&
        buffer.length >= 12 &&
        buffer.toString("ascii", 0, 4) === "RIFF" &&
        buffer.toString("ascii", 8, 12) === "WEBP"
    );
}

export function isAnimatedWebp(buffer) {
    if (!isWebp(buffer)) return false;

    const end = Math.min(buffer.length, buffer.readUInt32LE(4) + 8);
    let offset = 12;

    while (offset + 8 <= end) {
        const fourcc = buffer.toString("ascii", offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);

        if (fourcc === "ANIM") return true;
        if (fourcc === "VP8X" && (buffer[offset + 8] & 0x02) !== 0) return true;

        offset += 8 + size + (size & 1);
    }

    return false;
}

export function webpDurationMs(buffer) {
    if (!isWebp(buffer)) return 0;

    const end = Math.min(buffer.length, buffer.readUInt32LE(4) + 8);
    let offset = 12;
    let total = 0;

    while (offset + 8 <= end) {
        const fourcc = buffer.toString("ascii", offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);

        if (fourcc === "ANMF" && size >= 16) {
            total += buffer.readUIntLE(offset + 8 + 12, 3);
        }

        offset += 8 + size + (size & 1);
    }

    return total;
}

export function trimAnimatedWebp(buffer, maxMs) {
    if (!isWebp(buffer) || !isAnimatedWebp(buffer) || !(maxMs > 0)) return buffer;
    if (webpDurationMs(buffer) <= maxMs) return buffer;

    const chunks = splitChunks(buffer);

    let elapsed = 0;
    let frames = 0;
    let trimmed = false;
    const kept = [];

    for (const chunk of chunks) {
        const isFrame = chunk.fourcc === "ANMF" && chunk.data.length >= 16;

        if (isFrame) {
            const delay = chunk.data.readUIntLE(12, 3);

            if (frames > 0 && elapsed + delay > maxMs) {
                trimmed = true;
                continue;
            }

            elapsed += delay;
            frames++;
        }

        kept.push(chunk);
    }

    if (!trimmed) return buffer;

    return joinChunks(kept);
}

function runFfmpeg(args, { timeout = 120_000 } = {}) {
    return new Promise((resolve, reject) => {
        const proc = spawn("ffmpeg", args, { stdio: ["ignore", "ignore", "pipe"] });

        let stderr = "";
        proc.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
            if (stderr.length > 16_000) stderr = stderr.slice(-16_000);
        });

        const timer = setTimeout(() => proc.kill("SIGKILL"), timeout);

        proc.on("error", (err) => {
            clearTimeout(timer);
            if (err.code === "ENOENT") {
                reject(new Error("ffmpeg tidak ditemukan. Pasang ffmpeg lalu coba lagi."));
                return;
            }
            reject(err);
        });

        proc.on("close", (code) => {
            clearTimeout(timer);
            if (code === 0) return resolve();

            const tail = stderr.trim().split("\n").slice(-2).join(" ").trim();

            if (/Unknown encoder 'libwebp'/i.test(stderr)) {
                return reject(
                    new Error("ffmpeg tidak memiliki encoder libwebp. Pasang build ffmpeg yang lengkap.")
                );
            }

            reject(new Error(`ffmpeg gagal (exit ${code})${tail ? `: ${tail}` : ""}`));
        });
    });
}

async function withTempDir(fn) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "sticker-"));
    try {
        return await fn(dir);
    } finally {
        await fs.rm(dir, { recursive: true, force: true });
    }
}

async function detectMedia(buffer) {
    if (isWebp(buffer)) {
        return { kind: isAnimatedWebp(buffer) ? "animated-webp" : "webp", ext: "webp" };
    }

    let type = null;
    try {
        type = await fileTypeFromBuffer(buffer);
    } catch {
        type = null;
    }

    const ext = (type?.ext || "").toLowerCase();
    const mime = (type?.mime || "").toLowerCase();

    if (ext === "gif") return { kind: "gif", ext: "gif" };

    if (
        ["mp4", "mov", "webm", "mkv", "m4v", "3gp", "3g2", "avi"].includes(ext) ||
        mime.startsWith("video/")
    ) {
        return { kind: "video", ext: ext || "mp4" };
    }

    return { kind: "image", ext: ext || "jpg" };
}

export async function imageToWebp(buffer, options = {}) {
    const { quality = 90, maxSize = STATIC_STICKER_MAX } = options;

    return withTempDir(async (dir) => {
        const input = path.join(dir, "input.img");
        const output = path.join(dir, "output.webp");
        await fs.writeFile(input, buffer);

        const attempts = [
            { dim: 512, q: quality },
            { dim: 512, q: Math.min(quality, 80) },
            { dim: 384, q: 70 },
            { dim: 320, q: 60 },
        ];

        let last = null;
        for (const attempt of attempts) {
            await runFfmpeg([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-i",
                input,
                "-frames:v",
                "1",
                "-vcodec",
                "libwebp",
                "-vf",
                `scale=${attempt.dim}:${attempt.dim}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${attempt.dim}:${attempt.dim}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`,
                "-lossless",
                "0",
                "-q:v",
                String(attempt.q),
                "-preset",
                "default",
                "-loop",
                "0",
                "-an",
                "-f",
                "webp",
                output,
            ]);

            last = await fs.readFile(output);
            if (last.length && last.length <= maxSize) return last;
        }

        if (!last?.length) throw new Error("Gagal membuat sticker dari gambar.");
        return last;
    });
}

export async function videoToWebp(buffer, options = {}) {
    const {
        quality = 60,
        fps = 15,
        maxDuration = DEFAULT_MAX_DURATION,
        maxSize = ANIMATED_STICKER_MAX,
        ext = "mp4",
        hasAlpha = false,
    } = options;

    return withTempDir(async (dir) => {
        const input = path.join(dir, `input.${ext}`);
        const output = path.join(dir, "output.webp");
        await fs.writeFile(input, buffer);

        const deadline = Date.now() + 180_000;

        const encode = async ({ dim, q, fps: f }) => {
            await fs.rm(output, { force: true });

            const filter =
                `scale=${dim}:${dim}:force_original_aspect_ratio=decrease:flags=lanczos,` +
                `pad=${dim}:${dim}:(ow-iw)/2:(oh-ih)/2:color=0x00000000,` +
                `fps=fps=${f}`;

            await runFfmpeg([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-t",
                String(maxDuration),
                "-i",
                input,
                "-vcodec",
                "libwebp",
                "-vf",
                filter,
                "-pix_fmt",
                hasAlpha ? "yuva420p" : "yuv420p",
                "-lossless",
                "0",
                "-compression_level",
                "6",
                "-q:v",
                String(q),
                "-preset",
                "default",
                "-loop",
                "0",
                "-an",
                "-vsync",
                "0",
                "-f",
                "webp",
                output,
            ]);

            return fs.readFile(output);
        };

        let dim = 512;
        let q = quality;
        let f = fps;
        let last = null;

        for (let step = 0; step < 4; step++) {
            if (Date.now() > deadline) break;

            last = await encode({ dim, q, fps: f });
            if (!last?.length) break;

            const ratio = maxSize / last.length;
            if (ratio >= 1) return last;

            if (step === 0) {
                q = Math.max(30, Math.round(q * Math.sqrt(ratio) * 0.95));
                f = Math.max(10, f - 3);
            } else {
                dim = Math.max(320, Math.round(dim * 0.75));
                q = Math.max(25, Math.round(q * 0.8));
                f = Math.max(8, f - 2);
            }
        }

        if (!last?.length) throw new Error("Gagal membuat sticker dari video.");
        if (last.length <= maxSize) return last;

        throw new Error(
            `Sticker masih ${(last.length / 1024).toFixed(0)} KB setelah dikompres ` +
                `(limit ${(maxSize / 1024).toFixed(0)} KB). Coba video yang lebih pendek.`
        );
    });
}

function splitChunks(buffer) {
    const end = Math.min(buffer.length, buffer.readUInt32LE(4) + 8);
    const chunks = [];
    let offset = 12;

    while (offset + 8 <= end) {
        const fourcc = buffer.toString("ascii", offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        const data = Buffer.from(buffer.subarray(offset + 8, Math.min(offset + 8 + size, end)));
        chunks.push({ fourcc, data });
        offset += 8 + size + (size & 1);
    }

    return chunks;
}

function joinChunks(chunks) {
    const parts = [];

    for (const chunk of chunks) {
        const header = Buffer.alloc(8);
        header.write(chunk.fourcc, 0, "ascii");
        header.writeUInt32LE(chunk.data.length, 4);
        parts.push(header, chunk.data);
        if (chunk.data.length & 1) parts.push(Buffer.from([0]));
    }

    const body = Buffer.concat(parts);
    const header = Buffer.alloc(12);
    header.write("RIFF", 0, "ascii");
    header.writeUInt32LE(body.length + 4, 4);
    header.write("WEBP", 8, "ascii");

    return Buffer.concat([header, body]);
}

export function injectExif(buffer, exifBuffer, { hasVP8X } = {}) {
    if (!isWebp(buffer)) return null;

    const chunks = splitChunks(buffer);
    if (!hasVP8X && !chunks.some((c) => c.fourcc === "VP8X")) return null;

    const output = [];

    for (const chunk of chunks) {
        if (chunk.fourcc === "EXIF") continue;

        if (chunk.fourcc === "VP8X") {
            const data = Buffer.from(chunk.data);
            if (data.length) data[0] |= 0x08;
            output.push({ fourcc: "VP8X", data });
            continue;
        }

        output.push(chunk);
    }

    const xmpIndex = output.findIndex((c) => c.fourcc === "XMP ");
    const insertAt = xmpIndex === -1 ? output.length : xmpIndex;
    output.splice(insertAt, 0, { fourcc: "EXIF", data: exifBuffer });

    return joinChunks(output);
}

export async function addExif(webpBuffer, metadata = {}) {
    const img = new webp.Image();
    await img.load(webpBuffer);

    let existing = null;
    if (img.exif?.length > EXIF_ATTR.length) {
        try {
            existing = JSON.parse(img.exif.subarray(EXIF_ATTR.length).toString("utf8").trim());
        } catch {
            existing = null;
        }
    }

    const json = {
        "sticker-pack-id":
            metadata.packId ||
            existing?.["sticker-pack-id"] ||
            `Luoyisse-${Date.now()}`,
        "sticker-pack-name":
            (metadata.packName ?? (metadata.preserve ? existing?.["sticker-pack-name"] : null)) ||
            "My Sticker",
        "sticker-pack-publisher":
            (metadata.packPublish ??
                (metadata.preserve ? existing?.["sticker-pack-publisher"] : null)) ||
            "Luoyisse Bot",
        emojis:
            Array.isArray(metadata.categories) && metadata.categories.length
                ? metadata.categories
                : existing?.emojis || [""],
        "is-avatar-sticker": metadata.isAvatar ?? existing?.["is-avatar-sticker"] ?? 0,
    };

    const jsonBuff = Buffer.from(JSON.stringify(json), "utf-8");
    const exif = Buffer.concat([EXIF_ATTR, jsonBuff]);
    exif.writeUInt32LE(jsonBuff.length, 14);

    if (img.exif?.length || img.hasAnim || img.hasAlpha) {
        const injected = injectExif(webpBuffer, exif);
        if (injected) return injected;
    }

    img.exif = exif;
    return await img.save(null);
}

export async function sticker(buffer, options = {}) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new Error("Media kosong atau gagal diunduh.");
    }

    const explicitPack = options.packname ?? options.packName;
    const explicitAuthor = options.author ?? options.authorName;
    const maxDuration = Math.min(
        Math.max(Number(options.maxDuration) || DEFAULT_MAX_DURATION, 1),
        DEFAULT_MAX_DURATION
    );

    const media = await detectMedia(buffer);
    const isStickerInput = media.kind === "webp" || media.kind === "animated-webp";
    const packName = explicitPack ?? (isStickerInput ? undefined : global.config?.stickpack);
    const packPublish =
        explicitAuthor ?? (isStickerInput ? undefined : global.config?.stickauth);

    let webpBuffer;

    switch (media.kind) {
        case "webp":
            if (!explicitPack && !explicitAuthor) return buffer;
            webpBuffer = buffer;
            break;

        case "animated-webp":
            webpBuffer = trimAnimatedWebp(buffer, maxDuration * 1000);
            if (!explicitPack && !explicitAuthor) return webpBuffer;
            break;

        case "gif":
        case "video":
            webpBuffer = await videoToWebp(buffer, {
                quality: options.quality ?? 60,
                fps: options.fps ?? 15,
                maxDuration,
                maxSize: options.maxSize ?? ANIMATED_STICKER_MAX,
                ext: media.ext,
                hasAlpha: media.kind === "gif" || options.hasAlpha === true,
            });
            break;

        case "image":
        default:
            webpBuffer = await imageToWebp(buffer, {
                quality: options.quality ?? 90,
                maxSize: options.maxSize ?? STATIC_STICKER_MAX,
            });
            break;
    }

    return addExif(webpBuffer, {
        packName,
        packPublish,
        packId: options.packId,
        categories: options.emojis,
        preserve: options.preserveExif !== false,
    });
}

export default sticker;
