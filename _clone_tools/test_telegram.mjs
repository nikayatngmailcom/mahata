/**
 * Verify the Telegram notification path WITHOUT a real bot:
 * loads the real telegram.js source, redirects API_BASE to a local mock
 * (in memory only, no file changes) and checks the outgoing payload.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const fs = require("node:fs");
const http = require("node:http");
const Module = require("node:module");

const SRC = "D:/mahata/backup-server/telegram.js";
let pass = 0;
let fail = 0;
const check = (n, c, extra = "") => {
  if (c) {
    pass++;
    console.log(`PASS  ${n}`);
  } else {
    fail++;
    console.log(`FAIL  ${n} ${extra}`);
  }
};

const received = [];
const mock = http.createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    received.push({ path: req.url, body });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, result: { message_id: 42 } }));
  });
});
await new Promise((r) => mock.listen(0, "127.0.0.1", r));
const port = mock.address().port;

let src = fs.readFileSync(SRC, "utf8");
src = src.split('const API_BASE = "https://api.telegram.org";').join(`const API_BASE = "http://127.0.0.1:${port}";`);
src = src.split('botToken: "PUT_YOUR_BOT_TOKEN_HERE"').join('botToken: "123456:TEST-TOKEN"');
src = src.split('chatId: "PUT_YOUR_CHAT_ID_HERE"').join('chatId: "-100999"');
src = src.split('botLink: "https://t.me/YourBotUsername"').join('botLink: "https://t.me/TestMahataBot"');

const mod = new Module("telegram-mock");
mod.filename = SRC;
mod.paths = Module._nodeModulePaths("D:/mahata/backup-server");
mod._compile(src, SRC);
const tg = mod.exports;

check("isConfigured true with real-looking values", tg.isConfigured() === true);

const order = {
  id: "1005",
  status: "PRET",
  quantity: 2,
  unitPrice: 32900,
  totalPrice: 65800,
  createdAt: new Date().toISOString(),
  codeCommune: "16001",
  communeName: "الجزائر الوسطى",
  wilayaName: "الجزائر",
  product: { code: "50050", brand: "GENERAL TYRES", dimension: "225/70 R17 108 T XL FR GRABBER AT 3 PLUS", price: 32900 },
  customer: { firstName: "<b>اختبار</b>", lastName: "تيليجرام", phoneNumber: "0555123456", email: "qa@example.invalid", carteGrise: "12345-116-16" },
};

const res = await tg.notifyNewOrder(order);
check("notifyNewOrder reports ok", res.ok === true, JSON.stringify(res));
const msg = received[0];
check("POST hits /bot<token>/sendMessage", msg && msg.path === "/bot123456:TEST-TOKEN/sendMessage", msg?.path);
const payload = JSON.parse(msg.body);
check("chat_id from config", payload.chat_id === "-100999");
check("parse_mode HTML", payload.parse_mode === "HTML");
check("message contains order id and total", payload.text.includes("1005") && payload.text.includes("65"));
check("HTML in customer name is escaped", payload.text.includes("&lt;b&gt;") && !payload.text.includes("<b>اختبار</b>"));
check("inline keyboard built from botLink", JSON.stringify(payload.reply_markup || {}).includes("t.me/TestMahataBot"));
check("no message_thread_id when unset", !("message_thread_id" in payload));

const testMsg = await tg.testConnection();
check("testConnection works", testMsg.ok === true && received.length === 2);

const bad = await tg.sendMessage("x", { chatId: "" });
check("empty chat falls back to config chat_id", bad.ok === true && JSON.parse(received[2].body).chat_id === "-100999");

mock.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
