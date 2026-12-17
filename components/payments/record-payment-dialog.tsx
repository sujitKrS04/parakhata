"use client";

import { useRef, useState, type FormEvent } from "react";
import { ApiError, apiFetch } from "@/components/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Money } from "@/components/ui/money";
import { Select } from "@/components/ui/select";
import type { CreatePaymentResponse } from "@/lib/types";

export interface PaymentCustomer {
  id: string;
  name: string;
  duePaise: number;
}

function rupeesToPaise(value: string): number {
  const rupees = Number(value.replaceAll(",", "").trim());
  return Number.isFinite(rupees) ? Math.round(rupees * 100) : NaN;
}

function paiseToRupeesInput(paise: number): string {
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}

/**
 * Record payment dialog. The parent generates one idempotency key when the
 * dialog is opened (and remounts this component per key), so retries and
 * double clicks reuse it and never pay twice. Amount is entered in rupees
 * and converted to integer paise before sending.
 */
export function RecordPaymentDialog({
  customer,
  idempotencyKey,
  open,
  onOpenChange,
  onSuccess,
}: {
  customer: PaymentCustomer;
  idempotencyKey: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: (payment: CreatePaymentResponse) => void;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const todayText = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date());

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    const amountPaise = rupeesToPaise(amount);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setError("Enter an amount above Rs 0.");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const payment = await apiFetch<CreatePaymentResponse>("/api/payments", {
        method: "POST",
        body: JSON.stringify({
          customerId: customer.id,
          amountPaise,
          idempotencyKey,
          method,
        }),
      });
      onSuccess(payment);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "We could not record this payment. Try again.",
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
            <DialogTitle>Record payment</DialogTitle>
            <DialogDescription>
              Money received from {customer.name}. Due now:{" "}
              <Money paise={customer.duePaise} animate={false} />.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4">
            <div>
              <label htmlFor="pay-amount" className="mb-1.5 block text-label font-medium text-ink">
                Amount received (Rs)
              </label>
              <Input
                id="pay-amount"
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
                autoComplete="off"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  disabled={submitting}
                  onClick={() => setAmount(paiseToRupeesInput(customer.duePaise))}
                >
                  Pay all
                </Button>
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  disabled={submitting}
                  onClick={() => setAmount(paiseToRupeesInput(Math.floor(customer.duePaise / 2)))}
                >
                  Half
                </Button>
              </div>
            </div>

            <div>
              <label htmlFor="pay-method" className="mb-1.5 block text-label font-medium text-ink">
                Method
              </label>
              <Select
                id="pay-method"
                aria-label="Payment method"
                value={method}
                onValueChange={(v) => setMethod(v)}
                options={[
                  { value: "cash", label: "Cash" },
                  { value: "upi", label: "UPI" },
                  { value: "card", label: "Card" },
                ]}
              />
            </div>

            <p className="text-caption text-ink/70">
              Date: <time className="tabular-nums">{todayText}</time>
            </p>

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
            <Button type="submit" variant="primary" loading={submitting}>
              Record payment
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
