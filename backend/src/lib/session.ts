import crypto from "node:crypto";
import type { CookieOptions } from "express";
import { env } from "../config/env";

// Signed out after 8 hours without a request (rolling)
export const IDLE_TIMEOUT_MS = 8 * 60 * 60 * 1000;
// Refreshing the expiry on every request would be a write per request
export const TOUCH_EVERY_MS = 5 * 60 * 1000;

// __Host- pins the cookie to this exact host. Browsers only accept it over HTTPS,
// so local http uses the plain name
export const SESSION_COOKIE = env.COOKIE_SECURE ? "__Host-catalog_session" : "catalog_session";

// No maxAge: a browser-session cookie; the server enforces the idle timeout
export const sessionCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: "lax",
  path: "/",
};

// Random token for a cookie or a QR link. Only the session token's hash is stored
export const newToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
export const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
