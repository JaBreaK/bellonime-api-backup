import { NO_IFRAME_FOUND } from "../../../configs/constants.js";
import { setResponseError } from "../../../helpers/error.js";
import { belloFetch, FetchError } from "../../../services/dataFetcher.js";
import OtakudesuParserExtra from "./OtakudesuParserExtra.js";
const NONCE_TTL_MS = 6 * 60 * 60 * 1000;
function safeJsonParse(raw) {
    try {
        return JSON.parse(raw);
    }
    catch {
        return null;
    }
}
export default class OtakudesuParser extends OtakudesuParserExtra {
    cachedNonce = null;
    nonceInFlight = null;
    async getNonce(forceRefresh = false) {
        if (!forceRefresh && this.cachedNonce && Date.now() < this.cachedNonce.expiresAt) {
            return this.cachedNonce.value;
        }
        if (this.nonceInFlight)
            return this.nonceInFlight;
        this.nonceInFlight = (async () => {
            const nonceResponse = await belloFetch(`${this.baseUrl}/wp-admin/admin-ajax.php`, this.baseUrl, {
                method: "POST",
                responseType: "json",
                form: {
                    action: this.derawr("ff675Di7Ck7Ehf895hE7hBBi6E7Bk68k"),
                },
            });
            const parsed = safeJsonParse(nonceResponse);
            const value = parsed?.data || "";
            if (value) {
                this.cachedNonce = { value, expiresAt: Date.now() + NONCE_TTL_MS };
            }
            return value;
        })().finally(() => {
            this.nonceInFlight = null;
        });
        return this.nonceInFlight;
    }
    parseHome() {
        return this.scrape({
            path: "/",
            initialData: {
                ongoing: { href: "", otakudesuUrl: "", animeList: [] },
                completed: { href: "", otakudesuUrl: "", animeList: [] },
            },
        }, async ($, data) => {
            data.ongoing.href = this.generateHref("ongoing");
            data.completed.href = this.generateHref("completed");
            $(".rapi > a").each((index, linkElement) => {
                if (index > 1)
                    return;
                const otakudesuUrl = this.generateSourceUrl($(linkElement).attr("href"));
                if (index === 0) {
                    data.ongoing.otakudesuUrl = otakudesuUrl;
                }
                else {
                    data.completed.otakudesuUrl = otakudesuUrl;
                }
            });
            $(".venz").each((index, homeElement) => {
                if (index > 1)
                    return;
                const isOngoing = index === 0;
                $(homeElement)
                    .find("ul li .detpost")
                    .each((_, animeElement) => {
                    const $el = $(animeElement);
                    if (isOngoing) {
                        data.ongoing.animeList.push(this.parseAnimeCard2($el));
                    }
                    else {
                        data.completed.animeList.push(this.parseAnimeCard1($el));
                    }
                });
            });
            const isEmpty = data.ongoing.animeList.length === 0 && data.completed.animeList.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
    parseSchedule() {
        return this.scrape({
            path: "/jadwal-rilis",
            initialData: { days: [] },
        }, async ($, data) => {
            $(".kglist321").each((_, scheduleElement) => {
                const $schedule = $(scheduleElement);
                const day = $schedule.find("h2").text();
                const animeList = [];
                $schedule.find("ul li a").each((__, animeElement) => {
                    const card = this.parseLinkCard($(animeElement), "anime");
                    animeList.push({
                        title: card.title,
                        animeId: card.slug,
                        href: card.href,
                        otakudesuUrl: card.otakudesuUrl,
                    });
                });
                data.days.push({ day, animeList });
            });
            this.checkEmptyData(data.days.length === 0);
            return data;
        });
    }
    parseAllAnimes() {
        return this.scrape({
            path: "/anime-list",
            initialData: { list: [] },
        }, async ($, data) => {
            $(".bariskelom").each((_, listElement) => {
                const $list = $(listElement);
                const startWith = $list.find(".barispenz a").text();
                const animeList = [];
                $list.find(".jdlbar a").each((__, animeElement) => {
                    const card = this.parseLinkCard($(animeElement), "anime");
                    animeList.push({
                        title: card.title,
                        animeId: card.slug,
                        href: card.href,
                        otakudesuUrl: card.otakudesuUrl,
                    });
                });
                data.list.push({ startWith, animeList });
            });
            this.checkEmptyData(data.list.length === 0);
            return data;
        });
    }
    parseAllGenres() {
        return this.scrape({
            path: "/genre-list",
            initialData: { genreList: [] },
        }, async ($, data) => {
            $(".genres li a").each((_, genreElement) => {
                const card = this.parseLinkCard($(genreElement), "genres");
                data.genreList.push({
                    title: card.title,
                    genreId: card.slug,
                    href: card.href,
                    otakudesuUrl: card.otakudesuUrl,
                });
            });
            this.checkEmptyData(data.genreList.length === 0);
            return data;
        });
    }
    parseOngoingAnimes(page) {
        return this.scrape({
            path: `/ongoing-anime/page/${page}`,
            initialData: { data: { animeList: [] } },
        }, async ($, { data }) => {
            $(".venutama ul li").each((_, animeElement) => {
                data.animeList.push(this.parseAnimeCard2($(animeElement)));
            });
            const pagination = this.parsePagination($);
            this.checkEmptyData(data.animeList.length === 0);
            return { data, pagination };
        });
    }
    parseCompletedAnimes(page) {
        return this.scrape({
            path: `/complete-anime/page/${page}`,
            initialData: { data: { animeList: [] } },
        }, async ($, { data }) => {
            $(".venutama ul li").each((_, animeElement) => {
                data.animeList.push(this.parseAnimeCard1($(animeElement)));
            });
            const pagination = this.parsePagination($);
            this.checkEmptyData(data.animeList.length === 0);
            return { data, pagination };
        });
    }
    parseSearch(q) {
        return this.scrape({
            path: `?s=${encodeURIComponent(q)}&post_type=anime`,
            initialData: { animeList: [] },
        }, async ($, data) => {
            $("ul.chivsrc li").each((_, animeElement) => {
                data.animeList.push(this.parseAnimeCard3($, $(animeElement)));
            });
            this.checkEmptyData(data.animeList.length === 0);
            return data;
        });
    }
    parseGenreAnimes(genreId, page) {
        return this.scrape({
            path: `/genres/${genreId}/page/${page}`,
            initialData: { data: { animeList: [] } },
        }, async ($, { data }) => {
            $(".venser .col-anime").each((_, animeElement) => {
                data.animeList.push(this.parseAnimeCard4($, $(animeElement)));
            });
            const pagination = this.parsePagination($);
            this.checkEmptyData(data.animeList.length === 0);
            return { data, pagination };
        });
    }
    parseAnimeDetails(animeId) {
        return this.scrape({
            path: `/anime/${animeId}`,
            initialData: {
                title: "",
                poster: "",
                japanese: "",
                score: "",
                producers: "",
                type: "",
                status: "",
                episodes: 0,
                duration: "",
                aired: "",
                studios: "",
                batch: null,
                synopsis: { paragraphs: [], connections: [] },
                genreList: [],
                episodeList: [],
                recommendedAnimeList: [],
            },
        }, async ($, data) => {
            const { info, genreList } = this.parseDetails($, $(".infozingle p"));
            data.title = info.judul;
            data.japanese = info.japanese;
            data.score = info.skor;
            data.producers = info.produser;
            data.type = info.tipe;
            data.status = info.status;
            data.episodes = this.num(info.totalEpisode);
            data.duration = info.durasi;
            data.aired = info.tanggalRilis;
            data.studios = info.studio;
            data.poster = this.str($("#venkonten .fotoanime img").attr("src"));
            data.synopsis = await this.parseSynopsis($, $(".sinopc p"), true);
            data.genreList = genreList;
            $(".episodelist").each((index, listHeaderElement) => {
                if (index > 1)
                    return;
                const isBatch = index === 0;
                $(listHeaderElement)
                    .find("ul li")
                    .each((__, listElement) => {
                    const $link = $(listElement).find("a");
                    const title = $link.text();
                    const oriUrl = $link.attr("href");
                    const otakudesuUrl = this.generateSourceUrl(oriUrl);
                    const slug = this.generateSlug(oriUrl);
                    if (isBatch) {
                        data.batch = {
                            title,
                            batchId: slug,
                            href: this.generateHref("batch", slug),
                            otakudesuUrl,
                        };
                    }
                    else {
                        const epMatch = title.match(/episode\s*(\d+(?:\.\d+)?)/i);
                        data.episodeList.push({
                            title: epMatch ? this.num(epMatch[1]) : null,
                            episodeId: slug,
                            href: this.generateHref("episode", slug),
                            otakudesuUrl,
                        });
                    }
                });
            });
            $(".isi-recommend-anime-series .isi-konten").each((_, animeElement) => {
                data.recommendedAnimeList.push(this.parseAnimeCard5($(animeElement)));
            });
            const isEmpty = !data.title && data.episodeList.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
    parseAnimeEpisode(episodeId) {
        return this.scrape({
            path: `/episode/${episodeId}`,
            initialData: {
                title: "",
                animeId: "",
                releaseTime: "",
                defaultStreamingUrl: "",
                hasPrevEpisode: false,
                prevEpisode: null,
                hasNextEpisode: false,
                nextEpisode: null,
                server: { qualities: [] },
                downloadUrl: { qualities: [] },
                info: {
                    credit: "",
                    encoder: "",
                    duration: "",
                    type: "",
                    genreList: [],
                    episodeList: [],
                },
            },
        }, async ($, data) => {
            const { info, genreList } = this.parseDetails($, $(".infozingle p"));
            data.title = $(".posttl").text();
            const flirLinks = $(".prevnext .flir a, .flir a");
            const seeAllHref = flirLinks
                .filter((_, item) => $(item).text() === "See All Episodes")
                .first()
                .attr("href");
            data.animeId = this.generateSlug(seeAllHref);
            data.releaseTime = $(".kategoz .fa.fa-clock-o").next().text();
            data.defaultStreamingUrl = this.str($(".responsive-embed-stream iframe").attr("src"));
            data.info.genreList = genreList;
            data.info.type = info.tipe;
            delete info["tipe"];
            $(".mirrorstream ul").each((_, serverElement) => {
                const $ul = $(serverElement);
                const qualityText = $ul
                    .contents()
                    .filter((__, node) => node.type === "text")
                    .text()
                    .replace(/\s+/g, "")
                    .toLowerCase()
                    .replaceAll("mirror", "");
                const title = qualityText ||
                    $ul
                        .clone()
                        .children()
                        .remove()
                        .end()
                        .text()
                        .replace(/\s+/g, "")
                        .toLowerCase()
                        .replaceAll("mirror", "");
                const serverList = [];
                $ul.find("li a").each((__, urlElement) => {
                    const $a = $(urlElement);
                    const serverTitle = $a.text();
                    const dataContent = this.str($a.attr("data-content"));
                    if (!dataContent)
                        return;
                    const decoded = safeJsonParse(Buffer.from(dataContent, "base64").toString());
                    if (!decoded?.id || decoded.i === undefined || !decoded.q)
                        return;
                    const serverId = this.enrawr(`${decoded.id}-${decoded.i}-${decoded.q}`);
                    serverList.push({
                        title: serverTitle,
                        serverId,
                        href: this.generateHref("server", serverId),
                    });
                });
                data.server.qualities.push({ title, serverList });
            });
            $(".flir a").each((index, navigationElement) => {
                const card = this.parseLinkCard($(navigationElement), "episode");
                if (card.title.includes("See All Episodes"))
                    return;
                if (index === 0) {
                    data.prevEpisode = {
                        title: "Prev",
                        episodeId: card.slug,
                        href: card.href,
                        otakudesuUrl: card.otakudesuUrl,
                    };
                }
                else if (index === 1 || index === 2) {
                    data.nextEpisode = {
                        title: "Next",
                        episodeId: card.slug,
                        href: card.href,
                        otakudesuUrl: card.otakudesuUrl,
                    };
                }
            });
            data.hasPrevEpisode = Boolean(data.prevEpisode);
            data.hasNextEpisode = Boolean(data.nextEpisode);
            $(".download ul li").each((_, downloadElement) => {
                const $dl = $(downloadElement);
                const urls = [];
                const title = $dl.find("strong").text().trim().replace(/\ /g, "_");
                const size = $dl.find("i").text();
                $dl.find("a").each((__, urlElement) => {
                    const $a = $(urlElement);
                    urls.push({
                        title: $a.text(),
                        url: this.str($a.attr("href")),
                    });
                });
                data.downloadUrl.qualities.push({ title, size, urls });
            });
            $(".keyingpost li").each((_, episodeElement) => {
                const $a = $(episodeElement).find("a");
                const title = this.num($a.text().trim().replace("Episode", "").trim());
                const oriUrl = $a.attr("href");
                const otakudesuUrl = this.generateSourceUrl(oriUrl);
                const slug = this.generateSlug(oriUrl);
                data.info.episodeList.push({
                    title,
                    episodeId: slug,
                    href: this.generateHref("episode", slug),
                    otakudesuUrl,
                });
            });
            data.info = { ...data.info, ...info };
            const isEmpty = !data.title &&
                !data.defaultStreamingUrl &&
                !data.prevEpisode &&
                !data.nextEpisode &&
                data.downloadUrl.qualities.length === 0;
            this.checkEmptyData(isEmpty);
            return data;
        });
    }
    async parseServerUrl(serverId) {
        const data = { url: "" };
        const serverIdArr = this.derawr(serverId).split("-");
        if (serverIdArr.length < 3 || !serverIdArr[0] || !serverIdArr[1] || !serverIdArr[2]) {
            setResponseError(400, "serverId tidak valid");
        }
        const fetchIframeHtml = async (nonce) => {
            const responseBody = await belloFetch(`${this.baseUrl}/wp-admin/admin-ajax.php`, this.baseUrl, {
                method: "POST",
                responseType: "json",
                form: {
                    id: serverIdArr[0],
                    i: serverIdArr[1],
                    q: serverIdArr[2],
                    action: this.derawr("7f8A5AhE8g558Ai8k9AAikD7gkECBgD9"),
                    nonce,
                },
            });
            const parsed = safeJsonParse(responseBody);
            return parsed?.data ? Buffer.from(parsed.data, "base64").toString() : "";
        };
        let retried = false;
        try {
            const nonce = await this.getNonce();
            const html = await fetchIframeHtml(nonce);
            data.url = this.generateSrcFromIframeTag(html);
        }
        catch (error) {
            if (error instanceof FetchError && error.status === 403) {
                retried = true;
                const freshNonce = await this.getNonce(true);
                const html = await fetchIframeHtml(freshNonce);
                data.url = this.generateSrcFromIframeTag(html);
            }
            else {
                throw error;
            }
        }
        if (!retried && (!data.url || data.url === NO_IFRAME_FOUND)) {
            const freshNonce = await this.getNonce(true);
            const html = await fetchIframeHtml(freshNonce);
            data.url = this.generateSrcFromIframeTag(html);
        }
        const isEmpty = !data.url || data.url === NO_IFRAME_FOUND;
        this.checkEmptyData(isEmpty);
        return data;
    }
    parseAnimeBatch(batchId) {
        return this.scrape({
            path: `/batch/${batchId}`,
            initialData: {
                title: "",
                animeId: "",
                poster: "",
                japanese: "",
                type: "",
                score: "",
                episodes: 0,
                duration: "",
                studios: "",
                producers: "",
                aired: "",
                credit: "",
                genreList: [],
                downloadUrl: { formats: [] },
            },
        }, async ($, data) => {
            const info = {};
            const infoElement = $(".animeinfo .infos");
            infoElement.find("br").after("break");
            infoElement
                .text()
                .split("break")
                .forEach((item) => {
                const colonIndex = item.indexOf(":");
                if (colonIndex === -1)
                    return;
                const key = this.toCamelCase(item.slice(0, colonIndex).trim());
                const value = item.slice(colonIndex + 1).trim();
                if (key && !key.includes("genre"))
                    info[key] = value;
            });
            $(".animeinfo .infos a").each((_, genreElement) => {
                const card = this.parseLinkCard($(genreElement), "genres");
                data.genreList.push({
                    title: card.title,
                    genreId: card.slug,
                    href: card.href,
                    otakudesuUrl: card.otakudesuUrl,
                });
            });
            $(".batchlink h4").each((_, batchElement) => {
                const $h4 = $(batchElement);
                const title = $h4.text();
                const qualities = [];
                $h4
                    .next()
                    .find("li")
                    .each((__, qualityElement) => {
                    const $q = $(qualityElement);
                    const qTitle = $q.find("strong").text();
                    const size = $q.find("i").text();
                    const urls = [];
                    $q.find("a").each((___, urlElement) => {
                        const $a = $(urlElement);
                        urls.push({
                            title: $a.text(),
                            url: this.str($a.attr("href")),
                        });
                    });
                    qualities.push({ title: qTitle, size, urls });
                });
                data.downloadUrl.formats.push({ title, qualities });
            });
            data.title = info.judul;
            data.animeId = this.generateSlug($(".totalepisode h3 a").attr("href"));
            data.score = info.rating;
            data.episodes = this.num(info.episodes);
            delete info["judul"];
            delete info["rating"];
            delete info["episodes"];
            data.poster = this.str($(".animeinfo img").attr("src"));
            const result = { ...data, ...info };
            const isEmpty = !data.title && data.genreList.length === 0 && data.downloadUrl.formats.length === 0;
            this.checkEmptyData(isEmpty);
            return result;
        });
    }
}
