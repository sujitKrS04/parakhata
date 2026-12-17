"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IconUsers } from "@tabler/icons-react";
import { ApiError, apiFetch } from "@/components/api";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import type { CustomerSummary, CustomersResponse } from "@/lib/types";

export function CustomerListPage() {
  const [customers, setCustomers] = useState<CustomerSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const loadCustomers = useCallback(async () => {
    try {
      const data = await apiFetch<CustomersResponse>("/api/customers");
      setError(null);
      setCustomers(data.customers);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<CustomersResponse>("/api/customers")
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setCustomers(data.customers);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!customers) return null;
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
    );
  }, [customers, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-title font-semibold text-ink">Customers</h1>
          <p className="mt-1 text-body text-ink/70">Everyone who buys from the shop, and what each person owes.</p>
        </div>
        <Button asChild variant="soft">
          <Link href="/khata">Khata totals</Link>
        </Button>
      </div>

      <div className="max-w-md">
        <label htmlFor="customers-search" className="mb-1.5 block text-label font-medium text-ink">
          Find a customer
        </label>
        <Input
          id="customers-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Name or customer number"
          autoComplete="off"
        />
      </div>

      {loading ? (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only">Loading customers…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-card bg-mint-100/70 motion-reduce:animate-none" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-card border border-danger/30 bg-danger/5 px-4 py-4">
          <p className="text-body font-medium text-ink">We could not load customers.</p>
          <p className="mt-1 text-body text-ink/80">{error}</p>
          <Button
            variant="soft"
            className="mt-3"
            onClick={() => {
              setLoading(true);
              setError(null);
              void loadCustomers();
            }}
          >
            Try again
          </Button>
        </div>
      ) : filtered && filtered.length === 0 ? (
        customers && customers.length === 0 ? (
          <EmptyState
            icon={<IconUsers stroke={1.8} />}
            title="No customers yet"
            description="Customers will appear here once they are added to the shop."
          />
        ) : (
          <p className="text-body text-ink/70">No customer matches that search. Clear the search to see everyone.</p>
        )
      ) : (
        <ul className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
          {(filtered ?? []).map((customer) => (
            <li key={customer.id} className="border-b border-line/70 last:border-b-0">
              <Link
                href={`/customers/${customer.id}`}
                className="flex min-h-11 items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-surface-2/70"
              >
                <span className="min-w-0">
                  <span className="block truncate text-body font-medium text-ink">
                    {customer.name}
                    <span className="ml-2 text-caption font-normal text-ink/60">{customer.id}</span>
                  </span>
                  {customer.lastOrderDate ? (
                    <span className="block text-caption text-ink/70">Last order {customer.lastOrderDate}</span>
                  ) : null}
                </span>
                <span className="shrink-0 text-right text-body tabular-nums">
                  {customer.duePaise > 0 ? (
                    <>
                      <Money paise={customer.duePaise} animate={false} /> <span className="text-ink/70">due</span>
                    </>
                  ) : (
                    <span className="font-medium text-primary-ink">Nothing due</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
