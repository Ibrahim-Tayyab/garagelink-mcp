// Apply db/migrations/*.sql in order using the pg driver.
// Usage: NEON_URL=<connection string> node scripts/apply-migrations.mjs
// The connection string comes from the environment only — never commit it.
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const url = process.env.NEON_URL;
if (!url) { console.error("NEON_URL env var is required"); process.exit(1); }
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: true } });
await client.connect();
try {
  for (const file of files) {
    await client.query(await readFile(join(dir, file), "utf8"));
    console.log(`applied ${file}`);
  }
  for (const t of ["flat_car_sales", "orgs", "customers", "categories", "products", "orders", "order_items"]) {
    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM ${t}`);
    console.log(`${t}: ${rows[0].n} rows`);
  }
} finally {
  await client.end();
}
