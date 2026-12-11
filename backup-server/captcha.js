"use strict";

/**
 * مولّد كابتشا محلي بالكامل — لا يستخدم أي خدمة أو مكتبة خارجية.
 *
 * - يولّد صورة PNG (بخط نقطي مرسوم يدوياً) بحروف مُشوّهة وضجيج.
 * - لا يحتوي أي نص قابل للقراءة داخل الصورة، فلا يمكن استخراج الرمز من الشيفرة.
 * - التحقق يتم من طرف الخادم عبر مفتاح لمرة واحدة + مدة صلاحية + حد محاولات.
 */

const crypto = require("node:crypto");
const zlib = require("node:zlib");

/* ------------------------------------------------------------------ */
/* الخط النقطي 5×7                                                     */
/* ------------------------------------------------------------------ */

const GLYPHS = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  3: ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  5: ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  6: ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  9: ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
};

// استُبعدت I, L, O, 0, 1 لأنها تلبس على المستخدم.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/* ------------------------------------------------------------------ */
/* أدوات هندسية                                                        */
/* ------------------------------------------------------------------ */

function mat(a, b) {
  // ضرب مصفوفتين 3×3 ممثلتين كـ [a, b, c, d, e, f]
  const [a1, b1, c1, d1, e1, f1] = a;
  const [a2, b2, c2, d2, e2, f2] = b;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function invert([a, b, c, d, e, f]) {
  const det = a * d - b * c;
  if (!det) throw new Error("singular transform");
  const ia = d / det;
  const ib = -b / det;
  const ic = -c / det;
  const id = a / det;
  return [ia, ib, ic, id, -(ia * e + ic * f), -(ib * e + id * f)];
}

const T = (x, y) => [1, 0, 0, 1, x, y];
const R = (r) => [Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0];
const S = (s) => [s, 0, 0, s, 0, 0];
const SH = (k) => [1, 0, k, 1, 0, 0];

function apply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

/* ------------------------------------------------------------------ */
/* لوحة الرسم                                                          */
/* ------------------------------------------------------------------ */

function createCanvas(width, height) {
  const rgb = new Uint8Array(width * height * 3);
  return { width, height, rgb };
}

function setPixel(canvas, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
  if (alpha <= 0) return;
  const i = (y * canvas.width + x) * 3;
  const a = Math.min(1, alpha);
  canvas.rgb[i] = canvas.rgb[i] * (1 - a) + r * a;
  canvas.rgb[i + 1] = canvas.rgb[i + 1] * (1 - a) + g * a;
  canvas.rgb[i + 2] = canvas.rgb[i + 2] * (1 - a) + b * a;
}

function fillBackground(canvas) {
  const { width, height, rgb } = canvas;
  const top = [247, 250, 252];
  const bottom = [226, 234, 243];
  for (let y = 0; y < height; y++) {
    const t = height === 1 ? 0 : y / (height - 1);
    const r = top[0] + (bottom[0] - top[0]) * t;
    const g = top[1] + (bottom[1] - top[1]) * t;
    const b = top[2] + (bottom[2] - top[2]) * t;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      rgb[i] = r;
      rgb[i + 1] = g;
      rgb[i + 2] = b;
    }
  }
}

/* ------------------------------------------------------------------ */
/* رسم الحروف                                                          */
/* ------------------------------------------------------------------ */

const TEXT_COLORS = [
  [11, 43, 92],
  [18, 63, 122],
  [15, 76, 92],
  [67, 26, 92],
  [110, 30, 40],
  [22, 78, 60],
];

