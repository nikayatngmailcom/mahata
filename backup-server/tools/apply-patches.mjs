"use strict";

/**
 * يعدّل حزمة الواجهة (e-mahata-clone/assets/index-*.js) لتتصل بالخادم المحلي:
 *
 *   1) عنوان الـ API:  https://e-mahata.naftal.dz/api  ->  /api
 *   2) صورة الكابتشا:  كانت تُغلَّف دائماً كـ SVG، والآن تُمرَّر كما هي
 *      (data:image/png;base64,...) لأن خادمنا يولّد PNG.
 *
 * الطريقة آمنة وقابلة للتكرار:
 *   - نحتفظ بنسخة أصلية في backup-server/.pristine/
 *   - كل تشغيل يبدأ من النسخة الأصلية ثم يطبّق التعديلات
 *   - نتحقق من سلامة الصياغة (syntax) قبل الكتابة النهائية
 *
 * التشغيل:
 *   node tools/apply-patches.mjs          # تطبيق
 *   node tools/apply-patches.mjs --check  # فحص فقط بدون كتابة
 *   node tools/apply-patches.mjs --revert # إرجاع النسخة الأصلية
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_DIR = path.resolve(__dirname, "..");
const CLONE_DIR = path.resolve(SERVER_DIR, "..", "e-mahata-clone");
const ASSETS_DIR = path.join(CLONE_DIR, "assets");
const PRISTINE_DIR = path.join(SERVER_DIR, ".pristine");

const MODE_CHECK = process.argv.includes("--check");
const MODE_REVERT = process.argv.includes("--revert");

/* ------------------------------ أدوات مساعدة ----------------------------- */

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

function findBundle() {
  let entries;
  try {
    entries = fs.readdirSync(ASSETS_DIR);
  } catch (error) {
    fail(`تعذّر قراءة مجلد الأصول: ${ASSETS_DIR} (${error.message})`);
  }
  const candidates = entries.filter((name) => /^index-[\w-]+\.js$/.test(name));
  if (candidates.length === 0) fail("لم أجد حزمة index-*.js داخل assets");
  if (candidates.length > 1) {
    console.warn(`⚠ توجد عدة حزم: ${candidates.join(", ")} — سيتم استخدام الأحدث`);
    candidates.sort(
      (a, b) =>
        fs.statSync(path.join(ASSETS_DIR, b)).mtimeMs -
        fs.statSync(path.join(ASSETS_DIR, a)).mtimeMs
    );
  }
  return candidates[0];
}

function ensurePristine(bundleName, currentSource) {
  fs.mkdirSync(PRISTINE_DIR, { recursive: true });
  const pristinePath = path.join(PRISTINE_DIR, bundleName);
  if (!fs.existsSync(pristinePath)) {
    fs.writeFileSync(pristinePath, currentSource, "utf8");
    console.log(`• حُفظت نسخة أصلية: .pristine/${bundleName}`);
  }
  return pristinePath;
}

/** يتحقق أن الملف نص جافاسكريبت سليم عبر node --check (ESM). */
function assertValidJs(source, label) {
  const tmp = path.join(os.tmpdir(), `mahata-verify-${process.pid}.mjs`);
  try {
    fs.writeFileSync(tmp, source, "utf8");
    execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" });
  } catch (error) {
    const detail = (error.stderr || Buffer.from("")).toString().trim();
    fail(`صياغة ${label} غير سليمة بعد التعديل:\n${detail}`);
  } finally {
    try {
      fs.unlinkSync(tmp);
    } catch {
      /* ignore */
    }
  }
}

/* ------------------------------- التعديلات ------------------------------- */

