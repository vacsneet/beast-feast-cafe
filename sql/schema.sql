-- Beast Feast Café — Neon PostgreSQL Schema (BRD v1.0)

-- 1. Access Control
CREATE TABLE IF NOT EXISTS app_users (
  id SERIAL PRIMARY KEY,
  label TEXT NOT NULL,                 -- 'Owner' or 'Cafe Associate'
  role TEXT NOT NULL UNIQUE CHECK (role IN ('owner', 'staff')),
  pin_hash TEXT NOT NULL,              -- scrypt salt:hash, never plain text
  active BOOLEAN DEFAULT TRUE
);

-- 2. Owner Ledger Accounts
CREATE TABLE IF NOT EXISTS ledger_accounts (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,           -- Default: 'Personal Account', 'Business Account'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Owner <-> Cafe Offset Ledger
CREATE TABLE IF NOT EXISTS owner_ledger (
  id SERIAL PRIMARY KEY,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  direction TEXT NOT NULL CHECK (direction IN ('personal_to_cafe', 'cafe_to_personal')),
  account_id INT REFERENCES ledger_accounts(id),
  amount NUMERIC(10,2) NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Daily Petty Cash
CREATE TABLE IF NOT EXISTS petty_cash (
  id SERIAL PRIMARY KEY,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  item_name TEXT NOT NULL,             -- Indexed for fast autocomplete
  amount NUMERIC(10,2) NOT NULL,
  entered_by_role TEXT NOT NULL,       -- 'Owner' or 'Cafe Associate'
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Inventory Categories (Optional grouping for stock items)
CREATE TABLE IF NOT EXISTS inventory_categories (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Master Inventory
CREATE TABLE IF NOT EXISTS inventory_master (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  unit TEXT NOT NULL,                  -- 'g', 'ml', 'pcs', 'pack', 'kg', 'l'
  category TEXT,                       -- Optional category name
  current_stock NUMERIC(12,2) NOT NULL DEFAULT 0,
  reorder_level NUMERIC(12,2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Safe migrations for existing installations
ALTER TABLE inventory_master ADD COLUMN IF NOT EXISTS category TEXT;

-- 7. Recipes / Bill of Materials (BOM)
-- Supports multiple ingredients per menu item AND optional/untracked ingredients
-- (ingredient_id may be NULL until the raw item is added to inventory_master)
CREATE TABLE IF NOT EXISTS recipes (
  id SERIAL PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('pos', 'zomato')),
  external_item_name TEXT NOT NULL,    -- Exact name from POS or Zomato file
  ingredient_id INT REFERENCES inventory_master(id) ON DELETE SET NULL,
  ingredient_name TEXT,                -- Raw ingredient name (persists even if untracked)
  unit TEXT,                           -- 'g', 'ml', 'pcs', 'pack', 'kg', 'l'
  qty_per_unit NUMERIC(10,2) NOT NULL  -- e.g., 6.5 for averaged Zomato Momos
);

-- Safe migrations for existing installations
ALTER TABLE recipes ALTER COLUMN ingredient_id DROP NOT NULL;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS ingredient_name TEXT;
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS unit TEXT;

-- Backfill ingredient_name and unit on any pre-existing rows
UPDATE recipes r
SET ingredient_name = COALESCE(r.ingredient_name, i.name),
    unit = COALESCE(r.unit, i.unit)
FROM inventory_master i
WHERE r.ingredient_id = i.id
  AND (r.ingredient_name IS NULL OR r.unit IS NULL);

-- Change FK from ON DELETE CASCADE to ON DELETE SET NULL so deleting an inventory item
-- keeps the recipe ingredient intact as "untracked"
DO $$
DECLARE
  fk_name TEXT;
BEGIN
  SELECT conname INTO fk_name
  FROM pg_constraint
  WHERE conrelid = 'recipes'::regclass
    AND contype = 'f'
    AND confrelid = 'inventory_master'::regclass
  LIMIT 1;
  IF fk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE recipes DROP CONSTRAINT %I', fk_name);
  END IF;
  ALTER TABLE recipes
    ADD CONSTRAINT recipes_ingredient_id_fkey
    FOREIGN KEY (ingredient_id) REFERENCES inventory_master(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

-- Drop old constraint requiring NOT NULL ingredient_id
DO $$
DECLARE
  uq_name TEXT;
BEGIN
  SELECT conname INTO uq_name
  FROM pg_constraint
  WHERE conrelid = 'recipes'::regclass
    AND contype = 'u'
    AND pg_get_constraintdef(oid) LIKE '%ingredient_id%'
  LIMIT 1;
  IF uq_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE recipes DROP CONSTRAINT %I', uq_name);
  END IF;
END $$;

-- Case-insensitive unique index supporting both tracked & untracked ingredients
CREATE UNIQUE INDEX IF NOT EXISTS idx_recipes_unique_item_ingredient
  ON recipes (source, LOWER(external_item_name), LOWER(COALESCE(ingredient_name, '')));
CREATE INDEX IF NOT EXISTS idx_recipes_ingredient_name_lower
  ON recipes (LOWER(ingredient_name));
CREATE INDEX IF NOT EXISTS idx_recipes_untracked
  ON recipes (LOWER(ingredient_name)) WHERE ingredient_id IS NULL;

-- 7. Upload Tracking (Duplicate Prevention)
CREATE TABLE IF NOT EXISTS sales_uploads (
  id SERIAL PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('pos', 'zomato')),
  filename TEXT NOT NULL,
  file_hash TEXT,
  date_range_label TEXT,
  allow_negative BOOLEAN DEFAULT FALSE,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS processed_sales_dates (
  id SERIAL PRIMARY KEY,
  source TEXT NOT NULL,
  sale_date DATE NOT NULL,
  upload_id INT REFERENCES sales_uploads(id) ON DELETE CASCADE,
  UNIQUE (source, sale_date)
);

-- 9. Stock Movement Audit Log
CREATE TABLE IF NOT EXISTS stock_movements (
  id SERIAL PRIMARY KEY,
  ingredient_id INT REFERENCES inventory_master(id) ON DELETE CASCADE,
  movement_date DATE NOT NULL DEFAULT CURRENT_DATE,
  change_qty NUMERIC(12,2) NOT NULL,   -- + for In, - for Out/Sale/Wastage
  price NUMERIC(10,2),                 -- Optional total price (only for manual_add)
  reason TEXT NOT NULL,                -- 'manual_add', 'manual_remove', 'wastage', 'pos_sale', 'zomato_sale'
  actor TEXT NOT NULL,                 -- 'Owner' or 'Cafe Associate'
  upload_id INT REFERENCES sales_uploads(id) ON DELETE SET NULL,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Safe migrations for existing installations
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS movement_date DATE NOT NULL DEFAULT CURRENT_DATE;
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS price NUMERIC(10,2);

-- Helpful indexes for autocomplete, filtering, and lookups
CREATE INDEX IF NOT EXISTS idx_petty_cash_item_name_lower ON petty_cash (LOWER(item_name));
CREATE INDEX IF NOT EXISTS idx_petty_cash_entry_date ON petty_cash (entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_owner_ledger_entry_date ON owner_ledger (entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_created_at ON stock_movements (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_date ON stock_movements (movement_date DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_master_name_lower ON inventory_master (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_recipes_lookup ON recipes (source, LOWER(external_item_name));
