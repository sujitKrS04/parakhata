/** STUB: replace in Phase 2 (real shop auth against Turso). */
import { NextResponse, type NextRequest } from "next/server";
import { clearSessionCookieHeader, getSessionShop } from "@/lib/session";
import type { LogoutResponse } from "@/lib/types";

export async function POST(request: NextRequest) {
  const shopId = getSessionShop(request);
  if (shopId instanceof NextResponse) return shopId;

  const body: LogoutResponse = { ok: true };
  const response = NextResponse.json(body);
  response.headers.set("set-cookie", clearSessionCookieHeader());
  return response;
}
