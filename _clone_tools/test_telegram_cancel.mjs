/**
 * End-to-end test of the Telegram "cancel order" button against a mock Telegram API.
 * Runs on a throwaway copy of the server so real data is never touched.
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const SRC = "D:/mahata/backup-server";
const TMP = "D:/mahata/_clone_tools/_tmp_tg";

fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, "data"), { recursive: true });
for (const f of ["server.js", "store.js", "captcha.js", "captcha-stateless.js", "telegram.js", "qr.js"]) {
  fs.copyFileSync(path.join(SRC, f), path.join(TMP, f));
}
fs.copyFileSync(path.join(SRC, "config.json"), path.join(TMP, "config.json"));
for (const f of ["tires.json", "communes.json", "stock.json"]) {
  fs.copyFileSync(path.join(SRC, "data", f), path.join(TMP, "data", f));
}
fs.writeFileSync(path.join(TMP, "data", "users.json"), JSON.stringify({ users: [] }));
fs.writeFileSync(path.join(TMP, "data", "orders.json"), JSON.stringify({ orders: [], nextId: 1000 }));
fs.writeFileSync(path.join(TMP, "data", "sessions.json"), JSON.stringify({ sessions: {} }));

/* ------------------------------ mock API ------------------------------ */
const calls = [];
const mock = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    const method = req.url.split("/").pop().split("?")[0];
    let payload = {};
    try {
      payload = JSON.parse(body || "{}");
    } catch {}
    calls.push({ method, payload });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: method === "sendMessage" ? { message_id: 77 } : true }));
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const PORT = mock.address().port;

