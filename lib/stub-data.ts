/**
 * STUB mock data for Phase 1A-2. Replace in Phase 2/3/4/5 as each route
 * moves to Turso/Geniffy. Synthetic data only. All money is integer paise.
 */
import type {
  CatalogueResponse,
  Customer,
  CustomerProfile,
  CustomerSummary,
  DailyResponse,
  LedgerRow,
  MemoryEvent,
  Order,
  OrderItem,
  Payment,
  Product,
  PromiseItem,
} from "./types";

export const STUB_CATALOGUE: CatalogueResponse = {
  products: [
    { id: "P001", name: "Basmati Rice", packSize: "1 kg", pricePaise: 6000 },
    { id: "P002", name: "Wheat Atta", packSize: "1 kg", pricePaise: 4000 },
    { id: "P003", name: "Mustard Oil", packSize: "1 L", pricePaise: 21000 },
    { id: "P004", name: "Sugar", packSize: "1 kg", pricePaise: 4800 },
    { id: "P005", name: "Eggs", packSize: "12 pcs", pricePaise: 9000 },
    { id: "P006", name: "Paneer", packSize: "500 g", pricePaise: 11000 },
    { id: "P007", name: "Toor Dal", packSize: "1 kg", pricePaise: 13500 },
    { id: "P008", name: "Milk", packSize: "1 L", pricePaise: 6500 },
  ],
};

const productById = new Map(STUB_CATALOGUE.products.map((p) => [p.id, p]));

export function getStubProduct(id: string): Product | undefined {
  return productById.get(id);
}

function item(productId: string, quantity: number): OrderItem {
  const product = productById.get(productId);
  if (!product) throw new Error(`unknown stub product ${productId}`);
  return {
    productId,
    name: product.name,
    quantity,
    unit: product.packSize,
    unitPricePaise: product.pricePaise,
    lineTotalPaise: product.pricePaise * quantity,
  };
}

function order(
  id: string,
  customerId: string,
  date: string,
  items: OrderItem[],
  paidPaise: number,
  deliveryDate: string | null,
): Order {
  const totalPaise = items.reduce((sum, i) => sum + i.lineTotalPaise, 0);
  return {
    id,
    customerId,
    date,
    items,
    totalPaise,
    paidPaise,
    duePaise: totalPaise - paidPaise,
    deliveryDate,
  };
}

interface StubCustomerRecord {
  customer: Customer;
  orders: Order[];
  payments: Payment[];
  promises: PromiseItem[];
  memoryEvents: MemoryEvent[];
}

const rahulOrder = order(
  "ord_1",
  "C001",
  "2026-12-13",
  [item("P001", 6), item("P002", 3), item("P003", 2)],
  45000,
  "2026-12-14",
);
const priyaOrder = order(
  "ord_2",
  "C002",
  "2026-12-15",
  [item("P005", 2), item("P006", 2)],
  0,
  "2026-12-16",
);
const amitOrder = order(
  "ord_3",
  "C003",
  "2026-12-16",
  [item("P007", 2), item("P004", 2)],
  36600,
  "2026-12-17",
);
const riyaOrder = order(
  "ord_4",
  "C004",
  "2026-12-17",
  [item("P008", 3), item("P002", 2)],
  15000,
  "2026-12-18",
);

function memoryEvent(
  id: string,
  customerId: string,
  orderId: string,
  memoryId: number,
): MemoryEvent {
  return {
    id,
    customerId,
    orderId,
    status: "ready",
    sourceId: `src_${id}`,
    memoryId,
    attempts: 1,
    lastError: null,
    requestId: null,
    createdAt: "2026-12-13T10:00:00+05:30",
    updatedAt: "2026-12-13T10:01:00+05:30",
  };
}

