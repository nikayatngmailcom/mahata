"use strict";

/**
 * مولّد رموز QR محلي بدون أي مكتبات خارجية.
 *
 * المواصفات المستخدمة:
 *   - الإصدار 3 (مصفوفة 29×29)
 *   - مستوى تصحيح الأخطاء M  (44 بايت بيانات + 26 بايت تصحيح)
 *   - الوضع الثنائي (byte mode) — مناسب للنصوص اللاتينية والأرقام
 *   - اختيار أفضل قناع من الأقنعة الثمانية حسب درجة الجزاء القياسية
 *
 * الحد الأقصى للحمولة: 42 بايت. أي نص أطول يُرفض بخطأ واضح
 * (خادم الطلبات يولّد حمولة قصيرة دائماً).
 */

const { encodePNG } = require("./captcha");

const VERSION = 3;
const SIZE = 17 + 4 * VERSION; // 29
const DATA_CODEWORDS = 44;
const EC_CODEWORDS = 26;
const EC_LEVEL_BITS = 0b00; // M

/* ------------------------------ حقل جالوا ------------------------------ */

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(function initGalois() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d; // كثير الحدود البدائي x^8+x^4+x^3+x^2+1
  }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
})();

function gfMul(a, b) {
  if (!a || !b) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/* --------------------------- ريد-سولومون ------------------------------ */

function generatorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLength) {
  const gen = generatorPoly(ecLength);
  const buf = new Uint8Array(data.length + ecLength);
  buf.set(data);
  for (let i = 0; i < data.length; i++) {
    const coef = buf[i];
    if (!coef) continue;
    for (let j = 1; j < gen.length; j++) buf[i + j] ^= gfMul(gen[j], coef);
    buf[i] = 0;
  }
  return buf.subarray(data.length);
}

/* --------------------------- بناء البيانات ---------------------------- */

function buildCodewords(payload) {
  const bytes = Buffer.from(String(payload), "utf8");
  const maxBytes = DATA_CODEWORDS - 2; // 4 بت الوضع + 8 بت الطول
  if (bytes.length > maxBytes) {
    throw Object.assign(
      new Error(`حمولة QR طويلة جداً: ${bytes.length} بايت (الحد ${maxBytes})`),
      { code: "QR_PAYLOAD_TOO_LONG" }
    );
  }

  const bits = [];
  const push = (value, length) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };

  push(0b0100, 4); // byte mode
  push(bytes.length, 8);
  for (const byte of bytes) push(byte, 8);

  const capacityBits = DATA_CODEWORDS * 8;
  for (let i = 0; i < 4 && bits.length < capacityBits; i++) bits.push(0); // terminator
  while (bits.length % 8 !== 0) bits.push(0);

  const data = Buffer.alloc(DATA_CODEWORDS);
  for (let i = 0; i < bits.length / 8; i++) {
    let value = 0;
    for (let j = 0; j < 8; j++) value = (value << 1) | bits[i * 8 + j];
    data[i] = value;
  }
  for (let i = bits.length / 8, pad = 0; i < DATA_CODEWORDS; i++, pad++) {
    data[i] = pad % 2 === 0 ? 0xec : 0x11;
  }
  return data;
}

/* ---------------------------- بناء المصفوفة ---------------------------- */

function emptyMatrix() {
  return {
    modules: Array.from({ length: SIZE }, () => new Int8Array(SIZE).fill(-1)),
    reserved: Array.from({ length: SIZE }, () => new Uint8Array(SIZE)),
  };
}

function placeFinder(m, r, top, left) {
  for (let y = -1; y <= 7; y++) {
    for (let x = -1; x <= 7; x++) {
      const row = top + y;
      const col = left + x;
      if (row < 0 || row >= SIZE || col < 0 || col >= SIZE) continue;
      r[row][col] = 1;
      if (y >= 0 && y <= 6 && x >= 0 && x <= 6) {
        const dark =
          y === 0 || y === 6 || x === 0 || x === 6 || (y >= 2 && y <= 4 && x >= 2 && x <= 4);
        m[row][col] = dark ? 1 : 0;
      } else {
        m[row][col] = 0; // فاصل أبيض
      }
    }
  }
}

