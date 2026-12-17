import type { ReactNode } from "react";
import { cn } from "@/components/utils";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <span
          aria-hidden="true"
          className="mb-4 flex size-12 items-center justify-center rounded-full bg-mint-100 text-primary-ink [&_svg]:size-6"
        >
          {icon}
        </span>
      ) : null}
      <h2 className="font-display text-heading font-semibold text-ink">{title}</h2>
      <p className="mt-2 max-w-[60ch] text-body text-ink/70">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
