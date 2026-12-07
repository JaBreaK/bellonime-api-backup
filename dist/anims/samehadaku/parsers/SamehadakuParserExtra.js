import AnimeScraper from "../../../scrapers/AnimeScraper.js";
export default class SamehadakuParserExtra extends AnimeScraper {
    parseAnimeCard1(el, to) {
        const oriUrl = el.find(".thumb a").attr("href");
        const titleLink = el.find(".dtla .entry-title a").attr("href");
        let episodes = "";
        el.find(".dtla span").each((_, s) => {
            const text = el.find(s).text();
            if (text.toLowerCase().includes("episode")) {
                episodes = text.replace(/episode/i, "").trim();
                return false;
            }
        });
        if (!episodes) {
            episodes = el.find(".dtla span:not(.author) [itemprop=name]").text().trim();
        }
        const data = {
            title: el.find(".dtla .entry-title").text().trim(),
            poster: this.str(el.find(".thumb img").attr("src")),
            episodes,
            releasedOn: el
                .find(".dtla span:last")
                .text()
                .toLowerCase()
                .replace("released on:", "")
                .trim(),
            animeId: undefined,
            batchId: undefined,
            href: "",
            samehadakuUrl: this.generateSourceUrl(oriUrl),
        };
        if (to === "anime") {
            const actualAnimeUrl = titleLink || oriUrl;
            data.animeId = this.generateSlug(actualAnimeUrl);
            data.episodeId = this.generateSlug(oriUrl);
            data.href = this.generateHref(to, data.animeId);
        }
        else {
            data.batchId = this.generateSlug(oriUrl);
            data.href = this.generateHref(to, data.batchId);
        }
        return data;
    }
    parseAnimeCard2($, el, to) {
        const $animposx = el.find(".animposx");
        const oriUrl = $animposx.find("a").attr("href");
        const $thumbImg = $animposx.find(".content-thumb img");
        const data = {
            title: $animposx.find(".data .title").text().trim() ||
                $animposx.find("a").attr("title")?.trim() ||
                "",
            poster: this.str($thumbImg.attr("src")) ||
                this.str($thumbImg.attr("data-src")) ||
                this.str($animposx.find(".content-thumb [itemprop='image']").attr("src")),
            type: $animposx.find(".content-thumb .type").text().trim(),
            score: $animposx.find(".content-thumb .score, .score").first().text().trim(),
            status: $animposx.find(".data .type").text().trim(),
            animeId: undefined,
            batchId: undefined,
            href: "",
            samehadakuUrl: this.generateSourceUrl(oriUrl),
            genreList: [],
        };
        if (to === "anime") {
            data.animeId = this.generateSlug(oriUrl);
            data.href = this.generateHref(to, data.animeId);
        }
        else {
            data.batchId = this.generateSlug(oriUrl);
            data.href = this.generateHref(to, data.batchId);
        }
        el.find(".stooltip .genres a").each((_, genreElement) => {
            const card = this.parseLinkCard($(genreElement), "genres");
            data.genreList.push({
                title: card.title,
                genreId: card.slug,
                href: card.href,
                samehadakuUrl: card.samehadakuUrl,
            });
        });
        return data;
    }
    parseAnimeCard3($, el) {
        const $lftinfo = el.find(".lftinfo");
        const oriUrl = $lftinfo.find("h2 a").attr("href");
        const animeId = this.generateSlug(oriUrl);
        const genreList = [];
        $lftinfo.find("span:first a").each((_, genreElement) => {
            const card = this.parseLinkCard($(genreElement), "genres");
            genreList.push({
                title: card.title,
                genreId: card.slug,
                href: card.href,
                samehadakuUrl: card.samehadakuUrl,
            });
        });
        return {
            title: $lftinfo.find("h2").text(),
            poster: this.str(el.find(".imgseries img").attr("src")),
            releaseDate: $lftinfo.find("span:last").text().trim(),
            animeId,
            href: this.generateHref("anime", animeId),
            samehadakuUrl: this.generateSourceUrl(oriUrl),
            genreList,
        };
    }
    parseAnimeCard4(el) {
        const oriUrl = el.find("a").attr("href");
        const animeId = this.generateSlug(oriUrl);
        return {
            title: el.find(".data .title").text().trim(),
            poster: this.str(el.find(".content-thumb img").attr("src")),
            type: el.find(".content-thumb .type").text(),
            score: el.find(".content-thumb .score").text().trim().replace("x", ""),
            estimation: el.find(".data_tw .ltseps").text().trim(),
            genres: el.find(".data .type").text(),
            animeId,
            href: this.generateHref("anime", animeId),
            samehadakuUrl: this.generateSourceUrl(oriUrl),
        };
    }
    parseLinkCard(el, to) {
        const oriUrl = el.attr("href");
        const slug = this.generateSlug(oriUrl);
        return {
            title: el.text().trim(),
            slug,
            href: this.generateHref(to, slug),
            samehadakuUrl: this.generateSourceUrl(oriUrl),
        };
    }
    parseAnimeCard2List($, to) {
        const animeList = [];
        let animeElements = $(".anime-grid article.animepost, .animpost .animepost, article.animepost");
        if (animeElements.length === 0) {
            animeElements = $(".animepost");
        }
        animeElements.each((_, animeElement) => {
            animeList.push(this.parseAnimeCard2($, $(animeElement), to));
        });
        this.checkEmptyData(animeList.length === 0);
        return { animeList };
    }
    parseDetails($) {
        const details = {};
        const detailHeading = $("h1, h2, h3, h4")
            .filter((_, el) => $(el).text().includes("Detail Anime") || $(el).text().includes("Informasi Anime"))
            .first();
        const gridContainer = detailHeading.length
            ? detailHeading.parent().find(".grid > div")
            : $(".infox .spe span");
        gridContainer.each((_, el) => {
            const $el = $(el);
            const spans = $el.find("span");
            if (spans.length >= 2) {
                const key = this.toCamelCase(spans.first().text());
                const value = spans.last().text().trim();
                if (key)
                    details[key] = value;
                return;
            }
            const rawKey = $el.find("b").text();
            if (rawKey) {
                const key = this.toCamelCase(rawKey);
                const value = $el.text().replace(rawKey, "").replace(":", "").trim();
                if (key)
                    details[key] = value;
            }
        });
        return details;
    }
    parseSynopsis($) {
        const synopsis = { paragraphs: [], connections: [] };
        const container = $(".entry-content.entry-content-single, .desc").first();
        if (container.length === 0)
            return synopsis;
        container.find("a").each((_, connectionElement) => {
            const card = this.parseLinkCard($(connectionElement), "anime");
            synopsis.connections?.push({
                title: card.title,
                animeId: card.slug,
                href: card.href,
                samehadakuUrl: card.samehadakuUrl,
            });
        });
        const cloned = container.clone();
        cloned.find("a").remove();
        const paragraphElements = cloned.find("p");
        if (paragraphElements.length > 0) {
            paragraphElements.each((_, paragraphElement) => {
                const text = $(paragraphElement).text().trim();
                if (text)
                    synopsis.paragraphs.push(text);
            });
        }
        else {
            const text = cloned.text().trim();
            if (text)
                synopsis.paragraphs.push(text);
        }
        return synopsis;
    }
    parseDownloadUrl($) {
        const downloadUrl = { formats: [] };
        $(".download-eps").each((_, downloadElement) => {
            const $dl = $(downloadElement);
            const title = $dl.find("p").text();
            const qualities = [];
            $dl.find("ul li").each((__, qualityElement) => {
                const $q = $(qualityElement);
                const qTitle = $q.find("strong").text();
                const urls = [];
                $q.find("span a").each((___, urlElement) => {
                    const $a = $(urlElement);
                    urls.push({
                        title: $a.text(),
                        url: this.str($a.attr("href")),
                    });
                });
                qualities.push({ title: qTitle, urls });
            });
            downloadUrl.formats.push({ title, qualities });
        });
        return downloadUrl;
    }
    parsePagination($) {
        const firstSpanEl = $(".pagination span:first")
            .text()
            .toLowerCase()
            .split(" ")
            .filter((str) => str !== "" && !isNaN(Number(str.trim())));
        const currentPage = Number(firstSpanEl[0]) || 1;
        const totalPages = Number(firstSpanEl[1]) || 1;
        const prevPage = currentPage - 1 || null;
        const nextPage = currentPage + 1 <= totalPages ? currentPage + 1 : null;
        if (!currentPage && !totalPages && !prevPage && !nextPage) {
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
    parseTop10Card(el) {
        const linkEl = el.find("a.series");
        const oriUrl = linkEl.attr("href") || "";
        const posterUrl = linkEl.find("img").attr("src") || "";
        const rankText = linkEl.find(".is-topten").text().replace("TOP", "").trim();
        const animeId = this.generateSlug(oriUrl) || "";
        return {
            rank: Number(rankText) || 0,
            title: linkEl.find(".judul").text(),
            poster: this.str(posterUrl) || "",
            score: linkEl.find(".rating").text().trim(),
            animeId,
            href: this.generateHref("anime", animeId) || "",
            samehadakuUrl: this.generateSourceUrl(oriUrl) || "",
        };
    }
    parseTop10List($) {
        const animeList = [];
        $(".widget_senction .topten-animesu ul li").each((_, animeElement) => {
            animeList.push(this.parseTop10Card($(animeElement)));
        });
        return animeList;
    }
}
