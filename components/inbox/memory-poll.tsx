"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/components/api";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import type { MemoryEvent } from "@/lib/types";

const BACKOFF_MS = [0, 800, 1500, 2500, 3000];

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Polls one memory event with backoff until it is ready or failed.
 * Shows the truthful StatusBadge; Retry re-queues a failed save.
 */
export function MemoryPoll({
  memoryEventId,
  onSettled,
}: {
  memoryEventId: string;
  /** Called once when polling reaches ready or failed. */
  onSettled?: () => void;
}) {
  const [event, setEvent] = useState<MemoryEvent | null>(null);
  const [cycle, setCycle] = useState(0);
  const [retrying, setRetrying] = useState(false);
  const [pollError, setPollError] = useState<string | null>(null);
  const cancelledRef = useRef(false);
  const settledRef = useRef(false);
  const onSettledRef = useRef(onSettled);

  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    cancelledRef.current = false;
    let attempt = 0;

    async function poll() {
      settledRef.current = false;
      while (!cancelledRef.current) {
        const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)] ?? 3000;
        if (delay > 0) await sleep(delay);
        if (cancelledRef.current) return;
        attempt += 1;
        try {
          const next = await apiFetch<MemoryEvent>(
            `/api/memory-events/${encodeURIComponent(memoryEventId)}`,
          );
          if (cancelledRef.current) return;
          setEvent(next);
          setPollError(null);
          if (next.status === "ready" || next.status === "failed") {
            if (!settledRef.current) {
              settledRef.current = true;
              onSettledRef.current?.();
            }
            return;
          }
        } catch {
          if (cancelledRef.current) return;
          setPollError("We could not check the save status. Try again.");
          return;
        }
      }
    }

    void poll();
    return () => {
      cancelledRef.current = true;
    };
  }, [memoryEventId, cycle]);

  const handleRetry = useCallback(async () => {
    setRetrying(true);
    try {
      const retried = await apiFetch<MemoryEvent>(
        `/api/memory-events/${encodeURIComponent(memoryEventId)}/retry`,
        { method: "POST" },
      );
      setEvent(retried);
      setPollError(null);
      setCycle((c) => c + 1);
    } catch {
      setPollError("We could not retry the save. Try again.");
    } finally {
      setRetrying(false);
    }
  }, [memoryEventId]);

  const status = event?.status ?? "pending";

  return (
    <div aria-live="polite" className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge
          status={status}
          retryAction={
            status === "failed" ? (
              <Button size="sm" variant="soft" onClick={handleRetry} loading={retrying}>
                Retry
              </Button>
            ) : undefined
          }
        />
        <span className="text-caption text-ink/70">
          {status === "ready" && "The order is saved and remembered for next time."}
          {status === "failed" && "The order is saved, but remembering it did not work."}
          {(status === "pending" || status === "syncing") && "Saving the order to memory…"}
        </span>
      </div>
      {event?.lastError ? (
        <p className="text-caption text-[#a93a26]">{event.lastError}</p>
      ) : null}
      {pollError ? (
        <p className="flex flex-wrap items-center gap-2 text-body text-[#a93a26]">
          {pollError}
          <Button size="sm" variant="soft" onClick={() => setCycle((c) => c + 1)}>
            Try again
          </Button>
        </p>
      ) : null}
    </div>
  );
}
