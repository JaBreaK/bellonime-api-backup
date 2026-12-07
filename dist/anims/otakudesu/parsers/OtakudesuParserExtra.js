import { getFinalUrl, getFinalUrls } from "../../../services/dataFetcher.js";
import AnimeScraper from "../../../scrapers/AnimeScraper.js";
import { Options } from "got-scraping";
import { FETCH } from "../../../configs/constants.js";
export default class OtakudesuParserExtra extends AnimeScraper {
    parseAnimeCard1(el) {
        const oriUrl = el.find("a").attr("href");
        const animeId = this.generateSlug(oriUrl);
        return {
            title: el.find(".jdlflm").text(),
            poster: this.str(el.find("img").attr("src")),
            episodes: this.num(el.find(".epz").text().replace("Episode", "").trim()),
            score: el.find(".epztipe").text().trim(),
            lastReleaseDate: el.find(".newnime").text(),
            animeId,
            href: this.generateHref("anime", animeId),
            otakudesuUrl: this.generateSourceUrl(oriUrl),
        };
    }
    parseAnimeCard2(el) {
        const card = this.parseAnimeCard1(el);
        return {
            title: card.title,
            poster: card.poster,
            episodes: card.episodes,
            releaseDay: card.score,
            latestReleaseDate: card.lastReleaseDate,
            animeId: card.animeId,
            href: card.href,
            otakudesuUrl: card.otakudesuUrl,
        };
    }
    parseAnimeCard3($, el) {
        const info = el.find(".set");
        const oriUrl = el.find("h2 a").attr("href");
        const animeId = this.generateSlug(oriUrl);
        const genreList = $(info[0])
            .find("a")
            .toArray()
            .map((genreElement) => {
            const card = this.parseLinkCard($(genreElement), "genres");
            return {
                title: card.title,
                genreId: card.slug,
                href: card.href,
                otakudesuUrl: card.otakudesuUrl,
            };
        });
        return {
            title: el.find("h2").text(),
            poster: this.str(el.find("img").attr("src")),
            status: $(info[1]).text().replace("Status :", "").trim(),
            score: $(info[2]).text().replace("Rating :", "").trim(),
            animeId,
            href: this.generateHref("anime", animeId),
            otakudesuUrl: this.generateSourceUrl(oriUrl),
            genreList,
        };
    }
    parseAnimeCard4($, el) {
        const s = ".col-anime-";
        const oriUrl = el.find(`${s}title a`).attr("href");
        const animeId = this.generateSlug(oriUrl);
        const paragraphs = [];
        el.find(".col-synopsis p").each((_, p) => {
            const $p = $(p);
            if ($p.text() && $p.find("a").length === 0) {
                paragraphs.push($p.text());
            }
        });
        const genreList = el
            .find(".col-anime-genre a")
            .toArray()
            .map((genreElement) => {
            const card = this.parseLinkCard($(genreElement), "genres");
            return {
                title: card.title,
                genreId: card.slug,
                href: card.href,
                otakudesuUrl: card.otakudesuUrl,
            };
        });
        return {
            title: el.find(`${s}title a`).text(),
            poster: this.str(el.find(`${s}cover img`).attr("src")),
            studios: el.find(`${s}studio`).text(),
            score: el.find(`${s}rating`).text(),
            episodes: this.num(el.find(`${s}eps`).text().replace("Eps", "").trim()),
            season: el.find(`${s}date`).text(),
            animeId,
            href: this.generateHref("anime", animeId),
            otakudesuUrl: this.generateSourceUrl(oriUrl),
            synopsis: { paragraphs },
            genreList,
        };
    }
    parseAnimeCard5(el) {
        const oriUrl = el.find("a").attr("href");
        const animeId = this.generateSlug(oriUrl);
        return {
            title: el.find(".judul-anime").text(),
            poster: this.str(el.find("img").attr("src")),
            animeId,
            href: this.generateHref("anime", animeId),
            otakudesuUrl: this.generateSourceUrl(oriUrl),
        };
    }
    async parseSynopsis($, el, withConnections) {
        const data = { paragraphs: [], connections: [] };
        const pendingConnections = [];
        el.each((_, mainElement) => {
            const $p = $(mainElement);
            const text = $p.text();
            if (!text)
                return;
            const connectionElements = $p.find("a").toArray();
            if (connectionElements.length === 0) {
                data.paragraphs.push(text);
                return;
            }
            if (withConnections) {
                for (const connEl of connectionElements) {
                    const $conn = $(connEl);
                    pendingConnections.push({
                        title: $conn.text(),
                        rawUrl: $conn.attr("href") || this.baseUrl,
                    });
                }
            }
        });
        if (withConnections && pendingConnections.length > 0) {
            const resolveOptions = new Options({ timeout: { request: FETCH.RESOLVE_URL_TIMEOUT_MS } });
            const resolvedTargets = await Promise.all(pendingConnections.map(async ({ rawUrl }) => {
                if (rawUrl.includes(this.baseUrlPath)) {
                    const query = this.generateSlug(rawUrl);
                    return `${this.baseUrl}?p=${query}`;
                }
                const originalUrl = await getFinalUrl(rawUrl, this.baseUrl, resolveOptions).catch(() => rawUrl);
                if (!originalUrl.includes("?p="))
                    return null;
                return originalUrl.includes(this.baseUrl)
                    ? originalUrl
                    : `${this.baseUrl}${this.generateSlug(originalUrl)}`;
            }));
            const validItems = [];
            for (let i = 0; i < pendingConnections.length; i++) {
                const targetUrl = resolvedTargets[i];
                if (targetUrl) {
                    validItems.push({ title: pendingConnections[i].title, targetUrl });
                }
            }
            if (validItems.length > 0) {
                const originalUrls = await getFinalUrls(validItems.map((item) => item.targetUrl), this.baseUrl, { options: resolveOptions });
                data.connections = originalUrls.map((oriUrl, idx) => {
                    const animeId = this.generateSlug(oriUrl);
                    return {
                        title: validItems[idx].title,
                        animeId,
                        href: this.generateHref("anime", animeId),
                        otakudesuUrl: this.generateSourceUrl(oriUrl),
                    };
                });
            }
        }
        return data;
    }
    parseLinkCard(el, to) {
        const oriUrl = el.attr("href");
        const slug = this.generateSlug(oriUrl);
        return {
            title: el.text().trim(),
            slug,
            href: this.generateHref(to, slug),
            otakudesuUrl: this.generateSourceUrl(oriUrl),
        };
    }
    parseDetails($, el) {
        const data = { info: {}, genreList: [] };
        el.each((_, infoElement) => {
            const $el = $(infoElement);
            const rawKey = $el.find("b").text();
            const key = this.toCamelCase(rawKey);
            const value = $el.text().replaceAll(rawKey, "").replaceAll(":", "").trim();
            if (!key.includes("genre")) {
                data.info[key] = value;
                return;
            }
            $el.find("a").each((__, genreElement) => {
                const card = this.parseLinkCard($(genreElement), "genres");
                data.genreList.push({
                    title: card.title,
                    genreId: card.slug,
                    href: card.href,
                    otakudesuUrl: card.otakudesuUrl,
                });
            });
        });
        return data;
    }
    parsePagination($) {
        const currentPage = this.num($('.pagination [aria-current="page"]').text()) || 1;
        const prevHref = this.str($(".pagination .prev").attr("href"));
        const prevParts = prevHref ? prevHref.split("/") : [];
        const prevPage = prevParts.length >= 2 ? this.num(prevParts[prevParts.length - 2]) : null;
        const nextHref = this.str($(".pagination .next").attr("href"));
        const nextParts = nextHref ? nextHref.split("/") : [];
        const nextPage = nextParts.length >= 2 ? this.num(nextParts[nextParts.length - 2]) : null;
        const totalPages = this.num($(".pagination .page-numbers:not(.prev,.next,.dots):last").text()) || 1;
        if (!currentPage && !prevPage && !nextPage && !totalPages) {
            return undefined;
        }
        return {
            currentPage,
            hasPrevPage: Boolean(prevPage),
            prevPage,
            hasNextPage: Boolean(nextPage),
            nextPage,
            totalPages,
        };
    }
}
