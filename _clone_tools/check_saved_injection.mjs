import fs from "node:fs";
import path from "node:path";

const dir = "D:/mahata";
const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".html"));
for (const f of files) {
  const c = fs.readFileSync(path.join(dir, f), "utf8");
  let idx = c.indexOf("sexcams");
  while (idx !== -1) {
    const start = Math.max(0, idx - 150);
    const ctx = c.slice(start, idx + 80).replace(/\s+/g, " ");
    console.log(`FILE: ${f}  POS: ${idx}/${c.length}`);
    console.log(`  CTX: ${ctx}`);
    idx = c.indexOf("sexcams", idx + 1);
  }
  // where in the doc is the downloader signature?
  const sig = c.indexOf("Saved by Website Downloader");
  console.log(`-- ${f}: signature at ${sig}, length ${c.length}`);
}
