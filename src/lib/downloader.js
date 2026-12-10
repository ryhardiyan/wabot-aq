import { webcrypto } from "node:crypto";

const TT = /(?<!\S)https?:\/\/(www\.)?(vm\.|vt\.|m\.)?tiktok\.com\/[^\s]+(?=\s|$)/gi;
const IG = /https?:\/\/(www\.)?instagram\.com\/[^\s]+/gi;
const MF = /(?<!\S)https?:\/\/(www\.)?mediafire\.com\/\S+(?=\s|$)/gi;
const PIN = /https?:\/\/(www\.)?(pinterest\.(com|fr|de|co\.uk|jp|ru|ca|it|com\.au|com\.mx|com\.br|es|pl)|pin\.it)\/[^\s]+/gi;
const FB = /(?<!\S)https?:\/\/(www\.|m\.|web\.)?facebook\.com\/[^\s]+(?=\s|$)/gi;
const TW = /(?<!\S)https?:\/\/(www\.)?(twitter\.com|x\.com)\/[^\s]+(?=\s|$)/gi;
const VD = /https?:\/\/(www\.)?videy\.co\/[^\s]+/gi;
const TH = /https?:\/\/(www\.)?threads\.(net|com)\/[^\s]+/gi;
const MG = /https?:\/\/mega\.nz\/[^\s]+/gi;
const SC = /(?<!\S)https?:\/\/(www\.|on\.)?soundcloud\.com\/[^\s]+(?=\s|$)/gi;
const SP = /https?:\/\/open\.spotify\.com\/[^\s]+/gi;
const YT = /https?:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[^\s]+/gi;
const SF = /https?:\/\/sfile\.co\/[^\s]+/gi;

const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Mobile Safari/537.36";

export const ext = (txt) => {
    if (!txt) return null;

    const clean = (m) => m?.[0]?.replace(/[.,!?]$/, "");

    let m = txt.match(TT);
    if (m) return { type: "tt", url: clean(m) };

    m = txt.match(IG);
    if (m && !clean(m).includes("/stories/")) return { type: "ig", url: clean(m) };

    m = txt.match(PIN);
    if (m) return { type: "pin", url: clean(m) };

    m = txt.match(FB);
    if (m) {
        const u = clean(m);
        if (!u.includes("/login") && !u.includes("/dialog") && !u.includes("/plugins/")) {
            return { type: "fb", url: u };
        }
    }

    m = txt.match(TW);
    if (m) return { type: "tw", url: clean(m) };

    m = txt.match(VD);
    if (m) return { type: "vd", url: clean(m) };

    m = txt.match(TH);
    if (m) return { type: "th", url: clean(m) };

    m = txt.match(MG);
    if (m) return { type: "mg", url: clean(m) };

    m = txt.match(SC);
    if (m) return { type: "sc", url: clean(m) };

    m = txt.match(SP);
    if (m) return { type: "sp", url: clean(m) };

    m = txt.match(YT);
    if (m) return { type: "yt", url: clean(m) };

    m = txt.match(SF);
    if (m) return { type: "sf", url: clean(m) };

    m = txt.match(MF);
    if (m) return { type: "mf", url: clean(m) };

    return null;
};

// ---------------------------------------------------------------------------
// Helpers: response kosong / HTML sering bikin `res.json()` melempar
// "Unexpected end of JSON input". Semua request sekarang lewat fetchJson.
// ---------------------------------------------------------------------------
async function fetchJson(url, options = {}, timeoutMs = 15_000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, {
            ...options,
            signal: controller.signal,
            headers: {
                "user-agent": UA,
                accept: "application/json, text/plain, */*",
                ...(options.headers || {}),
            },
        });

        const text = await res.text();

        if (!text || !text.trim()) {
            throw new Error(`Server mengirim respons kosong (HTTP ${res.status})`);
        }

        let data;
        try {
            data = JSON.parse(text);
        } catch {
            throw new Error(`Respons bukan JSON (HTTP ${res.status})`);
        }

        if (!res.ok) {
            throw new Error(data?.msg || data?.message || `HTTP ${res.status}`);
        }

        return data;
    } finally {
        clearTimeout(timer);
    }
}

