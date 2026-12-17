/**
 * Seed synthetic demo data. Idempotent: safe to re-run (fixed ids, upserts,
 * INSERT OR IGNORE for orders/payments). Refuses to run when
 * NODE_ENV=production unless --force is passed.
 * Usage: npm run db:seed [-- --force]
 * Uses TURSO_DATABASE_URL when set, otherwise a local file DB (file:local.db).
 */
import { closeDb, transaction } from "../lib/db";
import { balanceFor } from "../lib/calculations";

export const SEED_DEMO_SHOP_NAME = "Para Grocery";
export const SEED_SECOND_SHOP_ID = "S002";
export const SEED_SECOND_SHOP_NAME = "Corner Store Test Shop";

export function seedDemoShopId(): string {
  return process.env.SEED_DEMO_SHOP_ID?.trim() || "S001";
}

/** Local YYYY-MM-DD for today plus offset days (no UTC shift near midnight). */
function dateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

interface ProductSeed {
  id: string;
  name: string;
  packSize: string;
  pricePaise: number;
}

interface CustomerSeed {
  id: string;
  name: string;
  phone: string;
}

interface OrderSeed {
  id: string;
  customerId: string;
  date: string;
  deliveryDate: string | null;
  items: Array<{ productId: string; quantity: number }>;
  paidPaise: number;
  payment?: { id: string; amountPaise: number; method: string; idempotencyKey: string; date: string };
}

const DEMO_PRODUCTS: ProductSeed[] = [
  { id: "P001", name: "Basmati Rice", packSize: "1 kg", pricePaise: 6000 },
  { id: "P002", name: "Wheat Atta", packSize: "1 kg", pricePaise: 4000 },
  { id: "P003", name: "Mustard Oil", packSize: "1 L", pricePaise: 21000 },
  { id: "P004", name: "Sugar", packSize: "1 kg", pricePaise: 4800 },
  { id: "P005", name: "Eggs", packSize: "12 pcs", pricePaise: 9000 },
  { id: "P006", name: "Paneer", packSize: "500 g", pricePaise: 11000 },
  { id: "P007", name: "Toor Dal", packSize: "1 kg", pricePaise: 13500 },
  { id: "P008", name: "Milk", packSize: "1 L", pricePaise: 6500 },
];

const SECOND_SHOP_PRODUCTS: ProductSeed[] = [
  { id: "P001", name: "Sugar", packSize: "1 kg", pricePaise: 4600 },
  { id: "P002", name: "Milk", packSize: "1 L", pricePaise: 6000 },
  { id: "P003", name: "Eggs", packSize: "12 pcs", pricePaise: 8800 },
];

const DEMO_CUSTOMERS: CustomerSeed[] = [
  { id: "C001", name: "Rahul", phone: "9812345678" },
  { id: "C002", name: "Priya", phone: "9898765432" },
  { id: "C003", name: "Amit", phone: "9811112222" },
  { id: "C004", name: "Riya", phone: "9833334444" },
];

export interface SeedSummary {
  demoShopId: string;
  secondShopId: string;
  demoCustomerIds: string[];
  secondShopCustomerId: string;
  rahulTotalPaise: number;
  rahulPaidPaise: number;
  rahulDuePaise: number;
}

