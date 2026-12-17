import { IconCalendarEvent } from "@tabler/icons-react";
import { EmptyState } from "@/components/ui/empty-state";

export default function TodayPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Today</h1>
        <p className="mt-1 text-body text-ink/70">Deliveries to send, dues to collect, promises due today.</p>
      </div>
      <EmptyState
        icon={<IconCalendarEvent stroke={1.8} />}
        title="Today starts here"
        description="Today's deliveries, collections and promises will appear here in the next phase."
      />
    </div>
  );
}
