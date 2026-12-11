"use strict";

/**
 * ============================================================
 *  إعدادات بوت تيليجرام — عدّل هذا القسم فقط
 * ============================================================
 *
 *  1) أنشئ بوتاً عبر @BotFather واحصل على التوكن.
 *  2) أرسل رسالة واحدة للبوت من حسابك، ثم افتح:
 *     https://api.telegram.org/bot<TOKEN>/getUpdates
 *     وخذ قيمة chat.id (أو استخدم @userinfobot).
 *  3) الصق القيم أدناه، أو اضبطها عبر متغيرات البيئة (Vercel):
 *     TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_BOT_LINK,
 *     TELEGRAM_THREAD_ID, TELEGRAM_WEBHOOK_SECRET
 *
 *  ملاحظة أمنية: هذا الملف يعمل على الخادم فقط، ولا يُرسل إلى المتصفح أبداً.
 */

const ENV = typeof process !== "undefined" && process.env ? process.env : {};

const TELEGRAM = {
  // رابط البوت الذي يفتحه موظف الاستقبال من الرسالة
  botLink: ENV.TELEGRAM_BOT_LINK || "https://t.me/YourBotUsername",

  // اسم/كود البوت بدون @
  botCode: ENV.TELEGRAM_BOT_CODE || "YourBotUsername",

  // توكن البوت من BotFather
  botToken: ENV.TELEGRAM_BOT_TOKEN || "8656841087:AAHHceK8gQtw-y15jNOpP3o4oZ1J",

  // معرّف المحادثة أو المجموعة التي تصلها الطلبات (مثال: 123456789 أو -1001234567890)
  chatId: ENV.TELEGRAM_CHAT_ID || "8656841087",

  // اختياري: معرّف الموضوع داخل مجموعة (Message Thread ID)
  messageThreadId: ENV.TELEGRAM_THREAD_ID || null,

  // سرّ ويبهوك تيليجرام (Vercel) — يُرسل في ترويسة التحقق
  webhookSecret: ENV.TELEGRAM_WEBHOOK_SECRET || "",

  // تعطيل/تفعيل الإرسال دون حذف الإعدادات
  enabled: ENV.TELEGRAM_DISABLED === "1" ? false : true,

  // مهلة الاتصال بالثانية وعدد المحاولات عند فشل الشبكة
  timeoutMs: 10000,
  retries: 2,
};

/* ============================================================
 *  ما تحت هذا السطر لا يحتاج تعديلاً في الاستخدام العادي
 * ============================================================ */

const API_BASE = ENV.TELEGRAM_API_BASE || "https://api.telegram.org";