export async function seedDatabase(): Promise<SeedSummary> {
  const demoShopId = seedDemoShopId();
  const today = dateOffset(0);
  const createdAt = `${today}T09:00:00.000Z`;

  // Rahul's order must total Rs 900 at catalogue pack prices:
  // 6 x Rs 60 (rice 1 kg) + 3 x Rs 40 (atta 1 kg) + 2 x Rs 210 (mustard oil 1 L) = Rs 900.
  const demoOrders: OrderSeed[] = [
    {
      id: "ord_seed_rahul_1",
      customerId: "C001",
      date: dateOffset(-8),
      deliveryDate: dateOffset(-7),
      items: [
        { productId: "P001", quantity: 6 },
        { productId: "P002", quantity: 3 },
        { productId: "P003", quantity: 2 },
      ],
      paidPaise: 45000,
      payment: {
        id: "pay_seed_rahul_1",
        amountPaise: 45000,
        method: "cash",
        idempotencyKey: "seed-rahul-pay-1",
        date: dateOffset(-8),
      },
    },
    {
      id: "ord_seed_priya_1",
      customerId: "C002",
      date: dateOffset(-6),
      deliveryDate: dateOffset(-5),
      items: [
        { productId: "P005", quantity: 2 },
        { productId: "P006", quantity: 2 },
      ],
      paidPaise: 0,
    },
    {
      id: "ord_seed_amit_1",
      customerId: "C003",
      date: dateOffset(-3),
      deliveryDate: dateOffset(-2),
      items: [
        { productId: "P007", quantity: 2 },
        { productId: "P004", quantity: 2 },
      ],
      paidPaise: 36600,
      payment: {
        id: "pay_seed_amit_1",
        amountPaise: 36600,
        method: "upi",
        idempotencyKey: "seed-amit-pay-1",
        date: dateOffset(-3),
      },
    },
    {
      id: "ord_seed_riya_1",
      customerId: "C004",
      date: dateOffset(-1),
      deliveryDate: today,
      items: [
        { productId: "P008", quantity: 3 },
        { productId: "P002", quantity: 2 },
      ],
      paidPaise: 15000,
      payment: {
        id: "pay_seed_riya_1",
        amountPaise: 15000,
        method: "cash",
        idempotencyKey: "seed-riya-pay-1",
        date: dateOffset(-1),
      },
    },
  ];

  const priceOf = new Map(DEMO_PRODUCTS.map((p) => [p.id, p.pricePaise]));
  const nameOf = new Map(DEMO_PRODUCTS.map((p) => [p.id, p.name]));
  const packOf = new Map(DEMO_PRODUCTS.map((p) => [p.id, p.packSize]));

  await transaction(async (tx) => {
    for (const [shopId, shopName] of [
      [demoShopId, SEED_DEMO_SHOP_NAME],
      [SEED_SECOND_SHOP_ID, SEED_SECOND_SHOP_NAME],
    ] as const) {
      await tx.execute({
        sql: `INSERT INTO shops (id, name, created_at) VALUES (?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
        args: [shopId, shopName, createdAt],
      });
    }

    for (const product of DEMO_PRODUCTS) {
      await tx.execute({
        sql: `INSERT INTO products (shop_id, id, name, pack_size, price_paise) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(shop_id, id) DO UPDATE SET name = excluded.name, pack_size = excluded.pack_size, price_paise = excluded.price_paise`,
        args: [demoShopId, product.id, product.name, product.packSize, product.pricePaise],
      });
    }
    for (const product of SECOND_SHOP_PRODUCTS) {
      await tx.execute({
        sql: `INSERT INTO products (shop_id, id, name, pack_size, price_paise) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(shop_id, id) DO UPDATE SET name = excluded.name, pack_size = excluded.pack_size, price_paise = excluded.price_paise`,
        args: [SEED_SECOND_SHOP_ID, product.id, product.name, product.packSize, product.pricePaise],
      });
    }

    const insertCustomer = async (shopId: string, c: CustomerSeed) => {
      await tx.execute({
        sql: `INSERT INTO customers (shop_id, id, name, phone, created_at) VALUES (?, ?, ?, ?, ?)
              ON CONFLICT(shop_id, id) DO UPDATE SET name = excluded.name, phone = excluded.phone`,
        args: [shopId, c.id, c.name, c.phone, createdAt],
      });
    };
    for (const customer of DEMO_CUSTOMERS) await insertCustomer(demoShopId, customer);
    await insertCustomer(SEED_SECOND_SHOP_ID, {
      id: "C101",
      name: "Kiran",
      phone: "9844445555",
    });

    for (const order of demoOrders) {
      const totalPaise = order.items.reduce(
        (sum, i) => sum + (priceOf.get(i.productId) ?? 0) * i.quantity,
        0,
      );
      await tx.execute({
        sql: `INSERT OR IGNORE INTO orders (id, shop_id, customer_id, order_date, total_paise, delivery_date, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`,
        args: [order.id, demoShopId, order.customerId, order.date, totalPaise, order.deliveryDate, `${order.date}T09:00:00.000Z`],
      });
      for (const item of order.items) {
        const unitPrice = priceOf.get(item.productId) ?? 0;
        await tx.execute({
          sql: `INSERT OR IGNORE INTO order_items (id, shop_id, order_id, product_id, name, quantity, unit, unit_price_paise, line_total_paise)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            `${order.id}_${item.productId}`,
            demoShopId,
            order.id,
            item.productId,
            nameOf.get(item.productId) ?? item.productId,
            item.quantity,
            packOf.get(item.productId) ?? "",
            unitPrice,
            unitPrice * item.quantity,
          ],
        });
      }
      if (order.payment) {
        await tx.execute({
          sql: `INSERT OR IGNORE INTO payments (id, shop_id, customer_id, order_id, amount_paise, method, idempotency_key, paid_date, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [
            order.payment.id,
            demoShopId,
            order.customerId,
            order.id,
            order.payment.amountPaise,
            order.payment.method,
            order.payment.idempotencyKey,
            order.payment.date,
            `${order.payment.date}T10:00:00.000Z`,
          ],
        });
      }
    }
  });

  const rahul = await balanceFor(demoShopId, "C001");
  return {
    demoShopId,
    secondShopId: SEED_SECOND_SHOP_ID,
    demoCustomerIds: DEMO_CUSTOMERS.map((c) => c.id),
    secondShopCustomerId: "C101",
    rahulTotalPaise: rahul.totalOrdersPaise,
    rahulPaidPaise: rahul.totalPaymentsPaise,
    rahulDuePaise: rahul.duePaise,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === new URL(`file://${process.argv[1].replaceAll("\\", "/")}`).href;

if (isMain) {
  const force = process.argv.includes("--force");
  if (process.env.NODE_ENV === "production" && !force) {
    console.error("Refusing to seed in production without --force.");
    process.exit(1);
  }
  seedDatabase()
    .then(async (summary) => {
      console.log(`seeded demo shop ${summary.demoShopId} (${SEED_DEMO_SHOP_NAME})`);
      console.log(`seeded second shop ${summary.secondShopId} (${SEED_SECOND_SHOP_NAME})`);
      console.log(`demo customers: ${summary.demoCustomerIds.join(", ")}`);
      console.log(
        `Rahul (C001): total Rs ${summary.rahulTotalPaise / 100}, paid Rs ${summary.rahulPaidPaise / 100}, due Rs ${summary.rahulDuePaise / 100}`,
      );
      await closeDb();
    })
    .catch(async (err: unknown) => {
      console.error("seed failed:", err instanceof Error ? err.message : String(err));
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
