"use strict";

/**
 * كابتشا بلا حالة (Stateless) — تُستخدم على Vercel حيث لا يمكن الاعتماد على الذاكرة.
 *
 * الفكرة: لا نخزّن شيئاً؛ بل نضع بصمة الرمز ووقت الانتهاء داخل مفتاح موقّع بـ HMAC.
 * - الرمز نفسه لا يُعاد أبداً في الاستجابة (إلا مع debug).
 * - أي تعديل على المفتاح يُكشف بالتوقيع.
 * - الصلاحية 5 دقائق افتراضياً.
 *
 * ملاحظة: "الاستخدام مرة واحدة" غير مضمون بلا تخزين؛ الموقع الأصلي يعتمد جلسة/ذاكرة أيضاً.
 */

const crypto = require("node:crypto");
const { renderCaptcha, generateCode, ALPHABET } = require("./captcha");

function b64url(buffer) {
  return Buffer.from(buffer).toString("base64url");
}

class StatelessCaptcha {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || 5 * 60 * 1000;
    this.length = options.length || 5;
    this.debug = options.debug === true;
    this.secret = options.secret || process.env.CAPTCHA_SECRET || crypto.randomBytes(32);
  }

  fingerprint(code) {
    return crypto
      .createHmac("sha256", this.secret)
      .update(`${String(code).trim().toUpperCase()}|${this.length}`)
      .digest("base64url")
      .slice(0, 22);
  }

  sign(payload) {
    return crypto.createHmac("sha256", this.secret).update(payload).digest("base64url");
  }

  issue() {
    const code = generateCode(this.length);
    const payload = b64url(
      JSON.stringify({ f: this.fingerprint(code), e: Date.now() + this.ttlMs })
    );
    const key = `${payload}.${this.sign(payload)}`;
    const result = {
      key,
      image: `data:image/png;base64,${renderCaptcha(code).toString("base64")}`,
      expiresIn: Math.floor(this.ttlMs / 1000),
    };
    if (this.debug) result.code = code;
    return result;
  }

  verify(key, answer) {
    if (!key || typeof key !== "string" || !key.includes(".")) return { ok: false, reason: "missing_key" };
    const [payload, signature] = key.split(".");
    const expected = this.sign(payload);
    const a = Buffer.from(String(signature || ""));
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, reason: "bad_signature" };
    }
    let parsed;
    try {
      parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    } catch {
      return { ok: false, reason: "bad_payload" };
    }
    if (!parsed || Number(parsed.e) <= Date.now()) return { ok: false, reason: "expired" };
    const provided = this.fingerprint(answer);
    const ok = provided.length === String(parsed.f).length &&
      crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(String(parsed.f)));
    return ok ? { ok: true } : { ok: false, reason: "mismatch" };
  }
}

module.exports = { StatelessCaptcha, ALPHABET };
