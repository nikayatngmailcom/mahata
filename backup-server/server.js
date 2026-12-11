"use strict";

/**
 * E-MAHATA — خادم النسخة الاحتياطية
 *
 * يخدم الواجهة الثابتة (e-mahata-clone) ويوفّر نقاط النهاية التي تتوقعها الواجهة،
 * مع كابتشا محلية بالكامل وإشعارات تيليجرام عند تأكيد الطلب.
 *
 * التشغيل:  node server.js
 */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const { CaptchaService } = require("./captcha");
const { StatelessCaptcha } = require("./captcha-stateless");
const telegram = require("./telegram");
const { Store } = require("./store");
const qr = require("./qr");

const IS_SERVERLESS = Boolean(process.env.VERCEL) || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

/* ------------------------------------------------------------------ */
/* الإعدادات                                                           */
/* ------------------------------------------------------------------ */

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const STATIC_DIR = path.resolve(ROOT, "..", "e-mahata-clone");

const DEFAULT_CONFIG = {
  port: 8787,
  host: "127.0.0.1",
  publicUrl: "",
  sessionTtlHours: 12,
  quotaPerYear: 2,
  captchaDebug: false,
  adminToken: "",
  trustProxy: false,
};

function loadConfig() {
  const file = path.join(ROOT, "config.json");
  let userConfig = {};
  try {
    userConfig = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    /* يستخدم الافتراضي */
  }
  return { ...DEFAULT_CONFIG, ...userConfig };
}

const CONFIG = loadConfig();

// متغيرات البيئة لها الأولوية (تُضبط من لوحة Vercel).
if (process.env.PUBLIC_URL) CONFIG.publicUrl = process.env.PUBLIC_URL;
if (!CONFIG.publicUrl) {
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercelHost) CONFIG.publicUrl = `https://${vercelHost}`;
}

function loadAdminToken() {
  if (CONFIG.adminToken) return CONFIG.adminToken;
  const file = path.join(DATA_DIR, "admin-token.txt");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) return existing;
  } catch {
    /* يُنشأ أدناه */
  }
  const token = crypto.randomBytes(24).toString("base64url");
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, token, "utf8");
  } catch (error) {
    // على Vercel القرص للقراءة فقط: يبقى المفتاح صالحاً لهذه العملية فقط.
    // الأفضل ضبط ADMIN_TOKEN في متغيرات البيئة ليصبح ثابتاً.
    console.warn(`[admin] تعذّر حفظ مفتاح الإدارة (${error.message}) — اضبط ADMIN_TOKEN`);
  }
  return token;
}

const store = new Store(DATA_DIR);
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || loadAdminToken();

/**
 * سرّ توقيع الكابتشا على Vercel — بلا أي إعداد يدوي.
 *
 * المشكلة: كل نسخة من الدالة تشغّل عمليتها الخاصة، فلو وُلّد السرّ عشوائياً
 * لكل نسخة لما قُبل رمز صادر من نسخة أخرى. الحل: نشتق سرّاً ثابتاً من قيم
 * موجودة أصلاً في بيئة Vercel (معرّف المشروع + توكن KV + توكن البوت).
 * نفس المشروع = نفس السرّ في كل النسخ وكل عمليات النشر.
 *
 * CAPTCHA_SECRET يبقى اختيارياً لمن يريد تثبيت السرّ يدوياً؛ وجوده يتقدّم.
 */
function stableCaptchaSecret() {
  if (process.env.CAPTCHA_SECRET) return process.env.CAPTCHA_SECRET;
  const material = [
    process.env.VERCEL_PROJECT_ID,
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN,
    process.env.TELEGRAM_BOT_TOKEN,
    "e-mahata/captcha/v1",
  ]
    .filter(Boolean)
    .join("|");
  return crypto.createHash("sha256").update(material).digest("hex");
}

// على Vercel لا يمكن الاعتماد على الذاكرة بين الطلبات → كابتشا موقّعة بلا حالة.
const captcha = IS_SERVERLESS
  ? new StatelessCaptcha({
      ttlMs: 5 * 60 * 1000,
      length: 5,
      debug: CONFIG.captchaDebug,
      secret: stableCaptchaSecret(),
    })
  : new CaptchaService({
      ttlMs: 5 * 60 * 1000,
      maxAttempts: 5,
      length: 5,
      debug: CONFIG.captchaDebug,
    });

