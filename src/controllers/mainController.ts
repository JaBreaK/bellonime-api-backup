import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

import { ENABLE_ENDPOINT_CACHE, ERROR_MESSAGE } from "@configs/constants.js";
import { asyncHandler } from "@helpers/asyncHandler.js";
import { setResponseError } from "@helpers/error.js";
import { sendData } from "@helpers/payload.js";
import { resolveViewPath, VIEW_FILE } from "@helpers/viewPath.js";
import type { AnimeSource } from "@interfaces/IGlobal.js";
import { cache } from "@libs/lruCache.js";
import { otakudesuInfo } from "@otakudesu/index.js";
import { samehadakuInfo } from "@samehadaku/index.js";
import { getFetcherMetrics } from "@services/dataFetcher.js";

interface SourceSummary {
  title: string;
  route: string;
}

interface MainViewData {
  message: string;
  sources: SourceSummary[];
}

const WELCOME_MESSAGE = "BELLONIME API IS READY 🔥🔥🔥";
const ANIMS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "anims");
const ANIME_SOURCES: AnimeSource[] = [otakudesuInfo, samehadakuInfo];

/** Sumber dianggap aktif hanya bila folder implementasinya benar-benar ada. */
function isSourceAvailable(source: AnimeSource): boolean {
  return fs.existsSync(path.join(ANIMS_DIR, source.baseUrlPath));
}

function buildMainViewData(): MainViewData {
  return {
    message: WELCOME_MESSAGE,
    sources: ANIME_SOURCES.filter(isSourceAvailable).map(({ title, baseUrlPath }) => ({
      title,
      route: baseUrlPath,
    })),
  };
}

const mainController = {
  getMainView: asyncHandler((_req, res) => {
    res.sendFile(resolveViewPath(VIEW_FILE.HOME));
  }),

  getDocsView: asyncHandler((_req, res) => {
    res.sendFile(resolveViewPath(VIEW_FILE.DOCS));
  }),

  getMainViewData: asyncHandler((_req, res) => {
    sendData(res, buildMainViewData());
  }),

  getHealth: asyncHandler((_req, res) => {
    const mem = process.memoryUsage();
    sendData(res, {
      status: "ok",
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMB: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      },
      cache: {
        enabled: ENABLE_ENDPOINT_CACHE,
        entries: cache.size,
        sizeBytes: cache.calculatedSize,
      },
      fetcher: getFetcherMetrics(),
    });
  }),

  notFound: asyncHandler(() => {
    setResponseError(404, ERROR_MESSAGE.NOT_FOUND_PAGE);
  }),
};

export default mainController;