const PATCHES = [
  {
    id: "api-base",
    label: "عنوان الـ API",
    find: 'Ut="https://e-mahata.naftal.dz/api"',
    replace: 'Ut="/api"',
    expectAfter: 'Ut="/api"',
    expectAbsent: "e-mahata.naftal.dz",
    required: true,
  },
  {
    id: "captcha-data-uri",
    label: "تمرير صورة الكابتشا كما هي",
    find: "src:`data:image/svg+xml;charset=utf-8,${encodeURIComponent(p)}`",
    replace: "src:p",
    expectAfter: "src:p",
    expectAbsent: "data:image/svg+xml;charset=utf-8,${encodeURIComponent(",
    required: true,
  },
];

/* --------------------------------- التشغيل -------------------------------- */

const bundleName = findBundle();
const bundlePath = path.join(ASSETS_DIR, bundleName);
const currentSource = fs.readFileSync(bundlePath, "utf8");

if (MODE_REVERT) {
  const pristinePath = path.join(PRISTINE_DIR, bundleName);
  if (!fs.existsSync(pristinePath)) fail("لا توجد نسخة أصلية محفوظة لإرجاعها");
  fs.copyFileSync(pristinePath, bundlePath);
  console.log(`✔ أُرجعت النسخة الأصلية إلى assets/${bundleName}`);
  process.exit(0);
}

const pristinePath = ensurePristine(bundleName, currentSource);
let source = fs.readFileSync(pristinePath, "utf8");

// إن كانت الحزمة الأصلية تحمل علامة أن التعديل قد طُبّق مسبقاً (حالة نادرة)
const alreadyPatched = source.includes('Ut="/api"');
if (alreadyPatched) {
  console.log("• النسخة الأصلية تبدو معدّلة مسبقاً — سيتم اعتمادها كما هي");
}

const report = [];
for (const patch of PATCHES) {
  const occurrences = source.split(patch.find).length - 1;
  if (occurrences === 1) {
    source = source.split(patch.find).join(patch.replace);
    report.push({ id: patch.id, label: patch.label, status: "مطبّق" });
    continue;
  }

  // لم يوجد النص: ربما طُبّق سابقاً
  const afterCount = source.split(patch.expectAfter).length - 1;
  const absentOk = patch.expectAbsent ? !source.includes(patch.expectAbsent) : true;
  if (afterCount > 0 && absentOk) {
    report.push({ id: patch.id, label: patch.label, status: "مطبّق سابقاً" });
    continue;
  }

  if (patch.required) {
    fail(
      `تعذّر العثور على موضع التعديل «${patch.label}» (${patch.find.slice(0, 60)}…). ` +
        "ربما تغيّرت نسخة الحزمة؛ راجع README-AR.md"
    );
  }
  report.push({ id: patch.id, label: patch.label, status: "غير موجود (تم تجاهله)" });
}

// تحقق نهائي
for (const patch of PATCHES) {
  if (patch.expectAfter && !source.includes(patch.expectAfter)) {
    fail(`التحقق فشل: «${patch.label}» غير موجود في الناتج`);
  }
  if (patch.expectAbsent && source.includes(patch.expectAbsent)) {
    fail(`التحقق فشل: ما زال «${patch.expectAbsent}» موجوداً في الناتج`);
  }
}

assertValidJs(source, bundleName);

if (MODE_CHECK) {
  console.log("✔ الفحص نجح — التعديلات جاهزة (لم تُكتب أي ملفات)");
  for (const row of report) console.log(`   - ${row.label}: ${row.status}`);
  process.exit(0);
}

const changed = source !== currentSource;
if (changed) {
  fs.writeFileSync(bundlePath, source, "utf8");
  console.log(`✔ طُبّقت التعديلات على assets/${bundleName} (${source.length} حرف)`);
} else {
  console.log(`• assets/${bundleName} معدّل مسبقاً — لا تغيير`);
}

fs.writeFileSync(
  path.join(PRISTINE_DIR, "patch-report.json"),
  JSON.stringify(
    {
      bundle: bundleName,
      appliedAt: new Date().toISOString(),
      changed,
      patches: report,
    },
    null,
    2
  ),
  "utf8"
);

for (const row of report) console.log(`   - ${row.label}: ${row.status}`);
console.log("تم.");