function isConfigured() {
  return Boolean(
    TELEGRAM.enabled &&
      TELEGRAM.botToken &&
      TELEGRAM.chatId &&
      !TELEGRAM.botToken.startsWith("PUT_") &&
      !TELEGRAM.chatId.startsWith("PUT_")
  );
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatPrice(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "-";
  return (
    n.toLocaleString("fr-DZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " DZD"
  );
}

function formatDate(value) {
  const d = value ? new Date(value) : new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(
    d.getMinutes()
  )}`;
}

const STATUS_AR = {
  PRET: "جاهز للاستلام",
  EN_ATTENTE: "قيد الانتظار",
  LIVRE: "تم التسليم",
  ANNULE: "ملغى",
};

/**
 * يبني نص رسالة الطلب. الحقول تأتي من كائن الطلب المخزّن في الخادم.
 */
function formatOrderMessage(order, options = {}) {
  const customer = order.customer || {};
  const product = order.product || {};
  const unit = Number(order.unitPrice ?? product.price ?? 0);
  const total = Number(order.totalPrice ?? unit * Number(order.quantity || 0));
  const lines = [];

  lines.push(
    options.cancelled
      ? "<b>❌ إلغاء طلب — E-MAHATA (نسخة احتياطية)</b>"
      : "<b>🚗 طلب جديد — E-MAHATA (نسخة احتياطية)</b>"
  );
  lines.push("");
  lines.push(`<b>رقم الطلب:</b> #${escapeHtml(order.id)}`);
  lines.push(
    `<b>الزبون:</b> ${escapeHtml(customer.firstName || "")} ${escapeHtml(customer.lastName || "")}`
  );
  lines.push(`<b>الهاتف:</b> <code>${escapeHtml(customer.phoneNumber || "-")}</code>`);
  if (customer.email) lines.push(`<b>البريد:</b> ${escapeHtml(customer.email)}`);
  if (customer.carteGrise) lines.push(`<b>البطاقة الرمادية:</b> ${escapeHtml(customer.carteGrise)}`);
  lines.push("");
  lines.push(`<b>المنتج:</b> ${escapeHtml(product.brand || "")} ${escapeHtml(product.dimension || "")}`);
  if (product.code) lines.push(`<b>رمز المنتج:</b> <code>${escapeHtml(product.code)}</code>`);
  lines.push(`<b>الكمية:</b> ${escapeHtml(order.quantity)}`);
  if (unit) lines.push(`<b>سعر الوحدة:</b> ${escapeHtml(formatPrice(unit))}`);
  lines.push(`<b>المبلغ الإجمالي:</b> <b>${escapeHtml(formatPrice(total))}</b>`);
  lines.push("");
  lines.push(`<b>البلدية:</b> ${escapeHtml(order.communeName || "-")}`);
  lines.push(`<b>الولاية:</b> ${escapeHtml(order.wilayaName || "-")}`);
  lines.push(
    `<b>الحالة:</b> ${escapeHtml(STATUS_AR[order.status] || order.status || "-")}` +
      (order.status ? ` (<code>${escapeHtml(order.status)}</code>)` : "")
  );
  lines.push(`<b>التاريخ:</b> ${escapeHtml(formatDate(order.createdAt))}`);
  if (order.cancelledAt) {
    lines.push(`<b>وقت الإلغاء:</b> ${escapeHtml(formatDate(order.cancelledAt))}`);
    if (order.cancelledBy) lines.push(`<b>ألغاه:</b> ${escapeHtml(order.cancelledBy)}`);
  }
  if (options.note) {
    lines.push("");
    lines.push(options.note);
  }

  return lines.join("\n");
}

/** أزرار الرسالة: فتح البوت + إلغاء الطلب (callback). */
function orderKeyboard(order) {
  const rows = [];
  if (TELEGRAM.botLink && !TELEGRAM.botLink.includes("YourBotUsername")) {
    rows.push([{ text: "فتح البوت", url: TELEGRAM.botLink }]);
  }
  if (order && order.id != null && String(order.status || "") !== "ANNULE") {
    rows.push([{ text: "❌ إلغاء الطلب", callback_data: `cancel_order:${order.id}` }]);
  }
  return rows.length ? { inline_keyboard: rows } : undefined;
}

async function callApi(method, payload) {
  if (!isConfigured()) {
    return { ok: false, error: "TELEGRAM_NOT_CONFIGURED" };
  }

  const url = `${API_BASE}/bot${TELEGRAM.botToken}/${method}`;
  let lastError = null;

  for (let attempt = 0; attempt <= TELEGRAM.retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TELEGRAM.timeoutMs);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body.ok !== true) {
        // أخطاء 4xx لا تُعاد المحاولة عليها (توكن/معرّف خاطئ)
        const retryable = response.status >= 500 || response.status === 429;
        lastError = body.description || `HTTP ${response.status}`;
        if (!retryable) return { ok: false, error: lastError, status: response.status };
      } else {
        return { ok: true, result: body.result };
      }
    } catch (error) {
      clearTimeout(timer);
      lastError = error.name === "AbortError" ? "TIMEOUT" : error.message;
    }
    if (attempt < TELEGRAM.retries) {
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }

  return { ok: false, error: lastError || "UNKNOWN_ERROR" };
}