const toAbsolute = (value, base = "") => {
    if (!value || typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    try {
        return new URL(trimmed, base || undefined).toString();
    } catch {
        return "";
    }
};

const isHttp = (value) => typeof value === "string" && /^https?:\/\//i.test(value);

// URL halaman TikTok bukan file media. Ini penyebab utama video gagal dikirim:
// plugin lama sempat memakai URL halaman sebagai "video".
const isTikTokPage = (value) =>
    typeof value === "string" &&
    (/(?:^https?:\/\/(?:www\.|m\.)?tiktok\.com\/@[^/]+\/(?:video|photo)\/\d+)/i.test(value) ||
        /(?:^https?:\/\/(?:vm|vt)\.tiktok\.com\/)/i.test(value));

const isVideoMedia = (value) => isHttp(value) && !isTikTokPage(value);

const isImageMedia = (value) =>
    isHttp(value) &&
    !isTikTokPage(value) &&
    !/\.(html?|json|txt)(\?|$)/i.test(value);

const readSetCookies = (res) => {
    const list =
        typeof res.headers.getSetCookie === "function"
            ? res.headers.getSetCookie()
            : res.headers.get("set-cookie")
              ? [res.headers.get("set-cookie")]
              : [];

    return list
        .map((c) => String(c).split(";")[0].trim())
        .filter(Boolean)
        .join("; ");
};

const TIKTOK_HEADERS = {
    referer: "https://www.tiktok.com/",
    "user-agent": UA,
    accept: "*/*",
};

// Unduh isi media dengan header yang benar (TikTok CDN sering menolak request
// tanpa cookie/referer). Buffer inilah yang dikirim ke WhatsApp.
export async function fetchMediaBuffer(url, headers = {}, options = {}) {
    const timeoutMs = options.timeoutMs || 60_000;
    const maxBytes = options.maxBytes || 80 * 1024 * 1024;

    if (!isHttp(url)) throw new Error("URL media tidak valid");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { ...TIKTOK_HEADERS, ...headers },
        });

        if (!res.ok) {
            throw new Error(`Gagal mengunduh media (HTTP ${res.status})`);
        }

        const length = Number(res.headers.get("content-length") || 0);
        if (length && length > maxBytes) {
            throw new Error(
                `Ukuran media terlalu besar (${(length / 1024 / 1024).toFixed(1)} MB)`
            );
        }

        const buffer = Buffer.from(await res.arrayBuffer());
        if (!buffer.length) throw new Error("Media kosong");

        return buffer;
    } finally {
        clearTimeout(timer);
    }
}

const collectUrls = (obj, pattern, out = [], seen = new Set()) => {
    if (!obj || typeof obj !== "object" || seen.has(obj)) return out;
    seen.add(obj);

    if (Array.isArray(obj)) {
        for (const item of obj) collectUrls(item, pattern, out, seen);
        return out;
    }

    for (const value of Object.values(obj)) {
        if (typeof value === "string") {
            if (pattern.test(value)) out.push(value);
            pattern.lastIndex = 0;
        } else if (value && typeof value === "object") {
            collectUrls(value, pattern, out, seen);
        }
    }

    return out;
};

const unique = (list) => [...new Set(list.filter(isHttp))];

