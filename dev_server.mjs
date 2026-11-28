import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, "public");
const API_DIR = path.join(__dirname, "api");
const PORT = parseInt(process.env.PORT || "3000", 10);

// Load optional .env file
const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    const k = t.slice(0, eq).trim();
    const v = t.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (k && !process.env[k]) process.env[k] = v;
  }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function enhanceRes(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (obj) => {
    if (!res.getHeader("Content-Type")) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify(obj));
  };
  res.send = (body) => {
    res.end(body);
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  enhanceRes(res);
  const urlObj = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  // API routing (matches Vercel consolidated routers: /api/:group/:action -> api/:group.js)
  if (pathname.startsWith("/api/")) {
    const parts = pathname.replace(/^\/api\//, "").split("/").filter(Boolean);
    const group = parts[0];
    const action = parts[1];
    const filePath = path.join(API_DIR, `${group}.js`);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: `API route not found: ${pathname}` });
    }
    req.query = Object.fromEntries(urlObj.searchParams.entries());
    if (action && !req.query.action) req.query.action = action;
    try {
      const mod = await import(`${pathToFileURL(filePath).href}?t=${Date.now()}`);
      await mod.default(req, res);
    } catch (err) {
      console.error(err);
      if (!res.writableEnded) res.status(500).json({ error: err.message });
    }
    return;
  }

  // Static routing
  let target = pathname === "/" ? "/index.html" : pathname === "/admin" ? "/admin.html" : pathname;
  const fullPath = path.join(PUBLIC_DIR, target);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    return res.status(404).send("Not found");
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, () => {
  console.log(`Project Vercel dev server running at http://localhost:${PORT}`);
  console.log(`  Teacher App: http://localhost:${PORT}/`);
  console.log(`  Admin USR:   http://localhost:${PORT}/admin.html`);
});