async function sendMessage(text, options = {}) {
  return callApi("sendMessage", {
    chat_id: options.chatId || TELEGRAM.chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(TELEGRAM.messageThreadId ? { message_thread_id: TELEGRAM.messageThreadId } : {}),
    ...(options.reply_markup ? { reply_markup: options.reply_markup } : {}),
  });
}

/** إشعار طلب جديد — يُستدعى من الخادم عند تأكيد الزبون. */
async function notifyNewOrder(order) {
  if (!isConfigured()) {
    console.warn("[telegram] غير مهيّأ: لم تُرسل رسالة الطلب #" + order.id);
    return { ok: false, error: "TELEGRAM_NOT_CONFIGURED" };
  }
  const text = formatOrderMessage(order);
  const result = await sendMessage(text, { reply_markup: orderKeyboard(order) });
  if (!result.ok) {
    console.error(`[telegram] فشل إرسال الطلب #${order.id}: ${result.error}`);
  }
  return result;
}

/** إشعار تغيير حالة الطلب (جاهز للاستلام، أُلغي…). */
async function notifyOrderStatus(order, newStatus) {
  if (!isConfigured()) return { ok: false, error: "TELEGRAM_NOT_CONFIGURED" };
  const text = [
    "<b>تحديث حالة طلب</b>",
    "",
    `<b>رقم الطلب:</b> #${escapeHtml(order.id)}`,
    `<b>الزبون:</b> ${escapeHtml(order.customer?.firstName || "")} ${escapeHtml(
      order.customer?.lastName || ""
    )}`,
    `<b>الهاتف:</b> <code>${escapeHtml(order.customer?.phoneNumber || "-")}</code>`,
    `<b>الحالة الجديدة:</b> ${escapeHtml(STATUS_AR[newStatus] || newStatus)}`,
  ].join("\n");
  return sendMessage(text);
}

async function answerCallbackQuery(id, text, showAlert = false) {
  return callApi("answerCallbackQuery", {
    callback_query_id: id,
    text: String(text || "").slice(0, 190),
    show_alert: Boolean(showAlert),
  });
}

