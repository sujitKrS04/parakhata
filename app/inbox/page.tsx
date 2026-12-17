import { IconInbox } from "@tabler/icons-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function InboxPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Inbox</h1>
        <p className="mt-1 text-body text-ink/70">Messages from customers, ready to turn into orders.</p>
      </div>
      <EmptyState
        icon={<IconInbox stroke={1.8} />}
        title="Nothing new yet"
        description="Customer messages will appear here. When someone writes in, you can turn the message into an order from here."
      />
    </div>
  );
}
