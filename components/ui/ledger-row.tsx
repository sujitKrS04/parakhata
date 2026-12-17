import type { LedgerRow as LedgerRowData } from "@/lib/types";
import { Money } from "@/components/ui/money";
import { cn } from "@/components/utils";

const GRID =
  "grid-cols-[4.25rem_minmax(0,1fr)_auto] sm:grid-cols-[5.5rem_minmax(0,1fr)_6.5rem_6.5rem_7.5rem]";

export function LedgerHeader({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "grid items-baseline gap-x-3 border-b border-ink/15 pb-2 text-caption font-medium text-ink/70",
        GRID,
        className,
      )}
    >
      <span>Date</span>
      <span>Item</span>
      <span className="hidden text-right sm:block">Debit</span>
      <span className="hidden text-right sm:block">Credit</span>
      <span className="text-right">Balance</span>
    </div>
  );
}

/**
 * One khata ledger row in the sand, ruled-notebook style.
 * Columns: Date | Item | Debit | Credit | Balance (stacked balance on mobile).
 */
export function LedgerRow({
  row,
  className,
}: {
  row: LedgerRowData;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid items-baseline gap-x-3 rounded-sm bg-sand/70 px-2 py-2.5",
        "border-b border-[color-mix(in_srgb,var(--sand)_62%,var(--ink)_38%)]",
        GRID,
        className,
      )}
    >
      <span className="text-caption tabular-nums text-ink/80">{row.date}</span>
      <span className="min-w-0 break-words text-body text-ink">{row.description}</span>
      <span className="hidden text-right text-body tabular-nums text-ink sm:block">
        {row.debitPaise > 0 ? <Money paise={row.debitPaise} animate={false} /> : "—"}
      </span>
      <span className="hidden text-right text-body tabular-nums text-ink sm:block">
        {row.creditPaise > 0 ? <Money paise={row.creditPaise} animate={false} /> : "—"}
      </span>
      <span className="text-right text-body font-medium tabular-nums text-ink">
        <Money paise={row.runningBalancePaise} animate={false} />
      </span>
      {/* Mobile second line: debit/credit folded under the description */}
      <span className="col-span-3 flex gap-4 text-caption text-ink/70 sm:hidden">
        {row.debitPaise > 0 ? (
          <span>
            Debit <Money paise={row.debitPaise} animate={false} />
          </span>
        ) : null}
        {row.creditPaise > 0 ? (
          <span>
            Credit <Money paise={row.creditPaise} animate={false} />
          </span>
        ) : null}
      </span>
    </div>
  );
}