const RECORDS: Record<string, StubCustomerRecord> = {
  C001: {
    customer: { id: "C001", name: "Rahul", phone: "9812345678" },
    orders: [rahulOrder],
    payments: [
      {
        id: "pay_1",
        customerId: "C001",
        orderId: "ord_1",
        amountPaise: 45000,
        method: "cash",
        idempotencyKey: "stub-pay-rahul-1",
        date: "2026-12-13",
      },
    ],
    promises: [
      {
        id: "prom_1",
        customerId: "C001",
        customerName: "Rahul",
        text: "Collect Rs 450 dues",
        dueDate: "2026-12-17",
        status: "open",
      },
    ],
    memoryEvents: [memoryEvent("mem_1", "C001", "ord_1", 21001)],
  },
  C002: {
    customer: { id: "C002", name: "Priya", phone: "9898765432" },
    orders: [priyaOrder],
    payments: [],
    promises: [
      {
        id: "prom_2",
        customerId: "C002",
        customerName: "Priya",
        text: "Deliver paneer on Sunday",
        dueDate: "2026-12-20",
        status: "open",
      },
    ],
    memoryEvents: [memoryEvent("mem_2", "C002", "ord_2", 21002)],
  },
  C003: {
    customer: { id: "C003", name: "Amit", phone: "9811112222" },
    orders: [amitOrder],
    payments: [
      {
        id: "pay_3",
        customerId: "C003",
        orderId: "ord_3",
        amountPaise: 36600,
        method: "upi",
        idempotencyKey: "stub-pay-amit-1",
        date: "2026-12-16",
      },
    ],
    promises: [],
    memoryEvents: [memoryEvent("mem_3", "C003", "ord_3", 21003)],
  },
  C004: {
    customer: { id: "C004", name: "Riya", phone: "9833334444" },
    orders: [riyaOrder],
    payments: [
      {
        id: "pay_4",
        customerId: "C004",
        orderId: "ord_4",
        amountPaise: 15000,
        method: "cash",
        idempotencyKey: "stub-pay-riya-1",
        date: "2026-12-17",
      },
    ],
    promises: [
      {
        id: "prom_3",
        customerId: "C004",
        customerName: "Riya",
        text: "Remind about the milk subscription",
        dueDate: "2026-12-17",
        status: "open",
      },
    ],
    memoryEvents: [memoryEvent("mem_4", "C004", "ord_4", 21004)],
  },
};

function balanceOf(record: StubCustomerRecord) {
  const totalOrdersPaise = record.orders.reduce((s, o) => s + o.totalPaise, 0);
  const totalPaymentsPaise = record.payments.reduce((s, p) => s + p.amountPaise, 0);
  return { totalOrdersPaise, totalPaymentsPaise, duePaise: totalOrdersPaise - totalPaymentsPaise };
}

function ledgerOf(record: StubCustomerRecord): LedgerRow[] {
  const rows: Array<Omit<LedgerRow, "runningBalancePaise">> = [
    ...record.orders.map((o) => ({
      date: o.date,
      description: `Order ${o.id}`,
      debitPaise: o.totalPaise,
      creditPaise: 0,
    })),
    ...record.payments.map((p) => ({
      date: p.date,
      description: `Payment ${p.id}`,
      debitPaise: 0,
      creditPaise: p.amountPaise,
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));

  let running = 0;
  return rows.map((row) => {
    running += row.debitPaise - row.creditPaise;
    return { ...row, runningBalancePaise: running };
  });
}

export function getStubCustomerIds(): string[] {
  return Object.keys(RECORDS);
}

export function getStubCustomerSummary(id: string): CustomerSummary | null {
  const record = RECORDS[id];
  if (!record) return null;
  return {
    ...record.customer,
    duePaise: balanceOf(record).duePaise,
    lastOrderDate: record.orders[record.orders.length - 1]?.date ?? null,
  };
}

export function listStubCustomerSummaries(): CustomerSummary[] {
  return getStubCustomerIds()
    .map((id) => getStubCustomerSummary(id))
    .filter((s): s is CustomerSummary => s !== null);
}

export function getStubProfile(id: string): CustomerProfile | null {
  const record = RECORDS[id];
  if (!record) return null;
  return {
    customer: record.customer,
    balance: balanceOf(record),
    ledger: ledgerOf(record),
    orders: record.orders,
    payments: record.payments,
    promises: record.promises,
    memoryEvents: record.memoryEvents,
  };
}

export function getStubDuePaise(id: string): number | null {
  const profile = getStubProfile(id);
  return profile ? profile.balance.duePaise : null;
}

export function getStubReminderText(id: string): string | null {
  const record = RECORDS[id];
  if (!record) return null;
  const { duePaise } = balanceOf(record);
  const name = record.customer.name;
  if (duePaise <= 0) {
    return `${name}, nothing is due. Thank you!`;
  }
  const rupees = Math.round(duePaise / 100);
  return `${name}, Rs ${rupees} is still due. Please pay when you can.`;
}

export function getStubDaily(): DailyResponse {
  const collections = listStubCustomerSummaries()
    .filter((c) => c.duePaise > 0)
    .map((c) => ({
      customerId: c.id,
      customerName: c.name,
      duePaise: c.duePaise,
      orderId: RECORDS[c.id]?.orders[0]?.id ?? null,
    }));

  const deliveries = Object.values(RECORDS).flatMap((record) =>
    record.orders
      .filter((o) => o.deliveryDate === "2026-12-17")
      .map((o) => ({
        orderId: o.id,
        customerId: record.customer.id,
        customerName: record.customer.name,
        description: o.items.map((i) => `${i.quantity} x ${i.name}`).join(", "),
        deliveryDate: o.deliveryDate as string,
      })),
  );

  const promisesDue = Object.values(RECORDS)
    .flatMap((r) => r.promises)
    .filter((p) => p.status === "open" && p.dueDate <= "2026-12-17");

  return { deliveries, collections, promisesDue };
}
