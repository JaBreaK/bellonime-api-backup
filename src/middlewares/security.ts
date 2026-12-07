import type { NextFunction, Request, Response } from "express";

/**
 * Menambahkan security header HTTP ringan untuk mencegah MIME sniffing,
 * clickjacking, dan kebocoran referrer.
 */
export default function securityHeaders() {
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
    next();
  };
}
