"use client";

import type { ReactNode } from "react";
import { IconInbox } from "@tabler/icons-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { LedgerHeader, LedgerRow } from "@/components/ui/ledger-row";
import { Money } from "@/components/ui/money";
import { RecalledMemoryCard } from "@/components/ui/recalled-memory-card";
import { Select } from "@/components/ui/select";
import { StatusBadge } from "@/components/ui/status-badge";
import { useToastManager } from "@/components/ui/toast";
import type { LedgerRow as LedgerRowData } from "@/lib/types";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`sg-${title.replaceAll(" ", "-").toLowerCase()}`}>
      <h2
        id={`sg-${title.replaceAll(" ", "-").toLowerCase()}`}
        className="font-display text-title font-semibold text-ink"
      >
        {title}
      </h2>
      <Card className="mt-3">
        <CardContent className="p-5">{children}</CardContent>
      </Card>
    </section>
  );
}

function ToastDemos() {
  const manager = useToastManager();
  return (
    <div className="flex flex-wrap gap-3">
      <Button
        variant="soft"
        onClick={() =>
          manager.add({ title: "Payment saved", description: "Rs 450 received from Rahul.", type: "success" })
        }
      >
        Success toast
      </Button>
      <Button
        variant="soft"
        onClick={() =>
          manager.add({ title: "Memory is syncing", description: "We will keep it ready for the next order.", type: "info" })
        }
      >
        Info toast
      </Button>
      <Button
        variant="soft"
        onClick={() =>
          manager.add({ title: "We could not save this", description: "Check your connection and try again.", type: "error" })
        }
      >
        Error toast
      </Button>
    </div>
  );
}

const SAMPLE_LEDGER: LedgerRowData[] = [
  {
    date: "2026-12-13",
    description: "Order ord_1: rice, atta, mustard oil",
    debitPaise: 90000,
    creditPaise: 0,
    runningBalancePaise: 90000,
  },
  {
    date: "2026-12-13",
    description: "Payment pay_1, cash",
    debitPaise: 0,
    creditPaise: 45000,
    runningBalancePaise: 45000,
  },
  {
    date: "2026-12-20",
    description: "Payment later this week",
    debitPaise: 0,
    creditPaise: 20000,
    runningBalancePaise: 25000,
  },
];

