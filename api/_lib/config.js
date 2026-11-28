import crypto from "crypto";

const NAMED_SCHOOLS = [
  { prefix: "MAIN", id: "main", label: "Main / Mukhayyam", short: "Main", color: "#0E6B50" },
  { prefix: "INTER_SCHOOL", id: "inter_school", label: "Inter-School", short: "Inter-School", color: "#1d4ed8" },
  { prefix: "AFTER_SCHOOL", id: "after_school", label: "After-School", short: "After-School", color: "#7e22ce" },
  { prefix: "SIBYAAN", id: "sibyaan", label: "Sibyaan", short: "Sibyaan", color: "#d97706" },
];

function normalizeSource(s, idx = 0) {
  return {
    id: String(s.id || `source_${idx + 1}`).trim(),
    label: String(s.label || s.id || `School ${idx + 1}`).trim(),
    short: String(s.short || s.label || s.id || `School ${idx + 1}`).trim(),
    color: String(s.color || "#0E6B50").trim(),
    url: String(s.url || "").trim().replace(/\/+$/, ""),
    key: String(s.key || "").trim(),
  };
}

/**
 * Single-school config for the Teacher App deployment (one Vercel project per program).
 */
export function getPrimarySource() {
  const url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_KEY || "").trim();
  if (url && key) {
    return {
      id: (process.env.PROGRAM_ID || "main").trim(),
      label: (process.env.PROGRAM_NAME || "AMSB Hifz").trim(),
      short: (process.env.PROGRAM_NAME || "AMSB").trim(),
      color: (process.env.PROGRAM_COLOR || "#0E6B50").trim(),
      url,
      key,
    };
  }
  // Fallback: first source from multi-school config if single-school vars not set
  const multi = getAllSources({ allowEmpty: true });
  if (multi.length > 0) return multi[0];
  throw new Error(
    "SUPABASE_URL and SUPABASE_KEY are not configured. Add them in Vercel Project Settings -> Environment Variables."
  );
}

/**
 * Multi-school config for the Collective Admin USR Portal.
 * Supports SUPABASE_SOURCES_JSON (JSON array OR KEY=VALUE lines),
 * named env vars (MAIN_*, INTER_SCHOOL_*, AFTER_SCHOOL_*, SIBYAAN_*),
 * numbered env vars (SUPABASE_SOURCE_1_URL/_KEY .. 20),
 * and falls back to single SUPABASE_URL/KEY if only one school is configured.
 */
export function getAllSources({ allowEmpty = false } = {}) {
  const sources = [];
  const seenIds = new Set();

  const addSource = (s) => {
    const norm = normalizeSource(s, sources.length);
    if (!norm.url || !norm.key) return;
    if (seenIds.has(norm.id)) return;
    seenIds.add(norm.id);
    sources.push(norm);
  };

  const envMap = { ...process.env };
  const raw = (process.env.SUPABASE_SOURCES_JSON || "").trim();

  if (raw) {
    if (raw.startsWith("[")) {
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        throw new Error(`Invalid JSON in SUPABASE_SOURCES_JSON: ${err.message}`);
      }
      if (!Array.isArray(parsed)) {
        throw new Error("SUPABASE_SOURCES_JSON must be a JSON array.");
      }
      for (const item of parsed) addSource(item);
    } else if (raw.includes("=")) {
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const k = trimmed.slice(0, eq).trim();
        const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (k && v) envMap[k] = v;
      }
    }
  }

  for (const cfg of NAMED_SCHOOLS) {
    const url = (envMap[`${cfg.prefix}_SUPABASE_URL`] || "").trim();
    const key = (envMap[`${cfg.prefix}_SUPABASE_KEY`] || "").trim();
    if (url && key) {
      addSource({
        id: cfg.id,
        label: (envMap[`${cfg.prefix}_LABEL`] || cfg.label).trim(),
        short: (envMap[`${cfg.prefix}_SHORT`] || cfg.short).trim(),
        color: (envMap[`${cfg.prefix}_COLOR`] || cfg.color).trim(),
        url,
        key,
      });
    }
  }

  for (let i = 1; i <= 20; i++) {
    const url = (envMap[`SUPABASE_SOURCE_${i}_URL`] || "").trim();
    const key = (envMap[`SUPABASE_SOURCE_${i}_KEY`] || "").trim();
    if (url && key) {
      addSource({
        id: (envMap[`SUPABASE_SOURCE_${i}_ID`] || `source_${i}`).trim(),
        label: (envMap[`SUPABASE_SOURCE_${i}_LABEL`] || `School ${i}`).trim(),
        color: (envMap[`SUPABASE_SOURCE_${i}_COLOR`] || "#0E6B50").trim(),
        url,
        key,
      });
    }
  }

  if (sources.length === 0) {
    const url = (process.env.SUPABASE_URL || "").trim();
    const key = (process.env.SUPABASE_KEY || "").trim();
    if (url && key) {
      addSource({
        id: (process.env.PROGRAM_ID || "main").trim(),
        label: (process.env.PROGRAM_NAME || "AMSB Hifz").trim(),
        color: (process.env.PROGRAM_COLOR || "#0E6B50").trim(),
        url,
        key,
      });
    }
  }

  if (sources.length === 0 && !allowEmpty) {
    throw new Error(
      "No Supabase sources configured. Set SUPABASE_SOURCES_JSON or SUPABASE_URL / SUPABASE_KEY."
    );
  }
  return sources;
}

export function getSourceById(sourceId) {
  const sources = getAllSources();
  return sources.find((s) => s.id === sourceId) || null;
}

export function getEmailConfig() {
  return {
    host: (process.env.SMTP_SERVER || "smtp.gmail.com").trim(),
    port: parseInt(process.env.SMTP_PORT || "465", 10) || 465,
    user: (process.env.SENDER_EMAIL || "").trim(),
    pass: (process.env.SENDER_PASSWORD || "").trim(),
  };
}

export function getSessionSecret() {
  const explicit = (process.env.SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  const seed =
    process.env.SUPABASE_KEY ||
    process.env.MAIN_SUPABASE_KEY ||
    process.env.SUPABASE_SOURCES_JSON ||
    "amsb-project-vercel-default-secret";
  return crypto.createHash("sha256").update(`pv-cookie-v1:${seed}`).digest("hex");
}

export function getAppMeta() {
  let primary = null;
  try {
    primary = getPrimarySource();
  } catch {
    primary = null;
  }
  return {
    app_mode: (process.env.APP_MODE || "teacher").trim().toLowerCase(),
    program_id: primary?.id || "main",
    program_name: (process.env.PROGRAM_NAME || primary?.label || "AMSB Hifz").trim(),
    program_color: (process.env.PROGRAM_COLOR || primary?.color || "#0E6B50").trim(),
  };
}

