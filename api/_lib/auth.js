import crypto from "crypto";
import { getSessionSecret } from "./config.js";
import { supabaseSelect } from "./supabase.js";

const COOKIE_NAME = "pv_session";
const MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function b64urlEncode(str) {
  return Buffer.from(str, "utf8").toString("base64url");
}

function b64urlDecode(str) {
  return Buffer.from(str, "base64url").toString("utf8");
}

function sign(payloadB64) {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(payloadB64)
    .digest("base64url");
}

export function createSessionToken(user) {
  const payload = {
    role: user.role === "admin" ? "admin" : "teacher",
    teacher_id: String(user.teacher_id),
    teacher_name: String(user.teacher_name),
    username: String(user.username),
    exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS,
  };
  const body = b64urlEncode(JSON.stringify(payload));
  const sig = sign(body);
  return `${body}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = sign(body);
  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expected, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(b64urlDecode(body));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (!payload.teacher_id || !payload.role) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const raw = req.headers?.cookie || "";
  const out = {};
  for (const pair of raw.split(";")) {
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const k = pair.slice(0, eq).trim();
    const v = pair.slice(eq + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function getSession(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[COOKIE_NAME]);
}

export function setSessionCookie(res, token) {
  const isProd = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${MAX_AGE_SECONDS}`,
  ];
  if (isProd) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(res) {
  const isProd = process.env.VERCEL === "1" || process.env.NODE_ENV === "production";
  const parts = [
    `${COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (isProd) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function requireAuth(req, res) {
  const session = getSession(req);
  if (!session) {
    res.status(401).json({ error: "Please sign in first." });
    return null;
  }
  return session;
}

/**
 * Authenticates against public.teachers (case-insensitive username) with Admin fallback (Burooj).
 */
export async function authenticateTeacher(source, username, password) {
  const u = String(username || "").trim();
  const p = String(password || "").trim();
  if (!u || !p) return null;

  // 1. Check Supabase teachers table
  if (source) {
    try {
      const rows = await supabaseSelect(source, "teachers", {
        select: "id,username,full_name,password,role,is_active",
        username: `ilike.${u}`,
        is_active: "eq.true",
        limit: "1",
      });
      if (rows.length > 0 && rows[0].password === p) {
        const t = rows[0];
        const isAdmin = String(t.role || "").toLowerCase() === "admin" || String(t.username || "").toLowerCase() === "burooj";
        return {
          teacher_id: String(t.id),
          username: String(t.username || u),
          teacher_name: String(t.full_name || u),
          role: isAdmin ? "admin" : "teacher",
        };
      }
    } catch (err) {
      console.error("Teacher DB auth lookup error:", err.message);
    }
  }

  // 2. Fallback admin credential (env-configurable, defaults to Burooj / Burooj@53)
  const adminUser = (process.env.ADMIN_USERNAME || "Burooj").trim();
  const adminPass = (process.env.ADMIN_PASSWORD || "Burooj@53").trim();
  if (u.toLowerCase() === adminUser.toLowerCase() && p === adminPass) {
    return {
      teacher_id: "00000000-0000-0000-0000-000000000001",
      username: adminUser.toLowerCase(),
      teacher_name: adminUser,
      role: "admin",
    };
  }

  return null;
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