export default function StyleguidePage() {
  return (
    <div className="space-y-10">
      <div>
        <h1 className="font-display text-title font-semibold text-ink">Styleguide</h1>
        <p className="mt-1 max-w-[65ch] text-body text-ink/70">
          Every shared piece in every state, built on Wensity primitives with Mint Breeze tokens.
        </p>
      </div>

      <Section title="Type">
        <div className="space-y-3">
          <p className="font-display text-title font-semibold">Title: Bricolage Grotesque, 20px</p>
          <p className="font-display text-heading font-semibold">Heading: card and section headings</p>
          <p className="text-body">Body: DM Sans for reading. Rahul owes Rs 450 from the 13 December order.</p>
          <p className="text-label font-medium">Label: buttons, inputs and tabs</p>
          <p className="text-caption text-ink/70">Caption: helper text and dates in tabular numerals, 13 Dec 2026.</p>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary button</Button>
          <Button variant="soft">Soft button</Button>
          <Button variant="ghost">Ghost button</Button>
          <Button variant="destructive">Delete note</Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button size="sm">Small button</Button>
          <Button size="lg">Large button</Button>
          <Button loading>Signing you in…</Button>
          <Button disabled>Disabled button</Button>
        </div>
      </Section>

      <Section title="Badge">
        <div className="flex flex-wrap gap-2">
          <Badge tone="neutral">Neutral</Badge>
          <Badge tone="mint">In memory</Badge>
          <Badge tone="due">Collect today</Badge>
          <Badge tone="danger">Overdue</Badge>
          <Badge tone="success" dot>
            Paid
          </Badge>
        </div>
      </Section>

      <Section title="Forms">
        <div className="grid max-w-md gap-4">
          <div>
            <label htmlFor="sg-name" className="mb-1.5 block text-label font-medium text-ink">
              Customer name
            </label>
            <Input id="sg-name" defaultValue="Rahul" hint="As written in the khata." />
          </div>
          <div>
            <label htmlFor="sg-pack" className="mb-1.5 block text-label font-medium text-ink">
              Item pack
            </label>
            <Select
              id="sg-pack"
              aria-label="Item pack"
              defaultValue="P001"
              options={[
                { value: "P001", label: "Basmati Rice, 1 kg" },
                { value: "P002", label: "Wheat Atta, 1 kg" },
                { value: "P003", label: "Mustard Oil, 1 L" },
              ]}
            />
          </div>
          <div>
            <label htmlFor="sg-error" className="mb-1.5 block text-label font-medium text-ink">
              Password
            </label>
            <Input
              id="sg-error"
              type="password"
              defaultValue="short"
              error="Use at least 8 characters."
            />
          </div>
        </div>
      </Section>

      <Section title="Dialog and Toast">
        <div className="flex flex-wrap gap-3">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="soft">Open dialog</Button>
            </DialogTrigger>
            <DialogContent variant="confirmation">
              <DialogHeader>
                <DialogTitle>Delete this note?</DialogTitle>
                <DialogDescription>
                  This removes the note for everyone at the shop. You cannot undo this.
                </DialogDescription>
              </DialogHeader>
              <DialogBody>
                <p className="text-body text-ink/80">
                  The order itself stays in the khata. Only the saved memory note is removed.
                </p>
              </DialogBody>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="ghost">Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="destructive">Delete note</Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <ToastDemos />
        </div>
      </Section>

      <Section title="Status badges">
        <div className="flex flex-wrap items-center gap-4">
          <StatusBadge status="pending" />
          <StatusBadge status="syncing" />
          <StatusBadge status="ready" />
          <StatusBadge status="failed" retryAction={<Button size="sm" variant="soft">Retry</Button>} />
        </div>
        <p className="mt-3 text-caption text-ink/70">
          Memory sync states for one customer. Ready draws its tick in; syncing pulses softly.
        </p>
      </Section>

      <Section title="Money">
        <dl className="grid max-w-md gap-2 text-body">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label font-medium text-ink/70">Due, counts up</dt>
            <dd className="text-heading font-semibold">
              <Money paise={45000} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label font-medium text-ink/70">Order total</dt>
            <dd>
              <Money paise={90000} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label font-medium text-ink/70">With paise</dt>
            <dd>
              <Money paise={45050} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label font-medium text-ink/70">Advance held</dt>
            <dd>
              <Money paise={-5000} />
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-label font-medium text-ink/70">Nothing due</dt>
            <dd>
              <Money paise={0} />
            </dd>
          </div>
        </dl>
      </Section>

      <Section title="Empty state">
        <EmptyState
          icon={<IconInbox stroke={1.8} />}
          title="No messages yet"
          description="Customer messages will appear here. When someone writes in, you can turn the message into an order."
          action={
            <Button asChild>
              <a href="/inbox">Open Inbox</a>
            </Button>
          }
        />
      </Section>

      <Section title="Khata ledger">
        <Card className="border-line bg-surface p-4 shadow-none">
          <LedgerHeader />
          <div className="mt-1 space-y-1">
            {SAMPLE_LEDGER.map((row) => (
              <LedgerRow key={`${row.date}-${row.description}`} row={row} />
            ))}
          </div>
        </Card>
      </Section>

      <Section title="Recalled memory">
        <RecalledMemoryCard
          lines={[
            {
              date: "2026-12-13",
              text: "Rahul ordered 2 kg rice and 1 litre mustard oil.",
              sourceTag: "Order",
            },
            {
              date: "2026-12-13",
              text: "Rahul still owes Rs 450 on that order.",
              sourceTag: "Payment",
            },
            {
              date: "2026-12-20",
              text: "Rahul paid Rs 200. Rs 250 is now due.",
              sourceTag: "Payment",
            },
          ]}
        />
      </Section>

      <Section title="Card">
        <Card>
          <CardHeader>
            <CardTitle>Rahul</CardTitle>
            <CardDescription>Customer since December 2026. Usually pays half on the day.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-body">Order ord_1: rice, atta and mustard oil for Rs 900.</p>
          </CardContent>
          <CardFooter>
            <p className="text-body font-medium">
              Due <Money paise={45000} animate={false} />
            </p>
          </CardFooter>
        </Card>
      </Section>
    </div>
  );
}
