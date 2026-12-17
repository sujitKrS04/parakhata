import { IconBrain } from "@tabler/icons-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function MemoryPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Memory</h1>
        <p className="mt-1 text-body text-ink/70">What the app remembers about each customer, kept separate for every customer.</p>
      </div>
      <EmptyState
        icon={<IconBrain stroke={1.8} />}
        title="Memory is per customer"
        description="Each customer has their own saved notes. Open a customer to see what is remembered about them."
      />
    </div>
  );
}
