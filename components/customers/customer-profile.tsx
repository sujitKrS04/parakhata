"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IconUserX } from "@tabler/icons-react";
import { motion, useReducedMotion } from "framer-motion";
import { ApiError, apiFetch } from "@/components/api";
import { MemoryPoll } from "@/components/inbox/memory-poll";
import { RecordPaymentDialog } from "@/components/payments/record-payment-dialog";
import { PromiseDialog } from "@/components/promises/promise-dialog";
import { ReminderDrawer } from "@/components/reminders/reminder-drawer";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { LedgerHeader, LedgerRow } from "@/components/ui/ledger-row";
import { Money, formatPaise } from "@/components/ui/money";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToastManager } from "@/components/ui/toast";
import type {
  CreatePaymentResponse,
  CustomerProfile,
  PromiseItem,
} from "@/lib/types";

/** Hand-stamped PAID mark. Rendered only from the server ledger due, never from typed input. */
function PaidStamp() {
  const reduceMotion = useReducedMotion();
  return (
    <motion.span
      aria-label="Paid"
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 1.5, rotate: -20 }}
      animate={{ opacity: 1, scale: 1, rotate: -8 }}
      transition={{ duration: reduceMotion ? 0 : 0.35, delay: reduceMotion ? 0 : 0.15, type: "spring", bounce: 0.3 }}
      className="inline-block rounded-md border-[3px] border-primary-ink px-3 py-1 font-display text-label font-bold tracking-[0.2em] text-primary-ink"
    >
      PAID
    </motion.span>
  );
}

