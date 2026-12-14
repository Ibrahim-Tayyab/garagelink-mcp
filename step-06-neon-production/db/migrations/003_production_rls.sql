-- Step 06 migration 003: production extras — indexes, connector role, RLS.
-- Tenant isolation: every tenant table has RLS ENABLED and FORCED, with a
-- policy keyed on current_setting('app.org_id'). The app connects as the
-- owner but immediately SET LOCAL ROLE garagelink_connector (NOBYPASSRLS)
-- inside forTenant(), so policies always apply to app queries.
CREATE INDEX IF NOT EXISTS idx_orders_org_date ON orders (org_id, order_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_org_order ON order_items (org_id, order_id);
CREATE INDEX IF NOT EXISTS idx_products_org_category ON products (org_id, category_id);
CREATE INDEX IF NOT EXISTS idx_customers_org_phone ON customers (org_id, phone);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'garagelink_connector') THEN
    CREATE ROLE garagelink_connector NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
ALTER ROLE garagelink_connector NOBYPASSRLS;
-- The connecting owner must be a member to SET LOCAL ROLE into it.
DO $$
BEGIN
  EXECUTE format('GRANT garagelink_connector TO %I', current_user);
END $$;
GRANT SELECT, INSERT, UPDATE ON orgs, customers, categories, products, orders, order_items
  TO garagelink_connector;
-- No DELETE grant: app role cannot delete tenant data.

ALTER TABLE orgs ENABLE ROW LEVEL SECURITY;
ALTER TABLE orgs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON orgs;
CREATE POLICY tenant_isolation ON orgs
  USING (id = current_setting('app.org_id', true))
  WITH CHECK (id = current_setting('app.org_id', true));

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON customers;
CREATE POLICY tenant_isolation ON customers
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON categories;
CREATE POLICY tenant_isolation ON categories
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON products;
CREATE POLICY tenant_isolation ON products
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON orders;
CREATE POLICY tenant_isolation ON orders
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON order_items;
CREATE POLICY tenant_isolation ON order_items
  USING (org_id = current_setting('app.org_id', true))
  WITH CHECK (org_id = current_setting('app.org_id', true));