process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${PORT}`;
process.env.TELEGRAM_BOT_TOKEN = "123456:TEST-TOKEN";
process.env.TELEGRAM_CHAT_ID = "-100777";
process.env.TELEGRAM_BOT_LINK = "https://t.me/TestMahataBot";

const server = require(path.join(TMP, "server.js"));
const telegram = require(path.join(TMP, "telegram.js"));
const { store, cancelOrderById } = server;

/* ------------------------------- helpers ------------------------------ */
let pass = 0;
let fail = 0;
const check = (name, cond, extra = "") => {
  if (cond) {
    pass++;
    console.log(`PASS  ${name}`);
  } else {
    fail++;
    console.log(`FAIL  ${name} ${extra}`);
  }
};
const call = (method) => calls.filter((c) => c.method === method);

/* ------------------------------- fixture ------------------------------ */
const user = {
  id: "u-test-1",
  firstName: "محمد",
  lastName: "بن علي",
  email: "buyer@test.local",
  phoneNumber: "0542257310",
  passwordHash: "x",
  salt: "y",
  isVerified: true,
  carteGriseNum: "12345-116-16",
  createdAt: new Date().toISOString(),
};
store.addUser(user);
const product = store.products.find((p) => p.isEnabled !== false);
const commune = store.communes[0];
const unit = Number(product.price);
const order = store.addOrder({
  userId: user.id,
  status: "PRET",
  quantity: 2,
  unitPrice: unit,
  totalPrice: unit * 2,
  codeCommune: commune.CODE_COMMUNE,
  communeName: commune.DESIGNATION_ar || commune.DESIGNATION,
  wilayaName: (commune.Wilaya && (commune.Wilaya.DESIGNATION_ar || commune.Wilaya.DESIGNATION)) || "",
  product: { code: product.code, brand: product.brand, dimension: product.dimension, price: unit },
  customer: {
    firstName: user.firstName,
    lastName: user.lastName,
    phoneNumber: user.phoneNumber,
    email: user.email,
    carteGrise: user.carteGriseNum,
  },
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  qrUsed: false,
});
const stockBefore = store.stockFor(product.code);

/* ------------------------- 1) new-order message ----------------------- */
await telegram.notifyNewOrder(order);
const sent = call("sendMessage")[0];
check("order message sent", Boolean(sent));
check("message has phone", sent.payload.text.includes("0542257310"));
check("message has unit price", /سعر الوحدة/.test(sent.payload.text));
check("message has total", /المبلغ الإجمالي/.test(sent.payload.text));
const buttons = sent.payload.reply_markup?.inline_keyboard?.flat() || [];
check("cancel button present", buttons.some((b) => b.callback_data === `cancel_order:${order.id}`), JSON.stringify(buttons));

/* --------------------------- 2) unauthorized -------------------------- */
const beforeCalls = calls.length;
const denied = await telegram.handleUpdate(
  {
    callback_query: {
      id: "cb-bad",
      from: { id: 999, first_name: "غريب" },
      data: `cancel_order:${order.id}`,
      message: { message_id: 10, chat: { id: -555 }, text: "x" },
    },
  },
  cancelOrderById
);
check("unauthorized chat rejected", denied.ok === false && denied.error === "UNAUTHORIZED_CHAT");
check("order still active after unauthorized", store.findOrder(order.id).status === "PRET");
const deniedAnswer = calls.slice(beforeCalls).find((c) => c.method === "answerCallbackQuery");
check("user told not authorized", deniedAnswer && deniedAnswer.payload.show_alert === true);

/* ------------------------ 3) authorized cancel ------------------------ */
const result = await telegram.handleUpdate(
  {
    callback_query: {
      id: "cb-ok",
      from: { id: 42, username: "support_agent" },
      data: `cancel_order:${order.id}`,
      message: {
        message_id: 11,
        chat: { id: -100777 },
        text: "<b>طلب</b> #1000\n<i>نص أصلي</i>",
      },
    },
  },
  cancelOrderById
);
check("cancel handler ok", result.ok === true, JSON.stringify(result));

const cancelled = store.findOrder(order.id);
check("order status ANNULE", cancelled.status === "ANNULE");
check("cancelledBy recorded", String(cancelled.cancelledBy).includes("support_agent"), cancelled.cancelledBy);
check("stock restored", store.stockFor(product.code) === stockBefore + 2, `${store.stockFor(product.code)} vs ${stockBefore}+2`);
check("order removed from user's list", store.ordersForUser(user.id).length === 0);

const edited = call("editMessageText")[0];
check("original message edited", Boolean(edited) && edited.payload.message_id === 11);
check("edited text marks cancellation", /أُلغي/.test(edited.payload.text));
const remainingButtons = edited.payload.reply_markup?.inline_keyboard?.flat() || [];
check("cancel button removed", !remainingButtons.some((b) => String(b.callback_data || "").startsWith("cancel_order:")), JSON.stringify(remainingButtons));

const followUp = call("sendMessage").at(-1);
check("follow-up message sent", Boolean(followUp));
check("follow-up has phone", followUp.payload.text.includes("0542257310"));
check("follow-up has full price", followUp.payload.text.includes("65") || /سعر الوحدة/.test(followUp.payload.text));
check("follow-up says removed from list", /إزالة الطلب/.test(followUp.payload.text));

const answered = call("answerCallbackQuery").at(-1);
check("callback answered with success", /تم إلغاء الطلب/.test(answered.payload.text), answered.payload.text);

/* ------------------------ 4) idempotent repeat ------------------------ */
const again = await telegram.handleUpdate(
  {
    callback_query: {
      id: "cb-again",
      from: { id: 42, username: "support_agent" },
      data: `cancel_order:${order.id}`,
      message: { message_id: 11, chat: { id: -100777 }, text: "x" },
    },
  },
  cancelOrderById
);
check("repeat cancel is idempotent", again.ok === true && again.order.status === "ANNULE");

/* --------------------- 5) delivered order cannot cancel --------------- */
store.updateOrder(order.id, { status: "LIVRE" });
const delivered = await cancelOrderById(order.id, "test");
check("delivered order protected", delivered.ok === false);

mock.close();
fs.rmSync(TMP, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
