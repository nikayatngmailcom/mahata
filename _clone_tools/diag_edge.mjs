/** Reproduce the real browser flow in headless Edge: register -> dashboard -> products. */
const PORT = 9345;
const APP = "http://127.0.0.1:8787/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  } else if (msg.method) events.push(msg);
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const mid = ++id;
    pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

const evalJs = async (expression, awaitPromise = true) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
  if (r.result?.exceptionDetails) return "EXCEPTION: " + (r.result.exceptionDetails.exception?.description || "").slice(0, 300);
  return r.result?.result?.value;
};

await send("Page.enable");
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");

events.length = 0;
await send("Page.navigate", { url: APP });
await sleep(5000);
console.log("=== after load ===");
console.log(await evalJs("document.body.innerText.replace(/\\s+/g,' ').slice(0,300)"));

const stamp = Date.now();
const reg = await evalJs(`(async () => {
  const c = await (await fetch('/api/auth/captcha')).json();
  const r = await fetch('/api/auth/register', {
    method: 'POST',
    headers: {'Content-Type':'application/json'},
    body: JSON.stringify({
      captchaKey: c.data.key, captchaValue: c.data.code,
      firstName: 'زبون', lastName: 'اختبار', email: 'edge-${stamp}@example.invalid',
      phoneNumber: '0555111222', password: 'Test12345'
    })
  });
  const t = await r.text();
  return r.status + ' ' + t.slice(0,150);
})()`);
console.log("\n=== register via page ===");
console.log(reg);

events.length = 0;
await send("Page.navigate", { url: APP });
await sleep(5000);
console.log("\n=== after reload (authenticated?) ===");
console.log(await evalJs("document.body.innerText.replace(/\\s+/g,' ').slice(0,400)"));

console.log("\n=== api calls on load ===");
for (const e of events.filter((x) => x.method === "Network.responseReceived")) {
  const r = e.params.response;
  if (r.url.includes("/api/")) console.log(`${r.status} ${r.url.replace(APP, "/")}`);
}
console.log("\n=== failures ===");
for (const e of events.filter((x) => x.method === "Network.loadingFailed")) {
  console.log(`${e.params.errorText} ${e.params.type}`);
}
console.log("\n=== console ===");
for (const e of events.filter((x) => x.method === "Runtime.consoleAPICalled")) {
  console.log(`[${e.params.type}] ` + (e.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
}
for (const e of events.filter((x) => x.method === "Log.entryAdded")) {
  console.log(`[log] ${e.params.entry.text.slice(0, 200)}`);
}

// find and click the "new order" action
console.log("\n=== buttons visible ===");
console.log(await evalJs(`JSON.stringify([...document.querySelectorAll('a,button')].map(e=>e.innerText.trim()).filter(Boolean).slice(0,25))`));

const clicked = await evalJs(`(() => {
  const t = [...document.querySelectorAll('a,button')].find(e => /طلب|Commande|Commandes|Nouvelle/i.test(e.innerText||''));
  if (!t) return 'not found';
  t.click();
  return 'clicked: ' + t.innerText.trim();
})()`);
console.log("\n=== click ===");
console.log(clicked);
await sleep(5000);
console.log("\n=== after click ===");
console.log(await evalJs("document.body.innerText.replace(/\\s+/g,' ').slice(0,700)"));

console.log("\n=== api calls after click ===");
for (const e of events.filter((x) => x.method === "Network.responseReceived")) {
  const r = e.params.response;
  if (r.url.includes("/api/")) console.log(`${r.status} ${r.url.replace(APP, "/")}`);
}
console.log("\n=== failures after click ===");
for (const e of events.filter((x) => x.method === "Network.loadingFailed")) {
  console.log(`${e.params.errorText} ${e.params.type}`);
}

ws.close();
process.exit(0);
