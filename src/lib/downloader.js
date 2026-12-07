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
        );
        if (images.length) {
            return {
                type: "image",
                data: images,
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
    if (!isHttp(video)) return null;

    return {
        type: "video",
        data: video,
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
        return { type: "image", data: images, title: root.title || "", author: {}, stats: {} };
    }

    const direct = [
        root.video?.noWatermark,
        root.video?.watermark,
        root.video?.url,
        root.url,
        root.play,
    ]
        .map((u) => toAbsolute(u))
        .find(isHttp);

    const video =
        direct ||
        collectUrls(root, /\.mp4(\?|$)/i)
            .map((u) => toAbsolute(u))
            .find(isHttp);

    if (!isHttp(video)) return null;

    return { type: "video", data: video, title: root.title || "", author: {}, stats: {} };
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
            (u) => !/avatar|profile|thumb/i.test(u)
        )
    );

    if (images.length > 1) {
        return {
            type: "image",
            data: images,
            title: root.title || root.desc || "",
            author: {},
            stats: {},
        };
    }

    const direct = [root.play, root.video, root.url, root.download]
        .map((u) => toAbsolute(typeof u === "string" ? u : u?.url))
        .find(isHttp);

    const mp4s = unique(collectUrls(root, /\.mp4(\?|$)/i));
    const video =
        direct || mp4s.find((u) => /nwm|no.?watermark|hd|play/i.test(u)) || mp4s[0];

    if (!isHttp(video)) return null;

    return {
        type: "video",
        data: video,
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
        return { type: "image", data: images, title: root.desc || "", author: {}, stats: {} };
    }

    const mp4s = unique(collectUrls(root, /\.mp4(\?|$)/i));
    const video =
        mp4s.find((u) => /nwm|no.?watermark|hd|play/i.test(u)) || mp4s[0];

    if (!isHttp(video)) return null;

    return { type: "video", data: video, title: root.desc || "", author: {}, stats: {} };
}

async function ttNative(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);

    try {
        const res = await fetch(url, {
            redirect: "follow",
            signal: controller.signal,
            headers: { "user-agent": UA },
        });

        const html = await res.text();
        const match = html.match(
            /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/
        );
        if (!match) return null;

        let json;
        try {
            json = JSON.parse(match[1]);
        } catch {
            return null;
        }

        const item =
            json?.__DEFAULT_SCOPE__?.["webapp.reflow.video.detail"]?.itemInfo
                ?.itemStruct;
        if (!item) return null;

        const images = unique(
            (item.imagePost?.images || [])
                .map((img) => toAbsolute(img?.imageURL?.urlList?.[0]))
                .filter(Boolean)
        );

        if (images.length) {
            return {
                type: "image",
                data: images,
                title: item.desc || "",
                author: {
                    username: item.author?.uniqueId || "",
                    nickname: item.author?.nickname || "",
                    avatar: toAbsolute(item.author?.avatarThumb),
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

        for (const bitrate of video.bitrateInfo || []) {
            for (const u of bitrate?.PlayAddr?.UrlList || []) candidates.push(u);
        }

        const direct = candidates.map((u) => toAbsolute(u)).find(isHttp);
        const videoUrl = direct || collectUrls(item, /\.mp4(\?|$)/i).map(toAbsolute).find(isHttp);

        if (!isHttp(videoUrl)) return null;

        return {
            type: "video",
            data: videoUrl,
            title: item.desc || "",
            author: {
                username: item.author?.uniqueId || "",
                nickname: item.author?.nickname || "",
                avatar: toAbsolute(item.author?.avatarThumb),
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
    const providers = [ttTikwm, ttTiklydown, ttSiputzx, ttDouyinWtf, ttNative];
    let lastError = null;

    for (const provider of providers) {
        try {
            const result = await provider(url);
            if (!result) continue;
            if (result.type === "video" && !isHttp(result.data)) continue;
            if (result.type === "image" && !result.data?.length) continue;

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
