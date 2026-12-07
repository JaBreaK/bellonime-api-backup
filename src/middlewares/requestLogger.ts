import type { Request, Response } from "express";
import morgan from "morgan";

const LOG_FORMAT =
  "[:request-id] :method :url :status :response-time ms - :res[content-length] :body :query";

function formatSection(label: string, value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const hasContent = Object.keys(value as Record<string, unknown>).length > 0;

  return hasContent ? `\n   ${label}: ${JSON.stringify(value)}` : "";
}

morgan.token("request-id", (_req: Request, res: Response) => String(res.locals?.requestId ?? "-"));
morgan.token("body", (req: Request) => formatSection("Body", req.body));
morgan.token("query", (req: Request) => formatSection("Query", req.query));

/** Logger request HTTP dengan request ID serta ringkasan body dan query. */
export default function requestLogger() {
  return morgan(LOG_FORMAT);
}
