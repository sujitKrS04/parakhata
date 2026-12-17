"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { IconNotebook } from "@tabler/icons-react";
import { ApiError, apiFetch } from "@/components/api";
import { MemoryPoll } from "@/components/inbox/memory-poll";
import { RecordPaymentDialog } from "@/components/payments/record-payment-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Money, formatPaise } from "@/components/ui/money";
import { useToastManager } from "@/components/ui/toast";
import { cn } from "@/components/utils";
import type { CreatePaymentResponse, CustomerSummary, CustomersResponse } from "@/lib/types";

const GRID =
  "grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_8rem_9rem_auto]";

export function KhataPage() {
  const [customers, setCustomers] = useState<CustomerSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [payCustomer, setPayCustomer] = useState<CustomerSummary | null>(null);
  const [paymentKey, setPaymentKey] = useState<string | null>(null);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentEventId, setPaymentEventId] = useState<string | null>(null);
  const toastManager = useToastManager();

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

  const sorted = useMemo(() => {
    if (!customers) return null;
    return [...customers].sort(
      (a, b) => b.duePaise - a.duePaise || a.name.localeCompare(b.name),
    );
  }, [customers]);

  const totalOutstanding = useMemo(
    () => (customers ?? []).reduce((sum, c) => sum + Math.max(c.duePaise, 0), 0),
    [customers],
  );
  const owingCount = useMemo(
    () => (customers ?? []).filter((c) => c.duePaise > 0).length,
    [customers],
  );

  function openPaymentDialog(customer: CustomerSummary) {
    setPayCustomer(customer);
    setPaymentKey(crypto.randomUUID());
    setPaymentDialogOpen(true);
  }

  function handlePaymentSuccess(payment: CreatePaymentResponse) {
    setPaymentEventId(`mem_${payment.paymentId}_snapshot`);
    toastManager.add({
      title: "Payment recorded",
      description: `${formatPaise(payment.amountPaise)} received from ${payCustomer?.name ?? "customer"}.`,
      type: "success",
    });
    void loadCustomers();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Khata</h1>
        <p className="mt-1 text-body text-ink/70">Everyone who owes the shop, highest due first.</p>
      </div>

      <Card>
        <CardContent className="p-5">
          <p className="text-caption font-medium text-ink/70">Total outstanding</p>
          <p className="mt-1 font-display text-title font-semibold tabular-nums text-ink">
            <Money paise={totalOutstanding} />
          </p>
          <p className="mt-1 text-caption text-ink/70">
            {owingCount} {owingCount === 1 ? "customer owes" : "customers owe"} money
          </p>
        </CardContent>
      </Card>

      {paymentEventId ? (
        <Card>
          <CardContent className="space-y-2 p-4">
            <h2 className="font-display text-heading font-semibold text-ink">Saving to memory</h2>
            <MemoryPoll
              key={paymentEventId}
              memoryEventId={paymentEventId}
              onSettled={() => void loadCustomers()}
            />
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div aria-busy="true" className="space-y-2">
          <span className="sr-only">Loading khata…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-card bg-mint-100/70 motion-reduce:animate-none" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-card border border-danger/30 bg-danger/5 px-4 py-4">
          <p className="text-body font-medium text-ink">We could not load the khata.</p>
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
      ) : sorted && sorted.length === 0 ? (
        <EmptyState
          icon={<IconNotebook stroke={1.8} />}
          title="No customers yet"
          description="Customers and what they owe will appear here once added."
        />
      ) : (
        <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
          <div
            aria-hidden="true"
            className={cn(
              "hidden items-baseline gap-3 border-b border-line bg-surface-2/70 px-4 py-2.5 text-caption font-medium text-ink/70 sm:grid",
              GRID,
            )}
          >
            <span>Customer</span>
            <span className="text-right">Due</span>
            <span>Last order</span>
            <span />
          </div>
          <ul>
            {(sorted ?? []).map((customer) => (
              <li key={customer.id} className="border-b border-line/70 last:border-b-0">
                <div className={cn("grid items-center gap-x-3 px-4 py-3", GRID)}>
                  <Link href={`/customers/${customer.id}`} className="min-w-0 rounded-control">
                    <span className="block truncate text-body font-medium text-ink">
                      {customer.name}
                      <span className="ml-2 text-caption font-normal text-ink/60">{customer.id}</span>
                    </span>
                    <span className="block text-caption text-ink/70 sm:hidden">
                      {customer.lastOrderDate ? `Last order ${customer.lastOrderDate}` : "No orders yet"}
                    </span>
                  </Link>
                  <span className="text-right text-body tabular-nums">
                    {customer.duePaise > 0 ? (
                      <Money paise={customer.duePaise} animate={false} />
                    ) : (
                      <Badge tone="success">Paid up</Badge>
                    )}
                  </span>
                  <span className="hidden text-caption tabular-nums text-ink/70 sm:block">
                    {customer.lastOrderDate ?? "—"}
                  </span>
                  <span>
                    {customer.duePaise > 0 ? (
                      <Button size="sm" variant="soft" onClick={() => openPaymentDialog(customer)}>
                        Record payment
                      </Button>
                    ) : null}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {payCustomer && paymentKey ? (
        <RecordPaymentDialog
          key={paymentKey}
          customer={{ id: payCustomer.id, name: payCustomer.name, duePaise: payCustomer.duePaise }}
          idempotencyKey={paymentKey}
          open={paymentDialogOpen}
          onOpenChange={setPaymentDialogOpen}
          onSuccess={handlePaymentSuccess}
        />
      ) : null}
    </div>
  );
}