/* ------------------------------------------------------------------ */
/* أدوات مساعدة                                                        */
/* ------------------------------------------------------------------ */

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function fail(res, status, message, code) {
  sendJson(res, status, { message, ...(code ? { code } : {}) });
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("PAYLOAD_TOO_LARGE"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("INVALID_JSON"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie;
  if (!header) return {};
  const out = {};
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function clientIp(req) {
  if (CONFIG.trustProxy) {
    const forwarded = req.headers["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.length) return forwarded.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "unknown";
}

const SESSION_COOKIE = "emahata_sid";
const SESSION_TTL_MS = CONFIG.sessionTtlHours * 60 * 60 * 1000;

function sessionCookie(sid, maxAgeSeconds) {
  const parts = [
    `${SESSION_COOKIE}=${sid}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (CONFIG.publicUrl.startsWith("https://")) parts.push("Secure");
  return parts.join("; ");
}

function currentUser(req) {
  const sid = parseCookies(req)[SESSION_COOKIE];
  const session = store.getSession(sid);
  if (!session) return null;
  const user = store.findUserById(session.userId);
  if (!user) return null;
  return { user, sid };
}

function publicUser(user) {
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phoneNumber: user.phoneNumber,
    carteGriseNum: user.carteGriseNum || "",
    carteGrise: user.carteGriseNum || "",
    isVerified: user.isVerified !== false,
    createdAt: user.createdAt,
  };
}

/* ------------------------- حدّ المعدل ------------------------------ */

const rateBuckets = new Map();

function rateLimit(key, { windowMs, max }) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (rateBuckets.size > 5000) {
    for (const [k, b] of rateBuckets) if (b.resetAt <= now) rateBuckets.delete(k);
  }
  return { allowed: bucket.count <= max, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
}

/* ------------------------- كلمات المرور ---------------------------- */

function hashPassword(password, salt) {
  const useSalt = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(password), useSalt, 64).toString("hex");
  return { salt: useSalt, hash };
}

function verifyPassword(password, user) {
  if (!user || !user.passwordSalt || !user.passwordHash) return false;
  const candidate = crypto.scryptSync(String(password), user.passwordSalt, 64);
  const stored = Buffer.from(user.passwordHash, "hex");
  return candidate.length === stored.length && crypto.timingSafeEqual(candidate, stored);
}

/* ------------------------- التحقق من المدخلات ---------------------- */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^0[5-7]\d{8}$/;

function normalizePhone(value) {
  return String(value || "").replace(/[^\d+]/g, "");
}

function validateRegistration(body) {
  const errors = [];
  const firstName = String(body.firstName || "").trim();
  const lastName = String(body.lastName || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const phoneNumber = normalizePhone(body.phoneNumber);
  const password = String(body.password || "");

  if (firstName.length < 2) errors.push("الاسم الأول قصير جداً");
  if (lastName.length < 2) errors.push("اللقب قصير جداً");
  if (!EMAIL_RE.test(email)) errors.push("البريد الإلكتروني غير صحيح");
  if (!PHONE_RE.test(phoneNumber)) errors.push("رقم الهاتف غير صحيح (مثال: 0555123456)");
  if (password.length < 8) {
    errors.push("كلمة المرور يجب أن تكون 8 أحرف على الأقل");
  } else if (!(/[A-Z]/.test(password) && /[a-z]/.test(password) && /\d/.test(password))) {
    // نفس قاعدة الموقع الأصلي: رفض كلمات المرور المكوّنة من أرقام فقط أو حروف فقط
    errors.push(
      "كلمة المرور ضعيفة: يجب أن تجمع بين حروف كبيرة وصغيرة وأرقام (8 أحرف على الأقل)"
    );
  }

  return {
    errors,
    value: {
      firstName,
      lastName,
      email,
      phoneNumber,
      password,
      carteGriseNum: String(body.carteGriseCorrectedNum || body.carteGriseNum || "").trim(),
      lang: body.lang === "fr" ? "fr" : "ar",
    },
  };
}

/* ------------------------------------------------------------------ */
/* الكيانات المشتقة                                                    */
/* ------------------------------------------------------------------ */

function quotaFor(user) {
  const year = new Date().getFullYear();
  const used = store
    .ordersForUser(user.id)
    .filter((order) => order.status !== "ANNULE" && new Date(order.createdAt).getFullYear() === year)
    .reduce((sum, order) => sum + Number(order.quantity || 0), 0);
  const limit = Number(CONFIG.quotaPerYear);
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    year,
    resetAt: `${year + 1}-01-01`,
  };
}

function statsFor(user) {
  const orders = store.ordersForUser(user.id);
  // الطلب الملغى يُنزع من طلبات الزبون ولا يُحتسب في إحصاءاته.
  const active = orders.filter((o) => o.status !== "ANNULE");
  return {
    totalOrders: active.length,
    pendingOrders: active.filter((o) => o.status === "EN_ATTENTE").length,
    readyOrders: active.filter((o) => o.status === "PRET").length,
    deliveredOrders: active.filter((o) => o.status === "LIVRE").length,
    cancelledOrders: 0,
  };
}

function orderView(order) {
  return {
    id: order.id,
    status: order.status,
    quantity: order.quantity,
    totalPrice: order.totalPrice,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt || order.createdAt,
    codeCommune: order.codeCommune,
    communeName: order.communeName,
    wilayaName: order.wilayaName,
    qrUsed: Boolean(order.qrUsed),
    tire: order.product,
    product: order.product,
  };
}

/* ------------------------------------------------------------------ */
/* سجل إشعارات تيليجرام (للتشخيص)                                     */
/* ------------------------------------------------------------------ */

const notificationLog = [];

function logNotification(entry) {
  notificationLog.unshift(entry);
  if (notificationLog.length > 50) notificationLog.pop();
}

function notifyOrder(order) {
  const entry = {
    orderId: order.id,
    at: new Date().toISOString(),
    status: "pending",
    error: null,
  };
  logNotification(entry);
  telegram
    .notifyNewOrder(order)
    .then((result) => {
      entry.status = result.ok ? "sent" : "failed";
      entry.error = result.error || null;
    })
    .catch((error) => {
      entry.status = "failed";
      entry.error = error.message;
      console.error("[telegram] استثناء أثناء الإرسال:", error.message);
    });
}

/**
 * إلغاء طلب من أي مسار (زبون أو زر تيليجرام).
 * - يغيّر الحالة إلى ANNULE ويعيد المخزون.
 * - الطلب الملغى يُنزع تلقائياً من قائمة طلبات الزبون (ordersForUser).
 */
async function cancelOrderById(id, by = "telegram", options = {}) {
  const order = store.findOrder(id);
  if (!order) return { ok: false, error: "الطلب غير موجود" };
  if (order.status === "ANNULE") return { ok: true, already: true, order };
  if (order.status === "LIVRE") return { ok: false, error: "لا يمكن إلغاء طلب مُسلّم" };

  const now = new Date().toISOString();
  const updated = store.updateOrder(order.id, {
    status: "ANNULE",
    updatedAt: now,
    cancelledAt: now,
    cancelledBy: by,
    hiddenFromUser: true,
  });

  if (order.status === "PRET") {
    store.updateStock(order.product.code, store.stockFor(order.product.code) + order.quantity);
  }

  if (options.notify !== false) {
    telegram.notifyOrderStatus(updated, "ANNULE").catch(() => {});
  }

  return { ok: true, order: updated };
}

/* ------------------------------------------------------------------ */
/* نقاط النهاية                                                        */
/* ------------------------------------------------------------------ */

async function handleApi(req, res, url) {
  await store.init();
  const pathname = url.pathname.replace(/^\/api/, "") || "/";
  const method = req.method.toUpperCase();
  const ip = clientIp(req);

  /* ---------------------------- الصحة ---------------------------- */
  if (pathname === "/health" && method === "GET") {
    return sendJson(res, 200, {
      ok: true,
      service: "e-mahata-backup",
      version: "1.0.0",
      time: new Date().toISOString(),
      telegramConfigured: telegram.isConfigured(),
      storage: store.cloud ? "kv" : "files",
      captcha: IS_SERVERLESS ? "stateless" : "memory",
      users: store.users.length,
      orders: store.orders.length,
      products: store.products.length,
      communes: store.communes.length,
    });
  }

  /* --------------------------- الكابتشا -------------------------- */
  if (pathname === "/auth/captcha" && method === "GET") {
    const limit = rateLimit(`captcha:${ip}`, { windowMs: 60 * 1000, max: 30 });
    if (!limit.allowed) return fail(res, 429, "طلبات كثيرة، حاول بعد قليل");
    const challenge = captcha.issue({ ip });
    return sendJson(res, 200, { data: challenge });
  }

  /* --------------------------- التسجيل --------------------------- */
  if (pathname === "/auth/register" && method === "POST") {
    const limit = rateLimit(`register:${ip}`, { windowMs: 10 * 60 * 1000, max: 10 });
    if (!limit.allowed) return fail(res, 429, "محاولات تسجيل كثيرة، حاول لاحقاً");

    const body = await readBody(req);
    const check = captcha.verify(body.captchaKey, body.captchaValue);
    if (!check.ok) {
      return fail(res, 400, "رمز التحقق غير صحيح أو منتهي الصلاحية", "CAPTCHA_INVALID");
    }

    const { errors, value } = validateRegistration(body);
    if (errors.length) return fail(res, 400, errors[0], "VALIDATION_ERROR");
    if (store.findUserByEmail(value.email)) {
      return fail(res, 409, "يوجد حساب مسجّل بهذا البريد الإلكتروني", "EMAIL_EXISTS");
    }

    const { salt, hash } = hashPassword(value.password);
    const user = store.addUser({
      id: crypto.randomUUID(),
      firstName: value.firstName,
      lastName: value.lastName,
      email: value.email,
      phoneNumber: value.phoneNumber,
      carteGriseNum: value.carteGriseNum,
      lang: value.lang,
      passwordSalt: salt,
      passwordHash: hash,
      isVerified: true,
      createdAt: new Date().toISOString(),
    });

    const sid = store.createSession(user.id, SESSION_TTL_MS);
    res.setHeader("Set-Cookie", sessionCookie(sid, Math.floor(SESSION_TTL_MS / 1000)));
    return sendJson(res, 200, { data: publicUser(user), success: true });
  }

  /* ---------------------------- الدخول --------------------------- */
  if (pathname === "/auth/login" && method === "POST") {
    const limit = rateLimit(`login:${ip}`, { windowMs: 10 * 60 * 1000, max: 15 });
    if (!limit.allowed) return fail(res, 429, "محاولات دخول كثيرة، حاول لاحقاً");

    const body = await readBody(req);
    const check = captcha.verify(body.captchaKey, body.captchaValue);
    if (!check.ok) {
      return fail(res, 400, "رمز التحقق غير صحيح أو منتهي الصلاحية", "CAPTCHA_INVALID");
    }

    const user = store.findUserByEmail(body.email);
    if (!user || !verifyPassword(body.password, user)) {
      return fail(res, 401, "البريد الإلكتروني أو كلمة المرور غير صحيحة", "INVALID_CREDENTIALS");
    }

    const sid = store.createSession(user.id, SESSION_TTL_MS);
    res.setHeader("Set-Cookie", sessionCookie(sid, Math.floor(SESSION_TTL_MS / 1000)));
    return sendJson(res, 200, { data: { user: publicUser(user) }, success: true });
  }

  /* --------------------------- الخروج ---------------------------- */
  if (pathname === "/auth/logout" && method === "POST") {
    const sid = parseCookies(req)[SESSION_COOKIE];
    store.destroySession(sid);
    res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/auth/language" && method === "PATCH") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح");
    const body = await readBody(req);
    store.updateUser(auth.user.id, { lang: body.lang === "fr" ? "fr" : "ar" });
    return sendJson(res, 200, { success: true });
  }

  /* --------------------------- المرجعيات ------------------------- */
  if (pathname === "/referentiel/tires" && method === "GET") {
    // الكتالوج الكامل (400 منتج) محفوظ في data/tires.json؛
    // تُعرض هنا المنتجات المفعّلة فقط كما في الموقع الأصلي (isEnabled=false = موقوف).
    const products = store.products.filter((p) => p.isEnabled !== false);
    return sendJson(res, 200, { data: { products } });
  }

  // نفس واجهة الموقع الأصلي العامة: /api/tires?page=&limit= (الكتالوج كاملاً)
  if (pathname === "/tires" && method === "GET") {
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const all = store.products;
    const totalPages = Math.max(1, Math.ceil(all.length / limit));
    return sendJson(res, 200, {
      success: true,
      data: {
        tires: all.slice((page - 1) * limit, page * limit),
        pagination: { page, limit, total: all.length, totalPages },
      },
    });
  }

  if (pathname === "/referentiel/communes" && method === "GET") {
    return sendJson(res, 200, { data: { communes: store.communes } });
  }

  /* ------------------------ استرجاع كلمة المرور ------------------ */
  if (pathname === "/auth/forgot-password" && method === "POST") {
    const limit = rateLimit(`forgot:${ip}`, { windowMs: 15 * 60 * 1000, max: 8 });
    if (!limit.allowed) return fail(res, 429, "محاولات كثيرة، حاول لاحقاً");
    const body = await readBody(req);
    const user = store.findUserByEmail(body.email);
    if (user) {
      const otp = String(crypto.randomInt(100000, 999999));
      store.updateUser(user.id, { resetOtp: otp, resetOtpExpiresAt: Date.now() + 10 * 60 * 1000 });
      console.log(`[reset] رمز إعادة التعيين للمستخدم ${user.email}: ${otp}`);
      if (telegram.isConfigured()) {
        telegram
          .sendMessage(
            `<b>رمز إعادة تعيين كلمة المرور</b>\nالحساب: ${telegram.escapeHtml(
              user.email
            )}\nالرمز: <code>${otp}</code>\nصالح 10 دقائق.`
          )
          .catch(() => {});
      }
    }
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/auth/verify-reset-otp" && method === "POST") {
    const body = await readBody(req);
    const user = store.findUserByEmail(body.email);
    if (
      !user ||
      !user.resetOtp ||
      user.resetOtp !== String(body.otp) ||
      (user.resetOtpExpiresAt || 0) < Date.now()
    ) {
      return fail(res, 400, "الرمز غير صحيح أو منتهي الصلاحية", "OTP_INVALID");
    }
    return sendJson(res, 200, { success: true, data: { email: user.email } });
  }

  if (pathname === "/auth/reset-password" && method === "POST") {
    const body = await readBody(req);
    const user = store.findUserByEmail(body.email);
    if (!user) return fail(res, 400, "الحساب غير موجود");
    if (String(body.newPassword || "").length < 8) {
      return fail(res, 400, "كلمة المرور يجب أن تكون 8 أحرف على الأقل");
    }
    const { salt, hash } = hashPassword(body.newPassword);
    store.updateUser(user.id, {
      passwordSalt: salt,
      passwordHash: hash,
      resetOtp: null,
      resetOtpExpiresAt: null,
    });
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/auth/change-expired-password" && method === "POST") {
    const body = await readBody(req);
    const user = store.findUserByEmail(body.email);
    if (!user || !verifyPassword(body.oldPassword, user)) {
      return fail(res, 401, "كلمة المرور الحالية غير صحيحة");
    }
    if (String(body.newPassword || "").length < 8) {
      return fail(res, 400, "كلمة المرور يجب أن تكون 8 أحرف على الأقل");
    }
    const { salt, hash } = hashPassword(body.newPassword);
    store.updateUser(user.id, { passwordSalt: salt, passwordHash: hash });
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/auth/verify-email" && method === "POST") {
    const auth = currentUser(req);
    if (auth) store.updateUser(auth.user.id, { isVerified: true });
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/auth/resend-verification" && method === "POST") {
    return sendJson(res, 200, { success: true });
  }

  /* ----------------------- الحساب واللوحة ------------------------ */
  if (pathname === "/auth/profile" && method === "GET") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const quota = quotaFor(auth.user);
    return sendJson(res, 200, {
      success: true,
      data: { ...publicUser(auth.user), quotaUsed: quota.used, quota },
    });
  }

  if (pathname === "/users/dashboard" && method === "GET") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    return sendJson(res, 200, {
      success: true,
      data: {
        user: publicUser(auth.user),
        quota: quotaFor(auth.user),
        stats: statsFor(auth.user),
      },
    });
  }

  if (pathname === "/users/quota" && method === "GET") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    return sendJson(res, 200, { success: true, data: quotaFor(auth.user) });
  }

  if (pathname === "/users/dashboard/reveal" && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    await readBody(req).catch(() => ({}));
    return sendJson(res, 200, { success: true, data: publicUser(auth.user) });
  }

  if (pathname === "/users/update-user-infos" && method === "PATCH") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const body = await readBody(req);
    const firstName = String(body.firstName || "").trim();
    const lastName = String(body.lastName || "").trim();
    if (firstName.length < 2 || lastName.length < 2) return fail(res, 400, "الاسم غير صحيح");
    store.updateUser(auth.user.id, { firstName, lastName });
    return sendJson(res, 200, { success: true, data: publicUser(store.findUserById(auth.user.id)) });
  }

  if (pathname === "/users/update-phone-number" && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const body = await readBody(req);
    const phone = normalizePhone(body.phoneNumber || body.phone || body.newPhoneNumber);
    if (!PHONE_RE.test(phone)) return fail(res, 400, "رقم الهاتف غير صحيح");
    store.updateUser(auth.user.id, { phoneNumber: phone });
    return sendJson(res, 200, { success: true, data: publicUser(store.findUserById(auth.user.id)) });
  }

  if (pathname === "/users/update-matricule" && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const body = await readBody(req);
    const value = String(body.carteGriseNum || body.matricule || "").trim();
    if (!/^\d{5}-\d{3}-\d{2}$/.test(value)) {
      return fail(res, 400, "رقم البطاقة الرمادية غير صحيح (مثال: 12345-678-90)");
    }
    store.updateUser(auth.user.id, { carteGriseNum: value });
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/users/request-update/matricule" && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const body = await readBody(req);
    console.log(`[matricule] طلب تعديل من ${auth.user.email}:`, body);
    return sendJson(res, 200, { success: true });
  }

  if (pathname === "/auth/update-email" && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const body = await readBody(req);
    const email = String(body.email || body.newEmail || "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return fail(res, 400, "البريد الإلكتروني غير صحيح");
    if (store.findUserByEmail(email)) return fail(res, 409, "البريد مستخدم مسبقاً");
    store.updateUser(auth.user.id, { email });
    return sendJson(res, 200, { success: true });
  }

  /* ---------------------------- الطلبات -------------------------- */
  if (pathname === "/requests/prefered-tire" && method === "GET") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const previous = store.ordersForUser(auth.user.id).find((o) => o.status !== "ANNULE");
    return sendJson(res, 200, { success: true, data: { tire: previous ? previous.product : null } });
  }

  const stockMatch = pathname.match(/^\/requests\/stock\/(.+)$/);
  if (stockMatch && method === "GET") {
    const tireId = decodeURIComponent(stockMatch[1]);
    return sendJson(res, 200, { success: true, data: { available: store.stockFor(tireId) } });
  }

  if (pathname === "/requests" && method === "GET") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const page = Math.max(1, Number(url.searchParams.get("page") || 1));
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 10)));
    // الملغى (سواء من الزبون أو من تيليجرام) يُنزع من قائمة طلباته.
    const all = store.ordersForUser(auth.user.id).filter((o) => o.status !== "ANNULE");
    const totalPages = Math.max(1, Math.ceil(all.length / limit));
    const slice = all.slice((page - 1) * limit, page * limit).map(orderView);
    const pagination = { page, limit, total: all.length, totalPages };
    // الواجهة تقرأ data.requests، ونُبقي الحقول في الجذر لتوافق أي مستهلك آخر.
    return sendJson(res, 200, {
      success: true,
      data: { requests: slice, pagination },
      requests: slice,
      pagination,
    });
  }

  if (pathname === "/requests" && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");

    const body = await readBody(req);
    const quantity = Math.max(1, Math.min(4, Number(body.quantity || 1)));
    const product = store.findProduct(body.tireId);
    const commune = store.findCommune(body.codeCommune);

    // المنتجات الموقوفة (isEnabled=false) لا تُعرض ولا تُطلب، كما في الموقع الأصلي.
    if (!product || product.isEnabled === false)
      return fail(res, 400, "المنتج غير موجود", "PRODUCT_NOT_FOUND");
    if (!commune) return fail(res, 400, "البلدية غير موجودة", "COMMUNE_NOT_FOUND");
    if (auth.user.isVerified === false) {
      return fail(res, 403, "Account not verified", "ACCOUNT_NOT_VERIFIED");
    }

    const quota = quotaFor(auth.user);
    if (quota.used + quantity > quota.limit) {
      return fail(res, 403, "Quota exceeded: annual limit reached", "QUOTA_EXCEEDED");
    }

    const available = store.stockFor(product.code);
    const status = available >= quantity ? "PRET" : "EN_ATTENTE";
    const unitPrice = Number(product.price) || 0;
    const createdAt = new Date().toISOString();

    const order = store.addOrder({
      userId: auth.user.id,
      status,
      quantity,
      unitPrice,
      totalPrice: unitPrice * quantity,
      codeCommune: commune.CODE_COMMUNE,
      communeName: commune.DESIGNATION_ar || commune.DESIGNATION,
      wilayaName:
        (commune.Wilaya && (commune.Wilaya.DESIGNATION_ar || commune.Wilaya.DESIGNATION)) || "",
      product: {
        code: product.code,
        brand: product.brand,
        dimension: product.dimension,
        price: unitPrice,
      },
      customer: {
        firstName: auth.user.firstName,
        lastName: auth.user.lastName,
        phoneNumber: auth.user.phoneNumber,
        email: auth.user.email,
        carteGrise: auth.user.carteGriseNum || "",
      },
      createdAt,
      updatedAt: createdAt,
      qrUsed: false,
    });

    if (status === "PRET" && available > 0) {
      store.updateStock(product.code, Math.max(0, available - quantity));
    }

    notifyOrder(order);

    return sendJson(res, 200, {
      success: true,
      data: {
        request: orderView(order),
        stockStatus: {
          status,
          message:
            status === "PRET"
              ? "طلبك جاهز للاستلام من المحطة المختارة."
              : "تم تسجيل طلبك في قائمة الانتظار، سيتم إعلامك عند توفره.",
        },
      },
    });
  }

  const requestMatch = pathname.match(/^\/requests\/(\d+)$/);
  if (requestMatch) {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const order = store.findOrder(requestMatch[1]);
    if (!order || order.userId !== auth.user.id) {
      return fail(res, 404, "الطلب غير موجود", "NOT_FOUND");
    }

    if (method === "GET") {
      const view = orderView(order);
      const qrCodeImage = qr.forOrder(order);
      return sendJson(res, 200, {
        success: true,
        data: { request: view, qrCodeImage },
        request: view,
        qrCodeImage,
      });
    }

    if (method === "DELETE") {
      const result = await cancelOrderById(order.id, `user:${auth.user.email}`);
      if (!result.ok) return fail(res, 400, result.error || "تعذّر الإلغاء");
      await store.flush();
      return sendJson(res, 200, { success: true });
    }
  }

  const cancelMatch = pathname.match(/^\/requests\/(\d+)\/cancel$/);
  if (cancelMatch && method === "POST") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const order = store.findOrder(cancelMatch[1]);
    if (!order || order.userId !== auth.user.id) return fail(res, 404, "الطلب غير موجود");
    const result = await cancelOrderById(order.id, `user:${auth.user.email}`);
    if (!result.ok) return fail(res, 400, result.error || "تعذّر الإلغاء");
    await store.flush();
    return sendJson(res, 200, { success: true });
  }

  const detailsMatch = pathname.match(/^\/requests\/details\/(\d+)$/);
  if (detailsMatch && method === "GET") {
    const auth = currentUser(req);
    if (!auth) return fail(res, 401, "غير مصرّح", "UNAUTHORIZED");
    const order = store.findOrder(detailsMatch[1]);
    if (!order || order.userId !== auth.user.id) return fail(res, 404, "الطلب غير موجود");
    const view = orderView(order);
    const qrCodeImage = qr.forOrder(order);
    return sendJson(res, 200, {
      success: true,
      data: { request: view, qrCodeImage },
      request: view,
      qrCodeImage,
    });
  }

  /* ------------------------- ويبهوك تيليجرام ---------------------- */
  if (pathname === "/telegram/webhook" && method === "POST") {
    const secret = telegram.TELEGRAM.webhookSecret;
    if (secret && req.headers["x-telegram-bot-api-secret-token"] !== secret) {
      return fail(res, 401, "توقيع غير صحيح");
    }
    const update = await readBody(req).catch(() => ({}));
    const result = await telegram.handleUpdate(update, cancelOrderById);
    await store.flush();
    return sendJson(res, 200, { ok: true, handled: Boolean(result && result.ok) });
  }

  /* ---------------------------- الإدارة -------------------------- */
  if (pathname.startsWith("/admin/")) {
    const token = req.headers["x-admin-token"];
    if (token !== ADMIN_TOKEN) return fail(res, 401, "مفتاح الإدارة غير صحيح", "ADMIN_UNAUTHORIZED");

    if (pathname === "/admin/summary" && method === "GET") {
      return sendJson(res, 200, {
        users: store.users.length,
        orders: store.orders.length,
        lastOrders: store.orders.slice(-10).reverse().map(orderView),
        notifications: notificationLog.slice(0, 20),
        telegramConfigured: telegram.isConfigured(),
      });
    }

    if (pathname === "/admin/telegram-test" && method === "POST") {
      const result = await telegram.testConnection();
      return sendJson(res, result.ok ? 200 : 502, result);
    }

    // على Vercel لا يوجد polling، لذا نسجّل ويبهوك تيليجرام على العنوان العام.
    if (pathname === "/admin/telegram-webhook" && method === "POST") {
      if (!CONFIG.publicUrl) {
        return fail(res, 400, "العنوان العام غير مضبوط: اضبط PUBLIC_URL");
      }
      const result = await telegram.setWebhook(CONFIG.publicUrl);
      return sendJson(res, result.ok ? 200 : 502, {
        ...result,
        webhookUrl: `${String(CONFIG.publicUrl).replace(/\/$/, "")}/api/telegram/webhook`,
      });
    }
  }

  return fail(res, 404, "نقطة النهاية غير موجودة", "API_NOT_FOUND");
}

/* ------------------------------------------------------------------ */
/* الملفات الثابتة                                                     */
/* ------------------------------------------------------------------ */

function serveStatic(req, res, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return fail(res, 400, "مسار غير صالح");
  }
  if (pathname === "/") pathname = "/index.html";

  const filePath = path.resolve(STATIC_DIR, "." + pathname);
  if (!filePath.startsWith(STATIC_DIR + path.sep) && filePath !== STATIC_DIR) {
    return fail(res, 403, "ممنوع");
  }

  const sendFile = (target) => {
    const ext = path.extname(target).toLowerCase();
    const stat = fs.statSync(target);
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": stat.size,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "X-Frame-Options": "SAMEORIGIN",
      ...(ext === ".html" || path.basename(target) === "index.html"
        ? { "Cache-Control": "no-store" }
        : { "Cache-Control": "public, max-age=86400" }),
    };
    res.writeHead(200, headers);
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(target).pipe(res);
  };

  try {
    const stat = fs.statSync(filePath);
    if (stat.isFile()) return sendFile(filePath);
  } catch {
    /* يمرّر إلى SPA fallback */
  }

  const isAsset = /\.[a-z0-9]{2,5}$/i.test(pathname);
  if (!isAsset && (req.method === "GET" || req.method === "HEAD")) {
    const indexFile = path.join(STATIC_DIR, "index.html");
    if (fs.existsSync(indexFile)) return sendFile(indexFile);
  }

  return fail(res, 404, "الملف غير موجود");
}

/* ------------------------------------------------------------------ */
/* الخادم                                                              */
/* ------------------------------------------------------------------ */

/**
 * معالج الطلب الواحد — يعمل على خادم Node محلي وعلى Vercel (serverless).
 * لا يستدعي listen، ولا يفترض وجود حالة في الذاكرة بين الطلبات.
 */
async function handle(req, res) {
  const started = Date.now();
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  } catch {
    return fail(res, 400, "طلب غير صالح");
  }

  res.on("finish", () => {
    if (process.env.LOG_REQUESTS === "1") {
      console.log(`${req.method} ${url.pathname} → ${res.statusCode} (${Date.now() - started}ms)`);
    }
  });

  try {
    if (req.method === "OPTIONS" && url.pathname.startsWith("/api/")) {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "same-origin",
        "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Accept-Language, X-Admin-Token",
      });
      return res.end();
    }

    if (url.pathname.startsWith("/api/")) {
      const result = await handleApi(req, res, url);
      // على Vercel نثبّت التغييرات في KV قبل انتهاء التنفيذ.
      await store.flush().catch((error) => console.error("[store] flush:", error.message));
      return result;
    }

    return serveStatic(req, res, url);
  } catch (error) {
    const status = error.status || 500;
    if (status >= 500) console.error("[server]", error);
    if (!res.headersSent) fail(res, status, error.message || "خطأ داخلي");
    else res.end();
  }
}

/* ------------------------------------------------------------------ */
/* التشغيل المحلي                                                     */
/* ------------------------------------------------------------------ */

function startPollingIfReady() {
  if (IS_SERVERLESS || !telegram.isConfigured()) return null;
  const offsetFile = path.join(DATA_DIR, "telegram-offset.json");
  let offset = 0;
  try {
    offset = Number(JSON.parse(fs.readFileSync(offsetFile, "utf8")).offset || 0);
  } catch {
    /* أول تشغيل */
  }
  const persistOffset = (value) => {
    try {
      fs.writeFileSync(offsetFile, JSON.stringify({ offset: value }), "utf8");
    } catch {
      /* ignore */
    }
  };
  const stop = telegram.startPolling((id, by) => cancelOrderById(id, by || "تيليجرام"), {
    offset,
    persistOffset,
  });
  console.log(`  أزرار تيليجرام: تعمل (long polling) — زر «إلغاء الطلب» مفعّل`);
  return stop;
}

if (require.main === module) {
  const server = http.createServer(handle);
  server.listen(CONFIG.port, CONFIG.host, () => {
    const where = `http://${CONFIG.host}:${CONFIG.port}/`;
    console.log("");
    console.log("  E-MAHATA — النسخة الاحتياطية");
    console.log("  ------------------------------------------");
    console.log(`  العنوان       : ${where}`);
    console.log(`  مجلد الواجهة  : ${STATIC_DIR}`);
    console.log(
      `  تيليجرام      : ${telegram.isConfigured() ? "مهيّأ ✅" : "غير مهيّأ ⚠️  (عدّل telegram.js أو متغيرات البيئة)"}`
    );
    console.log(`  مفتاح الإدارة : ${ADMIN_TOKEN}`);
    console.log(
      `  الكابتشا      : ${IS_SERVERLESS ? "بلا حالة" : "محلية"} ${
        CONFIG.captchaDebug ? "(وضع الاختبار: الرمز يظهر في الرد)" : ""
      }`
    );
    startPollingIfReady();
    console.log("");
  });
}

module.exports = { handle, cancelOrderById, store, ADMIN_TOKEN };
