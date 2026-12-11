# الرفع على Vercel

المشروع كما هو: نفس `backup-server`، نفس `captcha.js`، نفس الكابتشا.
أُضيف غلاف نشر فقط (`api/index.js`, `vercel.json`, `tools/vercel-build.mjs`).

## 1) متغيرات البيئة

| المتغير | إلزامي | ملاحظة |
|---|---|---|
| `KV_REST_API_URL` | نعم | من Vercel KV / Upstash |
| `KV_REST_API_TOKEN` | نعم | من Vercel KV / Upstash |
| `ADMIN_TOKEN` | مُستحسَن | مفتاحك الحالي `ZGQjaSlX9kOxBZ5r1yNlI1HDa63hPRo0` |

**لا حاجة إلى `CAPTCHA_SECRET`.** سرّ توقيع الكابتشا يُشتق تلقائياً من قيم
موجودة أصلاً في بيئة Vercel (معرّف المشروع + توكن KV + توكن البوت)، فيكون
ثابتاً في كل النسخ وكل عمليات النشر. إن أردت تثبيته يدوياً يمكنك إضافته
اختيارياً وسيتقدّم على الاشتقاق.

بدون `ADMIN_TOKEN` يتولّد مفتاح جديد لكل نسخة، فتفشل `/api/admin/*`.

## 2) النشر

```bash
npm i -g vercel
vercel --prod
```

أو اربط مستودع Git. أمر البناء في `vercel.json`: `node tools/vercel-build.mjs`
(يطبّق تعديلات الواجهة وينتج `public/`).

## 3) تحقق بعد النشر

- `https://<domain>/api/health` → `"storage":"kv"` و`"captcha":"stateless"`.
- أول طلب ينسخ `backup-server/data/*.json` إلى KV تلقائياً (400 منتج، 168 بلدية، الحساب والطلب الحاليان).
- أزرار إلغاء الطلب تحتاج ويبهوك (لا polling على Vercel):

```bash
curl -X POST https://<domain>/api/admin/telegram-webhook -H "x-admin-token: <ADMIN_TOKEN>"
```

## 4) المحلي كما هو

```bat
node backup-server\server.js
```

بلا `KV_*` يعمل على ملفات JSON والكابتشا المحلية في الذاكرة تماماً كما كان.
