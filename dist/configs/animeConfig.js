const parsedPort = Number(process.env.PORT);
function resolveBaseUrl(envValue, fallback) {
    const trimmed = envValue?.trim();
    if (!trimmed)
        return fallback;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
            return parsed.toString();
        }
    }
    catch {
        console.warn(`[CONFIG] URL sumber tidak valid "${trimmed}", memakai default ${fallback}`);
    }
    return fallback;
}
const animeConfig = {
    PORT: Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 3001,
    baseUrl: {
        otakudesu: resolveBaseUrl(process.env.OTAKUDESU_BASE_URL, "https://otakudesu.blog/"),
        samehadaku: resolveBaseUrl(process.env.SAMEHADAKU_BASE_URL, "https://v2.samehadaku.how/"),
    },
    response: {
        href: process.env.RESPONSE_HREF !== "false",
        sourceUrl: process.env.RESPONSE_SOURCE_URL !== "false",
    },
};
export default animeConfig;
