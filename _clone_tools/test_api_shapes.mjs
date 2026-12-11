/**
 * Isolated regression test: runs the real server code on port 8789 with a throwaway data dir,
 * registers through the API, places an order and asserts every SPA-facing response shape.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const SRC = "D:/mahata/backup-server";
const TMP = "D:/mahata/_clone_tools/_tmp_regression";
const PORT = 8789;

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, "data"), { recursive: true });
for (const f of [
  "server.js",
  "store.js",
  "captcha.js",
  "captcha-stateless.js",
  "telegram.js",
  "qr.js",
]) {
  fs.copyFileSync(path.join(SRC, f), path.join(TMP, f));
}
fs.copyFileSync(path.join(SRC, "config.json"), path.join(TMP, "config.json"));
const cfg = JSON.parse(fs.readFileSync(path.join(TMP, "config.json"), "utf8"));
Object.assign(cfg, { port: PORT, host: "127.0.0.1", captchaDebug: true });
fs.writeFileSync(path.join(TMP, "config.json"), JSON.stringify(cfg, null, 2));
for (const f of ["tires.json", "communes.json", "stock.json"]) {
  fs.copyFileSync(path.join(SRC, "data", f), path.join(TMP, "data", f));
}
fs.writeFileSync(path.join(TMP, "data", "users.json"), JSON.stringify({ users: [] }));
fs.writeFileSync(path.join(TMP, "data", "orders.json"), JSON.stringify({ orders: [], nextId: 1000 }));
fs.writeFileSync(path.join(TMP, "data", "sessions.json"), JSON.stringify({ sessions: {} }));

const child = spawn(process.execPath, ["server.js"], { cwd: TMP, stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const B = `http://127.0.0.1:${PORT}/api`;
let cookie = "";
let pass = 0;
let fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${extra}`);
  }
};
async function call(method, p, body) {
  const res = await fetch(B + p, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const t = await res.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {}
  return { status: res.status, json: j, text: t.slice(0, 200) };
}

let ready = false;
for (let i = 0; i < 40 && !ready; i++) {
  try {
    ready = (await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok;
  } catch {
    await sleep(250);
  }
}
check("server boots", ready);

const cap = await call("GET", "/auth/captcha");
const reg = await call("POST", "/auth/register", {
  captchaKey: cap.json?.data?.key,
  captchaValue: cap.json?.data?.code,
  firstName: "فحص",
  lastName: "الردود",
  email: "shapes@test.local",
  phoneNumber: "0555000111",
  password: "Test12345",
});
check("register 200", reg.status === 200, reg.text);

const dash = await call("GET", "/users/dashboard");
check("dashboard {success,data:{user,quota,stats}}", dash.json?.success === true && !!dash.json?.data?.user && !!dash.json?.data?.quota);

const quota = await call("GET", "/users/quota");
check("quota {success,data}", quota.json?.success === true && quota.json?.data !== undefined);

const profile = await call("GET", "/auth/profile");
check("profile {success,data}", profile.json?.success === true && !!profile.json?.data?.email);

const products = await call("GET", "/referentiel/tires");
check("products {data:{products}} non-empty", (products.json?.data?.products || []).length > 200);

const communes = await call("GET", "/referentiel/communes");
check("communes {data:{communes}}", (communes.json?.data?.communes || []).length > 100);

const p = products.json.data.products[0];
const c = communes.json.data.communes[0];
const created = await call("POST", "/requests", { tireId: p.code, codeCommune: c.CODE_COMMUNE, quantity: 2 });
check("order created {data:{request}}", created.status === 200 && !!created.json?.data?.request?.id, created.text);

const list = await call("GET", "/requests?page=1&limit=10");
check("orders list {data:{requests,pagination}} (SPA requirement)", !!list.json?.data?.requests, JSON.stringify(Object.keys(list.json || {})));
check("orders list keeps root keys", Array.isArray(list.json?.requests) && !!list.json?.pagination);
check("order total = price x qty", Number(list.json?.data?.requests?.[0]?.totalPrice) === Number(p.price) * 2);

const detail = await call("GET", `/requests/${created.json.data.request.id}`);
check("order detail {data:{request,qrCodeImage}}", !!detail.json?.data?.request && String(detail.json?.data?.qrCodeImage).startsWith("data:image/png"));

const stock = await call("GET", `/requests/stock/${p.code}`);
check("stock {data:{available}}", stock.json?.data?.available !== undefined);

const pref = await call("GET", "/requests/prefered-tire");
check("prefered-tire {data:{tire}}", "tire" in (pref.json?.data || {}));

const cancel = await call("POST", `/requests/${created.json.data.request.id}/cancel`);
check("cancel 200", cancel.status === 200);

child.kill();
await sleep(300);
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
