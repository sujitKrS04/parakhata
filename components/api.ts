import type { ApiErrorBody } from "@/lib/types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (requestId) this.requestId = requestId;
  }
}

/** Typed fetch for stub/real API routes. Throws ApiError with the shared error shape. */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? "request_failed",
      err?.message ?? "The request could not be completed.",
      err?.requestId,
    );
  }
  return data as T;
}

/** True when the session cookie is accepted (any non-401 answer keeps the user in the app). */
export async function checkSession(): Promise<boolean> {
  try {
    const res = await fetch("/api/customers", { credentials: "same-origin" });
    return res.status !== 401;
  } catch {
    return false;
  }
}