// ---------------------------------------------------------------------------
// TikTok: coba beberapa sumber. Kalau satu API berubah/down, lanjut ke
// berikutnya, bukan langsung crash.
// ---------------------------------------------------------------------------
async function ttTikwm(url) {
    const endpoint = `https://www.tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`;
    const d = await fetchJson(endpoint, {
        headers: { referer: "https://www.tikwm.com/" },
    });

    if (d?.code !== 0 || !d?.data) return null;

    const data = d.data;
    const base = "https://www.tikwm.com";

    if (Array.isArray(data.images) && data.images.length) {
        const images = unique(
            data.images.map((i) => toAbsolute(typeof i === "string" ? i : i?.url, base))
        ).filter(isImageMedia);
        if (images.length) {
            return {
                type: "image",
                data: images,
                headers: { ...TIKTOK_HEADERS },
                title: data.title || data.desc || "",
                author: {
                    username: data.author?.unique_id || "",
                    nickname: data.author?.nickname || "",
                    avatar: toAbsolute(data.author?.avatar, base),
                },
                stats: {
                    like: data.digg_count ?? data.stats?.diggCount ?? 0,
                    comment: data.comment_count ?? data.stats?.commentCount ?? 0,
                    share: data.share_count ?? data.stats?.shareCount ?? 0,
                    views: data.play_count ?? data.stats?.playCount ?? 0,
                },
            };
        }
    }

    const video = toAbsolute(data.hdplay || data.play || data.wmplay, base);
    if (!isVideoMedia(video)) return null;

    return {
        type: "video",
        data: video,
        headers: { ...TIKTOK_HEADERS },
        title: data.title || data.desc || "",
        author: {
            username: data.author?.unique_id || "",
            nickname: data.author?.nickname || "",
            avatar: toAbsolute(data.author?.avatar, base),
        },
        stats: {
            like: data.digg_count ?? data.stats?.diggCount ?? 0,
            comment: data.comment_count ?? data.stats?.commentCount ?? 0,
            share: data.share_count ?? data.stats?.shareCount ?? 0,
            views: data.play_count ?? data.stats?.playCount ?? 0,
        },
    };
}

async function ttTiklydown(url) {
    const d = await fetchJson(
        `https://api.tiklydown.eu.org/api/download?url=${encodeURIComponent(url)}`
    );

    const root = d?.result || d?.data;
    if (!root || typeof root !== "object") return null;

    const images = unique(
        (Array.isArray(root.images) ? root.images : [])
            .map((i) => toAbsolute(typeof i === "string" ? i : i?.url))
            .filter(Boolean)
    );

    if (images.length) {
        return {
            type: "image",
            data: images.filter(isImageMedia),
            headers: { ...TIKTOK_HEADERS },
            title: root.title || "",
            author: {},
            stats: {},
        };
    }

    const direct = [
        root.video?.noWatermark,
        root.video?.watermark,
        root.video?.url,
        root.url,
        root.play,
    ]
        .map((u) => toAbsolute(u))
        .filter(isVideoMedia)
        .find(Boolean);

    const video =
        direct ||
        collectUrls(root, /\.mp4(\?|$)/i)
            .map((u) => toAbsolute(u))
            .find(isVideoMedia);

    if (!isVideoMedia(video)) return null;

    return {
        type: "video",
        data: video,
        headers: { ...TIKTOK_HEADERS },
        title: root.title || "",
        author: {},
        stats: {},
    };
}

async function ttSiputzx(url) {
    const d = await fetchJson(
        `https://api.siputzx.my.id/api/d/tiktok?url=${encodeURIComponent(url)}`
    );

    if (!d || d.status === false) return null;

    const root = d.data || d.result || d;
    if (!root || typeof root !== "object") return null;

    const images = unique(
        collectUrls(root, /\.(jpe?g|png|webp)(\?|$)/i).filter(
            (u) => !/avatar|profile|thumb/i.test(u) && isImageMedia(u)
        )
    );

    if (images.length > 1) {
        return {
            type: "image",
            data: images,
            headers: { ...TIKTOK_HEADERS },
            title: root.title || root.desc || "",
            author: {},
            stats: {},
        };
    }

    const direct = [root.play, root.video, root.url, root.download]
        .map((u) => toAbsolute(typeof u === "string" ? u : u?.url))
        .filter(isVideoMedia)
        .find(Boolean);

    const mp4s = unique(collectUrls(root, /\.mp4(\?|$)/i));
    const video =
        direct ||
        mp4s.find((u) => /nwm|no.?watermark|hd|play/i.test(u)) ||
        mp4s.find(isVideoMedia);

    if (!isVideoMedia(video)) return null;

    return {
        type: "video",
        data: video,
        headers: { ...TIKTOK_HEADERS },
        title: root.title || root.desc || "",
        author: {},
        stats: {},
    };
}

