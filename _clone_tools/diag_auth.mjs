/** Call every authenticated endpoint with a real session cookie and show shapes. */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { Store } = require("D:/mahata/backup-server/store.js");

const BASE = "http://127.0.0.1:8787/api";
const store = new Store("D:/mahata/backup-server/data");
const user = store.users[0];
const sid = store.createSession(user.id, 10 * 60 * 1000);

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", "Accept-Language": "ar", Cookie: `emahata_sid=${sid}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, head: text.slice(0, 220) };
}

const calls = [
  ["GET", "/auth/profile"],
  ["GET", "/users/dashboard"],
  ["GET", "/users/quota"],
  ["GET", "/requests/prefered-tire"],
  ["GET", "/referentiel/tires"],
  ["GET", "/requests?page=1&limit=10"],
];
for (const [m, p] of calls) {
  const r = await call(m, p);
  let shape = "";
  if (r.json) shape = `keys=${Object.keys(r.json).join(",")}`;
  if (r.json?.data) shape += ` data.keys=${Object.keys(r.json.data).join(",")}`;
  console.log(`${r.status} ${p}  ${shape}`);
  if (r.status >= 400) console.log(`      body: ${r.head}`);
}

// shape checks the SPA relies on
const dash = (await call("GET", "/users/dashboard")).json;
console.log("\ndashboard user?", !!dash?.user, "quota?", !!dash?.quota, "stats?", !!dash?.stats);
const quota = (await call("GET", "/users/quota")).json;
console.log("quota payload:", JSON.stringify(quota).slice(0, 200));

store.destroySession(sid);
console.log("temp session destroyed");
process.exit(0);
