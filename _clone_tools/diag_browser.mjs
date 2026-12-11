/**
 * Drives headless Chrome over CDP to reproduce what the user sees after login:
 * captures console errors, failed/blocked requests and API statuses.
 * Creates a temporary session for the existing test account and removes it at the end.
 */
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
const require = createRequire(import.meta.url);
const { Store } = require("D:/mahata/backup-server/store.js");

const PORT = 9333;
const APP = "http://127.0.0.1:8787/";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PROFILE = "C:/temp/cdp-mahata-profile";

const store = new Store("D:/mahata/backup-server/data");
const user = store.users[0];
if (!user) throw new Error("no user in data/users.json");
const sid = store.createSession(user.id, 15 * 60 * 1000);
console.log("temp session for", user.email);

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "about:blank",
  ],
  { stdio: "ignore", detached: false }
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(fn, tries = 40, gap = 250) {
  for (let i = 0; i < tries; i++) {
    try {
      const v = await fn();
      if (v) return v;
    } catch {}
    await sleep(gap);
  }
  return null;
}

const version = await waitFor(async () => {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/version`);
  return r.ok ? r.json() : null;
});
if (!version) throw new Error("chrome did not start");

const tab = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});

let id = 0;
const pending = new Map();
const events = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method) {
    events.push(msg);
  }
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");
await send("Network.setCookie", {
  name: "emahata_sid",
  value: sid,
  domain: "127.0.0.1",
  path: "/",
  httpOnly: true,
});

await send("Page.navigate", { url: APP });
await sleep(6000);

const ev = (name) => events.filter((e) => e.method === name);
console.log("\n--- console / log ---");
for (const e of ev("Runtime.consoleAPICalled")) {
  const text = (e.params.args || []).map((a) => a.value ?? a.description ?? a.type).join(" ");
  console.log(`[console.${e.params.type}] ${String(text).slice(0, 300)}`);
}
for (const e of ev("Log.entryAdded")) {
  console.log(`[log.${e.params.entry.level}] ${e.params.entry.text.slice(0, 300)}`);
}
for (const e of ev("Runtime.exceptionThrown")) {
  console.log(`[exception] ${(e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).slice(0, 400)}`);
}

console.log("\n--- failed / blocked requests ---");
for (const e of ev("Network.loadingFailed")) {
  console.log(`${e.params.errorText} ${e.params.blockedReason || ""} type=${e.params.type}`);
}

console.log("\n--- api responses ---");
for (const e of ev("Network.responseReceived")) {
  const r = e.params.response;
  if (r.url.includes("/api/")) console.log(`${r.status} ${r.mimeType} ${r.url.replace(APP, "/")}`);
}

console.log("\n--- page text (first 600 chars) ---");
const text = await send("Runtime.evaluate", {
  expression: "document.body.innerText.replace(/\\s+/g,' ').slice(0,600)",
  returnByValue: true,
});
console.log(text.result?.result?.value);

console.log("\n--- in-page fetch checks ---");
const probe = await send("Runtime.evaluate", {
  awaitPromise: true,
  returnByValue: true,
  expression: `(async () => {
    const out = {};
    for (const p of ['/api/referentiel/tires','/api/users/quota','/api/requests?page=1&limit=10']) {
      try {
        const r = await fetch(p, {headers:{'Accept-Language':'ar'}});
        const t = await r.text();
        out[p] = r.status + ' ' + (t.startsWith('{') ? 'json' : t.slice(0,40));
      } catch (e) { out[p] = 'NETWORK_ERROR: ' + e.message; }
    }
    out.language = localStorage.getItem('language');
    out.path = location.href;
    return JSON.stringify(out, null, 1);
  })()`,
});
console.log(probe.result?.result?.value);

ws.close();
chrome.kill();
store.destroySession(sid);
console.log("\ncleanup: temp session destroyed");
process.exit(0);
