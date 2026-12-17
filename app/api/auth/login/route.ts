/**
 * Real demo login (Phase 2A): checks DEMO_LOGIN_EMAIL / DEMO_LOGIN_PASSWORD
 * with a constant-time compare, then sets the signed httpOnly session cookie
 * for the seeded demo shop. The shop id is looked up in Turso (by
 * SEED_DEMO_SHOP_ID env, then the default demo id, then by shop name) —
 * never taken from the request.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { badRequest, errorResponse } from "@/lib/http";
import {
  checkDemoCredentials,
  createSessionCookieHeader,
  DEMO_SHOP_ID,
  isDemoLoginConfigured,
} from "@/lib/session";
import type { LoginResponse } from "@/lib/types";

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const DEMO_SHOP_NAME = "Para Grocery";

async function resolveDemoShopId(): Promise<string | null> {
  const candidates = [
    process.env.SEED_DEMO_SHOP_ID?.trim(),
    DEMO_SHOP_ID,
  ].filter((v): v is string => Boolean(v));

  for (const candidate of [...new Set(candidates)]) {
    const rows = await query<{ id: string }>("SELECT id FROM shops WHERE id = ? LIMIT 1", [
      candidate,
    ]);
    if (rows[0]) return rows[0].id;
  }

  const byName = await query<{ id: string }>(
    "SELECT id FROM shops WHERE name = ? LIMIT 1",
    [DEMO_SHOP_NAME],
  );
  return byName[0]?.id ?? null;
}

export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return badRequest("Invalid email or password");
  }
  if (!isDemoLoginConfigured()) {
    return errorResponse(
      "server_misconfigured",
      "Demo login is not configured on the server",
      500,
    );
  }
  if (!checkDemoCredentials(parsed.data.email, parsed.data.password)) {
    return errorResponse("invalid_credentials", "Email or password is wrong", 401);
  }

  let shopId: string | null;
  try {
    shopId = await resolveDemoShopId();
  } catch (err) {
    console.error(
      `[login] demo shop lookup failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return errorResponse("server_error", "Could not sign you in right now", 500);
  }
  if (!shopId) {
    return errorResponse(
      "demo_shop_not_seeded",
      "Demo shop is not seeded. Run the database seed.",
      500,
    );
  }

  const body: LoginResponse = { ok: true };
  const response = NextResponse.json(body);
  response.headers.set("set-cookie", createSessionCookieHeader(shopId));
  return response;
}
