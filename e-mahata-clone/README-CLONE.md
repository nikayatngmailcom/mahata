# استنساخ موقع E-MAHATA (Naftal)

- **المصدر:** https://e-mahata.naftal.dz/
- **تاريخ الاستنساخ:** 2026-12-07
- **النتيجة:** 24 ملفاً ناجحاً، ~1 MB، بنية مطابقة للموقع الحي.

## البنية
الموقع تطبيق React (Vite SPA) بغلاف HTML واحد وملفات JS/CSS/صور في `/assets/`.
التنقل داخل التطبيق يعتمد على الحالة (zustand) وليس على مسارات URL، لذا يكفي غلاف واحد.

## المحتوى
- `index.html` — الغلاف الأصلي (3,200 بايت، مطابق للموقع الحي بايت ببايت)
- `assets/index-DJTuSPvB.js` — حزمة التطبيق الرئيسية (260 KB)
- `assets/react-vendor-B8Yn3yZL.js`, `vendor-DxBMMAu-.js`, `zustand-BOoii4Si.js`, `ui-utils-BNe0Xlio.js`, `lucide-BoTd2nrM.js`, `i18n-SDH4AOSv.js` — كل التبعيات
- `assets/index-BRZWCqku.css` — التنسيقات (86 KB، مكتفي ذاتياً بلا مراجع خارجية)
- `assets/*.png|webp` — الشعارات والخلفيات ورمز QR
- `favicon.png` — الأيقونة الحقيقية (1 KB)
- `robots.txt`, `sitemap.xml`, `manifest.json`, `sw.js`, `service-worker.js`, `offline.html`, `404.html`, `site.webmanifest`, `favicon.ico` — **ليست ملفات حقيقية**؛ الخادم الحي يرجع غلاف index.html لكل مسار غير موجود (SPA fallback) وقد حُفظت كما استُجابت بالضبط من الخادم.
- `_clone_manifest.jsonl` — سجل كل رابط: الحالة، الحجم، النوع، المسار المحلي
- `_clone_summary.json` — ملخص العملية
- `_verification/screenshot-home.png` — لقطة شاشة الشاشة الرئيسية بعد التشغيل من الاستنساخ

## التحقق
1. التطبيق أُقلق من الاستنساخ عبر خادم محلي (Node) ورندر بنجاح: الشاشة الرئيسية
   كاملة (العنوان، التسجيل، الخطوات الثلاث، الأسئلة الشائعة) — لقطة `_verification/screenshot-home.png`.
2. كل ملف حجمه مطابق للاستجابة الأصلية، ولا توجد مراجع مفقودة (تحليل JS/CSS لم يظهر
   غير chunk السلوك preloaded وهي كلها محمّلة).
3. مرجع واحد فشل عمداً: `assets/order-$%7Bw.request.id%7D-qr.png` — قالب نصي في
   الكود وليس ملفاً حقيقياً (الخادم أرجع 500 له).
4. مرجع خارجي واحد مُسجّل وغير منزّل: `https://www.naftal.dz/links/index.html` (رابط خروج).

## ملاحظة أمنية
ملفات `E-MAHATA - Naftal (1..6).html` المحفوظة في `D:\mahata` أنشأتها أداة
"Website Downloader" وهي تحتوي حقن CSS من مانع إعلانات (بما فيه قاعدة تخفي
`href="//sexcams.plus/"`) — الحقن من الأداة وليس من الموقع؛ غلاف الموقع الحي
نظيف ولا يحتويها.

## التشغيل
الاستنساخ لا يعمل عبر فتح الملف مباشرة (file://) لأن React يستخدم ES modules.
شغّله عبر أي خادم ثابت من جذر المجلد، مثلاً:

    node D:\mahata\_clone_tools\serve_clone.mjs

ثم افتح http://127.0.0.1:8765/ (يدعم SPA fallback كما الخادم الأصلي).
أو: `npx serve D:\mahata\e-mahata-clone`

ملاحظة: المحتوى الديناميكي (الأسعار، الطلبات، المصادقة) يحتاج واجهة API الخادم
الحقيقية — الاستنساخ ثابت ويعرض الشاشة العامة دون بيانات حسابات.

## الأدوات
- `D:\mahata\_clone_tools\mirror_e_mahata.mjs` — سكربت الاستنساخ (إعادة التشغيل للتحديث)
- `D:\mahata\_clone_tools\serve_clone.mjs` — خادم محلي للاختبار
- `D:\mahata\_clone_tools\check_saved_injection.mjs` — فحص حقن الملفات المحفوظة

## تحديث 2026-12-11 — الكتالوج الكامل

`backup-server` يخدم الآن كتالوج العجلات الحقيقي الكامل: **400 منتج (246 مفعّلة)** من
`GET https://e-mahata.naftal.dz/api/tires` العامة (بلا تسجيل دخول).
محفوظ في `backup-server/data/tires.json`، والخام في `data/_raw_tires_api.json`،
وملف CSV في `D:\mahata\e-mahata-products-full.csv`.

الواجهة الحيّة تستدعي `/api/referentiel/tires` المحمي (401)، لذا لا يصلح للنسخ؛
الواجهة العامة `/api/tires` هي المصدر.
