"use client";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const QUICK_MESSAGES = ["Same as last time", "Same as last week, plus 2 kg atta"] as const;

export function MessageComposer({
  message,
  onMessageChange,
  sending,
  canSend,
  onSend,
}: {
  message: string;
  onMessageChange: (value: string) => void;
  sending: boolean;
  canSend: boolean;
  onSend: (text: string) => void;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2" aria-label="Quick messages">
        {QUICK_MESSAGES.map((chip) => (
          <Button
            key={chip}
            type="button"
            variant="soft"
            size="sm"
            disabled={!canSend || sending}
            onClick={() => onSend(chip)}
          >
            {chip}
          </Button>
        ))}
      </div>

      <div>
        <label htmlFor="inbox-message" className="mb-1.5 block text-label font-medium text-ink">
          Message from the customer
        </label>
        <Textarea
          id="inbox-message"
          value={message}
          onChange={(e) => onMessageChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend && !sending) onSend(message);
            }
          }}
          placeholder="Type what the customer asked for"
          minRows={2}
          autoResize
        />
        <p className="mt-1.5 text-caption text-ink/70">Press Enter to create the draft. Shift and Enter adds a new line.</p>
      </div>

      <Button
        type="button"
        variant="primary"
        disabled={!canSend}
        loading={sending}
        onClick={() => onSend(message)}
      >
        Create draft
      </Button>
    </div>
  );
}
