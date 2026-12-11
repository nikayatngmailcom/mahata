/** End-to-end test of the local backup server: captcha -> register -> order on the imported catalog. */
const BASE = "http://127.0.0.1:8787/api";
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || "ZGQjaSlX9kOxBZ5r1yNlI1HDa63hPRo0";
const stamp = Date.now();
let cookie = "";
let pass = 0;
let fail = 0;
const check = (n, c, extra = "") => {
  if (c) {
    pass++;
    console.log(`PASS  ${n}`);
  } else {
    fail++;
    console.log(`FAIL  ${n} ${extra}`);
  }
};

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(opts.headers || {}) },
  });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

const cap = await call("/auth/captcha");
check("captcha issued with debug code", cap.status === 200 && !!cap.json?.data?.code, cap.text.slice(0, 120));

const email = `qa-flow-${stamp}@example.invalid`;
const reg = await call("/auth/register", {
  method: "POST",
  body: JSON.stringify({
    captchaKey: cap.json.data.key,
    captchaValue: cap.json.data.code,
    firstName: "اختبار",
    lastName: "التدفق",
    email,
    phoneNumber: "0555123456",
    password: "Test12345",
  }),
});
check("register accepted with correct captcha", reg.status === 200 && !!cookie, `${reg.status} ${reg.text.slice(0, 160)}`);

const reused = await call("/auth/register", {
  method: "POST",
  body: JSON.stringify({
    captchaKey: cap.json.data.key,
    captchaValue: cap.json.data.code,
    firstName: "اختبار",
    lastName: "مكرر",
    email: `x-${stamp}@example.invalid`,
    phoneNumber: "0555123457",
    password: "Test12345",
  }),
});
check("captcha cannot be replayed", reused.status === 400 && reused.json?.code === "CAPTCHA_INVALID");

const profile = await call("/auth/profile");
check("session valid", profile.status === 200 && profile.json?.data?.email === email, profile.text.slice(0, 120));

const tires = await call("/referentiel/tires");
const products = tires.json?.data?.products || [];
check("catalog served to UI (enabled only)", products.length > 200 && products.every((p) => p.isEnabled !== false), `${products.length}`);
const product = products[0];

const communes = await call("/referentiel/communes");
const commune = (communes.json?.data?.communes || [])[0];
check("communes served", !!commune);

const order = await call("/requests", {
  method: "POST",
  body: JSON.stringify({ tireId: product.code, codeCommune: commune.CODE_COMMUNE, quantity: 2 }),
});
const reqView = order.json?.data?.request;
check("order created on imported product", order.status === 200 && !!reqView?.id, `${order.status} ${order.text.slice(0, 200)}`);
check(
  "order prices match catalog",
  reqView && Number(reqView.product?.price) === Number(product.price) && Number(reqView.totalPrice) === Number(product.price) * 2,
  reqView ? `unit=${reqView.product?.price} total=${reqView.totalPrice} expected=${product.price * 2}` : ""
);

const list = await call("/requests?page=1&limit=10");
check("order visible in list", list.status === 200 && (list.json?.requests || []).some((o) => o.id === reqView?.id), list.text.slice(0, 160));

const detail = await call(`/requests/${reqView?.id}`);
check("order detail returns QR image", detail.status === 200 && String(detail.json?.qrCodeImage || "").startsWith("data:image/png;base64,"));

const summary = await call("/admin/summary", { headers: { "x-admin-token": ADMIN_TOKEN } });
check("admin summary counts", summary.status === 200 && summary.json?.orders >= 1, summary.text.slice(0, 160));
check("telegram state reported", summary.json && typeof summary.json.telegramConfigured === "boolean", JSON.stringify(summary.json?.telegramConfigured));
console.log(`      telegramConfigured=${summary.json?.telegramConfigured} notificationsLogged=${(summary.json?.notifications || []).length}`);
console.log(`      order=${reqView?.id} product=${product.code} ${product.dimension} price=${product.price}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
