/**
 * Phase 1A-2 stub route tests. No network: route handlers are invoked
 * directly with NextRequest objects. Real Geniffy/Turso paths are replaced
 * by in-memory stubs, so nothing here calls an external service.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { beforeAll, describe, expect, it } from "vitest";
import { GET as catalogue } from "../app/api/catalogue/route";
import { POST as login } from "../app/api/auth/login/route";
import { GET as customersList } from "../app/api/customers/route";
import { GET as customerProfile } from "../app/api/customers/[id]/route";
import { runMigrations } from "../scripts/migrate";
import { seedDatabase } from "../scripts/seed";
import { POST as drafts } from "../app/api/drafts/route";
import { GET as memoryEvent } from "../app/api/memory-events/[id]/route";
import { POST as payments } from "../app/api/payments/route";
import { POST as promises } from "../app/api/promises/route";
import {
  createSessionValue,
  DEMO_SHOP_ID,
  SESSION_COOKIE_NAME,
} from "./session";
import type {
  ApiErrorBody,
  CatalogueResponse,
  CustomerProfile,
  DraftResponse,
  MemoryEvent,
} from "./types";

process.env.SESSION_SECRET ||= "test-secret-for-vitest-only";
process.env.DEMO_LOGIN_EMAIL ||= "demo@parakhata.local";
process.env.DEMO_LOGIN_PASSWORD ||= "test-password-123";
// Real routes (Phase 2A) run against a throwaway local file DB, never network.
process.env.TURSO_DATABASE_URL = `file:${join(mkdtempSync(join(tmpdir(), "parakhata-apistubs-")), "test.db")}`;

beforeAll(async () => {
  await runMigrations();
  await seedDatabase();
}, 120_000);
const EMAIL = process.env.DEMO_LOGIN_EMAIL;
const PASSWORD = process.env.DEMO_LOGIN_PASSWORD;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let keyCounter = 0;

type NextInit = NonNullable<ConstructorParameters<typeof NextRequest>[1]>;

function authed(url: string, init: NextInit = {}): NextRequest {
  const headers = new Headers(init.headers);
  headers.set("cookie", `${SESSION_COOKIE_NAME}=${createSessionValue(DEMO_SHOP_ID)}`);
  return new NextRequest(url, { ...init, headers });
}

function postJson(body: unknown): NextInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  };
}

async function bodyAs<T>(res: NextResponse): Promise<T> {
  return (await res.json()) as T;
}

function expectErrorShape(body: ApiErrorBody): void {
  expect(typeof body.error.code).toBe("string");
  expect(body.error.code.length).toBeGreaterThan(0);
  expect(typeof body.error.message).toBe("string");
  expect(body.error.message.length).toBeGreaterThan(0);
}

describe("stub auth", () => {
  it("unauthenticated requests get 401 in the shared error shape", async () => {
    const res = await catalogue(new NextRequest("http://localhost/api/catalogue"));
    expect(res.status).toBe(401);
    expectErrorShape(await bodyAs<ApiErrorBody>(res));

    const profileRes = await customerProfile(
      new NextRequest("http://localhost/api/customers/C001"),
      { params: Promise.resolve({ id: "C001" }) },
    );
    expect(profileRes.status).toBe(401);
  });

  it("login rejects wrong credentials and accepts the demo credentials", async () => {
    const wrong = await login(
      new NextRequest("http://localhost/api/auth/login", postJson({ email: EMAIL, password: "wrong-password" })),
    );
    expect(wrong.status).toBe(401);
    expectErrorShape(await bodyAs<ApiErrorBody>(wrong));

    const ok = await login(
      new NextRequest("http://localhost/api/auth/login", postJson({ email: EMAIL, password: PASSWORD })),
    );
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain("HttpOnly");
  });

  it("a tampered session cookie gets 401", async () => {
    const req = new NextRequest("http://localhost/api/catalogue", {
      headers: { cookie: `${SESSION_COOKIE_NAME}=tampered.value` },
    });
    const res = await catalogue(req);
    expect(res.status).toBe(401);
  });
});

describe("stub shop isolation of input", () => {
  it("a shop id in the body is ignored", async () => {
    keyCounter += 1;
    const res = await payments(
      authed(
        "http://localhost/api/payments",
        postJson({
          customerId: "C001",
          amountPaise: 10000,
          idempotencyKey: `test-ignore-shop-${keyCounter}`,
          shopId: "evil-shop-999",
        }),
      ),
    );
    expect(res.status).toBe(200);
    const text = JSON.stringify(await res.json());
    expect(text).not.toContain("evil-shop-999");
  });

  it("a shop id in the query string is ignored", async () => {
    const res = await catalogue(authed("http://localhost/api/catalogue?shopId=evil-shop-999"));
    expect(res.status).toBe(200);
    const body = await bodyAs<CatalogueResponse>(res);
    expect(body.products).toHaveLength(8);
    for (const product of body.products) {
      expect(product.pricePaise).toBeGreaterThan(0);
      expect(Number.isInteger(product.pricePaise)).toBe(true);
    }
  });
});

describe("stub validation", () => {
  it("invalid payloads get 400 in the shared error shape", async () => {
    const badPayment = await payments(
      authed("http://localhost/api/payments", postJson({ customerId: "C001", amountPaise: -5 })),
    );
    expect(badPayment.status).toBe(400);
    expectErrorShape(await bodyAs<ApiErrorBody>(badPayment));

    const badDraft = await drafts(
      authed("http://localhost/api/drafts", postJson({ customerId: "C001" })),
    );
    expect(badDraft.status).toBe(400);
    expectErrorShape(await bodyAs<ApiErrorBody>(badDraft));

    const badPromise = await promises(
      authed(
        "http://localhost/api/promises",
        postJson({ customerId: "C001", text: "Collect dues", dueDate: "17-12-2026" }),
      ),
    );
    expect(badPromise.status).toBe(400);
    expectErrorShape(await bodyAs<ApiErrorBody>(badPromise));

    const badLogin = await login(
      new NextRequest("http://localhost/api/auth/login", postJson({ email: EMAIL })),
    );
    expect(badLogin.status).toBe(400);
    expectErrorShape(await bodyAs<ApiErrorBody>(badLogin));
  });

  it("unknown customer gets 404 in the shared error shape", async () => {
    const res = await customerProfile(
      authed("http://localhost/api/customers/C999"),
      { params: Promise.resolve({ id: "C999" }) },
    );
    expect(res.status).toBe(404);
    expectErrorShape(await bodyAs<ApiErrorBody>(res));
  });
});

describe("stub mock data", () => {
  it("Rahul C001 profile: Rs 900 order, Rs 450 paid, Rs 450 due", async () => {
    const res = await customerProfile(authed("http://localhost/api/customers/C001"), {
      params: Promise.resolve({ id: "C001" }),
    });
    expect(res.status).toBe(200);
    const profile = await bodyAs<CustomerProfile>(res);
    expect(profile.customer.name).toBe("Rahul");
    expect(profile.balance.totalOrdersPaise).toBe(90000);
    expect(profile.balance.totalPaymentsPaise).toBe(45000);
    expect(profile.balance.duePaise).toBe(45000);
    expect(profile.ledger[profile.ledger.length - 1]?.runningBalancePaise).toBe(45000);
  });
});

describe("stub draft scenarios", () => {
  const cases = [
    { scenario: "found", status: "found", hasDraft: true },
    { scenario: "empty", status: "empty", hasDraft: false },
    { scenario: "syncing", status: "syncing", hasDraft: false },
    { scenario: "error", status: "error", hasDraft: false },
    { scenario: "clarification", status: "found", hasDraft: true },
    { scenario: "pricechange", status: "found", hasDraft: true },
  ] as const;

  for (const c of cases) {
    it(`?scenario=${c.scenario} returns recall status "${c.status}"`, async () => {
      const res = await drafts(
        authed(
          `http://localhost/api/drafts?scenario=${c.scenario}`,
          postJson({ customerId: "C001", message: "same as last time" }),
        ),
      );
      expect(res.status).toBe(200);
      const body = await bodyAs<DraftResponse>(res);
      expect(body.recall.status).toBe(c.status);
      expect(body.ledger.duePaise).toBe(45000);
      if (c.hasDraft) {
        expect(body.draft).toBeDefined();
      } else {
        expect(body.draft).toBeUndefined();
      }
      if (c.scenario === "error") {
        expect(body.recall.requestId).toBeTruthy();
      }
      if (c.scenario === "clarification") {
        expect(body.draft?.clarification).toBeTruthy();
      }
      if (c.scenario === "pricechange") {
        expect(body.draft?.priceChanges).toHaveLength(1);
        const change = body.draft!.priceChanges[0]!;
        expect(change.currentPricePaise).toBeGreaterThan(change.previousPricePaise);
        const itemsTotal = body.draft!.items.reduce((s, i) => s + i.lineTotalPaise, 0);
        expect(body.draft?.totalPaise).toBe(itemsTotal);
      }
      if (c.scenario === "found") {
        expect(body.draft?.totalPaise).toBeGreaterThan(0);
        expect(body.draft?.priceChanges).toEqual([]);
      }
    });
  }

  it("no scenario flag defaults to found", async () => {
    const res = await drafts(
      authed("http://localhost/api/drafts", postJson({ customerId: "C001", message: "same as last time" })),
    );
    expect(res.status).toBe(200);
    const body = await bodyAs<DraftResponse>(res);
    expect(body.recall.status).toBe("found");
  });
});

describe("stub memory-event polling", () => {
  it("cycles pending -> syncing -> ready over about 6 seconds", async () => {
    const id = `mem_test_${Date.now().toString(36)}`;
    const ctx = { params: Promise.resolve({ id }) };

    const first = await bodyAs<MemoryEvent>(
      await memoryEvent(authed(`http://localhost/api/memory-events/${id}`), ctx),
    );
    expect(first.status).toBe("pending");

    await sleep(2100);
    const second = await bodyAs<MemoryEvent>(
      await memoryEvent(authed(`http://localhost/api/memory-events/${id}`), ctx),
    );
    expect(second.status).toBe("syncing");

    await sleep(4100);
    const third = await bodyAs<MemoryEvent>(
      await memoryEvent(authed(`http://localhost/api/memory-events/${id}`), ctx),
    );
    expect(third.status).toBe("ready");
    expect(third.memoryId).toBeTypeOf("number");
  }, 30_000);

  it("?scenario=failed always returns failed", async () => {
    const id = `mem_test_failed_${Date.now().toString(36)}`;
    const res = await memoryEvent(
      authed(`http://localhost/api/memory-events/${id}?scenario=failed`),
      { params: Promise.resolve({ id }) },
    );
    expect(res.status).toBe(200);
    const body = await bodyAs<MemoryEvent>(res);
    expect(body.status).toBe("failed");
    expect(body.lastError).toBeTruthy();
  });
});

describe("real routes cross-shop isolation (Phase 2A)", () => {
  function authedAs(shopId: string, url: string, init: NextInit = {}): NextRequest {
    const headers = new Headers(init.headers);
    headers.set("cookie", `${SESSION_COOKIE_NAME}=${createSessionValue(shopId)}`);
    return new NextRequest(url, { ...init, headers });
  }

  it("shop 1 session requesting shop 2 customer returns 404", async () => {
    const res = await customerProfile(authed("http://localhost/api/customers/C101"), {
      params: Promise.resolve({ id: "C101" }),
    });
    expect(res.status).toBe(404);
    expectErrorShape(await bodyAs<ApiErrorBody>(res));
  });

  it("shop 2 session requesting shop 1 customers (Rahul C001, Priya C002) returns 404", async () => {
    for (const id of ["C001", "C002"]) {
      const res = await customerProfile(authedAs("S002", `http://localhost/api/customers/${id}`), {
        params: Promise.resolve({ id }),
      });
      expect(res.status).toBe(404);
    }
  });

  it("customers list returns only the session shop's customers", async () => {
    const shop1 = await bodyAs<{ customers: Array<{ id: string }> }>(
      await customersList(authed("http://localhost/api/customers")),
    );
    expect(shop1.customers.map((c) => c.id)).toEqual(["C001", "C002", "C003", "C004"]);

    const shop2 = await bodyAs<{ customers: Array<{ id: string }> }>(
      await customersList(authedAs("S002", "http://localhost/api/customers")),
    );
    expect(shop2.customers.map((c) => c.id)).toEqual(["C101"]);
  });

  it("a shop id in the query string is ignored on the real profile route", async () => {
    const res = await customerProfile(
      authed("http://localhost/api/customers/C002?shopId=S002"),
      { params: Promise.resolve({ id: "C002" }) },
    );
    expect(res.status).toBe(200);
    const profile = await bodyAs<CustomerProfile>(res);
    expect(profile.customer.name).toBe("Priya");
  });

  it("catalogue is scoped to the session shop", async () => {
    const shop2 = await bodyAs<CatalogueResponse>(
      await catalogue(authedAs("S002", "http://localhost/api/catalogue")),
    );
    expect(shop2.products).toHaveLength(3);
  });
});
