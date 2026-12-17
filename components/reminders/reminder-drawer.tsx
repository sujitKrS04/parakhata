"use client";

import { useCallback, useEffect, useState } from "react";
import { ApiError, apiFetch } from "@/components/api";
import { Button } from "@/components/ui/button";
import { Money } from "@/components/ui/money";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useToastManager } from "@/components/ui/toast";
import type { ReminderResponse } from "@/lib/types";

interface ReminderError {
  message: string;
  requestId?: string;
}

/**
 * Reminder drawer: fetches the server-drafted reminder for a customer and
 * shows it verbatim with the exact ledger due. Nothing is sent automatically.
 * Mount only while open (per-open state). Rate-limit/timeout errors show the
 * server message with its request id and a Try again button.
 */
export function ReminderDrawer({
  customer,
  duePaise,
  open,
  onOpenChange,
}: {
  customer: { id: string; name: string };
  duePaise: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ReminderError | null>(null);
  const toastManager = useToastManager();

  const fetchReminder = useCallback(async () => {
    try {
      const data = await apiFetch<ReminderResponse>(
        `/api/customers/${encodeURIComponent(customer.id)}/reminder`,
      );
      setError(null);
      setText(data.text);
    } catch (err) {
      setText(null);
      if (err instanceof ApiError) {
        setError({ message: err.message, requestId: err.requestId });
      } else {
        setError({ message: "We could not prepare this reminder. Try again." });
      }
    } finally {
      setLoading(false);
    }
  }, [customer.id]);

  useEffect(() => {
    let cancelled = false;
    apiFetch<ReminderResponse>(`/api/customers/${encodeURIComponent(customer.id)}/reminder`)
      .then((data) => {
        if (cancelled) return;
        setError(null);
        setText(data.text);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setText(null);
        if (err instanceof ApiError) {
          setError({ message: err.message, requestId: err.requestId });
        } else {
          setError({ message: "We could not prepare this reminder. Try again." });
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [customer.id]);

  async function handleCopy() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toastManager.add({
        title: "Reminder copied",
        description: "Paste it into your message app to send it.",
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Copy didn't work",
        description: "Long-press the message text to copy it yourself.",
        type: "error",
      });
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-[min(28rem,100vw)]" accessibilityTitle="Reminder message">
        <SheetHeader>
          <SheetTitle>Reminder for {customer.name}</SheetTitle>
        </SheetHeader>
        <SheetBody className="space-y-4">
          <p className="text-body text-ink/80">
            Due now:{" "}
            <span className="font-semibold tabular-nums">
              <Money paise={duePaise} animate={false} />
            </span>
          </p>

          {loading ? (
            <div aria-busy="true" className="space-y-2">
              <span className="sr-only">Preparing the reminder…</span>
              <div className="h-24 animate-pulse rounded-card bg-mint-100/70 motion-reduce:animate-none" />
            </div>
          ) : error ? (
            <div role="alert" className="space-y-3 rounded-card border border-danger/30 bg-danger/5 px-4 py-3">
              <p className="text-body font-medium text-ink">We could not prepare this reminder.</p>
              <p className="text-body text-ink/80">{error.message}</p>
              {error.requestId ? (
                <p className="text-caption text-ink/70">
                  Request ID: <span className="font-mono">{error.requestId}</span>
                </p>
              ) : null}
              <Button
                variant="soft"
                onClick={() => {
                  setLoading(true);
                  setError(null);
                  void fetchReminder();
                }}
              >
                Try again
              </Button>
            </div>
          ) : text ? (
            <div className="rounded-card border border-line bg-sand/70 px-4 py-3">
              <p className="whitespace-pre-wrap break-words text-body text-ink">{text}</p>
            </div>
          ) : null}

          <p className="text-caption text-ink/70">Nothing is sent automatically. Copy the message and send it yourself.</p>
        </SheetBody>
        <SheetFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button variant="primary" disabled={!text || loading} onClick={() => void handleCopy()}>
            Copy message
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
