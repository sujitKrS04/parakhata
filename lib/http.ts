import { NextResponse } from "next/server";
import type { ApiErrorBody } from "./types";

/** Shared error shape for every API route: { error: { code, message, requestId? } }. */
export function errorResponse(
  code: string,
  message: string,
  status: number,
  requestId?: string,
): NextResponse<ApiErrorBody> {
  const body: ApiErrorBody = {
    error: requestId ? { code, message, requestId } : { code, message },
  };
  return NextResponse.json(body, { status });
}

export function badRequest(message: string): NextResponse<ApiErrorBody> {
  return errorResponse("bad_request", message, 400);
}

export function notFound(message = "Not found"): NextResponse<ApiErrorBody> {
  return errorResponse("not_found", message, 404);
}