export function CustomerProfileView({ customerId }: { customerId: string }) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFoundCustomer, setNotFoundCustomer] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentKey, setPaymentKey] = useState<string | null>(null);
  const [paymentEventId, setPaymentEventId] = useState<string | null>(null);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [promiseDialogOpen, setPromiseDialogOpen] = useState(false);
  const [promiseKey, setPromiseKey] = useState<string | null>(null);
  const toastManager = useToastManager();

  const loadProfile = useCallback(async () => {
    try {
      const data = await apiFetch<CustomerProfile>(`/api/customers/${encodeURIComponent(customerId)}`);
      setError(null);
      setNotFoundCustomer(false);
      setProfile(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotFoundCustomer(true);
        setProfile(null);
      } else {
        setError(
          err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
        );
      }
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<CustomerProfile>(`/api/customers/${encodeURIComponent(customerId)}`)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setNotFoundCustomer(false);
        setProfile(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) {
          setNotFoundCustomer(true);
          setProfile(null);
        } else {
          setError(
            err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [customerId]);

  if (loading) {
    return (
      <div aria-busy="true" className="space-y-3">
        <span className="sr-only">Loading customer…</span>
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 animate-pulse rounded-card bg-mint-100/70 motion-reduce:animate-none" />
        ))}
      </div>
    );
  }

  if (notFoundCustomer) {
    return (
      <EmptyState
        icon={<IconUserX stroke={1.8} />}
        title="Customer not found"
        description="This customer is not in your shop. Check the number, or pick a customer from the list."
        action={
          <Button asChild>
            <Link href="/customers">Back to customers</Link>
          </Button>
        }
      />
    );
  }

  if (error || !profile) {
    return (
      <div role="alert" className="rounded-card border border-danger/30 bg-danger/5 px-4 py-4">
        <p className="text-body font-medium text-ink">We could not load this customer.</p>
        <p className="mt-1 text-body text-ink/80">{error ?? "Try again."}</p>
        <Button
          variant="soft"
          className="mt-3"
          onClick={() => {
            setLoading(true);
            setError(null);
            void loadProfile();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  const { customer, balance } = profile;

  function openPaymentDialog() {
    setPaymentKey(crypto.randomUUID());
    setPaymentDialogOpen(true);
  }

  function handlePaymentSuccess(payment: CreatePaymentResponse) {
    setPaymentEventId(payment.memoryEventId);
    toastManager.add({
      title: "Payment recorded",
      description: `${formatPaise(payment.amountPaise)} received from ${customer.name}.`,
      type: "success",
    });
    void loadProfile();
  }

  function openPromiseDialog() {
    setPromiseKey(crypto.randomUUID());
    setPromiseDialogOpen(true);
  }

  function handlePromiseSuccess(promise: PromiseItem) {
    setPaymentEventId(`mem_${promise.id}_promise`);
    toastManager.add({
      title: "Promise saved",
      description: promise.text,
      type: "success",
    });
    void loadProfile();
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-caption text-ink/70">
          <Link href="/customers" className="font-medium text-primary-ink underline-offset-4 hover:underline">
            Customers
          </Link>{" "}
          / {customer.id}
        </p>
        <h1 className="mt-1 font-display text-title font-semibold text-ink">{customer.name}</h1>
        {customer.phone ? <p className="mt-1 text-body tabular-nums text-ink/70">{customer.phone}</p> : null}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-baseline justify-between gap-3 p-5">
          <div>
            <p className="text-caption font-medium text-ink/70">Due</p>
            <p className="font-display text-title font-semibold tabular-nums text-ink">
              <Money paise={balance.duePaise} />
            </p>
          </div>
          <div className="text-right">
            {balance.duePaise <= 0 ? (
              <PaidStamp />
            ) : (
              <div className="flex flex-wrap justify-end gap-2">
                <Button onClick={openPaymentDialog}>Record payment</Button>
                <Button variant="soft" onClick={() => setReminderOpen(true)}>
                  Reminder
                </Button>
                <Button variant="ghost" onClick={openPromiseDialog}>
                  Add promise
                </Button>
              </div>
            )}
            {balance.duePaise <= 0 ? (
              <div className="mt-2">
                <Button variant="soft" size="sm" onClick={openPromiseDialog}>
                  Add promise
                </Button>
              </div>
            ) : null}
            <p className="mt-1 text-caption tabular-nums text-ink/70">
              Orders <Money paise={balance.totalOrdersPaise} animate={false} /> · Paid{" "}
              <Money paise={balance.totalPaymentsPaise} animate={false} />
            </p>
          </div>
        </CardContent>
      </Card>

      {paymentEventId ? (
        <Card>
          <CardContent className="space-y-2 p-4">
            <h2 className="font-display text-heading font-semibold text-ink">Saving to memory</h2>
            <MemoryPoll
              key={paymentEventId}
              memoryEventId={paymentEventId}
              onSettled={() => void loadProfile()}
            />
          </CardContent>
        </Card>
      ) : null}

      <section aria-labelledby="ledger-heading">
        <h2 id="ledger-heading" className="font-display text-heading font-semibold text-ink">
          Khata ledger
        </h2>
        <Card className="mt-3 p-4">
          {profile.ledger.length === 0 ? (
            <p className="py-2 text-body text-ink/70">No orders or payments yet. Ledger rows will appear here.</p>
          ) : (
            <>
              <LedgerHeader />
              <div className="mt-1 space-y-1">
                {profile.ledger.map((row, i) => (
                  <LedgerRow key={`${row.date}-${row.description}-${i}`} row={row} />
                ))}
              </div>
            </>
          )}
        </Card>
      </section>

      <section aria-labelledby="orders-heading">
        <h2 id="orders-heading" className="font-display text-heading font-semibold text-ink">
          Orders
        </h2>
        <div className="mt-3 space-y-3">
          {profile.orders.length === 0 ? (
            <p className="text-body text-ink/70">No orders yet for this customer.</p>
          ) : (
            profile.orders.map((order) => (
              <Card key={order.id}>
                <CardContent className="p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-body font-medium text-ink">
                      {order.date}
                      <span className="ml-2 text-caption font-normal text-ink/60">{order.id}</span>
                    </p>
                    <p className="text-body tabular-nums">
                      <Money paise={order.totalPaise} animate={false} />
                      <span className="text-ink/70"> total</span>
                    </p>
                  </div>
                  <ul className="mt-2 space-y-1">
                    {order.items.map((item, i) => (
                      <li key={`${item.productId}-${i}`} className="flex items-baseline justify-between gap-3 text-body">
                        <span className="min-w-0 truncate text-ink/90">
                          {item.quantity} × {item.name}
                          <span className="text-ink/60"> ({item.unit})</span>
                        </span>
                        <span className="shrink-0 tabular-nums text-ink/80">
                          <Money paise={item.lineTotalPaise} animate={false} />
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 border-t border-line pt-2 text-caption tabular-nums text-ink/70">
                    Paid <Money paise={order.paidPaise} animate={false} /> · Due{" "}
                    <Money paise={order.duePaise} animate={false} />
                    {order.deliveryDate ? <> · Delivery {order.deliveryDate}</> : null}
                  </p>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      </section>

      <section aria-labelledby="payments-heading">
        <h2 id="payments-heading" className="font-display text-heading font-semibold text-ink">
          Payments
        </h2>
        <Card className="mt-3">
          <CardContent className="p-4">
            {profile.payments.length === 0 ? (
              <p className="text-body text-ink/70">No payments recorded yet.</p>
            ) : (
              <ul className="space-y-2">
                {profile.payments.map((payment) => (
                  <li key={payment.id} className="flex items-baseline justify-between gap-3 text-body">
                    <span className="min-w-0 truncate">
                      <span className="tabular-nums text-ink/80">{payment.date}</span>
                      {payment.method ? <span className="text-ink/60"> · {payment.method}</span> : null}
                    </span>
                    <span className="shrink-0 tabular-nums font-medium">
                      <Money paise={payment.amountPaise} animate={false} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {profile.promises.length > 0 ? (
        <section aria-labelledby="promises-heading">
          <h2 id="promises-heading" className="font-display text-heading font-semibold text-ink">
            Promises
          </h2>
          <Card className="mt-3">
            <CardContent className="space-y-2 p-4">
              {profile.promises.map((promise) => (
                <p key={promise.id} className="text-body">
                  <span className="tabular-nums text-ink/70">{promise.dueDate}</span> · {promise.text}
                  <span className="text-ink/60"> ({promise.status})</span>
                </p>
              ))}
            </CardContent>
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="memory-heading">
        <h2 id="memory-heading" className="font-display text-heading font-semibold text-ink">
          Memory status
        </h2>
        <Card className="mt-3">
          <CardContent className="p-4">
            {profile.memoryEvents.length === 0 ? (
              <p className="text-body text-ink/70">No memory saved for this customer yet.</p>
            ) : (
              <ul className="space-y-3">
                {profile.memoryEvents.map((event) => (
                  <li key={event.id} className="flex flex-wrap items-center gap-3">
                    <StatusBadge status={event.status} />
                    <span className="text-caption text-ink/70">
                      {event.createdAt.slice(0, 10)}
                      {event.orderId ? <> · order {event.orderId}</> : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {paymentKey ? (
        <RecordPaymentDialog
          key={paymentKey}
          customer={{ id: customer.id, name: customer.name, duePaise: balance.duePaise }}
          idempotencyKey={paymentKey}
          open={paymentDialogOpen}
          onOpenChange={setPaymentDialogOpen}
          onSuccess={handlePaymentSuccess}
        />
      ) : null}

      {reminderOpen ? (
        <ReminderDrawer
          customer={{ id: customer.id, name: customer.name }}
          duePaise={balance.duePaise}
          open={reminderOpen}
          onOpenChange={setReminderOpen}
        />
      ) : null}

      {promiseKey ? (
        <PromiseDialog
          key={promiseKey}
          customers={[{ id: customer.id, name: customer.name }]}
          preselectedCustomerId={customer.id}
          open={promiseDialogOpen}
          onOpenChange={setPromiseDialogOpen}
          onSuccess={handlePromiseSuccess}
        />
      ) : null}
    </div>
  );
}
