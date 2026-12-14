// GarageLink Step 08 — Semantic search over sales policies + products.
// Neon Postgres + pgvector (branch step-08), embeddings via Workers AI
// @cf/baai/bge-m3 (1024-dim) generated in-Worker for queries and seeding.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { neon } from "@neondatabase/serverless";
import { z } from "zod";

interface Env {
  AI: { run(model: string, input: unknown): Promise<any> };
  NEON_URL?: string;
  ADMIN_TOKEN?: string;
}

const MODEL = "@cf/baai/bge-m3";
const ABSTAIN_BELOW = 0.42; // cosine similarity floor for policy answers

async function embed(env: Env, texts: string[]): Promise<number[][]> {
  const out = await env.AI.run(MODEL, { text: texts });
  const data = out?.data ?? out?.result?.data;
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error(`Unexpected embedding response shape: ${JSON.stringify(out).slice(0, 200)}`);
  }
  return data;
}
const vecLit = (v: number[]) => `[${v.join(",")}]`;

function db(env: Env) {
  if (!env.NEON_URL) throw new Error("NEON_URL secret is not set on this Worker");
  return neon(env.NEON_URL);
}
const isAdmin = (env: Env, headers: Headers) =>
  !!env.ADMIN_TOKEN && headers.get("x-admin-token") === env.ADMIN_TOKEN;

// ---- Original seed content (GarageLink Motors, Karachi) ----
const POLICY_DOCS: { slug: string; title: string; passages: string[] }[] = [
  {
    slug: "warranty-policy", title: "GarageLink Warranty Policy",
    passages: [
      "Every used car sold by GarageLink Motors includes a 6-month powertrain warranty covering the engine and automatic transmission, up to 10,000 kilometres from the delivery odometer reading, whichever comes first.",
      "New auto parts carry a 12-month replacement warranty against manufacturing defects. Electrical parts such as alternators and starter motors are covered for 6 months. Warranty claims need the original invoice and the faulty part returned to any GarageLink branch.",
      "The warranty does not cover accident damage, flood damage, racing or commercial ride-hailing use, unauthorised modifications, or wear items such as brake pads, clutch plates, tyres and batteries beyond their separate manufacturer terms.",
    ],
  },
  {
    slug: "finance-policy", title: "GarageLink Finance and Instalment Policy",
    passages: [
      "GarageLink offers in-house instalment plans on cars priced above PKR 2,500,000. Buyers pay at least 30 percent down payment, and the remaining balance is split over 12 to 36 monthly instalments at a fixed markup disclosed in writing before signing.",
      "Finance approval requires a CNIC, proof of income for the last three months, and one guarantor. Salaried applicants in Karachi are usually approved within two working days; self-employed applicants may need bank statements for six months.",
      "A late instalment incurs a flat PKR 2,500 late fee after a 5-day grace period. Two consecutive missed instalments allow GarageLink to repossess the vehicle under the hire-purchase agreement, with any equity refunded after resale costs.",
    ],
  },
  {
    slug: "returns-policy", title: "GarageLink Returns and Exchange Policy",
    passages: [
      "Unused auto parts in original sealed packaging can be returned within 14 days of purchase for a full refund to the original payment method. Fitted or electrical parts can only be exchanged if they are faulty under warranty.",
      "Cars can be exchanged within 7 days or 300 kilometres, whichever comes first, if a major mechanical fault not disclosed at sale is found. The exchange value equals the purchase price minus PKR 50,000 documentation and re-inspection charges.",
      "Special-order parts imported on request are non-returnable unless they arrive damaged or different from the ordered part number, in which case GarageLink replaces them free or refunds the advance in full.",
    ],
  },
  {
    slug: "service-policy", title: "GarageLink Service and Delivery Policy",
    passages: [
      "Every car is delivered with a fresh oil and filter change, a 120-point inspection report, and one free first service within 1,000 kilometres at the GarageLink workshop on Shahrah-e-Faisal, Karachi.",
      "Home delivery inside Karachi is free for cars; auto parts orders above PKR 15,000 are delivered free within Karachi, otherwise a PKR 500 delivery charge applies. Nationwide parts shipping takes 2 to 4 working days via courier.",
      "GarageLink accepts bank transfer, debit and credit cards, and cash at the showroom. A booking token of PKR 100,000 reserves a car for 72 hours and is fully refundable if finance is declined.",
    ],
  },
];

