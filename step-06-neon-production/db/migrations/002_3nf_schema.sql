-- Step 05 migration 002: normalize flat_car_sales into 3NF.
-- Tenant tables use composite (org_id, id) primary keys and composite
-- foreign keys, so a row can never reference another org's row.
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS orgs;

CREATE TABLE orgs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
CREATE TABLE customers (
  org_id TEXT NOT NULL REFERENCES orgs(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, phone)
);
CREATE TABLE categories (
  org_id TEXT NOT NULL REFERENCES orgs(id),
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, name)
);
CREATE TABLE products (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('car','part','accessory')),
  list_price_pkr BIGINT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, category_id) REFERENCES categories(org_id, id),
  UNIQUE (org_id, name)
);
CREATE TABLE orders (
  org_id TEXT NOT NULL,
  id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  sales_rep TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers(org_id, id)
);
CREATE TABLE order_items (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_pkr BIGINT NOT NULL,
  PRIMARY KEY (org_id, order_id, product_id),
  FOREIGN KEY (org_id, order_id) REFERENCES orders(org_id, id),
  FOREIGN KEY (org_id, product_id) REFERENCES products(org_id, id)
);

-- Populate from the flat staging table.
INSERT INTO orgs (id, name)
  SELECT DISTINCT org_id, org_name FROM flat_car_sales;

INSERT INTO customers (org_id, id, name, phone, city)
  SELECT org_id, 'cust-' || ROW_NUMBER() OVER (PARTITION BY org_id ORDER BY customer_phone),
         customer_name, customer_phone, customer_city
  FROM (SELECT DISTINCT org_id, customer_name, customer_phone, customer_city FROM flat_car_sales) d;

INSERT INTO categories (org_id, id, name)
  SELECT org_id, 'cat-' || ROW_NUMBER() OVER (PARTITION BY org_id ORDER BY category_name), category_name
  FROM (SELECT DISTINCT org_id, category_name FROM flat_car_sales) d;

INSERT INTO products (org_id, id, category_id, name, kind, list_price_pkr, stock)
  SELECT d.org_id, 'prod-' || ROW_NUMBER() OVER (PARTITION BY d.org_id ORDER BY d.product_name),
         c.id, d.product_name, d.product_kind, d.unit_price_pkr,
         CASE WHEN d.product_kind = 'car' THEN 5 ELSE 50 END
  FROM (SELECT DISTINCT org_id, category_name, product_name, product_kind, unit_price_pkr FROM flat_car_sales) d
  JOIN categories c ON c.org_id = d.org_id AND c.name = d.category_name;

INSERT INTO orders (org_id, id, customer_id, order_date, sales_rep)
  SELECT f.org_id, 'ord-' || f.id, cu.id, f.order_date, f.sales_rep
  FROM flat_car_sales f
  JOIN customers cu ON cu.org_id = f.org_id AND cu.phone = f.customer_phone;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price_pkr)
  SELECT f.org_id, 'ord-' || f.id, p.id, f.quantity, f.unit_price_pkr
  FROM flat_car_sales f
  JOIN products p ON p.org_id = f.org_id AND p.name = f.product_name;
