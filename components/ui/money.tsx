"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "framer-motion";
import { cn } from "@/components/utils";

/** Integer paise to rupees text, Indian digit grouping: 45000 -> "Rs 450". */
export function formatPaise(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const rupees = Math.abs(paise) / 100;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
  return `${sign}Rs ${formatted}`;
}

/**
 * Money display: paise in, rupees out, tabular numerals.
 * Counts up on mount and animates between values when paise changes
 * (for example the due dropping after a payment). Skipped under reduced motion.
 */
export function Money({
  paise,
  animate: shouldAnimate = true,
  className,
}: {
  paise: number;
  animate?: boolean;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const animateValue = shouldAnimate && !reduceMotion;
  const [display, setDisplay] = useState(animateValue ? 0 : paise);
  const previousRef = useRef(0);

  useEffect(() => {
    if (!animateValue) {
      previousRef.current = paise;
      return;
    }
    const from = previousRef.current;
    previousRef.current = paise;
    const controls = animate(from, paise, {
      duration: 0.6,
      ease: "easeOut",
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [paise, animateValue]);

  const shownPaise = animateValue ? display : paise;

  return (
    <span className={cn("tabular-nums", className)} aria-label={formatPaise(paise)}>
      <span aria-hidden="true">{formatPaise(shownPaise)}</span>
    </span>
  );
}
