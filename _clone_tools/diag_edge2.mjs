/** Verify product selection screen and orders page in a real (headless) browser. */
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
let events = [];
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
const js = async (expression) => {
  const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) return "EXC: " + (r.result.exceptionDetails.exception?.description || "").slice(0, 200);
  return r.result?.result?.value;
};
const clickExact = (text) =>
  js(`(() => {
    const el = [...document.querySelectorAll('a,button,[role=button]')].find(e => e.innerText.trim() === ${JSON.stringify(text)});
    if (!el) return 'not found';
    el.click();
    return 'clicked ' + el.innerText.trim();
  })()`);
const apiLog = () =>
  events
    .filter((x) => x.method === "Network.responseReceived")
    .map((x) => x.params.response)
    .filter((r) => r.url.includes("/api/"))
    .map((r) => `${r.status} ${r.url.replace(APP, "/")}`);

await send("Page.enable");
await send("Runtime.enable");
await send("Network.enable");
await send("Log.enable");

await send("Page.navigate", { url: APP });
await sleep(5000);
console.log("=== home auth check ===");
console.log(await js("document.body.innerText.replace(/\\s+/g,' ').slice(0,160)"));

console.log("\n=== click 'اطلب الآن' ===");
console.log(await clickExact("اطلب الآن"));
await sleep(4000);
console.log("text:", await js("document.body.innerText.replace(/\\s+/g,' ').slice(0,500)"));
console.log("tire cards:", await js("document.querySelectorAll('[class*=rounded] img, svg').length"));
console.log("api:", apiLog().slice(-6));

console.log("\n=== pick vehicle type / scroll to products ===");
console.log(await js(`(() => {
  const t = document.body.innerText;
  return JSON.stringify({ hasLight: /خفيف|Léger/i.test(t), hasDimensions: /R1[3-9]|R2[0-2]/.test(t), shown: (t.match(/R\\d{2}/g)||[]).length });
})()`));

console.log("\n=== click 'طلباتي' ===");
console.log(await clickExact("طلباتي"));
await sleep(3500);
console.log("text:", await js("document.body.innerText.replace(/\\s+/g,' ').slice(0,400)"));
console.log("api:", apiLog().slice(-4));

console.log("\n=== create one order via page API ===");
console.log(
  await js(`(async () => {
    const tires = await (await fetch('/api/referentiel/tires')).json();
    const communes = await (await fetch('/api/referentiel/communes')).json();
    const p = tires.data.products[0];
    const c = communes.data.communes[0];
    const r = await fetch('/api/requests', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ tireId: p.code, codeCommune: c.CODE_COMMUNE, quantity: 2 }) });
    const j = await r.json();
    return r.status + ' id=' + (j.data?.request?.id ?? j.request?.id) + ' total=' + (j.data?.request?.totalPrice ?? j.request?.totalPrice);
  })()`)
);
await sleep(1000);
await send("Page.navigate", { url: APP });
await sleep(4000);
console.log("\n=== 'طلباتي' after order ===");
console.log(await clickExact("طلباتي"));
await sleep(3500);
console.log("text:", await js("document.body.innerText.replace(/\\s+/g,' ').slice(0,600)"));
console.log("api:", apiLog().slice(-4));

console.log("\n=== console errors ===");
for (const e of events.filter((x) => x.method === "Runtime.consoleAPICalled" && x.params.type === "error")) {
  console.log("[error] " + (e.params.args || []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 240));
}

ws.close();
process.exit(0);