const PRODUCTS: { sku: string; name: string; category: string; pricePkr: number; description: string }[] = [
  { sku: "CAR-COR-2024", name: "Toyota Corolla Altis 1.8 2024", category: "car", pricePkr: 7850000, description: "Family sedan with automatic CVT gearbox, cruise control, rear camera and excellent fuel economy for daily Karachi commuting; low mileage, single owner, full service history." },
  { sku: "CAR-CIV-2023", name: "Honda Civic RS Turbo 2023", category: "car", pricePkr: 9200000, description: "Sporty turbocharged sedan with paddle shifters, leather interior, Honda Sensing safety suite and a sunroof; ideal for buyers who want performance with comfort." },
  { sku: "CAR-SWI-2024", name: "Suzuki Swift GLX CVT 2024", category: "car", pricePkr: 4650000, description: "Compact hatchback that is easy to park in crowded markets, very light on fuel, with push start, climate control and six airbags; great first car for city driving." },
  { sku: "CAR-HIL-2022", name: "Toyota Hilux Revo V 2022", category: "car", pricePkr: 13800000, description: "Double-cabin diesel pickup with four-wheel drive, high ground clearance and a large cargo bed for construction sites, farm work and long highway trips with heavy loads." },
  { sku: "PRT-BRK-001", name: "Ceramic Brake Pads (Corolla/Civic)", category: "part", pricePkr: 14500, description: "Low-dust ceramic front brake pads that stop quietly without squealing, fit Toyota Corolla and Honda Civic models from 2016 onwards, includes wear sensor clips." },
  { sku: "PRT-BAT-002", name: "Maintenance-Free Battery 65Ah", category: "part", pricePkr: 28500, description: "Sealed 65 amp-hour car battery with 18-month replacement warranty, strong cold cranking for 1300cc to 1800cc petrol cars, free fitting at the showroom." },
  { sku: "PRT-TYR-003", name: "All-Season Tyre 205/55 R16", category: "part", pricePkr: 32000, description: "All-season radial tyre with deep tread for wet monsoon roads, low road noise on the highway, fits Corolla, Civic and Elantra 16-inch rims." },
  { sku: "PRT-ALT-004", name: "Alternator 90A (Suzuki/Toyota)", category: "part", pricePkr: 42000, description: "Remanufactured 90-amp alternator that fixes dim headlights and battery charging problems, bench-tested, fits Suzuki Swift and Toyota Yaris, 6-month warranty." },
];

async function ensureSchema(env: Env) {
  const sql = db(env);
  await sql`CREATE EXTENSION IF NOT EXISTS vector`;
  await sql`CREATE TABLE IF NOT EXISTS policy_documents (
    id serial PRIMARY KEY, slug text UNIQUE NOT NULL, title text NOT NULL,
    created_at timestamptz DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS policy_passages (
    id serial PRIMARY KEY, document_id int REFERENCES policy_documents(id) ON DELETE CASCADE,
    passage_index int NOT NULL, content text NOT NULL, embedding vector(1024))`;
  await sql`CREATE TABLE IF NOT EXISTS products (
    id serial PRIMARY KEY, sku text UNIQUE NOT NULL, name text NOT NULL, category text NOT NULL,
    price_pkr bigint NOT NULL, description text NOT NULL, description_embedding vector(1024))`;
  await sql`CREATE INDEX IF NOT EXISTS policy_passages_embedding_idx
    ON policy_passages USING hnsw (embedding vector_cosine_ops)`;
  await sql`CREATE INDEX IF NOT EXISTS products_embedding_idx
    ON products USING hnsw (description_embedding vector_cosine_ops)`;
}

async function seed(env: Env) {
  await ensureSchema(env);
  const sql = db(env);
  let passages = 0;
  for (const doc of POLICY_DOCS) {
    const [row] = await sql`INSERT INTO policy_documents (slug, title) VALUES (${doc.slug}, ${doc.title})
      ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title RETURNING id`;
    await sql`DELETE FROM policy_passages WHERE document_id = ${row.id}`;
    const vecs = await embed(env, doc.passages);
    for (let i = 0; i < doc.passages.length; i++) {
      await sql`INSERT INTO policy_passages (document_id, passage_index, content, embedding)
        VALUES (${row.id}, ${i}, ${doc.passages[i]}, ${vecLit(vecs[i])}::vector)`;
      passages++;
    }
  }
  const pvecs = await embed(env, PRODUCTS.map((p) => `${p.name}. ${p.description}`));
  for (let i = 0; i < PRODUCTS.length; i++) {
    const p = PRODUCTS[i];
    await sql`INSERT INTO products (sku, name, category, price_pkr, description, description_embedding)
      VALUES (${p.sku}, ${p.name}, ${p.category}, ${p.pricePkr}, ${p.description}, ${vecLit(pvecs[i])}::vector)
      ON CONFLICT (sku) DO UPDATE SET name=EXCLUDED.name, category=EXCLUDED.category,
        price_pkr=EXCLUDED.price_pkr, description=EXCLUDED.description,
        description_embedding=EXCLUDED.description_embedding`;
  }
  return { documents: POLICY_DOCS.length, passages, products: PRODUCTS.length };
}

