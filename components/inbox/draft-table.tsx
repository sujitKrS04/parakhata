"use client";

import { IconTrash } from "@tabler/icons-react";
import { Money } from "@/components/ui/money";
import { cn } from "@/components/utils";
import type { DraftItem, PriceChange } from "@/lib/types";

export function DraftTable({
  items,
  priceChanges,
  ledgerDuePaise,
  onQuantityChange,
  onRemove,
}: {
  items: DraftItem[];
  priceChanges: PriceChange[];
  ledgerDuePaise: number;
  onQuantityChange: (index: number, quantity: number) => void;
  onRemove: (index: number) => void;
}) {
  const previousByProduct = new Map(priceChanges.map((p) => [p.productId, p.previousPricePaise]));
  const hasPriceChanges = priceChanges.length > 0;
  const orderTotal = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);

  const gridCols = hasPriceChanges
    ? "sm:grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_7rem_7rem_7rem_2.75rem]"
    : "sm:grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_7rem_7rem_2.75rem]";

  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {/* Header (desktop/tablet) */}
      <div
        aria-hidden="true"
        className={cn(
          "hidden items-baseline gap-3 border-b border-line bg-surface-2/70 px-4 py-2.5 text-caption font-medium text-ink/70 sm:grid",
          gridCols,
        )}
      >
        <span>Item</span>
        <span className="text-right">Qty</span>
        <span>Unit</span>
        <span className="text-right">Price</span>
        {hasPriceChanges ? <span className="text-right">Was</span> : null}
        <span className="text-right">Total</span>
        <span />
      </div>

      <ul>
        {items.map((item, index) => {
          const previous = previousByProduct.get(item.productId);
          return (
            <li
              key={`${item.productId}-${index}`}
              className={cn(
                "grid grid-cols-[minmax(0,1fr)_5.5rem_2.75rem] items-center gap-x-3 gap-y-1 border-b border-line/70 px-4 py-3 last:border-b-0",
                hasPriceChanges
                  ? "sm:grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_7rem_7rem_7rem_2.75rem]"
                  : "sm:grid-cols-[minmax(0,1fr)_5.5rem_4.5rem_7rem_7rem_2.75rem]",
              )}
            >
              <div className="min-w-0">
                <p className="truncate text-body font-medium text-ink">{item.name}</p>
                <p className="text-caption text-ink/70 sm:hidden">
                  {item.unit} · <Money paise={item.unitPricePaise} animate={false} /> each
                  {previous !== undefined ? (
                    <>
                      {" · was "}
                      <span className="line-through">
                        <Money paise={previous} animate={false} />
                      </span>
                    </>
                  ) : null}
                </p>
              </div>

              <label className="flex items-center gap-2 sm:justify-end">
                <span className="sr-only">Quantity for {item.name}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  value={item.quantity}
                  onChange={(e) => {
                    const next = Number.parseInt(e.target.value, 10);
                    onQuantityChange(index, Number.isNaN(next) ? 0 : Math.max(0, next));
                  }}
                  className="min-h-11 w-20 rounded-control border border-line bg-surface px-2.5 text-right text-base tabular-nums text-ink focus-visible:outline-2 focus-visible:outline-primary sm:w-full"
                />
              </label>

              <span className="hidden text-body text-ink/80 sm:block">{item.unit}</span>

              <span className="hidden text-right text-body tabular-nums sm:block">
                <Money paise={item.unitPricePaise} animate={false} />
              </span>

              {hasPriceChanges ? (
                <span className="hidden text-right text-body tabular-nums text-ink/60 sm:block">
                  {previous !== undefined ? (
                    <span className="line-through">
                      <Money paise={previous} animate={false} />
                    </span>
                  ) : (
                    "—"
                  )}
                </span>
              ) : null}

              <span className="hidden text-right text-body font-medium tabular-nums sm:block">
                <Money paise={item.lineTotalPaise} animate={false} />
              </span>

              <span className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:justify-end">
                <span className="text-body font-medium tabular-nums sm:hidden">
                  <Money paise={item.lineTotalPaise} animate={false} />
                </span>
                <button
                  type="button"
                  onClick={() => onRemove(index)}
                  aria-label={`Remove ${item.name}`}
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink/70 transition-colors hover:bg-danger/10 hover:text-[#a93a26]"
                >
                  <IconTrash aria-hidden="true" className="size-5" stroke={1.8} />
                </button>
              </span>
            </li>
          );
        })}
      </ul>

      <dl className="space-y-1.5 border-t border-line bg-sand/60 px-4 py-3 text-body">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink/80">Already due</dt>
          <dd className="tabular-nums">
            <Money paise={ledgerDuePaise} animate={false} />
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink/80">This order</dt>
          <dd className="tabular-nums">
            <Money paise={orderTotal} animate={false} />
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-1.5 font-semibold">
          <dt>Due after this order</dt>
          <dd className="tabular-nums">
            <Money paise={ledgerDuePaise + orderTotal} animate={false} />
          </dd>
        </div>
      </dl>
    </div>
  );
}
