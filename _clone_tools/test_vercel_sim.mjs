/**
 * محاكاة Vercel بدون CAPTCHA_SECRET:
 * نسخة A تصدر الكابتشا، نسخة B تتحقق منها، ونسخة C تقرأ الطلبات من KV.
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";

const SRC = "D:/mahata/backup-server";
const TMP = "D:/mahata/_clone_tools/_tmp_vercel";
const PORT = 8790;
const PROJECT_ID = "prj_mahata_test";
const ADMIN_TOKEN = "test-admin-token";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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

/* KV وهمي */
const kv = new Map();
const mock = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    let payload = [];
    try {
      payload = JSON.parse(body || "[]");
    } catch {}
    res.writeHead(200, { "Content-Type": "application/json" });
    const run = (cmd) => {
      const [op, key, value] = cmd;
      const upper = String(op).toUpperCase();
      if (upper === "GET") return { result: kv.has(key) ? kv.get(key) : null };
      if (upper === "SET") {
        kv.set(key, value);
        return { result: "OK" };
      }
      return { error: `unsupported ${op}` };
    };
    res.end(
      JSON.stringify(req.url.startsWith("/pipeline") ? payload.map(run) : run(payload))
    );
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const KV_URL = `http://127.0.0.1:${mock.address().port}`;

/* نسخة مؤقتة من الكود */
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, "data"), { recursive: true });
for (const f of ["server.js", "store.js", "captcha.js", "captcha-stateless.js", "telegram.js", "qr.js"]) {
  fs.copyFileSync(path.join(SRC, f), path.join(TMP, f));
}
const cfg = JSON.parse(fs.readFileSync(path.join(SRC, "config.json"), "utf8"));
Object.assign(cfg, { port: PORT, host: "127.0.0.1", captchaDebug: true, adminToken: "", publicUrl: "" });
fs.writeFileSync(path.join(TMP, "config.json"), JSON.stringify(cfg, null, 2));
for (const f of ["tires.json", "communes.json", "stock.json"]) {
  fs.copyFileSync(path.join(SRC, "data", f), path.join(TMP, "data", f));
}
fs.writeFileSync(path.join(TMP, "data", "users.json"), JSON.stringify({ users: [] }));
fs.writeFileSync(path.join(TMP, "data", "orders.json"), JSON.stringify({ orders: [], nextId: 1000 }));
fs.writeFileSync(path.join(TMP, "data", "sessions.json"), JSON.stringify({ sessions: {} }));

function startInstance(projectId) {
  const env = {
    ...process.env,
    VERCEL: "1",
    VERCEL_PROJECT_ID: projectId,
    KV_REST_API_URL: KV_URL,
    KV_REST_API_TOKEN: "test-kv-token",
    ADMIN_TOKEN,
    TELEGRAM_DISABLED: "1",
  };
  delete env.CAPTCHA_SECRET; // مفتاح: لا يوجد CAPTCHA_SECRET إطلاقاً
  return spawn(process.execPath, ["server.js"], { cwd: TMP, stdio: "ignore", env });
}
async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) return true;
    } catch {}
    await sleep(150);
  }
  return false;
}
const stop = (child) =>
  new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill();
    setTimeout(resolve, 3000);
  });

let cookie = "";
async function call(method, p, body) {
  const res = await fetch(`http://127.0.0.1:${PORT}/api${p}`, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text: text.slice(0, 200) };
}

/* A: إصدار الكابتشا */
let child = startInstance(PROJECT_ID);
check("A boots without CAPTCHA_SECRET", await waitReady());
const cap = await call("GET", "/auth/captcha");
check("A issues PNG captcha", String(cap.json?.data?.image).startsWith("data:image/png"));
await stop(child);

/* B: التحقق من كابتشا A + إنشاء حساب وطلب */
child = startInstance(PROJECT_ID);
check("B boots", await waitReady());
const reg = await call("POST", "/auth/register", {
  captchaKey: cap.json?.data?.key,
  captchaValue: cap.json?.data?.code,
  firstName: "فحص",
  lastName: "فيرسل",
  email: "no-secret@test.local",
  phoneNumber: "0555000222",
  password: "Test12345",
});
check("B accepts captcha issued by A (no CAPTCHA_SECRET)", reg.status === 200, reg.text);
const products = await call("GET", "/referentiel/tires");
const communes = await call("GET", "/referentiel/communes");
const order = await call("POST", "/requests", {
  tireId: products.json?.data?.products?.[0]?.code,
  codeCommune: communes.json?.data?.communes?.[0]?.CODE_COMMUNE,
  quantity: 2,
});
check("B creates order", order.status === 200, order.text);
const orderId = order.json?.data?.request?.id;
const cap2 = await call("GET", "/auth/captcha");
await stop(child);

/* C: البيانات والجلسة من KV */
child = startInstance(PROJECT_ID);
check("C boots", await waitReady());
const list = await call("GET", "/requests?page=1&limit=10");
check(
  "C sees order from KV",
  (list.json?.data?.requests || []).some((o) => o.id === orderId),
  list.text
);
const summary = await fetch(`http://127.0.0.1:${PORT}/api/admin/summary`, {
  headers: { "x-admin-token": ADMIN_TOKEN },
}).then((r) => r.json());
check("C admin token from env", summary.users === 1 && summary.orders === 1, JSON.stringify(summary));
await stop(child);

/* D: مشروع آخر = سرّ مختلف → يُرفض الرمز (يثبت أن السرّ مشتق وثابت لكل مشروع) */
child = startInstance("prj_other_project");
check("D boots", await waitReady());
const bad = await call("POST", "/auth/register", {
  captchaKey: cap2.json?.data?.key,
  captchaValue: cap2.json?.data?.code,
  firstName: "رفض",
  lastName: "متوقع",
  email: "other@test.local",
  phoneNumber: "0555000333",
  password: "Test12345",
});
check("D rejects key from another project secret", bad.status === 400 && bad.json?.code === "CAPTCHA_INVALID", bad.text);
await stop(child);

mock.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
