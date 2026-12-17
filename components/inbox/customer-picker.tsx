"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/utils";
import type { CustomerSummary } from "@/lib/types";

export function CustomerPicker({
  customers,
  loading,
  error,
  selectedId,
  onSelect,
  onRetry,
}: {
  customers: CustomerSummary[] | null;
  loading: boolean;
  error: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onRetry: () => void;
}) {
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    if (!customers) return null;
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q) || c.id.toLowerCase().includes(q),
    );
  }, [customers, search]);

  return (
    <section aria-label="Customers" className="min-w-0">
      <label
        htmlFor="inbox-search"
        className="mb-1.5 block text-label font-medium text-ink"
      >
        Find a customer
      </label>
      <Input
        id="inbox-search"
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Name or customer number"
        autoComplete="off"
      />

      <div className="mt-3">
        {loading ? (
          <div aria-busy="true" className="space-y-2">
            <span className="sr-only">Loading customers…</span>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 animate-pulse rounded-control bg-mint-100 motion-reduce:animate-none" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="rounded-control bg-danger/10 px-3 py-3">
            <p className="text-body font-medium text-[#a93a26]">We could not load customers.</p>
            <p className="mt-1 text-caption text-ink/70">{error}</p>
            <Button variant="soft" size="sm" className="mt-3" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : filtered && filtered.length === 0 ? (
          <p className="px-1 py-3 text-body text-ink/70">
            {customers && customers.length === 0
              ? "No customers yet. They will appear here once added."
              : "No customer matches that search. Clear the search to see everyone."}
          </p>
        ) : (
          <ul
            role="listbox"
            aria-label="Customers"
            className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:overflow-visible md:pb-0"
          >
            {(filtered ?? []).map((customer) => {
              const selected = customer.id === selectedId;
              return (
                <li key={customer.id} className="shrink-0 md:shrink">
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => onSelect(customer.id)}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-control border px-3 py-2 text-left transition-colors md:w-full",
                      selected
                        ? "border-primary/60 bg-surface-2 text-primary-ink"
                        : "border-line bg-surface text-ink hover:border-mint-200 hover:bg-surface-2",
                    )}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-label font-medium">
                        {customer.name}
                        <span className="ml-2 text-caption font-normal text-ink/60">{customer.id}</span>
                      </span>
                      <span className="text-caption tabular-nums">
                        {customer.duePaise > 0 ? (
                          <>
                            <Money paise={customer.duePaise} animate={false} /> due
                          </>
                        ) : (
                          "Nothing due"
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
