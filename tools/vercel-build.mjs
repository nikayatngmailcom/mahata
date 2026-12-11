"use strict";

/**
 * بناء Vercel: يجهّز الواجهة الثابتة في public/ دون تغيير مصدرها.
 *
 *   1) يطبّق تعديلات الواجهة المعتادة (نفس start.bat) — آمنة وقابلة للتكرار.
 *   2) ينسخ e-mahata-clone إلى public/ (هي مجلد الإخراج الذي يخدمه Vercel).
 *   3) يتحقق من أن الحزمة الناتجة تتصل بـ /api وتعرض كابتشا PNG كما هي.
 *
 * لا يعدّل أي ملف داخل backup-server/data.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const CLONE = path.join(ROOT, "e-mahata-clone");
const PUBLIC = path.join(ROOT, "public");

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

if (!fs.existsSync(path.join(CLONE, "index.html"))) {
  fail(`مجلد الواجهة غير موجود: ${CLONE}`);
}

/* 1) تعديلات الواجهة (تبدأ من .pristine وتُطبَّق مرة واحدة) */
try {
  execFileSync(process.execPath, [path.join(ROOT, "backup-server", "tools", "apply-patches.mjs")], {
    cwd: ROOT,
    stdio: "inherit",
  });
} catch {
  fail("تعذّر تطبيق تعديلات الواجهة (backup-server/tools/apply-patches.mjs)");
}

/* 2) نسخ الإخراج الثابت */
fs.rmSync(PUBLIC, { recursive: true, force: true });
fs.cpSync(CLONE, PUBLIC, { recursive: true });

/* 3) تحقق */
if (!fs.existsSync(path.join(PUBLIC, "index.html"))) {
  fail("index.html غير موجود في public بعد النسخ");
}
const assetsDir = path.join(PUBLIC, "assets");
if (!fs.existsSync(assetsDir)) fail("مجلد assets غير موجود في public بعد النسخ");

const bundleName = fs
  .readdirSync(assetsDir)
  .filter((name) => /^index-[\w-]+\.js$/.test(name))
  .sort(
    (a, b) =>
      fs.statSync(path.join(assetsDir, b)).mtimeMs - fs.statSync(path.join(assetsDir, a)).mtimeMs
  )[0];
if (!bundleName) fail("لم أجد حزمة index-*.js في assets");

const bundle = fs.readFileSync(path.join(assetsDir, bundleName), "utf8");
if (!bundle.includes('Ut="/api"')) fail('الحزمة لا تتصل بـ /api — تحقق من apply-patches.mjs');
if (!bundle.includes("src:p")) fail("تصحيح عرض صورة الكابتشا (PNG) غير مطبّق");

const count = fs.readdirSync(assetsDir).length;
console.log(`✔ public/ جاهز — ${count} ملف أصول، الحزمة: ${bundleName}`);
