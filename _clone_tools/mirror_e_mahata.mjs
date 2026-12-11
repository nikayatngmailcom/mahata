/**
 * Full-site mirror crawler for https://e-mahata.naftal.dz/
 * - Same-origin only (e-mahata.naftal.dz); cross-origin refs are logged, not downloaded.
 * - Parses HTML (href/src/srcset/link), CSS (url/@import) and JS text
 *   (quoted asset refs, url(...) CSS-in-JS) to discover ALL assets,
 *   including Vite lazy chunks and locale JSONs.
 * - Saves preserving the site's own path structure so the clone can be
 *   served from a web-server root with identical paths.
 * - Writes _clone_manifest.jsonl (every URL: status/size/type/localPath)
 *   and _clone_summary.json (totals, failures, mismatches, cross-origin).
 */
import fs from "node:fs";
import path from "node:path";
import { URL } from "node:url";

const ORIGIN = "https://e-mahata.naftal.dz";
const OUT_DIR = "D:/mahata/e-mahata-clone";
const MANIFEST = path.join(OUT_DIR, "_clone_manifest.jsonl");
const SUMMARY = path.join(OUT_DIR, "_clone_summary.json");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36";

const ASSET_EXT =
  /\.(js|mjs|cjs|css|json|html?|png|jpe?g|jfif|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|wasm|txt|xml|pdf|csv|md)(\?|#|$)/i;

const visited = new Set();
const queue = [];
const results = [];
const crossOrigin = new Set();
let totalBytes = 0;
let failureCount = 0;
const failures = [];
const typeMismatches = [];

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(MANIFEST, "");

function localPathFor(u) {
  const url = new URL(u);
  let p = decodeURIComponent(url.pathname);
  if (p.endsWith("/")) p += "index.html";
  // sanitize for Windows filesystem
  p = p
    .split("/")
    .map((seg) =>
      seg.replace(/[\\:*?"<>|]/g, "_").replace(/[\x00-\x1f]/g, "").replace(/[. ]+$/, "_")
    )
    .join("/");
  if (url.search) {
    const q = "__q_" + Buffer.from(url.search).toString("base64url");
    const dot = p.lastIndexOf(".");
    if (dot > p.lastIndexOf("/")) p = p.slice(0, dot) + q + p.slice(dot);
    else p += q;
  }
  if (!path.extname(p)) p += path.sep + "index.html";
  return path.join(OUT_DIR, ...p.split("/"));
}

async function fetchOne(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 60000);
  try {
    const res = await fetch(url, {
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "*/*" },
      signal: ctrl.signal,
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { res, buf };
  } finally {
    clearTimeout(t);
  }
}

async function download(url) {
  let attempt = 0;
  for (;;) {
    try {
      return await fetchOne(url);
    } catch (e) {
      attempt++;
      if (attempt > 2) throw e;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
}

function extractRefs(text, baseUrl, isJs) {
  const refs = new Set();
  const add = (raw) => {
    if (!raw) return;
    const ref = raw.trim();
    if (!ref || ref === "#" || ref.length > 900) return;
    refs.add(ref);
  };

  if (isJs) {
    // quoted strings that look like asset paths (Vite chunks, images, locales…)
    const quoted = /(?:"|'|`)([^"'`\\\n]{1,300}?\.(?:js|mjs|cjs|css|json|html?|png|jpe?g|jfif|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|wasm|txt|xml|md))(?:["'`])/gi;
    let m;
    while ((m = quoted.exec(text))) add(m[1]);
    // url(...) inside CSS-in-JS strings
    const urls = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^'")][^)]*?))\s*\)/gi;
    while ((m = urls.exec(text))) add(m[1] || m[2] || m[3]);
  } else {
    // HTML attributes
    const attrs = /(?:\b(?:href|src|poster|data-src)\s*=\s*)("([^"]*)"|'([^']*)')/gi;
    let m;
    while ((m = attrs.exec(text))) add(m[2] ?? m[3]);
    // srcset (split candidates)
    const srcsets = /\bsrcset\s*=\s*("([^"]*)"|'([^']*)')/gi;
    while ((m = srcsets.exec(text))) {
      for (const part of (m[2] ?? m[3] ?? "").split(",")) {
        add(part.trim().split(/\s+/)[0]);
      }
    }
    // generic CSS url() inside inline <style>
    const urls = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^'")][^)]*?))\s*\)/gi;
    while ((m = urls.exec(text))) add(m[1] || m[2] || m[3]);
  }
  return [...refs];
}

function resolveRef(ref, baseUrl) {
  let u;
  try {
    u = new URL(ref, baseUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  u.hash = "";
  return u.href;
}

function enqueue(refs, baseUrl, currentUrl) {
  for (const ref of refs) {
    const abs = resolveRef(ref, baseUrl);
    if (!abs) continue;
    const u = new URL(abs);
    if (u.origin !== new URL(ORIGIN).origin) {
      if (/^https?:$/.test(u.protocol)) crossOrigin.add(u.href);
      continue;
    }
    if (visited.has(abs) || queue.some((q) => q.url === abs)) continue;
    const shouldFetch =
      u.pathname === "/" ||
      u.pathname === currentUrl.pathname ||
      ASSET_EXT.test(u.pathname + u.search);
    if (shouldFetch) queue.push({ url: abs, originUrl: currentUrl.href });
  }
}

async function worker(id) {
  for (;;) {
    const job = queue.shift();
    if (!job) return;
    const { url } = job;
    if (visited.has(url)) continue;
    visited.add(url);

    let entry = { url, status: null, contentType: null, size: 0, localPath: null, error: null, via: job.originUrl };
    try {
      const { res, buf } = await download(url);
      entry.status = res.status;
      entry.contentType = res.headers.get("content-type") || "";
      entry.size = buf.length;
      totalBytes += buf.length;

      const finalUrl = res.url && res.url !== url ? res.url : url;
      if (finalUrl !== url) {
        visited.add(finalUrl);
        if (res.ok && new URL(finalUrl).origin === new URL(ORIGIN).origin) {
          const alt = localPathFor(url);
          const fin = localPathFor(finalUrl);
          if (path.resolve(alt) !== path.resolve(fin) && fs.existsSync(fin)) {
            // keep alias copy for the original path
            fs.mkdirSync(path.dirname(alt), { recursive: true });
            fs.writeFileSync(alt, buf);
          }
        }
      }

      if (res.ok) {
        const lp = localPathFor(finalUrl);
        fs.mkdirSync(path.dirname(lp), { recursive: true });
        fs.writeFileSync(lp, buf);
        entry.localPath = lp;

        const ct = entry.contentType.toLowerCase();
        const isHtml = ct.includes("text/html");
        const isCss = ct.includes("text/css");
        const isJs = ct.includes("javascript") || ct.includes("ecmascript");
        if (/\.(html?)($|\?)/i.test(finalUrl) && !isHtml) {
          typeMismatches.push({ url: finalUrl, got: entry.contentType });
        }

        if (isHtml && buf.length < 2_000_000) {
          enqueue(extractRefs(buf.toString("utf8"), finalUrl, false), finalUrl, new URL(finalUrl));
        } else if (isCss && buf.length < 2_000_000) {
          enqueue(extractRefs(buf.toString("utf8"), finalUrl, false), finalUrl, new URL(finalUrl));
        } else if ((isJs || /\.m?js($|\?)/i.test(finalUrl)) && buf.length < 8_000_000) {
          enqueue(extractRefs(buf.toString("utf8"), finalUrl, true), finalUrl, new URL(finalUrl));
        }
      } else {
        failureCount++;
        failures.push({ url, status: res.status });
      }
    } catch (e) {
      entry.error = String(e?.message || e);
      failureCount++;
      failures.push({ url, error: entry.error });
    }
    results.push(entry);
    fs.appendFileSync(MANIFEST, JSON.stringify(entry) + "\n");
    // small pacing to stay polite
    await new Promise((r) => setTimeout(r, 30));
  }
}

// ---- seeds ----
const seeds = [
  ORIGIN + "/",
  "/favicon.png", "/favicon.ico", "/robots.txt", "/sitemap.xml",
  "/manifest.json", "/site.webmanifest", "/sw.js", "/service-worker.js",
  "/offline.html", "/404.html",
].map((p) => (p.startsWith("http") ? p : ORIGIN + p));
for (const s of seeds) queue.push({ url: s, originUrl: null });

const CONCURRENCY = 8;
await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => worker(i)));

const summary = {
  startedAt: null,
  finishedAt: new Date().toISOString(),
  origin: ORIGIN,
  outDir: OUT_DIR,
  totalUrlsTried: results.length,
  ok: results.filter((r) => r.status >= 200 && r.status < 300).length,
  failures,
  crossOriginRefs: [...crossOrigin],
  typeMismatches,
  totalBytes,
  approxMB: Math.round(totalBytes / 1e6 * 10) / 10,
};
fs.writeFileSync(SUMMARY, JSON.stringify(summary, null, 2));
console.log("=== MIRROR SUMMARY ===");
console.log(JSON.stringify(summary, null, 2));