async function ttDouyinWtf(url) {
    const d = await fetchJson(
        `https://api.douyin.wtf/api/hybrid/video_data?url=${encodeURIComponent(url)}`
    );

    const root = d?.data || d;
    if (!root || typeof root !== "object") return null;

    const images = unique(
        collectUrls(root, /\.(jpe?g|png|webp)(\?|$)/i).filter(
            (u) => /aweme-images|\/image|images\//i.test(u) && !/avatar|profile/i.test(u)
        )
    );

    if (images.length) {
        return {
            type: "image",
            data: images.filter(isImageMedia),
            headers: { ...TIKTOK_HEADERS },
            title: root.desc || "",
            author: {},
            stats: {},
        };
    }

    const mp4s = unique(collectUrls(root, /\.mp4(\?|$)/i));
    const video =
        mp4s.find((u) => /nwm|no.?watermark|hd|play/i.test(u)) ||
        mp4s.find(isVideoMedia);

    if (!isVideoMedia(video)) return null;

    return {
        type: "video",
        data: video,
        headers: { ...TIKTOK_HEADERS },
        title: root.desc || "",
        author: {},
        stats: {},
    };
}

// ---------------------------------------------------------------------------
// Snaptik: perlu token + challenge verification. Fallback yang cukup kuat.
// ---------------------------------------------------------------------------
function evalSnaptikChallenge(o) {
    switch (o.t) {
        case "b":
            return ((o.a ^ o.b) >> o.s) & 255;
        case "r":
            return o.n.reduce((f, p) => f + p, 0) * 2 + 1;
        case "c":
            return o.w.charCodeAt(o.i) * o.m;
        case "m":
            return ((o.a + o.b) % 100) * o.c;
        case "n":
            return o.a * o.b + o.b * o.c + o.c * o.a - o.a;
        default:
            throw new Error(`Challenge tidak dikenal: ${o.t}`);
    }
}

async function snaptikVerify(id, payload) {
    const raw = Buffer.from(payload, "base64");
    const digest = await webcrypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(`sn4pt1k_v3r1fy2026:${id}`)
    );
    const key = await webcrypto.subtle.importKey(
        "raw",
        digest,
        { name: "AES-CBC" },
        false,
        ["decrypt"]
    );
    const plain = await webcrypto.subtle.decrypt(
        { name: "AES-CBC", iv: raw.subarray(0, 16) },
        key,
        raw.subarray(16)
    );
    const obj = JSON.parse(new TextDecoder().decode(plain));
    const { _e, _h } = obj;

    delete obj._e;
    delete obj._h;

    return `${id}:${evalSnaptikChallenge(obj)}:${_e}:${_h}`;
}

const parseJwtPayload = (url) => {
    try {
        const token = new URL(url).searchParams.get("token");
        if (!token) return null;
        return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    } catch {
        return null;
    }
};

async function ttSnaptik(url) {
    const token = await fetchJson(
        "https://snaptik.app/api/token",
        {
            method: "POST",
            headers: {
                origin: "https://snaptik.app",
                referer: "https://snaptik.app/id3",
                "x-requested-with": "XMLHttpRequest",
                "content-type": "application/json",
            },
        },
        15_000
    );

    if (!token?.id || !token?.p) return null;

    const verify = await snaptikVerify(token.id, token.p);

    const d = await fetchJson(
        `https://snaptik.app/api/extract?url=${encodeURIComponent(url)}`,
        {
            headers: {
                "x-requested-with": "XMLHttpRequest",
                "x-verify": verify,
                referer: "https://snaptik.app/id3",
            },
        },
        20_000
    );

    const data = d?.data;
    if (!d?.success || !data) return null;

    const jwt = parseJwtPayload(data.downloadUrl);

    const author = {
        username: data.author?.username || "",
        nickname: data.author?.name || data.author?.nickname || "",
        avatar: toAbsolute(data.author?.avatar),
    };

    const stats = {
        like: data.stats?.likeCount || data.stats?.diggCount || 0,
        comment: data.stats?.commentCount || 0,
        share: data.stats?.shareCount || 0,
        views: data.stats?.playCount || 0,
    };

    const isSlide =
        data.type === "carousel" ||
        data.type === "slide" ||
        (Array.isArray(data.images) && data.images.length > 0);

    if (isSlide) {
        const images = unique(
            (jwt?.image_urls || data.images || [])
                .map((i) =>
                    toAbsolute(
                        typeof i === "string" ? i : i?.url || i?.downloadUrl
                    )
                )
                .filter(isImageMedia)
        );

        if (!images.length) return null;

        return {
            type: "image",
            data: images,
            headers: { ...TIKTOK_HEADERS },
            title: data.title || "",
            author,
            stats,
        };
    }

    const hd = parseJwtPayload(data.hdDownloadUrl)?.url;
    const video = toAbsolute(
        jwt?.url || hd || (isHttp(data.hdDownloadUrl) ? data.hdDownloadUrl : "")
    );

    if (!isVideoMedia(video)) return null;

    return {
        type: "video",
        data: video,
        headers: { ...TIKTOK_HEADERS },
        title: data.title || "",
        author,
        stats,
    };
}

