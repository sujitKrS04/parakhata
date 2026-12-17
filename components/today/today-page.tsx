"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ApiError, apiFetch } from "@/components/api";
import { MemoryPoll } from "@/components/inbox/memory-poll";
import { RecordPaymentDialog } from "@/components/payments/record-payment-dialog";
import { PromiseDialog } from "@/components/promises/promise-dialog";
import { ReminderDrawer } from "@/components/reminders/reminder-drawer";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Money, formatPaise } from "@/components/ui/money";
import { useToastManager } from "@/components/ui/toast";
import type {
  CreatePaymentResponse,
  CustomerSummary,
  CustomersResponse,
  DailyResponse,
  DeliverOrderResponse,
  PromiseItem,
} from "@/lib/types";

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function DateChip({ date }: { date: string }) {
  const today = todayLocal();
  if (date < today) {
    return (
      <span className="font-medium text-[#a93a26]">
        Overdue · <span className="tabular-nums">{date}</span>
      </span>
    );
  }
  if (date === today) {
    return (
      <span className="font-medium text-[#8a5310]">
        Today · <span className="tabular-nums">{date}</span>
      </span>
    );
  }
  return <span className="tabular-nums">{date}</span>;
}

export function TodayPage() {
  const [daily, setDaily] = useState<DailyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);

  const [pendingDeliverId, setPendingDeliverId] = useState<string | null>(null);
  const [payCustomer, setPayCustomer] = useState<CustomerSummary | null>(null);
  const [paymentKey, setPaymentKey] = useState<string | null>(null);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentEventId, setPaymentEventId] = useState<string | null>(null);

  const [reminderCustomer, setReminderCustomer] = useState<CustomerSummary | null>(null);
  const [reminderOpen, setReminderOpen] = useState(false);

  const [promiseDialogOpen, setPromiseDialogOpen] = useState(false);
  const [promiseKey, setPromiseKey] = useState<string | null>(null);

  const toastManager = useToastManager();
  const reduceMotion = useReducedMotion();

  const loadDaily = useCallback(async () => {
    try {
      const data = await apiFetch<DailyResponse>("/api/daily");
      setError(null);
      setDaily(data);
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
    apiFetch<DailyResponse>("/api/daily")
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setDaily(data);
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
    apiFetch<CustomersResponse>("/api/customers")
      .then((data) => {
        if (!cancelled) setCustomers(data.customers);
      })
      .catch(() => {
        // Promise dialog options only; daily list still works without them.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleDeliver(orderId: string, customerName: string) {
    setPendingDeliverId(orderId);
    try {
      const data = await apiFetch<DeliverOrderResponse>(`/api/orders/${encodeURIComponent(orderId)}/deliver`, {
        method: "POST",
      });
      toastManager.add({
        title: "Marked delivered",
        description: `${customerName}'s order is marked delivered.`,
        type: "success",
      });
      void data;
      void loadDaily();
    } catch (err) {
      toastManager.add({
        title: "Could not mark delivered",
        description:
          err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
        type: "error",
      });
    } finally {
      setPendingDeliverId(null);
    }
  }

  function openPaymentDialog(customer: CustomerSummary) {
    setPayCustomer(customer);
    setPaymentKey(crypto.randomUUID());
    setPaymentDialogOpen(true);
  }

  function handlePaymentSuccess(payment: CreatePaymentResponse) {
    setPaymentEventId(payment.memoryEventId);
    toastManager.add({
      title: "Payment recorded",
      description: `${formatPaise(payment.amountPaise)} received from ${payCustomer?.name ?? "customer"}.`,
      type: "success",
    });
    void loadDaily();
  }

  function openPromiseDialog() {
    setPromiseKey(crypto.randomUUID());
    setPromiseDialogOpen(true);
  }

  function handlePromiseSuccess(promise: PromiseItem) {
    setPaymentEventId(`mem_${promise.id}_promise`);
    toastManager.add({ title: "Promise saved", description: promise.text, type: "success" });
    void loadDaily();
  }

  function openReminder(customer: CustomerSummary) {
    setReminderCustomer(customer);
    setReminderOpen(true);
  }

  const totalOutstanding = (daily?.collections ?? []).reduce((s, c) => s + c.duePaise, 0);

  const listItem = (index: number) => ({
    initial: reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: reduceMotion ? 0 : 0.22, delay: reduceMotion ? 0 : index * 0.04, ease: "easeOut" as const },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-title font-semibold text-ink">Today</h1>
          <p className="mt-1 text-body text-ink/70">Deliveries to prepare, dues to collect, promises due.</p>
        </div>
        <Button variant="soft" onClick={openPromiseDialog}>
          Add promise
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-caption font-medium text-ink/70">Deliver today</p>
            <p className="mt-1 font-display text-title font-semibold tabular-nums text-ink">
              {daily?.deliveries.length ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-caption font-medium text-ink/70">To collect</p>
            <p className="mt-1 font-display text-title font-semibold tabular-nums text-ink">
              <Money paise={totalOutstanding} animate={false} />
            </p>
            <p className="text-caption text-ink/70">{daily?.collections.length ?? 0} customers</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-caption font-medium text-ink/70">Promises due</p>
            <p className="mt-1 font-display text-title font-semibold tabular-nums text-ink">
              {daily?.promisesDue.length ?? 0}
            </p>
          </CardContent>
        </Card>
      </div>

      {paymentEventId ? (
        <Card>
          <CardContent className="space-y-2 p-4">
            <h2 className="font-display text-heading font-semibold text-ink">Saving to memory</h2>
            <MemoryPoll
              key={paymentEventId}
              memoryEventId={paymentEventId}
              onSettled={() => void loadDaily()}
            />
          </CardContent>
        </Card>
      ) : null}

      {loading ? (
        <div aria-busy="true" className="space-y-3">
          <span className="sr-only">Loading today…</span>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-card bg-mint-100/70 motion-reduce:animate-none" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="rounded-card border border-danger/30 bg-danger/5 px-4 py-4">
          <p className="text-body font-medium text-ink">We could not load today&apos;s list.</p>
          <p className="mt-1 text-body text-ink/80">{error}</p>
          <Button
            variant="soft"
            className="mt-3"
            onClick={() => {
              setLoading(true);
              setError(null);
              void loadDaily();
            }}
          >
            Try again
          </Button>
        </div>
      ) : daily ? (
        <>
          <section aria-labelledby="deliveries-heading">
            <h2 id="deliveries-heading" className="font-display text-heading font-semibold text-ink">
              Deliver today
            </h2>
            {daily.deliveries.length === 0 ? (
              <p className="mt-2 text-body text-ink/70">Nothing to deliver today.</p>
            ) : (
              <Card className="mt-3">
                <CardContent className="p-0">
                  <motion.ul>
                    {daily.deliveries.map((delivery, i) => (
                      <motion.li
                        key={delivery.orderId}
                        {...listItem(i)}
                        className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 px-4 py-3 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-body font-medium text-ink">{delivery.customerName}</p>
                          <p className="truncate text-caption text-ink/70">{delivery.description}</p>
                          <p className="mt-0.5 text-caption text-ink/70">
                            <DateChip date={delivery.deliveryDate} />
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="soft"
                          loading={pendingDeliverId === delivery.orderId}
                          disabled={pendingDeliverId !== null}
                          onClick={() => void handleDeliver(delivery.orderId, delivery.customerName)}
                        >
                          Mark delivered
                        </Button>
                      </motion.li>
                    ))}
                  </motion.ul>
                </CardContent>
              </Card>
            )}
          </section>

          <section aria-labelledby="collections-heading">
            <h2 id="collections-heading" className="font-display text-heading font-semibold text-ink">
              Collect payments
            </h2>
            {daily.collections.length === 0 ? (
              <p className="mt-2 text-body text-ink/70">Nothing to collect. All dues are clear.</p>
            ) : (
              <Card className="mt-3">
                <CardContent className="p-0">
                  <motion.ul>
                    {daily.collections.map((collection, i) => (
                      <motion.li
                        key={collection.customerId}
                        {...listItem(i)}
                        className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 px-4 py-3 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-body font-medium text-ink">{collection.customerName}</p>
                          <p className="text-caption tabular-nums text-ink/70">
                            Due <Money paise={collection.duePaise} animate={false} />
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="soft" onClick={() => {
                            const summary = customers.find((c) => c.id === collection.customerId);
                            openPaymentDialog(
                              summary ?? {
                                id: collection.customerId,
                                name: collection.customerName,
                                duePaise: collection.duePaise,
                              },
                            );
                          }}>
                            Record payment
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              openReminder({
                                id: collection.customerId,
                                name: collection.customerName,
                                duePaise: collection.duePaise,
                              })
                            }
                          >
                            Reminder
                          </Button>
                        </div>
                      </motion.li>
                    ))}
                  </motion.ul>
                </CardContent>
              </Card>
            )}
          </section>

          <section aria-labelledby="promises-heading">
            <h2 id="promises-heading" className="font-display text-heading font-semibold text-ink">
              Promises due
            </h2>
            {daily.promisesDue.length === 0 ? (
              <p className="mt-2 text-body text-ink/70">No promises due today.</p>
            ) : (
              <Card className="mt-3">
                <CardContent className="p-0">
                  <motion.ul>
                    {daily.promisesDue.map((promise, i) => (
                      <motion.li
                        key={promise.id}
                        {...listItem(i)}
                        className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 px-4 py-3 last:border-b-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-body font-medium text-ink">
                            {promise.customerName ?? promise.customerId}
                          </p>
                          <p className="truncate text-body text-ink/80">{promise.text}</p>
                          <p className="mt-0.5 text-caption text-ink/70">
                            <DateChip date={promise.dueDate} />
                            {promise.amountPaise ? (
                              <>
                                {" · "}
                                <Money paise={promise.amountPaise} animate={false} />
                              </>
                            ) : null}
                          </p>
                        </div>
                        {promise.kind === "payment" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              openReminder({
                                id: promise.customerId,
                                name: promise.customerName ?? promise.customerId,
                                duePaise:
                                  daily.collections.find((c) => c.customerId === promise.customerId)
                                    ?.duePaise ?? 0,
                              })
                            }
                          >
                            Reminder
                          </Button>
                        ) : null}
                      </motion.li>
                    ))}
                  </motion.ul>
                </CardContent>
              </Card>
            )}
          </section>
        </>
      ) : null}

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

      {reminderCustomer ? (
        <ReminderDrawer
          customer={{ id: reminderCustomer.id, name: reminderCustomer.name }}
          duePaise={reminderCustomer.duePaise}
          open={reminderOpen}
          onOpenChange={setReminderOpen}
        />
      ) : null}

      {promiseKey ? (
        <PromiseDialog
          key={promiseKey}
          customers={customers}
          open={promiseDialogOpen}
          onOpenChange={setPromiseDialogOpen}
          onSuccess={handlePromiseSuccess}
        />
      ) : null}
    </div>
  );
}
