/** تحقق سريع من أن مدخل Vercel يعيد دالة المعالجة وأن vercel.json يشير لمسارات موجودة. */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ROOT = "D:/mahata";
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

const entry = require(path.join(ROOT, "api", "index.js"));
check("api/index.js exports the handler function", typeof entry === "function");

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, "vercel.json"), "utf8"));
check("vercel.json has api function config", Boolean(cfg.functions?.["api/index.js"]));
check("vercel.json outputDirectory=public", cfg.outputDirectory === "public");
check("build script exists", fs.existsSync(path.join(ROOT, "tools", "vercel-build.mjs")));
check("static source exists", fs.existsSync(path.join(ROOT, "e-mahata-clone", "index.html")));
for (const file of cfg.functions["api/index.js"].includeFiles) {
  const base = file.replace(/\/\*\*$/, "");
  check(`includeFiles target exists: ${file}`, fs.existsSync(path.join(ROOT, base)), base);
}
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
check("package.json has no external dependencies", !pkg.dependencies || Object.keys(pkg.dependencies).length === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