function drawGlyph(canvas, ch, x, y, scale, opts) {
  const rows = GLYPHS[ch];
  if (!rows) return;

  const rot = opts.rot;
  const shear = opts.shear;
  const matrix = mat(
    mat(
      mat(
        mat(T(x + 2.5 * scale, y + 3.5 * scale), R(rot)),
        // توسيط الحرف حول مركزه قبل الدوران
        T(-2.5 * scale, -3.5 * scale)
      ),
      SH(shear)
    ),
    S(scale)
  );
  const inv = invert(matrix);

  // حساب الإطار المحيط بعد التحويل
  const corners = [
    apply(matrix, 0, 0),
    apply(matrix, 5, 0),
    apply(matrix, 0, 7),
    apply(matrix, 5, 7),
  ];
  const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))) - 1);
  const maxX = Math.min(canvas.width - 1, Math.ceil(Math.max(...corners.map((c) => c[0]))) + 1);
  const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))) - 1);
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(...corners.map((c) => c[1]))) + 1);

  const [cr, cg, cb] = opts.color;
  const wave = opts.wave;
  const phase = opts.phase;
  const SAMPLES = 4;
  const step = 1 / SAMPLES;

  for (let py = minY; py <= maxY; py++) {
    for (let px = minX; px <= maxX; px++) {
      let hit = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const [gx0, gy0] = apply(inv, px + (sx + 0.5) * step, py + (sy + 0.5) * step);
          const gx = gx0 + wave * Math.sin(gy0 * 1.6 + phase);
          const gy = gy0;
          if (gx < 0 || gy < 0 || gx >= 5 || gy >= 7) continue;
          const row = rows[Math.floor(gy)];
          if (row && row[Math.floor(gx)] === "1") hit++;
        }
      }
      if (!hit) continue;
      const coverage = hit / (SAMPLES * SAMPLES);
      const shade = 1 + rand(-0.12, 0.12);
      setPixel(
        canvas,
        px,
        py,
        Math.min(255, cr * shade),
        Math.min(255, cg * shade),
        Math.min(255, cb * shade),
        coverage * 0.96
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* الضجيج                                                              */
/* ------------------------------------------------------------------ */

function drawNoise(canvas) {
  const { width, height } = canvas;

  // خطوط منحنية
  const curves = 3;
  for (let c = 0; c < curves; c++) {
    const amp = rand(4, 12);
    const freq = rand(0.02, 0.06);
    const phase = rand(0, Math.PI * 2);
    const baseY = rand(10, height - 10);
    const tone = pick([
      [100, 116, 139],
      [59, 130, 246],
      [148, 163, 184],
    ]);
    for (let x = 0; x < width; x++) {
      const y = baseY + amp * Math.sin(freq * x + phase);
      for (let d = -1; d <= 1; d++) {
        setPixel(canvas, x, Math.round(y + d), tone[0], tone[1], tone[2], 0.16);
      }
    }
  }

  // نقاط عشوائية
  for (let i = 0; i < 140; i++) {
    const x = Math.floor(rand(0, width));
    const y = Math.floor(rand(0, height));
    const tone = Math.floor(rand(70, 190));
    setPixel(canvas, x, y, tone, tone, tone + 10, rand(0.12, 0.4));
  }

  // قطع مستقيمة قصيرة
  for (let i = 0; i < 6; i++) {
    const x0 = rand(0, width);
    const y0 = rand(0, height);
    const len = rand(10, 40);
    const ang = rand(0, Math.PI);
    for (let t = 0; t < len; t++) {
      const x = Math.round(x0 + Math.cos(ang) * t);
      const y = Math.round(y0 + Math.sin(ang) * t);
      setPixel(canvas, x, y, 120, 132, 150, 0.2);
    }
  }
}

/* ------------------------------------------------------------------ */
/* ترميز PNG (بدون مكتبات)                                             */
/* ------------------------------------------------------------------ */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(canvas) {
  const { width, height, rgb } = canvas;
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    for (let x = 0; x < stride; x++) {
      raw[y * (stride + 1) + 1 + x] = rgb[y * stride + x];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/* ------------------------------------------------------------------ */
/* الواجهة العامة                                                      */
/* ------------------------------------------------------------------ */

function generateCode(length = 5) {
  const bytes = crypto.randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

function renderCaptcha(code, options = {}) {
  const width = options.width || 260;
  const height = options.height || 90;
  const canvas = createCanvas(width, height);
  fillBackground(canvas);

  const scale = options.scale || 6;
  const count = code.length;
  const spacing = Math.floor((width - 24) / Math.max(count, 1));
  const startX = Math.max(10, Math.floor((width - (count - 1) * spacing - 5 * scale) / 2));

  for (let i = 0; i < count; i++) {
    const ch = code[i];
    const x = startX + i * spacing + rand(-3, 3);
    const y = rand(16, height - 7 * scale - 14);
    drawGlyph(canvas, ch, x, y, scale, {
      rot: rand(-0.2, 0.2),
      shear: rand(-0.22, 0.22),
      color: TEXT_COLORS[i % TEXT_COLORS.length],
      wave: rand(0.06, 0.16),
      phase: rand(0, Math.PI * 2),
    });
  }

  drawNoise(canvas);
  return encodePNG(canvas);
}

class CaptchaService {
  constructor(options = {}) {
    this.ttlMs = options.ttlMs || 5 * 60 * 1000;
    this.maxAttempts = options.maxAttempts || 5;
    this.length = options.length || 5;
    this.secret = options.secret || crypto.randomBytes(32);
    this.entries = new Map();
    this.debug = options.debug === true;
    this.timer = setInterval(() => this.sweep(), 60 * 1000);
    if (this.timer.unref) this.timer.unref();
  }

  hash(code) {
    return crypto
      .createHmac("sha256", this.secret)
      .update(String(code).trim().toUpperCase())
      .digest();
  }

  sweep() {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }

  /** ينشئ تحدياً جديداً ويعيد صورة data URI جاهزة للعرض. */
  issue(meta = {}) {
    const code = generateCode(this.length);
    const key = crypto.randomBytes(18).toString("base64url");
    const png = renderCaptcha(code);
    this.entries.set(key, {
      hash: this.hash(code),
      expiresAt: Date.now() + this.ttlMs,
      attempts: 0,
      ip: meta.ip || null,
      used: false,
    });
    const result = {
      key,
      image: `data:image/png;base64,${png.toString("base64")}`,
      expiresIn: Math.floor(this.ttlMs / 1000),
    };
    if (this.debug) result.code = code;
    return result;
  }

  /**
   * يتحقق من الجواب. يعيد {ok:true} أو {ok:false, reason}
   * المفتاح يُستهلك بعد أول تحقق ناجح، ويُحذف بعد تجاوز المحاولات.
   */
  verify(key, answer) {
    if (!key || typeof key !== "string") return { ok: false, reason: "missing_key" };
    const entry = this.entries.get(key);
    if (!entry) return { ok: false, reason: "unknown_or_expired" };
    if (entry.used) return { ok: false, reason: "already_used" };
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return { ok: false, reason: "expired" };
    }

    entry.attempts += 1;
    if (entry.attempts > this.maxAttempts) {
      this.entries.delete(key);
      return { ok: false, reason: "too_many_attempts" };
    }

    const provided = this.hash(answer);
    const ok = provided.length === entry.hash.length && crypto.timingSafeEqual(provided, entry.hash);
    if (ok) {
      entry.used = true;
      this.entries.delete(key);
      return { ok: true };
    }
    return { ok: false, reason: "mismatch" };
  }
}

module.exports = { CaptchaService, renderCaptcha, generateCode, encodePNG, ALPHABET };
