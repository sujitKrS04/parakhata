/**
 * STUB: replace in Phase 2 (real shop auth against Turso).
 * Demo login: credentials come from DEMO_LOGIN_EMAIL / DEMO_LOGIN_PASSWORD.
 */
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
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

  const body: LoginResponse = { ok: true };
  const response = NextResponse.json(body);
  response.headers.set("set-cookie", createSessionCookieHeader(DEMO_SHOP_ID));
  return response;
}
