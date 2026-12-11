/** Sweep every API call the SPA makes after login and report non-2xx / bad shapes. */
const BASE = "http://127.0.0.1:8787/api";
let cookie = "";
const stamp = Date.now();

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      "Accept-Language": "ar",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const sc = res.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, type: res.headers.get("content-type"), json, head: text.slice(0, 150) };
}

const cap = await call("GET", "/auth/captcha");
const reg = await call("POST", "/auth/register", {
  captchaKey: cap.json?.data?.key,
  captchaValue: "WRONG1",
  firstName: "تشخيص",
  lastName: "الجلسة",
  email: `diag-${stamp}@example.invalid`,
  phoneNumber: "0555998877",
  password: "Test12345",
});
console.log(`register(bad captcha) -> ${reg.status} ${reg.json?.code || ""}`);

// real register with a fresh captcha, using debug-free trick: read captcha from server log is unavailable,
// so reuse the debug endpoint only if enabled; otherwise create via API and skip registration.
console.log(`captcha debug available: ${cap.json?.data?.code ? "yes" : "no"}`);

const calls = [
  ["GET", "/auth/profile"],
  ["GET", "/users/dashboard"],
  ["GET", "/users/quota"],
  ["GET", "/requests/prefered-tire"],
  ["GET", "/referentiel/tires"],
  ["GET", "/referentiel/communes"],
  ["GET", "/requests?page=1&limit=10"],
];
for (const [m, p] of calls) {
  const r = await call(m, p);
  const okJson = r.type?.includes("application/json");
  console.log(`${String(r.status).padEnd(4)} ${okJson ? "json " : "HTML!"} ${p}  ${r.head.replace(/\s+/g, " ").slice(0, 90)}`);
}
