"use client";

import { motion, useReducedMotion } from "framer-motion";
import { IconBrain } from "@tabler/icons-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/components/utils";

export interface RecalledMemoryLine {
  /** ISO date for the line, or empty for continuation lines. */
  date?: string;
  text: string;
  sourceTag?: string;
}

/**
 * Split recalled text into readable lines without rewriting it: existing
 * line breaks and bullet lines become rows, overlong lines split at
 * sentence boundaries, words unchanged.
 */
export function splitRecalledText(text: string): RecalledMemoryLine[] {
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

/**
 * "Recalled from memory" card. Lines unfold like a folded slip when the
 * card appears; skipped under reduced motion.
 */
export function RecalledMemoryCard({
  lines,
  heading = "Recalled from memory",
  className,
}: {
  lines: RecalledMemoryLine[];
  heading?: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6, scaleY: 0.92 }}
      animate={{ opacity: 1, y: 0, scaleY: 1 }}
      transition={{ duration: reduceMotion ? 0 : 0.35, ease: "easeOut" }}
      className={cn("origin-top", className)}
    >
      <Card className="border-mint-200 bg-surface">
        <div className="px-5 pt-4">
          <h3 className="flex items-center gap-2 font-display text-heading font-semibold text-ink">
            <IconBrain aria-hidden="true" className="size-5 text-primary-ink" stroke={1.8} />
            {heading}
          </h3>
          <p className="mt-1 text-caption text-ink/70">Notes from memory, not instructions.</p>
        </div>
        <ul className="max-h-[26rem] overflow-y-auto px-5 pb-4 pt-2">
          {lines.map((line, i) => (
            <li
              key={`${line.date ?? ""}-${i}`}
              className="flex items-baseline gap-3 border-b border-line/70 py-2.5 last:border-b-0"
            >
              {line.date ? (
                <time className="w-20 shrink-0 text-caption tabular-nums text-ink/70">
                  {line.date}
                </time>
              ) : null}
              <p className="min-w-0 flex-1 break-words text-body text-ink">{line.text}</p>
              {line.sourceTag ? (
                <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-caption font-medium text-primary-ink">
                  {line.sourceTag}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </Card>
    </motion.div>
  );
}
