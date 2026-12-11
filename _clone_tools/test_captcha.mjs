/** Unit test for the local captcha service (no network). */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { CaptchaService, generateCode, ALPHABET } = require("D:/mahata/backup-server/captcha.js");

const svc = new CaptchaService({ ttlMs: 5 * 60 * 1000, maxAttempts: 3, length: 5, debug: true });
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

const c1 = svc.issue({ ip: "127.0.0.1" });
check("issue returns key+png data URI", /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(c1.image) && c1.key.length > 10);
check("code length 5 from alphabet", c1.code.length === 5 && [...c1.code].every((ch) => ALPHABET.includes(ch)), c1.code);
const pngHead = Buffer.from(c1.image.split(",")[1], "base64").subarray(0, 8).toString("hex");
check("PNG magic bytes", pngHead === "89504e470d0a1a0a", pngHead);

check("correct answer accepted (lowercase)", svc.verify(c1.key, c1.code.toLowerCase()).ok === true);
check("replay rejected", svc.verify(c1.key, c1.code).ok === false);
check("unknown key rejected", svc.verify("nope", "ABCDE").ok === false);

const c2 = svc.issue();
check("wrong answer rejected", svc.verify(c2.key, "ZZZZZ").ok === false);
check("2nd wrong answer still mismatch", svc.verify(c2.key, "YYYYY").reason === "mismatch");
check("3rd wrong answer still mismatch", svc.verify(c2.key, "XXXXX").reason === "mismatch");
check("attempt limit blocks later correct answer", svc.verify(c2.key, c2.code).reason === "too_many_attempts");

const c3 = svc.issue();
const svc2 = new CaptchaService({ ttlMs: -1, maxAttempts: 3, length: 5, debug: true });
const c4 = svc2.issue();
check("expired challenge rejected", svc2.verify(c4.key, c4.code).reason === "expired");
check("fresh challenge still valid", svc.verify(c3.key, c3.code).ok === true);

const codes = new Set(Array.from({ length: 200 }, () => generateCode(5)));
check("generator produces varied codes", codes.size > 190, `${codes.size}/200`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
