/**
 * Shared API contract between Member A (routes) and Member B (UI).
 * Money is always integer paise; every money field name ends in Paise.
 * Dates are ISO date or datetime strings.
 */

export type RecallStatus = "found" | "empty" | "syncing" | "error";

export interface Recall {
  status: RecallStatus;
  text?: string;
  /** Geniffy X-Request-ID when status is "error". */
  requestId?: string;
}

export type MemoryEventStatus = "pending" | "syncing" | "ready" | "failed";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

// ------------------------------------------------------------------ catalogue
export interface Product {
  id: string;
  name: string;
  packSize: string;
  /** Price of one pack, in paise. */
  pricePaise: number;
}

export interface CatalogueResponse {
  products: Product[];
}

// ----------------------------------------------------------------- customers
export interface Customer {
  id: string;
  name: string;
  phone?: string;
}

export interface CustomerSummary extends Customer {
  /** Amount the customer owes the shop, in paise. */
  duePaise: number;
  lastOrderDate?: string | null;
}

export interface CustomersResponse {
  customers: CustomerSummary[];
}

export interface OrderItem {
  productId: string;
  name: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface Order {
  id: string;
  customerId: string;
  date: string;
  items: OrderItem[];
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  deliveryDate?: string | null;
  status?: "confirmed" | "delivered";
  deliveredAt?: string | null;
}

export interface Payment {
  id: string;
  customerId: string;
  orderId?: string | null;
  amountPaise: number;
  method?: string;
  idempotencyKey?: string;
  date: string;
}

export type PromiseStatus = "open" | "done" | "dropped";

export type PromiseKind = "delivery" | "payment";

export interface PromiseItem {
  id: string;
  customerId: string;
  customerName?: string;
  text: string;
  dueDate: string;
  status: PromiseStatus;
  kind?: PromiseKind;
  amountPaise?: number | null;
  orderId?: string | null;
}

/** One khata row. Running balance is what the customer owes after this row. */
export interface LedgerRow {
  date: string;
  description: string;
  debitPaise: number;
  creditPaise: number;
  runningBalancePaise: number;
}

export interface CustomerBalance {
  totalOrdersPaise: number;
  totalPaymentsPaise: number;
  duePaise: number;
}

export interface MemoryEvent {
  id: string;
  customerId: string;
  orderId?: string | null;
  status: MemoryEventStatus;
  /** Geniffy source id (string). */
  sourceId?: string | null;
  /** Geniffy memory id (numeric; differs from sourceId). Null until learned. */
  memoryId?: number | null;
  attempts: number;
  lastError?: string | null;
  requestId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerProfile {
  customer: Customer;
  balance: CustomerBalance;
  ledger: LedgerRow[];
  orders: Order[];
  payments: Payment[];
  promises: PromiseItem[];
  memoryEvents: MemoryEvent[];
}

// --------------------------------------------------------------------- auth
export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  ok: true;
}

export interface LogoutResponse {
  ok: true;
}

// -------------------------------------------------------------------- drafts
export interface CreateDraftRequest {
  customerId: string;
  message: string;
}

export interface DraftItem {
  productId: string;
  name: string;
  quantity: number;
  unit: string;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface PriceChange {
  productId: string;
  name: string;
  previousPricePaise: number;
  currentPricePaise: number;
}

export interface Draft {
  items: DraftItem[];
  totalPaise: number;
  priceChanges: PriceChange[];
  clarification?: string;
}

export interface DraftResponse {
  draftId: string;
  recall: Recall;
  draft?: Draft;
  /** Non-blocking warnings (for example a recalled due that disagrees with the ledger). */
  warnings?: string[];
  ledger: {
    duePaise: number;
  };
}

export interface ConfirmDraftItem {
  productId: string;
  quantity: number;
}

export interface ConfirmDraftRequest {
  items: ConfirmDraftItem[];
}

export interface ConfirmDraftResponse {
  orderId: string;
  memoryEventId: string;
  memoryStatus: MemoryEventStatus;
}

// --------------------------------------------------------------- memory events
export type MemoryEventResponse = MemoryEvent;

// ------------------------------------------------------------------ payments
export interface CreatePaymentRequest {
  customerId: string;
  amountPaise: number;
  orderId?: string;
  idempotencyKey: string;
  method?: string;
}

export interface CreatePaymentResponse {
  paymentId: string;
  customerId: string;
  amountPaise: number;
  /** Ledger due for this customer after this payment, in paise. */
  dueAfterPaise: number;
  idempotencyKey: string;
  method?: string | null;
  /** True when this idempotency key was already recorded (not charged twice). */
  duplicate: boolean;
  /** Snapshot memory_event id for this payment; poll it for the save status. */
  memoryEventId: string;
}

// ------------------------------------------------------------------ promises
export interface CreatePromiseRequest {
  customerId: string;
  kind: PromiseKind;
  dueDate: string;
  amountPaise?: number;
  orderId?: string;
  /** Optional free text; otherwise derived from kind, amount and order. */
  text?: string;
  /** Replaying the same key returns the original promise and creates nothing new. */
  idempotencyKey?: string;
}

export interface DeliverOrderResponse {
  orderId: string;
  customerId: string;
  status: "delivered";
  deliveredAt: string;
}

export interface CreatePromiseResponse {
  promise: PromiseItem;
  /** Memory event id for this promise save; poll it for the save status. */
  memoryEventId: string;
}

export interface ReminderResponse {
  text: string;
  /** Exact ledger due (paise) the text was verified against. */
  amountPaise: number;
}

// --------------------------------------------------------------------- daily
export interface DeliveryItem {
  orderId: string;
  customerId: string;
  customerName: string;
  description: string;
  deliveryDate: string;
}

export interface CollectionItem {
  customerId: string;
  customerName: string;
  duePaise: number;
  orderId?: string | null;
}

export interface DailyResponse {
  deliveries: DeliveryItem[];
  collections: CollectionItem[];
  promisesDue: PromiseItem[];
}

// ------------------------------------------------------------ customer memory
export interface MemorySnippet {
  memoryId: number;
  text: string;
  status: string;
  sourceId?: string | null;
}

export interface CustomerMemoryResponse {
  customerId: string;
  /** Prompt-ready context text. When empty is true, text says nothing is stored yet. */
  text: string;
  empty: boolean;
  memories: MemorySnippet[];
}

export interface ForgetCustomerResponse {
  customerId: string;
  forgotten: true;
}
