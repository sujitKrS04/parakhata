"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IconBrain } from "@tabler/icons-react";
import { ApiError, apiFetch } from "@/components/api";
import { CustomerPicker } from "@/components/inbox/customer-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { RecalledMemoryCard, splitRecalledText } from "@/components/ui/recalled-memory-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToastManager } from "@/components/ui/toast";
import type {
  CustomerMemoryResponse,
  CustomerProfile,
  CustomerSummary,
  CustomersResponse,
  ForgetCustomerResponse,
} from "@/lib/types";

interface MemoryError {
  message: string;
  requestId?: string;
}

export function MemoryCentrePage() {
  const [customers, setCustomers] = useState<CustomerSummary[] | null>(null);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [result, setResult] = useState<CustomerMemoryResponse | null>(null);
  const [resultCustomerId, setResultCustomerId] = useState<string | null>(null);
  const [recalling, setRecalling] = useState(false);
  const [recallError, setRecallError] = useState<MemoryError | null>(null);

  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [forgetOpen, setForgetOpen] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const forgettingRef = useRef(false);
  const toastManager = useToastManager();

  const loadCustomers = useCallback(async () => {
    try {
      const data = await apiFetch<CustomersResponse>("/api/customers");
      setCustomersError(null);
      setCustomers(data.customers);
    } catch (err) {
      setCustomersError(
        err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
      );
    } finally {
      setCustomersLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<CustomersResponse>("/api/customers")
      .then((data) => {
        if (cancelled) return;
        setCustomersError(null);
        setCustomers(data.customers);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCustomersError(
          err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
        );
      })
      .finally(() => {
        if (!cancelled) setCustomersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selected = customers?.find((c) => c.id === selectedId) ?? null;

  const selectCustomer = useCallback((id: string) => {
    setSelectedId(id);
    setResult(null);
    setResultCustomerId(null);
    setRecallError(null);
    setProfile(null);
  }, []);

  const loadProfileEvents = useCallback(
    async (id: string) => {
      try {
        const data = await apiFetch<CustomerProfile>(`/api/customers/${encodeURIComponent(id)}`);
        setProfile(data);
      } catch {
        // Events list is best-effort here; the memory recall itself is the main view.
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    apiFetch<CustomerProfile>(`/api/customers/${encodeURIComponent(selectedId)}`)
      .then((data) => {
        if (!cancelled) setProfile(data);
      })
      .catch(() => {
        // Best-effort events list (see loadProfileEvents).
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function handleRecall() {
    if (!selectedId || recalling) return;
    setRecalling(true);
    setRecallError(null);
    try {
      const data = await apiFetch<CustomerMemoryResponse>(
        `/api/customers/${encodeURIComponent(selectedId)}/memory`,
      );
      setResult(data);
      setResultCustomerId(selectedId);
    } catch (err) {
      setResult(null);
      if (err instanceof ApiError) {
        setRecallError({ message: err.message, requestId: err.requestId });
      } else {
        setRecallError({ message: "We could not recall memory. Try again." });
      }
    } finally {
      setRecalling(false);
    }
  }

  async function handleForget() {
    if (!selected || forgettingRef.current) return;
    forgettingRef.current = true;
    setForgetting(true);
    try {
      await apiFetch<ForgetCustomerResponse>(
        `/api/customers/${encodeURIComponent(selected.id)}/forget`,
        { method: "POST" },
      );
      setForgetOpen(false);
      setResult(null);
      setResultCustomerId(null);
      toastManager.add({
        title: "Memory forgotten",
        description: `${selected.name}'s saved memory is erased. Orders and payments stay in the khata.`,
        type: "success",
      });
      void loadProfileEvents(selected.id);
    } catch (err) {
      toastManager.add({
        title: "Could not forget this customer",
        description:
          err instanceof ApiError ? err.message : "We could not reach the server. Try again.",
        type: "error",
      });
    } finally {
      forgettingRef.current = false;
      setForgetting(false);
    }
  }

  const showResultForSelected = result !== null && resultCustomerId === selectedId;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Memory Centre</h1>
        <p className="mt-1 max-w-[65ch] text-body text-ink/70">
          What the app remembers about each customer, kept separate for every customer.
        </p>
      </div>

      <div className="grid items-start gap-5 md:grid-cols-[19rem_minmax(0,1fr)]">
        <CustomerPicker
          customers={customers}
          loading={customersLoading}
          error={customersError}
          selectedId={selectedId}
          onSelect={selectCustomer}
          onRetry={() => {
            setCustomersLoading(true);
            setCustomersError(null);
            void loadCustomers();
          }}
        />

        <section aria-label="Customer memory" className="min-w-0 space-y-5">
          {!selected ? (
            <EmptyState
              icon={<IconBrain stroke={1.8} />}
              title="Pick a customer"
              description="Choose a customer to see what is remembered about them."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-display text-heading font-semibold text-ink">{selected.name}</h2>
                <Button
                  variant="primary"
                  loading={recalling}
                  onClick={() => void handleRecall()}
                >
                  What do you remember?
                </Button>
              </div>

              {recalling ? (
                <div aria-busy="true" className="space-y-3">
                  <p className="text-body text-ink/70">Recalling memory… this can take a few seconds.</p>
                  <Card>
                    <CardContent className="space-y-2 p-5">
                      <div className="h-4 w-1/3 animate-pulse rounded bg-mint-100 motion-reduce:animate-none" />
                      <div className="h-4 w-full animate-pulse rounded bg-mint-100/70 motion-reduce:animate-none" />
                      <div className="h-4 w-5/6 animate-pulse rounded bg-mint-100/70 motion-reduce:animate-none" />
                      <div className="h-4 w-2/3 animate-pulse rounded bg-mint-100/70 motion-reduce:animate-none" />
                    </CardContent>
                  </Card>
                </div>
              ) : recallError ? (
                <div role="alert" className="rounded-card border border-danger/30 bg-danger/5 px-4 py-4">
                  <p className="text-body font-medium text-ink">We could not recall memory.</p>
                  <p className="mt-1 text-body text-ink/80">{recallError.message}</p>
                  {recallError.requestId ? (
                    <p className="mt-1 text-caption text-ink/70">
                      Request ID: <span className="font-mono">{recallError.requestId}</span>
                    </p>
                  ) : null}
                  <Button variant="soft" className="mt-3" onClick={() => void handleRecall()}>
                    Try again
                  </Button>
                </div>
              ) : showResultForSelected && result ? (
                result.empty ? (
                  <EmptyState
                    icon={<IconBrain stroke={1.8} />}
                    title="Nothing remembered yet"
                    description={`We have no saved memory for ${selected.name}. Orders and payments in the khata are not used as memory.`}
                  />
                ) : (
                  <RecalledMemoryCard
                    heading={`Memory for ${selected.name}`}
                    lines={splitRecalledText(result.text)}
                  />
                )
              ) : (
                <p className="text-body text-ink/70">
                  Press “What do you remember?” to recall saved memory for {selected.name}.
                </p>
              )}

              <section aria-labelledby="memory-events-heading">
                <div className="flex items-center justify-between gap-3">
                  <h2 id="memory-events-heading" className="font-display text-heading font-semibold text-ink">
                    Memory saves
                  </h2>
                  <Button variant="ghost" size="sm" onClick={() => void loadProfileEvents(selected.id)}>
                    Refresh
                  </Button>
                </div>
                <Card className="mt-3">
                  <CardContent className="p-4">
                    {!profile ? (
                      <p className="text-body text-ink/70">Loading saves…</p>
                    ) : profile.memoryEvents.length === 0 ? (
                      <p className="text-body text-ink/70">No memory saves yet for this customer.</p>
                    ) : (
                      <ul className="space-y-3">
                        {profile.memoryEvents.map((event) => (
                          <li key={event.id} className="flex flex-wrap items-center gap-3">
                            <StatusBadge status={event.status} />
                            <span className="text-caption text-ink/70">
                              {event.createdAt.slice(0, 10)}
                              {event.orderId ? <> · order {event.orderId}</> : null}
                              {event.lastError ? <> · {event.lastError}</> : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </section>

              <Card className="border-danger/30">
                <CardContent className="space-y-3 p-4">
                  <h2 className="font-display text-heading font-semibold text-ink">Forget this customer</h2>
                  <p className="text-body text-ink/80">
                    Erase everything remembered about {selected.name}. Orders, payments and balances in the khata
                    stay.
                  </p>
                  <Button variant="destructive" onClick={() => setForgetOpen(true)}>
                    Forget this customer
                  </Button>
                </CardContent>
              </Card>
            </>
          )}
        </section>
      </div>

      <Dialog open={forgetOpen} onOpenChange={setForgetOpen}>
        <DialogContent variant="confirmation">
          <DialogHeader>
            <DialogTitle>Forget {selected?.name}?</DialogTitle>
            <DialogDescription>
              This erases what Geniffy remembers about {selected?.name}: saved order notes, payment notes and the
              due snapshot. It does not delete orders, payments or balances in the khata.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <p className="text-body text-ink/80">
              The next draft for {selected?.name} will start with nothing remembered. You cannot undo this.
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" disabled={forgetting} onClick={() => setForgetOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" loading={forgetting} onClick={() => void handleForget()}>
              Forget memory
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
