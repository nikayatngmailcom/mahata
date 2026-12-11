/**
 * Import the complete E-MAHATA tire catalog into backup-server/data/tires.json
 * - Input : data/_raw_tires_api.json (fetched from the public /api/tires)
 * - Output: data/tires.json in the shape the local server/frontend expects
 * - Keeps the previous sample file and stock.json in data/_backup (first run only)
 * - Idempotent: re-running just rewrites the derived files.
 */
import fs from "node:fs";
import path from "node:path";

const DATA = "D:/mahata/backup-server/data";
const RAW = path.join(DATA, "_raw_tires_api.json");
const TIRES = path.join(DATA, "tires.json");
const STOCK = path.join(DATA, "stock.json");
const BACKUP = path.join(DATA, "_backup");

const raw = JSON.parse(fs.readFileSync(RAW, "utf8"));
if (!Array.isArray(raw.tires) || raw.tires.length === 0) throw new Error("raw catalog missing/empty");

fs.mkdirSync(BACKUP, { recursive: true });

function keepBackup(file, name) {
  if (!fs.existsSync(file)) return;
  const dest = path.join(BACKUP, name);
  if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
}

keepBackup(TIRES, "tires.sample-70.json");
keepBackup(STOCK, "stock.sample-70.json");

const products = raw.tires.map((t) => ({
  code: String(t.code),
  dimension: String(t.dimension || "").trim(),
  brand: String(t.brand || "").trim(),
  price: Number(t.price) || 0,
  designation: String(t.dimension || "").trim(),
  type: t.type || "LEGER",
  isEnabled: t.isEnabled !== false,
}));

const seen = new Set();
for (const p of products) {
  if (seen.has(p.code)) throw new Error(`duplicate code ${p.code}`);
  seen.add(p.code);
}

const tiresDoc = {
  source: "https://e-mahata.naftal.dz/api/tires",
  fetchedAt: raw.fetchedAt,
  reportedTotal: raw.reportedTotal,
  count: products.length,
  enabledCount: products.filter((p) => p.isEnabled).length,
  products,
};
fs.writeFileSync(TIRES, JSON.stringify(tiresDoc, null, 2));

// Stock: keep any real local counts for codes still present, default 3 (documented) otherwise.
let existing = {};
try {
  existing = JSON.parse(fs.readFileSync(STOCK, "utf8")).stock || {};
} catch {}
const stock = {};
for (const p of products) {
  const prev = Number(existing[p.code]);
  stock[p.code] = Number.isFinite(prev) && prev >= 0 ? prev : 3;
}
fs.writeFileSync(STOCK, JSON.stringify({ stock }, null, 2));

const brands = [...new Set(products.map((p) => p.brand))].sort();
console.log(
  `tires.json: ${products.length} products (${tiresDoc.enabledCount} enabled), ${brands.length} brands\n` +
    `stock.json: ${Object.keys(stock).length} codes\nbackup: ${BACKUP}`
);