async function editMessageText(chatId, messageId, text, replyMarkup) {
  return callApi("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

/** هل التحديث صادر من محادثة الإدارة المصرّح لها؟ */
function isAuthorizedChat(chatId) {
  if (!TELEGRAM.chatId) return false;
  return String(chatId) === String(TELEGRAM.chatId);
}

/**
 * يعالج ضغطة زر إلغاء الطلب.
 * cancelOrderById(id, by) يجب أن يعيد { ok, order, error, already }.
 */
async function handleCallbackQuery(callbackQuery, cancelOrderById) {
  const id = callbackQuery && callbackQuery.id;
  const data = String((callbackQuery && callbackQuery.data) || "");
  const message = (callbackQuery && callbackQuery.message) || {};
  const chatId = message.chat && message.chat.id;
  const from = callbackQuery && callbackQuery.from;
  const actor = from ? `@${from.username || from.first_name || from.id}` : "تيليجرام";

  if (!isAuthorizedChat(chatId)) {
    await answerCallbackQuery(id, "غير مصرّح لك بإلغاء الطلبات", true);
    return { ok: false, error: "UNAUTHORIZED_CHAT" };
  }

  const match = data.match(/^cancel_order:(\d+)$/);
  if (!match) {
    await answerCallbackQuery(id, "زر غير معروف");
    return { ok: false, error: "UNKNOWN_CALLBACK" };
  }
  const orderId = Number(match[1]);

  const result = await cancelOrderById(orderId, actor);
  if (!result || !result.ok) {
    await answerCallbackQuery(id, `تعذّر الإلغاء: ${(result && result.error) || "خطأ"}`, true);
    return { ok: false, error: (result && result.error) || "CANCEL_FAILED" };
  }

  const order = result.order;
  const originalText = message.text || formatOrderMessage(order);
  const cancelledText = originalText.includes("❌ إلغاء طلب")
    ? originalText
    : `${originalText}\n\n<b>❌ أُلغي هذا الطلب</b>\n<b>ألغاه:</b> ${escapeHtml(actor)}\n<b>الوقت:</b> ${escapeHtml(
        formatDate(order.cancelledAt || Date.now())
      )}`;

  // تعديل الرسالة الأصلية وإزالة زر الإلغاء
  if (message.message_id) {
    await editMessageText(chatId, message.message_id, cancelledText, {
      inline_keyboard: orderKeyboard(order)?.inline_keyboard?.filter((row) =>
        row.every((b) => !String(b.callback_data || "").startsWith("cancel_order:"))
      ) || [],
    });
  }

  // رسالة متابعة بكل معلومات الزبون والطلب والسعر
  await sendMessage(
    formatOrderMessage(order, {
      cancelled: true,
      note: "<b>تم الإلغاء وإزالة الطلب من طلبات الزبون وإرجاع الحصة.</b>",
    }),
    { chatId }
  );

  await answerCallbackQuery(
    id,
    result.already ? `الطلب #${orderId} ملغى مسبقاً` : `تم إلغاء الطلب #${orderId} ✅`
  );
  return { ok: true, order };
}

/** يعالج تحديثاً واحداً من getUpdates أو ويبهوك. */
async function handleUpdate(update, cancelOrderById) {
  if (update && update.callback_query) {
    return handleCallbackQuery(update.callback_query, cancelOrderById);
  }
  if (update && update.message && String(update.message.text || "").startsWith("/start")) {
    if (isAuthorizedChat(update.message.chat.id)) {
      await sendMessage("بوت E-MAHATA جاهز ✅\nستصلك هنا الطلبات مع زر إلغاء لكل طلب.");
    }
  }
  return { ok: true, ignored: true };
}

async function getUpdates(offset, timeoutSec = 25) {
  const url = `${API_BASE}/bot${TELEGRAM.botToken}/getUpdates?timeout=${timeoutSec}&offset=${offset}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), (timeoutSec + 10) * 1000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const body = await res.json().catch(() => ({}));
    return body.ok ? body.result || [] : [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * استقبال الأزرار محلياً (long polling) — لا يعمل على Vercel.
 * يعيد دالة إيقاف.
 */
function startPolling(cancelOrderById, options = {}) {
  let stopped = false;
  let offset = Number(options.offset || 0);
  let delay = 1000;

  const persistOffset = options.persistOffset;

  (async () => {
    while (!stopped) {
      const updates = await getUpdates(offset, 25);
      if (stopped) break;
      if (updates.length) {
        delay = 1000;
        for (const update of updates) {
          offset = Math.max(offset, Number(update.update_id) + 1);
          try {
            await handleUpdate(update, cancelOrderById);
          } catch (error) {
            console.error("[telegram] خطأ في معالجة تحديث:", error.message);
          }
        }
        if (persistOffset) persistOffset(offset);
      } else {
        delay = Math.min(15000, delay + 1000);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  })();

  return () => {
    stopped = true;
  };
}

async function testConnection() {
  const result = await sendMessage(
    "<b>اختبار الاتصال</b>\nنسخة E-MAHATA الاحتياطية متصلة بتيليجرام بنجاح ✅"
  );
  return result;
}

async function setWebhook(publicUrl) {
  if (!isConfigured()) return { ok: false, error: "TELEGRAM_NOT_CONFIGURED" };
  const url = `${String(publicUrl).replace(/\/$/, "")}/api/telegram/webhook`;
  return callApi("setWebhook", {
    url,
    secret_token: TELEGRAM.webhookSecret || undefined,
    allowed_updates: ["message", "callback_query"],
  });
}

module.exports = {
  TELEGRAM,
  isConfigured,
  sendMessage,
  notifyNewOrder,
  notifyOrderStatus,
  testConnection,
  formatOrderMessage,
  escapeHtml,
  orderKeyboard,
  answerCallbackQuery,
  editMessageText,
  handleCallbackQuery,
  handleUpdate,
  getUpdates,
  startPolling,
  setWebhook,
  isAuthorizedChat,
};
