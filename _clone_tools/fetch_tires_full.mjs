/**
 * Fetch the COMPLETE public tire catalog from https://e-mahata.naftal.dz/api/tires
 * - Public endpoint (no auth needed), paginated.
 * - Bounded concurrency (1) + pacing (600ms) out of respect for x-ratelimit-limit: 100/60s.
 * - Saves raw JSON pages and a merged file; never mutates local data.
 */
import fs from "node:fs";
import path from "node:path";

const ORIGIN = "https://e-mahata.naftal.dz";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const OUT = "D:/mahata/backup-server/data/_raw_tires_api.json";
const PAGES_DIR = "D:/mahata/_clone_tools/_tires_pages";
const LIMIT = Number(process.env.LIMIT || 100);
const PACE_MS = 700;

fs.mkdirSync(PAGES_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getPage(page) {
  const url = `${ORIGIN}/api/tires?page=${page}&limit=${LIMIT}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "ar,fr;q=0.9,en;q=0.8",
        Referer: `${ORIGIN}/`,
        "User-Agent": UA,
      },
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    const json = JSON.parse(text);
    fs.writeFileSync(
      path.join(PAGES_DIR, `page-${page}.json`),
      JSON.stringify(json, null, 0)
    );
    return json;
  } finally {
    clearTimeout(timer);
  }
}

const first = await getPage(1);
const pg = first.data?.pagination || {};
const totalPages = pg.totalPages || 1;
const total = pg.total || (first.data?.tires || []).length;
console.log(`pagination: page=${pg.page} limit=${pg.limit} total=${total} totalPages=${totalPages}`);

const byCode = new Map();
const add = (arr) => {
  for (const t of arr || []) byCode.set(t.code, t);
};
add(first.data?.tires);

for (let p = 2; p <= totalPages; p++) {
  await sleep(PACE_MS);
  try {
    const j = await getPage(p);
    const before = byCode.size;
    add(j.data?.tires);
    console.log(`page ${p}/${totalPages}: +${byCode.size - before} (unique ${byCode.size})`);
  } catch (e) {
    console.log(`page ${p}/${totalPages}: FAILED ${e.message}`);
  }
}

const tires = [...byCode.values()].sort((a, b) => String(a.code).localeCompare(String(b.code)));
const enabled = tires.filter((t) => t.isEnabled !== false);
const out = {
  fetchedAt: new Date().toISOString(),
  source: `${ORIGIN}/api/tires`,
  reportedTotal: total,
  uniqueCount: tires.length,
  enabledCount: enabled.length,
  tires,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
console.log(`saved ${tires.length} unique tires (${enabled.length} enabled) -> ${OUT}`);
