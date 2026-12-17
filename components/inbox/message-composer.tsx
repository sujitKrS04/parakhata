"use client";

import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export type DraftScenario = "found" | "empty" | "syncing" | "error" | "clarification" | "pricechange";

const QUICK_MESSAGES = ["Same as last time", "Same as last week, plus 2 kg atta"] as const;

export function MessageComposer({
  message,
  onMessageChange,
  scenario,
  onScenarioChange,
  memorySaveFails,
  onMemorySaveFailsChange,
  sending,
  canSend,
  onSend,
}: {
  message: string;
  onMessageChange: (value: string) => void;
  scenario: DraftScenario;
  onScenarioChange: (value: DraftScenario) => void;
  memorySaveFails: boolean;
  onMemorySaveFailsChange: (value: boolean) => void;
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

      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <Button
          type="button"
          variant="primary"
          disabled={!canSend}
          loading={sending}
          onClick={() => onSend(message)}
        >
          Create draft
        </Button>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-line bg-surface-2/60 px-3 py-2">
          <label htmlFor="inbox-scenario" className="text-caption font-medium text-ink">
            Testing: pretend the memory answer is
          </label>
          <Select
            id="inbox-scenario"
            aria-label="Testing scenario"
            value={scenario}
            onValueChange={(v) => onScenarioChange(v as DraftScenario)}
            options={[
              { value: "found", label: "Found" },
              { value: "empty", label: "Empty" },
              { value: "syncing", label: "Syncing" },
              { value: "error", label: "Error" },
              { value: "clarification", label: "Clarification" },
              { value: "pricechange", label: "Price change" },
            ]}
            selectSize="sm"
          />
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-caption font-medium text-ink">
            <input
              type="checkbox"
              checked={memorySaveFails}
              onChange={(e) => onMemorySaveFailsChange(e.target.checked)}
              className="size-4 accent-[var(--primary)]"
            />
            Pretend the memory save fails
          </label>
        </div>
      </div>
    </div>
  );
}
