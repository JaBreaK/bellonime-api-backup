import { NO_IFRAME_FOUND } from "../../../configs/constants.js";
import { belloFetch, FetchError } from "../../../services/dataFetcher.js";
import { setResponseError } from "../../../helpers/error.js";
import SamehadakuParserExtra from "./SamehadakuParserExtra.js";
import path from "path";
const NONCE_TTL_MS = 12 * 60 * 60 * 1000;
const QUALITY_ORDER = ["360p", "480p", "720p", "1080p", "4k"];
export default class SamehadakuParser extends SamehadakuParserExtra {
    cachedNonce = { nonce: "", expiresAt: 0 };
    nonceInFlight = null;
    async getFreshNonce(forceRefresh = false) {
        if (!forceRefresh && this.cachedNonce.nonce && Date.now() < this.cachedNonce.expiresAt) {
            return this.cachedNonce.nonce;
        }
        if (this.nonceInFlight)
            return this.nonceInFlight;
        this.nonceInFlight = (async () => {
            try {
                const html = await belloFetch(`${this.baseUrl}/anime-terbaru/`, this.baseUrl);
                const episodeMatch = html.match(/href="([^"]+-episode-\d+[^"]*)"/);
                if (episodeMatch) {
                    const epHtml = await belloFetch(episodeMatch[1], this.baseUrl);
                    const nonceMatch = epHtml.match(/"nonce"\s*:\s*"([^"]+)"/);
                    if (nonceMatch) {
                        this.cachedNonce = {
                            nonce: nonceMatch[1],
                            expiresAt: Date.now() + NONCE_TTL_MS,
                        };
                        return nonceMatch[1];
                    }
                }
            }
            catch (e) {
                console.warn("Gagal mengambil nonce baru:", e);
            }
            return "";
        })().finally(() => {
            this.nonceInFlight = null;
        });
        return this.nonceInFlight;
    }
    normalizeStreamingUrl(url, originUrl) {
        const cleaned = url.replace(/&#038;/g, "&");
        if (cleaned.includes("api.wibufile.com")) {
            return (originUrl +
                path
                    .join("/", this.baseUrlPath, `wibufile?url=${encodeURIComponent(cleaned)}`)
                    .replace(/\\/g, "/"));
        }
        return cleaned;
    }
    parseHome() {
        return this.scrape({
            path: "/",
            initialData: {
                recent: { href: "", samehadakuUrl: "", animeList: [] },
                batch: { href: "", samehadakuUrl: "", batchList: [] },
                movie: { href: "", samehadakuUrl: "", animeList: [] },
                top10: { href: "", samehadakuUrl: "", animeList: [] },
            },
        }, async ($, data) => {
            data.recent.href = this.generateHref("recent");
            data.recent.samehadakuUrl = this.generateSourceUrl($(".wp-block-button__link").attr("href") || "/anime-terbaru/");
            data.batch.href = this.generateHref("batch");
            data.batch.samehadakuUrl = this.generateSourceUrl($(".widget-title h3 .linkwidget").attr("href") || "/daftar-batch/");
            data.movie.href = this.generateHref("movies");
            data.movie.samehadakuUrl = this.generateSourceUrl($(".widgets h3 .linkwidget, .widgets a[href*='movie']").attr("href") || "/anime-movie/");
            data.top10.href = this.generateHref("top10");
            data.top10.samehadakuUrl = this.generateSourceUrl("/");
            $(".latestepisode_widget .post-show, .post-show").each((index, animeWrapperEl) => {
                const isRecent = index === 0;
                $(animeWrapperEl)
                    .find("ul li")
                    .each((__, animeEl) => {
                    const card = this.parseAnimeCard1($(animeEl), isRecent ? "anime" : "batch");
                    (isRecent ? data.recent.animeList : data.batch.batchList).push(card);
                });
            });
            $(".widgets.getpostanime_widget .widgetseries ul li, .widgetseries ul li").each((_, animeMovieElement) => {
                const card = this.parseAnimeCard3($, $(animeMovieElement));
                if (card.title && card.animeId) {
                    data.movie.animeList.push(card);
                }
            });
            data.top10.animeList = this.parseTop10List($);
            const isEmpty = data.recent.animeList.length === 0 && data.top10.animeList.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
    parseAllGenres() {
        return this.scrape({
            path: "/daftar-anime-2",
            initialData: { genreList: [] },
        }, async ($, data) => {
            const xData = $('[x-data*="genreMultiSelect"]').attr("x-data") || "";
            const match = xData.match(/genres:\s*(\[\s*\{.*?\}\s*\])/s);
            if (match) {
                try {
                    const list = JSON.parse(match[1]);
                    for (const genre of list) {
                        const genreId = genre.slug;
                        data.genreList.push({
                            title: genre.name,
                            genreId,
                            href: this.generateHref("genres", genreId),
                            samehadakuUrl: this.generateSourceUrl(`${this.baseUrl}/genre/${genreId}`),
                        });
                    }
                }
                catch (e) {
                    console.warn("Gagal mem-parse genre dari x-data:", e);
                }
            }
            if (data.genreList.length === 0) {
                const seen = new Set();
                $(".filter_act.genres .tax_fil, label[class*='genre'], a[href*='/genre/']").each((_, genreElement) => {
                    const $el = $(genreElement);
                    const val = $el.find("input").attr("value") || $el.attr("data-value") || "";
                    const title = $el.text().trim();
                    const oriUrl = val ? `${this.baseUrl}/genre/${val}` : ($el.attr("href") || "");
                    const genreId = this.generateSlug(oriUrl) || val;
                    if (title && genreId && !seen.has(genreId)) {
                        seen.add(genreId);
                        data.genreList.push({
                            title,
                            genreId,
                            href: this.generateHref("genres", genreId),
                            samehadakuUrl: this.generateSourceUrl(oriUrl),
                        });
                    }
                });
            }
            this.checkEmptyData(data.genreList.length === 0);
            return data;
        });
    }
    parseAllAnimes() {
        return this.scrape({
            path: "/daftar-anime-2/?list",
            initialData: { list: [] },
        }, async ($, data) => {
            $(".listpst .listbar").each((_, listElement) => {
                const $list = $(listElement);
                const startWith = $list.find(".listabj").text();
                const animeList = [];
                $list.find(".listttl ul li a").each((__, animeElement) => {
                    const card = this.parseLinkCard($(animeElement), "anime");
                    animeList.push({
                        title: card.title,
                        animeId: card.slug,
                        href: card.href,
                        samehadakuUrl: card.samehadakuUrl,
                    });
                });
                data.list.push({ startWith, animeList });
            });
            this.checkEmptyData(data.list.length === 0);
            return data;
        });
    }
    parseSchedule() {
        return this.scrape({
            path: "/jadwal-rilis",
            initialData: { days: [] },
        }, async ($, data) => {
            const scheduleContainers = $(".result-schedule").toArray();
            $(".east_days_option, .schedule .tab-dates").each((index, dayElement) => {
                const $day = $(dayElement);
                const day = $day.text().trim();
                const animeList = [];
                const container = scheduleContainers[index] || $day.next();
                $(container)
                    .find(".animepost")
                    .each((__, animeElement) => {
                    animeList.push(this.parseAnimeCard4($(animeElement)));
                });
                data.days.push({ day, animeList });
            });
            this.checkEmptyData(data.days.length === 0);
            return data;
        });
    }
    parseRecentAnime(page) {
        return this.scrape({
            path: `/anime-terbaru/page/${page}`,
            initialData: { data: { animeList: [] } },
        }, async ($, { data }) => {
            $(".post-show ul li").each((_, animeElement) => {
                data.animeList.push(this.parseAnimeCard1($(animeElement), "anime"));
            });
            const pagination = this.parsePagination($);
            this.checkEmptyData(data.animeList.length === 0);
            return { data, pagination };
        });
    }
    parseOngoingAnimes(page, order) {
        return this.scrape({
            path: `/daftar-anime-2/page/${page}/?status=Currently%20Airing&order=${order}`,
            initialData: { data: { animeList: [] } },
        }, async ($) => ({
            data: this.parseAnimeCard2List($, "anime"),
            pagination: this.parsePagination($),
        }));
    }
    parseCompletedAnimes(page, order) {
        return this.scrape({
            path: `/daftar-anime-2/page/${page}/?status=Finished%20Airing&order=${order}`,
            initialData: { data: { animeList: [] } },
        }, async ($) => ({
            data: this.parseAnimeCard2List($, "anime"),
            pagination: this.parsePagination($),
        }));
    }
    parsePopularAnimes(page) {
        return this.scrape({
            path: `/daftar-anime-2/page/${page}/?order=popular`,
            initialData: { data: { animeList: [] } },
        }, async ($) => ({
            data: this.parseAnimeCard2List($, "anime"),
            pagination: this.parsePagination($),
        }));
    }
    parseMovies(page) {
        return this.scrape({
            path: `/daftar-anime-2/page/${page}/?type=Movie`,
            initialData: { data: { animeList: [] } },
        }, async ($) => ({
            data: this.parseAnimeCard2List($, "anime"),
            pagination: this.parsePagination($),
        }));
    }
    parseBatches(page) {
        return this.scrape({
            path: `/daftar-batch/page/${page}`,
            initialData: { data: { batchList: [] } },
        }, async ($, { data }) => {
            data.batchList = this.parseAnimeCard2List($, "batch").animeList;
            const pagination = this.parsePagination($);
            return { data, pagination };
        });
    }
    parseSearch(q, page) {
        return this.scrape({
            path: `/page/${page}/?s=${encodeURIComponent(q)}`,
            initialData: { data: { animeList: [] } },
        }, async ($) => ({
            data: this.parseAnimeCard2List($, "anime"),
            pagination: this.parsePagination($),
        }));
    }
    parseGenreAnimes(genreId, page) {
        return this.scrape({
            path: `/genre/${genreId}/page/${page}`,
            initialData: { data: { animeList: [] } },
        }, async ($, { data }) => {
            const postShowItems = $(".post-show ul li");
            if (postShowItems.length > 0) {
                postShowItems.each((_, el) => {
                    data.animeList.push(this.parseAnimeCard1($(el), "anime"));
                });
            }
            else {
                data = this.parseAnimeCard2List($, "anime");
            }
            const pagination = this.parsePagination($);
            this.checkEmptyData(data.animeList.length === 0);
            return { data, pagination };
        });
    }
    async parseAnimeDetails(animeId, depth = 0) {
        if (depth === 0 && animeId.includes("-episode-")) {
            try {
                const epData = await this.parseAnimeEpisode(animeId, this.baseUrl);
                if (epData && epData.animeId && epData.animeId !== animeId) {
                    return this.parseAnimeDetails(epData.animeId, depth + 1);
                }
            }
            catch {
                const cleanId = animeId.replace(/-episode-\d+.*$/i, "");
                if (cleanId && cleanId !== animeId) {
                    return this.parseAnimeDetails(cleanId, depth + 1);
                }
            }
        }
        return this.scrape({
            path: `/anime/${animeId}`,
            initialData: {
                title: "",
                poster: "",
                score: { value: "", users: "" },
                japanese: "",
                synonyms: "",
                english: "",
                status: "",
                type: "",
                source: "",
                duration: "",
                episodes: 0,
                season: "",
                studios: "",
                producers: "",
                aired: "",
                trailer: "",
                synopsis: { paragraphs: [], connections: [] },
                genreList: [],
                batchList: [],
                episodeList: [],
            },
        }, async ($, data) => {
            const info = this.parseDetails($);
            $("a[href*='/batch/'], .listbatch a").each((_, batchElement) => {
                const $b = $(batchElement);
                const oriUrl = $b.attr("href");
                const batchId = this.generateSlug(oriUrl);
                if (!batchId)
                    return;
                data.batchList.push({
                    title: $b.text().trim(),
                    batchId,
                    href: this.generateHref("batch", batchId),
                    samehadakuUrl: this.generateSourceUrl(oriUrl),
                });
            });
            $(".flex.items-center.gap-1\\.5 a[href*='/genre/'], .genre-info a").each((_, genreElement) => {
                const card = this.parseLinkCard($(genreElement), "genres");
                data.genreList.push({
                    title: card.title,
                    genreId: card.slug,
                    href: card.href,
                    samehadakuUrl: card.samehadakuUrl,
                });
            });
            const seenEpisodes = new Set();
            $("h4 a[href*='-episode-'], .lstepsiode ul li .eps a, [class*='episode'] a[href*='-episode-']").each((_, episodeElement) => {
                const card = this.parseLinkCard($(episodeElement), "episode");
                if (!card.slug || seenEpisodes.has(card.slug))
                    return;
                seenEpisodes.add(card.slug);
                const epNumMatch = card.title.match(/Episode\s+(\d+(?:\.\d+)?)/i) ||
                    card.title.match(/(\d+(?:\.\d+)?)/);
                const epTitle = epNumMatch ? Number(epNumMatch[1]) : this.num(card.title.split(" ")[0]);
                data.episodeList.push({
                    title: epTitle,
                    episodeId: card.slug,
                    href: card.href,
                    samehadakuUrl: card.samehadakuUrl,
                });
            });
            data.title = $("h1")
                .first()
                .text()
                .replace("Nonton Anime", "")
                .replace("Sub Indo", "")
                .trim();
            data.poster = this.str($("img[src*='/uploads/'], .thumb img, .infoanime .thumb img").first().attr("src"));
            data.score.value = $(".score, .rating-area [itemprop=ratingValue]")
                .first()
                .text()
                .replace("★", "")
                .trim();
            data.score.users = $(".rating-area [itemprop=ratingCount]").text().trim();
            data.episodes = this.num(info.totalEpisode);
            data.studios = info.studio;
            data.aired = info.released;
            data.trailer = this.str($(".trailer-anime iframe, iframe[src*='youtube']").attr("src"));
            data.synopsis = this.parseSynopsis($);
            delete info["totalEpisode"];
            delete info["studio"];
            delete info["released"];
            data = { ...data, ...info };
            const isEmpty = !data.title && data.episodeList.length === 0 && data.genreList.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
    parseAnimeEpisode(episodeId, originUrl) {
        return this.scrape({
            path: `/${episodeId}`,
            initialData: {
                title: "",
                animeId: "",
                poster: "",
                releasedOn: "",
                defaultStreamingUrl: "",
                hasPrevEpisode: false,
                prevEpisode: null,
                hasNextEpisode: false,
                nextEpisode: null,
                synopsis: { paragraphs: [], connections: [] },
                genreList: [],
                server: { qualities: [] },
                downloadUrl: { formats: [] },
                recommendedEpisodeList: [],
                movie: { href: "", samehadakuUrl: "", animeList: [] },
            },
        }, async ($, data, html) => {
            const nonceMatch = html.match(/"nonce"\s*:\s*"([^"]+)"/);
            const nonce = nonceMatch ? nonceMatch[1] : await this.getFreshNonce();
            if (nonce) {
                this.cachedNonce = {
                    nonce,
                    expiresAt: Date.now() + NONCE_TTL_MS,
                };
            }
            const resolveDefaultStreaming = async () => {
                const domIframeSrc = this.str($("#player_embed iframe, .player-embed iframe, .w-full.h-full iframe, iframe[src]")
                    .first()
                    .attr("src"));
                if (domIframeSrc) {
                    return this.normalizeStreamingUrl(domIframeSrc, originUrl);
                }
                const activeBtn = $(".east_player_option:not(.disabled)[data-post]").first();
                const embedAttr = this.str(activeBtn.attr("data-embed"));
                if (embedAttr) {
                    const embeddedSrc = this.generateSrcFromIframeTag(embedAttr);
                    if (embeddedSrc && embeddedSrc !== NO_IFRAME_FOUND) {
                        return this.normalizeStreamingUrl(embeddedSrc, originUrl);
                    }
                }
                const postData = this.str(activeBtn.attr("data-post"));
                const numeData = this.str(activeBtn.attr("data-nume"));
                const typeData = this.str(activeBtn.attr("data-type"));
                if (!postData)
                    return NO_IFRAME_FOUND;
                const result = await belloFetch(`${this.baseUrl}/wp-admin/admin-ajax.php`, `${this.baseUrl}/${episodeId}`, {
                    method: "POST",
                    responseType: "text",
                    form: {
                        action: "player_ajax",
                        nonce,
                        post: postData,
                        nume: numeData,
                        type: typeData,
                    },
                });
                return this.normalizeStreamingUrl(this.generateSrcFromIframeTag(result), originUrl);
            };
            data.title = $("h1.entry-title, h1")
                .first()
                .text()
                .replace("Nonton Anime", "")
                .replace("Sub Indo", "")
                .trim();
            data.animeId = this.generateSlug($(".naveps .nvs.nvsc a, a[href*='/anime/']").attr("href"));
            data.poster = this.str($("img[src*='/uploads/'], .thumb img").first().attr("src"));
            data.releasedOn = $(".time-post, [class*='time']").first().text().trim();
            data.defaultStreamingUrl = await resolveDefaultStreaming();
            data.downloadUrl = this.parseDownloadUrl($);
            const serverBuckets = {
                unknown: [],
                "360p": [],
                "480p": [],
                "720p": [],
                "1080p": [],
                "4k": [],
            };
            const seenServers = new Set();
            $(".server_option ul li .east_player_option, .east_player_option").each((_, serverElement) => {
                const $el = $(serverElement);
                if ($el.hasClass("disabled") || $el.attr("style")?.includes("not-allowed"))
                    return;
                const postData = this.str($el.attr("data-post"));
                const numeData = this.str($el.attr("data-nume"));
                const typeData = this.str($el.attr("data-type"));
                if (!postData)
                    return;
                const serverKey = `${postData}-${numeData}-${typeData}`;
                if (seenServers.has(serverKey))
                    return;
                seenServers.add(serverKey);
                const title = $el.text().trim();
                const lowerTitle = title.toLowerCase();
                const bucketKey = QUALITY_ORDER.find((q) => lowerTitle.includes(q)) ?? "unknown";
                const serverId = this.enrawr(`${serverKey}-${nonce}`);
                serverBuckets[bucketKey].push({
                    title,
                    serverId,
                    href: this.generateHref("server", serverId),
                });
            });
            data.server.qualities = ["unknown", ...QUALITY_ORDER].map((title) => ({
                title,
                serverList: serverBuckets[title],
            }));
            $(".naveps .nvs:not(.nvsc) a").each((index, navigationElement) => {
                const card = this.parseLinkCard($(navigationElement), "episode");
                if (card.slug === "#")
                    return;
                if (index === 0) {
                    data.prevEpisode = {
                        title: "Prev",
                        episodeId: card.slug,
                        href: card.href,
                        samehadakuUrl: card.samehadakuUrl,
                    };
                }
                else {
                    data.nextEpisode = {
                        title: "Next",
                        episodeId: card.slug,
                        href: card.href,
                        samehadakuUrl: card.samehadakuUrl,
                    };
                }
            });
            data.hasPrevEpisode = Boolean(data.prevEpisode);
            data.hasNextEpisode = Boolean(data.nextEpisode);
            data.movie.href = this.generateHref("movies");
            data.movie.samehadakuUrl = this.generateSourceUrl($(".widgets h3 .linkwidget").attr("href"));
            $(".widgetseries ul li").each((_, movieElement) => {
                const card = this.parseAnimeCard3($, $(movieElement));
                if (card.title && card.animeId) {
                    data.movie.animeList.push(card);
                }
            });
            $(".desc a").each((_, connectionElement) => {
                const card = this.parseLinkCard($(connectionElement), "anime");
                data.synopsis.connections?.push({
                    title: card.title,
                    animeId: card.slug,
                    href: card.href,
                    samehadakuUrl: card.samehadakuUrl,
                });
            });
            $(".desc a").remove();
            const paragraph = $(".desc").text().trim();
            if (paragraph) {
                data.synopsis.paragraphs.push(paragraph);
            }
            const seenGenres = new Set();
            $(".flex.items-center.gap-1\\.5 a[href*='/genre/'], .genre-info a").each((_, genreElement) => {
                const card = this.parseLinkCard($(genreElement), "genres");
                if (!card.slug || seenGenres.has(card.slug))
                    return;
                seenGenres.add(card.slug);
                data.genreList.push({
                    title: card.title,
                    genreId: card.slug,
                    href: card.href,
                    samehadakuUrl: card.samehadakuUrl,
                });
            });
            $(".lstepsiode ul li").each((_, animeElement) => {
                const $item = $(animeElement);
                const oriUrl = $item.find(".epsright a").attr("href");
                const parsedEpisodeId = this.generateSlug(oriUrl);
                data.recommendedEpisodeList.push({
                    title: $item.find(".epsleft .lchx").text(),
                    poster: this.str($item.find(".epsright img").attr("src")),
                    releaseDate: $item.find(".epsleft .date").text(),
                    episodeId: parsedEpisodeId,
                    href: this.generateHref("episode", parsedEpisodeId),
                    samehadakuUrl: this.generateSourceUrl(oriUrl),
                });
            });
            const isEmpty = !data.title && data.genreList.length === 0 && data.downloadUrl.formats.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
    async parseServerUrl(serverId, originUrl) {
        const data = { url: "" };
        const [post = "", nume = "", type = "", encodedNonce = ""] = this.derawr(serverId).split("-");
        if (!post || !nume || !type) {
            setResponseError(400, "serverId tidak valid");
        }
        const requestPlayerIframe = async (nonce) => {
            const resultUrl = await belloFetch(`${this.baseUrl}/wp-admin/admin-ajax.php`, this.baseUrl, {
                method: "POST",
                responseType: "text",
                form: {
                    action: "player_ajax",
                    nonce,
                    post,
                    nume,
                    type,
                },
            });
            if (!resultUrl)
                setResponseError(400);
            return this.generateSrcFromIframeTag(resultUrl);
        };
        const initialNonce = encodedNonce || (await this.getFreshNonce());
        let retried = false;
        try {
            data.url = await requestPlayerIframe(initialNonce);
        }
        catch (error) {
            if (error instanceof FetchError && error.status === 403) {
                retried = true;
                const freshNonce = await this.getFreshNonce(true);
                data.url = await requestPlayerIframe(freshNonce);
            }
            else {
                throw error;
            }
        }
        if (!retried && (!data.url || data.url === NO_IFRAME_FOUND)) {
            const freshNonce = await this.getFreshNonce(true);
            if (freshNonce && freshNonce !== initialNonce) {
                data.url = await requestPlayerIframe(freshNonce);
            }
        }
        if (data.url && data.url !== NO_IFRAME_FOUND) {
            data.url = this.normalizeStreamingUrl(data.url, originUrl);
        }
        const isEmpty = !data.url || data.url === NO_IFRAME_FOUND;
        this.checkEmptyData(isEmpty);
        return data;
    }
    parseWibuFile(url) {
        let parsed;
        try {
            parsed = new URL(url);
        }
        catch {
            setResponseError(400, "parameter url tidak valid");
        }
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
            setResponseError(400, "protokol url tidak didukung");
        }
        const host = parsed.hostname.toLowerCase();
        if (host !== "wibufile.com" && !host.endsWith(".wibufile.com")) {
            setResponseError(400, "domain url tidak diizinkan");
        }
        return belloFetch(url, this.baseUrl);
    }
    parseAnimeBatch(batchId) {
        return this.scrape({
            path: `/batch/${batchId}`,
            initialData: {
                title: "",
                animeId: "",
                poster: "",
                japanese: "",
                synonyms: "",
                english: "",
                status: "",
                type: "",
                source: "",
                score: "",
                duration: "",
                episodes: 0,
                season: "",
                studios: "",
                producers: "",
                aired: "",
                releasedOn: "",
                synopsis: { paragraphs: [], connections: [] },
                genreList: [],
                downloadUrl: { formats: [] },
                recommendedAnimeList: [],
            },
        }, async ($, data) => {
            const details = this.parseDetails($);
            data.title = $("h1.entry-title, h1").first().text().trim();
            data.animeId = this.generateSlug($($("#breadcrumbs li a, .breadcrumb a").toArray()[2] || $("a[href*='/anime/']")).attr("href"));
            data.episodes = this.num(details.totalEpisode);
            data.studios = details.studio;
            data.aired = details.released;
            data.releasedOn = $(".year").text().split("-")[1]?.trim() || "";
            data.poster = this.str($("img[src*='/uploads/'], .thumb-batch img, .thumb img").first().attr("src"));
            data.synopsis = this.parseSynopsis($);
            data.downloadUrl = this.parseDownloadUrl($);
            delete details["totalEpisode"];
            delete details["studio"];
            delete details["released"];
            delete details["genre"];
            let genreElements = $(".flex.items-center.gap-1\\.5 a[href*='/genre/'], .genre-info a, .infox .spe span a");
            if (genreElements.length === 0) {
                genreElements = $("main a[href*='/genre/'], article a[href*='/genre/']");
            }
            const seenGenres = new Set();
            genreElements.each((_, genreElement) => {
                const card = this.parseLinkCard($(genreElement), "genres");
                if (!card.slug || seenGenres.has(card.slug))
                    return;
                seenGenres.add(card.slug);
                data.genreList.push({
                    title: card.title,
                    genreId: card.slug,
                    href: card.href,
                    samehadakuUrl: card.samehadakuUrl,
                });
            });
            $(".widget-post .animepost, .widgetseries ul li, .anime-grid article.animepost").each((_, animeElement) => {
                const $el = $(animeElement);
                const title = this.str($el.find("a").attr("title"));
                const poster = this.str($el.find("img").attr("src"));
                const oriUrl = $el.find("a").attr("href");
                const animeId = this.generateSlug(oriUrl);
                if (title && animeId) {
                    data.recommendedAnimeList.push({
                        title,
                        poster,
                        animeId,
                        href: this.generateHref("anime", animeId),
                        samehadakuUrl: this.generateSourceUrl(oriUrl),
                    });
                }
            });
            data = { ...data, ...details };
            const isEmpty = !data.title && data.downloadUrl.formats.length === 0 && data.genreList.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
}
