/**
 * Demo session: a signed httpOnly cookie carrying only the shop id.
 * The shop id is read from this cookie only — never from a request body,
 * query string or URL (AGENTS.md rule 3). Read env lazily so tests and
 * tooling can set values before calling. Server-only.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { errorResponse } from "./http";

export const SESSION_COOKIE_NAME = "parakhata_session";
/** The single demo shop served by the Phase 1A-2 stubs. */
export const DEMO_SHOP_ID = "S001";

const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function constantTimeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function sessionSecret(): string | null {
  const secret = process.env.SESSION_SECRET;
  return secret && secret.length > 0 ? secret : null;
}

export function isDemoLoginConfigured(): boolean {
  return Boolean(
    sessionSecret() &&
      process.env.DEMO_LOGIN_EMAIL &&
      process.env.DEMO_LOGIN_PASSWORD,
  );
}

/** Constant-time check of the demo credentials from the environment. */
export function checkDemoCredentials(email: string, password: string): boolean {
  const expectedEmail = process.env.DEMO_LOGIN_EMAIL;
  const expectedPassword = process.env.DEMO_LOGIN_PASSWORD;
  if (!expectedEmail || !expectedPassword) return false;
  const emailOk = constantTimeEqual(email, expectedEmail);
  const passwordOk = constantTimeEqual(password, expectedPassword);
  return emailOk && passwordOk;
}

function sign(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
}

/** Signed cookie value for a shop id. Throws if SESSION_SECRET is not set. */
export function createSessionValue(shopId: string): string {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const payload = {
    v: 1,
    shopId,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `${payloadB64}.${sign(payloadB64, secret)}`;
}

export function createSessionCookieHeader(shopId: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${createSessionValue(shopId)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure}`;
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

/** Shop id from the signed session cookie only, or null when missing/invalid/expired. */
export function getSessionShopId(request: Request): string | null {
  const secret = sessionSecret();
  if (!secret) return null;
  const value = readCookie(request, SESSION_COOKIE_NAME);
  if (!value) return null;
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const payloadB64 = value.slice(0, dot);
  const signature = value.slice(dot + 1);
  if (!constantTimeEqual(signature, sign(payloadB64, secret))) return null;
  try {
    const payload: unknown = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    );
    if (typeof payload !== "object" || payload === null) return null;
    const { shopId, exp } = payload as { shopId?: unknown; exp?: unknown };
    if (typeof shopId !== "string" || shopId.length === 0) return null;
    if (typeof exp !== "number" || exp * 1000 <= Date.now()) return null;
    return shopId;
  } catch {
    return null;
  }
}

/**
 * Route guard: returns the session shop id, or a 401 response.
 * Usage: const shopId = getSessionShop(request); if (shopId instanceof NextResponse) return shopId;
 */
export function getSessionShop(request: Request): string | NextResponse {
  const shopId = getSessionShopId(request);
  if (!shopId) {
    return errorResponse("unauthenticated", "Sign in required", 401);
  }
  return shopId;
}
