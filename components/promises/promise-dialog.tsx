"use client";

import { useRef, useState, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/components/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { CreatePromiseResponse, PromiseItem, PromiseKind } from "@/lib/types";

export interface PromiseCustomer {
  id: string;
  name: string;
}

function todayLocal(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Add-promise dialog. Amount is entered in rupees and sent as integer paise.
 * The parent remounts this dialog per open (keyed by a fresh key), so fields
 * start clean each time; retries inside one open re-send the same form.
 */
export function PromiseDialog({
  customers,
  preselectedCustomerId,
  open,
  onOpenChange,
  onSuccess,
}: {
  customers: PromiseCustomer[];
  preselectedCustomerId?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (promise: PromiseItem) => void;
}) {
  const [customerId, setCustomerId] = useState(preselectedCustomerId ?? customers[0]?.id ?? "");
  const [kind, setKind] = useState<PromiseKind>("payment");
  const [dueDate, setDueDate] = useState(todayLocal());
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    if (!customerId) {
      setError("Pick a customer first.");
      return;
    }
    if (!dueDate) {
      setError("Pick the due date.");
      return;
    }
    let amountPaise: number | undefined;
    if (kind === "payment" && amount.trim() !== "") {
      const rupees = Number(amount.replaceAll(",", "").trim());
      amountPaise = Number.isFinite(rupees) ? Math.round(rupees * 100) : NaN;
      if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
        setError("Enter an amount above Rs 0, or leave it blank.");
        return;
      }
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const data = await apiFetch<CreatePromiseResponse>("/api/promises", {
        method: "POST",
        body: JSON.stringify({
          customerId,
          kind,
          dueDate,
          ...(amountPaise !== undefined ? { amountPaise } : {}),
          ...(note.trim() ? { text: note.trim() } : {}),
        }),
      });
      onSuccess(data.promise);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "We could not save this promise. Try again.",
      );
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && submitting) return;
        onOpenChange(next);
      }}
    >
      <DialogContent variant="form">
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>Add a promise</DialogTitle>
          </DialogHeader>
          <DialogBody className="space-y-4">
            {preselectedCustomerId ? null : (
              <div>
                <label htmlFor="promise-customer" className="mb-1.5 block text-label font-medium text-ink">
                  Customer
                </label>
                <Select
                  id="promise-customer"
                  aria-label="Customer"
                  value={customerId}
                  onValueChange={setCustomerId}
                  options={customers.map((c) => ({ value: c.id, label: `${c.name} (${c.id})` }))}
                />
              </div>
            )}

            <div>
              <label htmlFor="promise-kind" className="mb-1.5 block text-label font-medium text-ink">
                Kind
              </label>
              <Select
                id="promise-kind"
                aria-label="Promise kind"
                value={kind}
                onValueChange={(v) => setKind(v as PromiseKind)}
                options={[
                  { value: "payment", label: "Payment" },
                  { value: "delivery", label: "Delivery" },
                ]}
              />
            </div>

            <div>
              <label htmlFor="promise-date" className="mb-1.5 block text-label font-medium text-ink">
                Due date
              </label>
              <Input
                id="promise-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>

            {kind === "payment" ? (
              <div>
                <label htmlFor="promise-amount" className="mb-1.5 block text-label font-medium text-ink">
                  Amount (Rs, optional)
                </label>
                <Input
                  id="promise-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                  autoComplete="off"
                />
              </div>
            ) : null}

            <div>
              <label htmlFor="promise-note" className="mb-1.5 block text-label font-medium text-ink">
                Note (optional)
              </label>
              <Textarea
                id="promise-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Anything to add?"
                minRows={2}
                autoResize
              />
            </div>

            {error ? (
              <p
                role="alert"
                className="rounded-control bg-danger/10 px-3 py-2.5 text-body font-medium text-[#a93a26]"
              >
                {error}
              </p>
            ) : null}
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={submitting} disabled={!customerId}>
              Save promise
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