function placeAlignment(m, r, centerRow, centerCol) {
  for (let y = -2; y <= 2; y++) {
    for (let x = -2; x <= 2; x++) {
      const row = centerRow + y;
      const col = centerCol + x;
      const dist = Math.max(Math.abs(y), Math.abs(x));
      m[row][col] = dist === 1 ? 0 : 1;
      r[row][col] = 1;
    }
  }
}

function placeFunctionPatterns(m, r) {
  placeFinder(m, r, 0, 0);
  placeFinder(m, r, 0, SIZE - 7);
  placeFinder(m, r, SIZE - 7, 0);

  for (let i = 8; i < SIZE - 8; i++) {
    const value = i % 2 === 0 ? 1 : 0;
    if (m[6][i] === -1) {
      m[6][i] = value;
      r[6][i] = 1;
    }
    if (m[i][6] === -1) {
      m[i][6] = value;
      r[i][6] = 1;
    }
  }

  // الإصدار 3: مركز واحد عند (22,22)
  placeAlignment(m, r, SIZE - 7, SIZE - 7);

  // الوحدة الداكنة الثابتة
  m[SIZE - 8][8] = 1;
  r[SIZE - 8][8] = 1;

  // حجز خانات معلومات التنسيق (تُملأ لاحقاً)
  for (let i = 0; i < 15; i++) {
    if (i < 6) r[i][8] = 1;
    else if (i < 8) r[i + 1][8] = 1;
    else r[SIZE - 15 + i][8] = 1;

    if (i < 8) r[8][SIZE - 1 - i] = 1;
    else if (i === 8) r[8][7] = 1;
    else r[8][15 - i - 1] = 1;
  }
}

function placeData(m, r, codewords) {
  let bitIndex = 0;
  const totalBits = codewords.length * 8;
  const nextBit = () => {
    if (bitIndex >= totalBits) return 0; // بتات البقايا = 0
    const byte = codewords[bitIndex >> 3];
    const bit = (byte >> (7 - (bitIndex & 7))) & 1;
    bitIndex++;
    return bit;
  };

  let row = SIZE - 1;
  let direction = -1;
  for (let col = SIZE - 1; col > 0; col -= 2) {
    if (col === 6) col--; // عمود التوقيت
    for (;;) {
      for (let i = 0; i < 2; i++) {
        const c = col - i;
        if (!r[row][c]) m[row][c] = nextBit();
      }
      row += direction;
      if (row < 0 || row >= SIZE) {
        row -= direction;
        direction = -direction;
        break;
      }
    }
  }
}

/* ------------------------------ الأقنعة -------------------------------- */

function maskBit(id, row, col) {
  switch (id) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function applyMask(m, r, id) {
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) {
      if (!r[row][col] && maskBit(id, row, col)) m[row][col] ^= 1;
    }
  }
}

function formatBits(mask) {
  const data = (EC_LEVEL_BITS << 3) | mask; // 5 بت
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) & 1 ? 0x537 : 0);
  return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
}

function drawFormat(m, mask) {
  const bits = formatBits(mask);
  for (let i = 0; i < 15; i++) {
    const bit = (bits >> i) & 1;
    if (i < 6) m[i][8] = bit;
    else if (i < 8) m[i + 1][8] = bit;
    else m[SIZE - 15 + i][8] = bit;

    if (i < 8) m[8][SIZE - 1 - i] = bit;
    else if (i === 8) m[8][7] = bit;
    else m[8][15 - i - 1] = bit;
  }
  m[SIZE - 8][8] = 1;
}

/* ----------------------------- درجة الجزاء ----------------------------- */

const PATTERN_A = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
const PATTERN_B = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];

