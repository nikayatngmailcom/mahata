// Minimal static server with SPA fallback to test the clone locally.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const ROOT = "D:/mahata/e-mahata-clone";
const PORT = 8765;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".xml": "application/xml",
  ".txt": "text/plain",
};

http
  .createServer((req, res) => {
    let urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
    let file = path.join(ROOT, ...urlPath.split("/").filter(Boolean));
    const resolvedRoot = path.resolve(ROOT) + path.sep;
    const resolvedFile = path.resolve(file);
    if (resolvedFile !== path.resolve(ROOT) && !resolvedFile.startsWith(resolvedRoot)) {
      res.writeHead(403).end();
      return;
    }
    if (urlPath.endsWith("/") || !path.extname(file)) {
      const idx = path.join(file, "index.html");
      file = fs.existsSync(idx) && fs.statSync(idx).isFile() ? idx : path.join(ROOT, "index.html");
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      // SPA fallback like the live server
      file = path.join(ROOT, "index.html");
    }
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(PORT, () => console.log(`serving ${ROOT} at http://127.0.0.1:${PORT}/`));
