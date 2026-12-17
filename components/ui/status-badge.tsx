"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { MemoryEventStatus } from "@/lib/types";
import { cn } from "@/components/utils";

const STATUS_TEXT: Record<MemoryEventStatus, string> = {
  pending: "Waiting to sync",
  syncing: "Syncing",
  ready: "In memory",
  failed: "Not saved",
};

function Tick() {
  const reduceMotion = useReducedMotion();
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className="size-3.5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <motion.path
        d="M2.5 6.5 L5 9 L9.5 3"
        initial={{ pathLength: reduceMotion ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: reduceMotion ? 0 : 0.6, ease: "easeOut" }}
      />
    </svg>
  );
}

export function StatusBadge({
  status,
  retryAction,
  className,
}: {
  status: MemoryEventStatus;
  /** Rendered after the pill text, for failed state (for example a Retry button). */
  retryAction?: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)} role="status">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-caption font-medium",
          status === "pending" && "border-due/40 bg-due-soft text-ink",
          status === "syncing" && "border-mint-200 bg-mint-100 text-primary-ink",
          status === "ready" && "border-mint-200 bg-surface-2 text-primary-ink",
          status === "failed" && "border-danger/30 bg-danger/10 text-[#a93a26]",
        )}
      >
        {status === "pending" && (
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-due" />
        )}
        {status === "syncing" && (
          <span aria-hidden="true" className="relative flex size-2.5 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mint-400 opacity-60 motion-reduce:animate-none" />
            <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
          </span>
        )}
        {status === "ready" && <Tick />}
        {status === "failed" && (
          <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />
        )}
        {STATUS_TEXT[status]}
      </span>
      {status === "failed" && retryAction ? <span>{retryAction}</span> : null}
    </span>
  );
}