function penalty(m) {
  let score = 0;

  for (let i = 0; i < SIZE; i++) {
    let runRow = 1;
    let runCol = 1;
    for (let j = 1; j < SIZE; j++) {
      if (m[i][j] === m[i][j - 1]) runRow++;
      else {
        if (runRow >= 5) score += 3 + (runRow - 5);
        runRow = 1;
      }
      if (m[j][i] === m[j - 1][i]) runCol++;
      else {
        if (runCol >= 5) score += 3 + (runCol - 5);
        runCol = 1;
      }
    }
    if (runRow >= 5) score += 3 + (runRow - 5);
    if (runCol >= 5) score += 3 + (runCol - 5);
  }

  for (let row = 0; row < SIZE - 1; row++) {
    for (let col = 0; col < SIZE - 1; col++) {
      const value = m[row][col];
      if (
        value === m[row][col + 1] &&
        value === m[row + 1][col] &&
        value === m[row + 1][col + 1]
      ) {
        score += 3;
      }
    }
  }

  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col + 11 <= SIZE; col++) {
      let rowA = true;
      let rowB = true;
      let colA = true;
      let colB = true;
      for (let k = 0; k < 11; k++) {
        if (m[row][col + k] !== PATTERN_A[k]) rowA = false;
        if (m[row][col + k] !== PATTERN_B[k]) rowB = false;
        if (m[col + k][row] !== PATTERN_A[k]) colA = false;
        if (m[col + k][row] !== PATTERN_B[k]) colB = false;
      }
      if (rowA) score += 40;
      if (rowB) score += 40;
      if (colA) score += 40;
      if (colB) score += 40;
    }
  }

  let dark = 0;
  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col < SIZE; col++) dark += m[row][col] === 1 ? 1 : 0;
  }
  const percent = (dark * 100) / (SIZE * SIZE);
  score += Math.floor(Math.abs(percent - 50) / 5) * 10;

  return score;
}

/* ------------------------------- الرسم -------------------------------- */

function buildMatrix(payload) {
  const data = buildCodewords(payload);
  const ec = rsRemainder(data, EC_CODEWORDS);
  const codewords = Buffer.concat([Buffer.from(data), Buffer.from(ec)]);

  const { modules, reserved } = emptyMatrix();
  placeFunctionPatterns(modules, reserved);
  placeData(modules, reserved, codewords);

  const base = modules.map((row) => Int8Array.from(row));
  let best = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.map((row) => Int8Array.from(row));
    applyMask(candidate, reserved, mask);
    drawFormat(candidate, mask);
    const score = penalty(candidate);
    if (!best || score < best.score) best = { modules: candidate, mask, score };
  }

  return best;
}

/**
 * يولّد صورة QR كـ PNG.
 * @param {string} payload النص المراد ترميزه (≤ 42 بايت)
 * @param {{scale?:number, quiet?:number}} [options]
 */
function renderQR(payload, options = {}) {
  const scale = options.scale || 6;
  const quiet = options.quiet ?? 4;
  const { modules, mask } = buildMatrix(payload);

  const dim = (SIZE + quiet * 2) * scale;
  const rgb = Buffer.alloc(dim * dim * 3, 0xff);

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (!modules[y][x]) continue;
      for (let dy = 0; dy < scale; dy++) {
        const py = (y + quiet) * scale + dy;
        let offset = (py * dim + (x + quiet) * scale) * 3;
        for (let dx = 0; dx < scale; dx++) {
          rgb[offset] = 0;
          rgb[offset + 1] = 0;
          rgb[offset + 2] = 0;
          offset += 3;
        }
      }
    }
  }

  return { png: encodePNG({ width: dim, height: dim, rgb }), size: dim, mask, version: VERSION };
}

function qrDataUri(payload, options) {
  return `data:image/png;base64,${renderQR(payload, options).png.toString("base64")}`;
}

/**
 * الحمولة القصيرة التي تُطبع داخل رمز الطلب.
 * أمثلة: EMAHATA|ORDER|1000|2|PNEU-0001
 */
function payloadForOrder(order) {
  const parts = ["EMAHATA", "ORDER", order.id, order.quantity, order.product && order.product.code];
  return parts.filter((part) => part !== undefined && part !== null && part !== "").join("|");
}

function forOrder(order, options) {
  try {
    return qrDataUri(payloadForOrder(order), options);
  } catch (error) {
    // احتياط: أرقام فقط إن كانت الحمولة طويلة بشكل غير متوقع
    return qrDataUri(`EMAHATA|ORDER|${order.id}`, options);
  }
}

module.exports = {
  renderQR,
  qrDataUri,
  payloadForOrder,
  forOrder,
  VERSION,
  SIZE,
  DATA_CODEWORDS,
};
