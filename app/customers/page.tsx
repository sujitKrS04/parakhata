import { IconUsers } from "@tabler/icons-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function CustomersPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Customers</h1>
        <p className="mt-1 text-body text-ink/70">Everyone who buys from the shop, and what each person owes.</p>
      </div>
      <EmptyState
        icon={<IconUsers stroke={1.8} />}
        title="Your customer list is coming"
        description="Customers and their dues will appear here once the customer pages are built on the stub data."
      />
    </div>
  );
}