async function ttNative(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);

    try {
        const res = await fetch(url, {
            redirect: "follow",
            signal: controller.signal,
            headers: {
                "user-agent": UA,
                accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "accept-language": "id-ID,id;q=0.9,en;q=0.8",
            },
        });

        if (!res.ok) return null;

        const html = await res.text();
        const cookies = readSetCookies(res);

        let json = null;
        const universal = html.match(
            /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/
        );

        if (universal) {
            try {
                json = JSON.parse(universal[1]);
            } catch {
                json = null;
            }
        }

        let item = null;
        const scope = json?.__DEFAULT_SCOPE__;

        if (scope) {
            for (const value of Object.values(scope)) {
                if (value?.itemInfo?.itemStruct) {
                    item = value.itemInfo.itemStruct;
                    break;
                }
                if (value?.videoDetail?.itemInfo?.itemStruct) {
                    item = value.videoDetail.itemInfo.itemStruct;
                    break;
                }
            }
        }

        // Fallback untuk halaman varian "api-data".
        if (!item) {
            const apiData = html.match(
                /<script id="api-data"[^>]*>([\s\S]*?)<\/script>/
            );
            if (apiData) {
                try {
                    const parsed = JSON.parse(apiData[1]);
                    item =
                        parsed?.videoDetail?.itemInfo?.itemStruct ||
                        parsed?.itemInfo?.itemStruct ||
                        (parsed?.ItemModule ? Object.values(parsed.ItemModule)[0] : null);
                } catch {
                }
            }
        }

        if (!item) return null;

        const mediaHeaders = cookies
            ? { ...TIKTOK_HEADERS, cookie: cookies }
            : { ...TIKTOK_HEADERS };

        const images = unique(
            (item.imagePost?.images || [])
                .map((img) => toAbsolute(img?.imageURL?.urlList?.[0]))
                .filter(isImageMedia)
        );

        if (images.length) {
            return {
                type: "image",
                data: images,
                headers: mediaHeaders,
                title: item.desc || "",
                author: {
                    username: item.author?.uniqueId || "",
                    nickname: item.author?.nickname || "",
                    avatar: toAbsolute(item.author?.avatarLarge || item.author?.avatarThumb),
                },
                stats: {
                    like: item.stats?.diggCount || 0,
                    comment: item.stats?.commentCount || 0,
                    share: item.stats?.shareCount || 0,
                    views: item.stats?.playCount || 0,
                },
            };
        }

        const candidates = [];
        const video = item.video || {};

        if (typeof video.playAddr === "string") candidates.push(video.playAddr);
        if (typeof video.downloadAddr === "string") candidates.push(video.downloadAddr);

        const bitrates = [...(video.bitrateInfo || [])].sort(
            (a, b) => (b?.Bitrate || 0) - (a?.Bitrate || 0)
        );

        for (const bitrate of bitrates) {
            for (const u of bitrate?.PlayAddr?.UrlList || []) candidates.push(u);
        }

        const videoUrl = candidates
            .map((u) => toAbsolute(u))
            .find(isVideoMedia);

        if (!isVideoMedia(videoUrl)) return null;

        return {
            type: "video",
            data: videoUrl,
            headers: mediaHeaders,
            title: item.desc || "",
            author: {
                username: item.author?.uniqueId || "",
                nickname: item.author?.nickname || "",
                avatar: toAbsolute(item.author?.avatarLarge || item.author?.avatarThumb),
            },
            stats: {
                like: item.stats?.diggCount || 0,
                comment: item.stats?.commentCount || 0,
                share: item.stats?.shareCount || 0,
                views: item.stats?.playCount || 0,
            },
        };
    } finally {
        clearTimeout(timer);
    }
}

