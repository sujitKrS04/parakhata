-- ParaKhata schema (Phase 2A). SQLite/libSQL syntax.
-- Money is integer paise. Orders and payments are append-only in app code.
-- Every table carries shop_id; every app query filters by the session shop.

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  shop_id TEXT NOT NULL REFERENCES shops(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (shop_id, id),
  UNIQUE (shop_id, phone)
);

CREATE TABLE IF NOT EXISTS products (
  shop_id TEXT NOT NULL REFERENCES shops(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  pack_size TEXT NOT NULL,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  PRIMARY KEY (shop_id, id)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_date TEXT NOT NULL,
  total_paise INTEGER NOT NULL CHECK (total_paise > 0),
  delivery_date TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed'
    CHECK (status IN ('confirmed', 'delivered')),
  delivered_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL,
  name TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0),
  FOREIGN KEY (shop_id, product_id) REFERENCES products(shop_id, id)
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  paid_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);

CREATE TABLE IF NOT EXISTS promises (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  text TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'done', 'dropped')),
  kind TEXT NOT NULL DEFAULT 'payment'
    CHECK (kind IN ('delivery', 'payment')),
  amount_paise INTEGER CHECK (amount_paise IS NULL OR amount_paise > 0),
  order_id TEXT REFERENCES orders(id),
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);

CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  message TEXT NOT NULL,
  items_json TEXT,
  total_paise INTEGER CHECK (total_paise IS NULL OR total_paise >= 0),
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'confirmed', 'discarded')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);

CREATE TABLE IF NOT EXISTS memory_events (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_id TEXT REFERENCES orders(id),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'syncing', 'ready', 'failed')),
  geniffy_source_id TEXT,
  geniffy_memory_id INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (shop_id, customer_id) REFERENCES customers(shop_id, id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customers_shop ON customers(shop_id);
CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);
CREATE INDEX IF NOT EXISTS idx_orders_shop_customer ON orders(shop_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_order_items_shop_order ON order_items(shop_id, order_id);
CREATE INDEX IF NOT EXISTS idx_payments_shop_customer ON payments(shop_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_promises_shop_customer ON promises(shop_id, customer_id, status, due_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_promises_idempotency_key ON promises(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_drafts_shop_customer ON drafts(shop_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_memory_events_shop_customer ON memory_events(shop_id, customer_id, status);