function buildServer(env: Env, headers: Headers): McpServer {
  const server = new McpServer({ name: "garagelink-step-08", version: "1.0.0" });

  server.registerTool("search_sales_policy", {
    title: "Search GarageLink sales policies",
    description: "Semantic search over GarageLink warranty, finance, returns and service policies. Returns cited passages; abstains when nothing is similar enough.",
    inputSchema: {
      question: z.string().min(3).describe("Customer's policy question"),
      top_k: z.number().int().min(1).max(5).default(3),
    },
  }, async ({ question, top_k }) => {
    const [q] = await embed(env, [question]);
    const rows = await db(env)`
      SELECT d.slug, d.title, p.passage_index, p.content,
             1 - (p.embedding <=> ${vecLit(q)}::vector) AS similarity
      FROM policy_passages p JOIN policy_documents d ON d.id = p.document_id
      ORDER BY p.embedding <=> ${vecLit(q)}::vector LIMIT ${top_k}`;
    const hits = rows.filter((r: any) => Number(r.similarity) >= ABSTAIN_BELOW);
    if (!hits.length) {
      return { content: [{ type: "text", text: `ABSTAIN: no GarageLink policy passage is similar enough to answer "${question}" (best similarity ${rows[0] ? Number(rows[0].similarity).toFixed(3) : "n/a"}, threshold ${ABSTAIN_BELOW}). Please ask the showroom team.` }] };
    }
    const text = hits.map((r: any, i: number) =>
      `[${i + 1}] (${r.title}, passage ${r.passage_index + 1}, similarity ${Number(r.similarity).toFixed(3)}) ${r.content}`).join("\n\n");
    return { content: [{ type: "text", text: `Relevant GarageLink policy passages:\n\n${text}\n\nCite passages as [n] when answering.` }] };
  });

  server.registerTool("find_products", {
    title: "Find cars and parts semantically",
    description: "Semantic search over GarageLink cars and auto parts by need, e.g. 'fuel-efficient hatchback for city parking' or 'battery keeps dying'. Prices in PKR.",
    inputSchema: {
      need: z.string().min(3).describe("What the customer needs"),
      category: z.enum(["car", "part", "any"]).default("any"),
      top_k: z.number().int().min(1).max(8).default(4),
    },
  }, async ({ need, category, top_k }) => {
    const [q] = await embed(env, [need]);
    const rows = category === "any"
      ? await db(env)`SELECT sku, name, category, price_pkr, description,
            1 - (description_embedding <=> ${vecLit(q)}::vector) AS similarity
          FROM products ORDER BY description_embedding <=> ${vecLit(q)}::vector LIMIT ${top_k}`
      : await db(env)`SELECT sku, name, category, price_pkr, description,
            1 - (description_embedding <=> ${vecLit(q)}::vector) AS similarity
          FROM products WHERE category = ${category}
          ORDER BY description_embedding <=> ${vecLit(q)}::vector LIMIT ${top_k}`;
    const text = rows.map((r: any, i: number) =>
      `${i + 1}. ${r.name} (${r.sku}, ${r.category}) — PKR ${Number(r.price_pkr).toLocaleString("en-PK")} [similarity ${Number(r.similarity).toFixed(3)}]\n   ${r.description}`).join("\n");
    return { content: [{ type: "text", text: text || "No products found." }] };
  });

  server.registerTool("add_policy_document", {
    title: "Add a policy document (admin)",
    description: "Admin only: requires x-admin-token header. Splits text into passages, embeds them with bge-m3 and stores them in pgvector.",
    inputSchema: {
      slug: z.string().min(2), title: z.string().min(2),
      passages: z.array(z.string().min(10)).min(1).max(20),
    },
  }, async ({ slug, title, passages }) => {
    if (!isAdmin(env, headers)) {
      return { isError: true, content: [{ type: "text", text: "Forbidden: valid x-admin-token header required." }] };
    }
    await ensureSchema(env);
    const sql = db(env);
    const [row] = await sql`INSERT INTO policy_documents (slug, title) VALUES (${slug}, ${title})
      ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title RETURNING id`;
    await sql`DELETE FROM policy_passages WHERE document_id = ${row.id}`;
    const vecs = await embed(env, passages);
    for (let i = 0; i < passages.length; i++) {
      await sql`INSERT INTO policy_passages (document_id, passage_index, content, embedding)
        VALUES (${row.id}, ${i}, ${passages[i]}, ${vecLit(vecs[i])}::vector)`;
    }
    return { content: [{ type: "text", text: `Stored policy "${title}" (${slug}) with ${passages.length} embedded passages.` }] };
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-08", status: "ok", mcp: "/mcp", model: MODEL });
    }
    if (url.pathname === "/admin/seed" && request.method === "POST") {
      if (!isAdmin(env, request.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
      try { return Response.json({ seeded: await seed(env) }); }
      catch (e: any) { return Response.json({ error: String(e?.message ?? e) }, { status: 500 }); }
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env, request.headers).connect(transport);
    return transport.handleRequest(request);
  },
};