async function enrichWithOembed(result, url) {
    if (result.title && result.author?.nickname) return result;

    try {
        const o = await fetchJson(
            `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`,
            {},
            10_000
        );

        result.title = result.title || o?.title || "";
        result.author = {
            ...(result.author || {}),
            nickname: result.author?.nickname || o?.author_name || "",
            username: result.author?.username || (o?.author_url || "").split("/").pop() || "",
            avatar: result.author?.avatar || "",
        };
        result.thumbnail = o?.thumbnail_url || "";
    } catch {
    }

    return result;
}

export const tt = async (url) => {
    // Native scrape dulu: paling akurat (judul, author, stats) dan tidak
    // bergantung pada API pihak ketiga. API hanya cadangan.
    const providers = [
        ttNative,
        ttSnaptik,
        ttTikwm,
        ttSiputzx,
        ttTiklydown,
        ttDouyinWtf,
    ];
    let lastError = null;

    for (const provider of providers) {
        try {
            const result = await provider(url);
            if (!result) continue;
            if (result.type === "video" && !isVideoMedia(result.data)) continue;
            if (result.type === "image" && !result.data?.length) continue;
            if (result.type === "image" && !result.data.every(isImageMedia)) {
                result.data = result.data.filter(isImageMedia);
                if (!result.data.length) continue;
            }

            result.headers = { ...TIKTOK_HEADERS, ...(result.headers || {}) };
            await enrichWithOembed(result, url);
            return result;
        } catch (e) {
            lastError = e;
        }
    }

    throw new Error(
        `Semua server TikTok gagal merespons${lastError ? ` (${lastError.message})` : ""}. Coba lagi nanti.`
    );
};

export const ig = async (url) => {
    const d = await fetchJson(
        `https://api-faa.my.id/faa/igdl?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.url) {
        throw new Error(d.message || "Instagram API error");
    }

    return {
        urls: d.result.url,
        isVideo: d.result.metadata?.isVideo,
    };
};

export const pin = async (url) => {
    const d = await fetchJson(
        `https://api-faa.my.id/faa/pin-down?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.medias) {
        throw new Error(d.message || "Pinterest API error");
    }

    return d.result.medias;
};

export const fb = async (url) => {
    const d = await fetchJson(
        `https://api-faa.my.id/faa/fbdownload?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.media) {
        throw new Error(d.message || "Facebook API error");
    }

    return d.result.media;
};

export const tw = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/twitter?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result) throw new Error(d.message || "Twitter/X API error");

    return { type: d.result.type, data: d.result.download_url };
};

export const vd = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/videy?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result) throw new Error(d.message || "Videy API error");

    return d.result;
};

export const mf = async (url) => {
    const d = await fetchJson(
        `https://api-faa.my.id/faa/mediafire?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result) throw new Error(d.message || "MediaFire API error");

    return d.result;
};

export const th = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/threads?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.media) {
        throw new Error(d.message || "Threads API error");
    }

    return d.result.media;
};

export const mg = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/mega?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result) throw new Error(d.message || "Mega API error");

    return d.result;
};

export const sc = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/soundcloud?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.url) {
        throw new Error(d.message || "SoundCloud API error");
    }

    return d.result;
};

export const sp = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/spotify?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.url) {
        throw new Error(d.message || "Spotify API error");
    }

    return d.result;
};

export const yt = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/ytmp3?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.url) {
        throw new Error(d.message || "YouTube API error");
    }

    return d.result;
};

export const sf = async (url) => {
    const d = await fetchJson(
        `https://api.nexray.web.id/downloader/sfile?url=${encodeURIComponent(url)}`
    );

    if (!d.status || !d.result || !d.result.url) {
        throw new Error(d.message || "Sfile API error");
    }

    return d.result;
};
