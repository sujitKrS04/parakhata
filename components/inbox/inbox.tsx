"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { IconBrain, IconInbox } from "@tabler/icons-react";
import { ApiError, apiFetch } from "@/components/api";
import { CustomerPicker } from "@/components/inbox/customer-picker";
import { DraftTable } from "@/components/inbox/draft-table";
import { MemoryPoll } from "@/components/inbox/memory-poll";
import { MessageComposer } from "@/components/inbox/message-composer";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Money } from "@/components/ui/money";
import {
  RecalledMemoryCard,
  type RecalledMemoryLine,
} from "@/components/ui/recalled-memory-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { cn } from "@/components/utils";
import type {
  ConfirmDraftResponse,
  CustomerSummary,
  CustomersResponse,
  DraftItem,
  DraftResponse,
} from "@/lib/types";

type Phase =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "result" };

type ResultKind = "found" | "empty" | "syncing" | "error" | "clarification" | "pricechange";

/**
 * Split recalled text into readable lines without rewriting it: existing
 * line breaks and bullet lines become rows, overlong lines split at
 * sentence boundaries, words unchanged.
 */
function toRecalledLines(text: string): RecalledMemoryLine[] {
  const out: RecalledMemoryLine[] = [];
  for (const raw of text.split(/\n+/)) {
    const cleaned = raw.trim().replace(/^[-•]\s*/, "");
    if (!cleaned) continue;
    const date = cleaned.match(/\[(\d{4}-\d{2}-\d{2})\]/)?.[1] ?? "";
    const body = cleaned.replace(/^\[\d{4}-\d{2}-\d{2}\]\s*/, "");
    const pieces =
      body.length > 220 ? body.split(/(?<=[.!?])\s+(?=[A-Z0-9"])/) : [body];
    for (const [index, piece] of pieces.entries()) {
      const trimmed = piece.trim();
      if (!trimmed) continue;
      out.push({
        date: index === 0 ? date : "",
        text: trimmed,
        sourceTag: out.length === 0 ? "Memory" : undefined,
      });
    }
  }
  return out;
}

function resultKindOf(response: DraftResponse): ResultKind {
  if (response.recall.status === "error") return "error";
  if (response.recall.status === "empty") return "empty";
  if (response.recall.status === "syncing") return "syncing";
  if (response.draft?.clarification) return "clarification";
  if (response.draft && response.draft.priceChanges.length > 0) return "pricechange";
  return "found";
}

export function Inbox() {
  const [customers, setCustomers] = useState<CustomerSummary[] | null>(null);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [customersError, setCustomersError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [response, setResponse] = useState<DraftResponse | null>(null);
  const [items, setItems] = useState<DraftItem[]>([]);
  const [lastSentMessage, setLastSentMessage] = useState("");

  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ orderId: string; memoryEventId: string } | null>(null);

  const requestSeqRef = useRef(0);
  const confirmingRef = useRef(false);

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
    requestSeqRef.current += 1;
    confirmingRef.current = false;
    setSelectedId(id);
    setMessage("");
    setLastSentMessage("");
    setResponse(null);
    setItems([]);
    setPhase({ kind: "idle" });
    setConfirming(false);
    setConfirmError(null);
    setConfirmed(null);
  }, []);

  const sendDraft = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!selectedId || !trimmed) return;
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      setLastSentMessage(trimmed);
      setPhase({ kind: "loading" });
      setResponse(null);
      setItems([]);
      setConfirmError(null);
      setConfirmed(null);
      try {
        const data = await apiFetch<DraftResponse>("/api/drafts", {
          method: "POST",
          body: JSON.stringify({ customerId: selectedId, message: trimmed }),
        });
        if (requestSeqRef.current !== seq) return; // customer switched meanwhile
        setResponse(data);
        setItems(data.draft?.items.map((i) => ({ ...i })) ?? []);
        setPhase({ kind: "result" });
      } catch (err) {
        if (requestSeqRef.current !== seq) return;
        setPhase({
          kind: "error",
          message:
            err instanceof ApiError
              ? err.message
              : "We could not create the draft. Try again.",
        });
      }
    },
    [selectedId],
  );

  const handleQuantityChange = useCallback((index: number, quantity: number) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? { ...item, quantity, lineTotalPaise: quantity * item.unitPricePaise }
          : item,
      ),
    );
  }, []);

  const handleRemoveItem = useCallback((index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const handleConfirm = useCallback(async () => {
    if (confirmingRef.current || !response) return;
    const confirmItems = items
      .filter((i) => i.quantity > 0)
      .map((i) => ({ productId: i.productId, quantity: i.quantity }));
    if (confirmItems.length === 0) return;
    confirmingRef.current = true;
    setConfirming(true);
    setConfirmError(null);
    try {
      const data = await apiFetch<ConfirmDraftResponse>(
        `/api/drafts/${encodeURIComponent(response.draftId)}/confirm`,
        { method: "POST", body: JSON.stringify({ items: confirmItems }) },
      );
      setConfirmed({ orderId: data.orderId, memoryEventId: data.memoryEventId });
      setMessage("");
    } catch (err) {
      setConfirmError(
        err instanceof ApiError ? err.message : "We could not confirm this order. Try again.",
      );
    } finally {
      confirmingRef.current = false;
      setConfirming(false);
    }
  }, [items, response]);

  const resultKind = response ? resultKindOf(response) : null;
  const orderTotal = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Inbox</h1>
        <p className="mt-1 max-w-[65ch] text-body text-ink/70">
          Pick a customer, read their message, and turn it into an order.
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

        <section aria-label="Order inbox" className="min-w-0 space-y-5">
          {!selected ? (
            <EmptyState
              icon={<IconInbox stroke={1.8} />}
              title="Pick a customer to start"
              description="Choose who wrote in. Their saved memory and dues will appear here once you pick them."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="font-display text-heading font-semibold text-ink">{selected.name}</h2>
                <span className="text-body tabular-nums text-ink/80">
                  {selected.duePaise > 0 ? (
                    <>
                      <Money paise={selected.duePaise} animate={false} /> due
                    </>
                  ) : (
                    "Nothing due"
                  )}
                </span>
                {selected.lastOrderDate ? (
                  <span className="text-caption text-ink/70">Last order {selected.lastOrderDate}</span>
                ) : null}
              </div>

              <MessageComposer
                message={message}
                onMessageChange={setMessage}
                sending={phase.kind === "loading"}
                canSend
                onSend={(text) => void sendDraft(text)}
              />

              <div aria-live="polite" className="space-y-5">
                {lastSentMessage ? (
                  <div className="flex justify-end">
                    <p className="max-w-[85%] rounded-card rounded-br-md bg-mint-100 px-4 py-3 text-body text-ink">
                      {lastSentMessage}
                    </p>
                  </div>
                ) : null}

                {phase.kind === "loading" ? (
                  <div aria-busy="true" className="space-y-3">
                    <p className="text-body text-ink/70">Recalling memory and preparing the draft…</p>
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-14 animate-pulse rounded-card bg-mint-100/70 motion-reduce:animate-none"
                      />
                    ))}
                  </div>
                ) : null}

                {phase.kind === "error" ? (
                  <Card className="border-danger/30 bg-danger/5">
                    <CardContent className="space-y-3 p-5">
                      <p className="text-body font-medium text-ink">We could not create this draft.</p>
                      <p className="text-body text-ink/80">{phase.message}</p>
                      <Button variant="soft" onClick={() => void sendDraft(message)}>
                        Try again
                      </Button>
                    </CardContent>
                  </Card>
                ) : null}

                {phase.kind === "result" && response ? (
                  <>
                    {response.recall.text ? (
                      <RecalledMemoryCard
                        heading={`Recalled from memory: ${selected.name}`}
                        lines={toRecalledLines(response.recall.text)}
                      />
                    ) : null}

                    {resultKind === "empty" ? (
                      <EmptyState
                        icon={<IconBrain stroke={1.8} />}
                        title={`Nothing remembered for ${selected.name} yet`}
                        description="We have no saved notes for them. Ask what they need today, then type the order in the message box above."
                      />
                    ) : null}

                    {resultKind === "syncing" ? (
                      <Card>
                        <CardContent className="space-y-3 p-5">
                          <StatusBadge status="syncing" />
                          <p className="text-body text-ink/80">
                            Memory for {selected.name} is still being saved. Check again in a little while, or type
                            today&apos;s order now.
                          </p>
                          <Button variant="soft" onClick={() => void sendDraft(message)}>
                            Try again
                          </Button>
                        </CardContent>
                      </Card>
                    ) : null}

                    {resultKind === "error" ? (
                      <Card className="border-danger/30 bg-danger/5">
                        <CardContent className="space-y-3 p-5">
                          <p className="text-body font-medium text-ink">We could not recall memory for {selected.name}.</p>
                          {response.recall.requestId ? (
                            <p className="text-caption text-ink/70">
                              Request ID: <span className="font-mono">{response.recall.requestId}</span>
                            </p>
                          ) : null}
                          <p className="text-body text-ink/80">
                            Nothing was guessed from old orders. Try again, or ask {selected.name} what they need today.
                          </p>
                          <Button variant="soft" onClick={() => void sendDraft(message)}>
                            Try again
                          </Button>
                        </CardContent>
                      </Card>
                    ) : null}

                    {resultKind === "clarification" && response.draft?.clarification ? (
                      <div
                        role="status"
                        className="rounded-card border border-due/40 bg-due-soft px-4 py-3 text-body text-ink"
                      >
                        <span className="font-medium">One thing to check: </span>
                        {response.draft.clarification}
                      </div>
                    ) : null}

                    {resultKind === "pricechange" && response.draft ? (
                      <div
                        role="status"
                        className="rounded-card border border-due/40 bg-due-soft px-4 py-3 text-body text-ink"
                      >
                        <span className="font-medium">Price changed since last time. </span>
                        {response.draft.priceChanges.map((p) => (
                          <span key={p.productId}>
                            {p.name} was <Money paise={p.previousPricePaise} animate={false} />, now{" "}
                            <Money paise={p.currentPricePaise} animate={false} />.{" "}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {confirmed ? (
                      <Card className="border-mint-200 bg-surface-2/60">
                        <CardContent className="space-y-3 p-5">
                          <h3 className="font-display text-heading font-semibold text-ink">Order confirmed</h3>
                          <p className="text-caption text-ink/70">Order {confirmed.orderId}</p>
                          <MemoryPoll
                            key={confirmed.memoryEventId}
                            memoryEventId={confirmed.memoryEventId}
                          />
                        </CardContent>
                      </Card>
                    ) : response.draft && items.length > 0 && !response.draft.clarification ? (
                      <div className="space-y-3">
                        <DraftTable
                          items={items}
                          priceChanges={response.draft.priceChanges}
                          ledgerDuePaise={response.ledger.duePaise}
                          onQuantityChange={handleQuantityChange}
                          onRemove={handleRemoveItem}
                        />
                        {confirmError ? (
                          <p
                            role="alert"
                            className="rounded-control bg-danger/10 px-3 py-2.5 text-body font-medium text-[#a93a26]"
                          >
                            {confirmError}
                          </p>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            variant="primary"
                            loading={confirming}
                            disabled={orderTotal <= 0}
                            onClick={() => void handleConfirm()}
                          >
                            Confirm order
                          </Button>
                          <span className="text-caption text-ink/70">
                            Check the items and quantities before confirming.
                          </span>
                        </div>
                      </div>
                    ) : null}

                    {resultKind === "clarification" && response.draft?.clarification ? (
                      <p className="text-body text-ink/70">
                        Answer this in the message box above, then create the draft again. Confirming is paused
                        until the order is clear.
                      </p>
                    ) : null}
                  </>
                ) : null}

                {phase.kind === "idle" ? (
                  <p className={cn("text-body text-ink/70")}>
                    Send a message to recall what we know about {selected.name} and prepare the draft.
                  </p>
                ) : null}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
