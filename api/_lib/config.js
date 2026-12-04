import crypto from "crypto";

const NAMED_SCHOOLS = [
  { prefix: "MAIN", id: "main", label: "Main / Mukhayyam", short: "Main", color: "#0E6B50" },
  { prefix: "INTER_SCHOOL", id: "inter_school", label: "Inter-School", short: "Inter-School", color: "#1d4ed8" },
  { prefix: "AFTER_SCHOOL", id: "after_school", label: "After-School", short: "After-School", color: "#7e22ce" },
  { prefix: "ATFAAL", id: "atfaal", label: "Atfaal", short: "Atfaal", color: "#d97706" },
  { prefix: "SIBYAAN", id: "atfaal", label: "Atfaal", short: "Atfaal", color: "#d97706" },
];

function normalizeProgramDisplayName(name) {
  const s = String(name || "").trim();
  if (!s) return s;
  return s.replace(/\bSibyaan\b/gi, "Atfaal");
}

function normalizeSource(s, idx = 0) {
  const rawLabel = normalizeProgramDisplayName(s.label || s.id || `School ${idx + 1}`);
  const rawShort = normalizeProgramDisplayName(s.short || s.label || s.id || `School ${idx + 1}`);
  return {
    id: String(s.id || `source_${idx + 1}`).trim(),
    label: rawLabel,
    short: rawShort,
    color: String(s.color || "#0E6B50").trim(),
    url: String(s.url || "").trim().replace(/\/+$/, ""),
    key: String(s.key || "").trim(),
  };
}

/**
 * Builds a merged env map from process.env PLUS any multi-line KEY=VALUE block
 * pasted into a single Vercel env var (e.g., APP_CONFIG, SUPABASE_SOURCES_JSON, etc.).
 */
function getMergedEnvWithMeta() {
  const fromBlocks = {};
  const keySources = {};

  for (const [envName, rawVal] of Object.entries(process.env)) {
    if (typeof rawVal !== "string") continue;
    if (!/[\r\n]/.test(rawVal) || !rawVal.includes("=")) continue;
    if (
      !rawVal.includes("SUPABASE_URL=") &&
      !rawVal.includes("SUPABASE_KEY=") &&
      !rawVal.includes("SENDER_EMAIL=")
    ) {
      continue;
    }
    for (const line of rawVal.split(/\r?\n|\r/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (k && v) {
        fromBlocks[k] = v;
        keySources[k] = `block:${envName}`;
      }
    }
  }
  // Explicit single-key Vercel env vars ALWAYS take priority over values inside APP_CONFIG!
  const merged = { ...fromBlocks };
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v !== "string") continue;
    if (/[\r\n]/.test(v) && v.includes("=")) continue;
    if (v.trim()) {
      merged[k] = v;
      keySources[k] = `direct:${k}`;
    }
  }
  return { merged, keySources };
}

function getMergedEnv() {
  return getMergedEnvWithMeta().merged;
}

/**
 * Single-school config for the Teacher App deployment (one Vercel project per program).
 */
export function getPrimarySource() {
  const env = getMergedEnv();
  const url = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const key = (env.SUPABASE_KEY || "").trim();
  if (url && key && url.startsWith("http")) {
    const label = normalizeProgramDisplayName(env.PROGRAM_NAME || "MSB Hifz");
    return {
      id: (env.PROGRAM_ID || "main").trim(),
      label,
      short: normalizeProgramDisplayName(env.PROGRAM_NAME || "MSB"),
      color: (env.PROGRAM_COLOR || "#0E6B50").trim(),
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
    if (!norm.url || !norm.key || !norm.url.startsWith("http")) return;
    if (seenIds.has(norm.id)) return;
    seenIds.add(norm.id);
    sources.push(norm);
  };

  const envMap = getMergedEnv();
  const raw = (process.env.SUPABASE_SOURCES_JSON || "").trim();

  if (raw && raw.startsWith("[")) {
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
    const url = (envMap.SUPABASE_URL || "").trim();
    const key = (envMap.SUPABASE_KEY || "").trim();
    if (url && key) {
      addSource({
        id: (envMap.PROGRAM_ID || "main").trim(),
        label: (envMap.PROGRAM_NAME || "AMSB Hifz").trim(),
        color: (envMap.PROGRAM_COLOR || "#0E6B50").trim(),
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

/**
 * Returns all OTHER configured program Supabase sources (excluding primarySource)
 * for cross-program ITS uniqueness checks when adding/editing students.
 */
export function getCrossProgramSources(primarySource) {
  const all = getAllSources({ allowEmpty: true });
  const primaryUrl = String(primarySource?.url || "").trim().replace(/\/+$/, "").toLowerCase();
  return all.filter((s) => {
    const u = String(s.url || "").trim().replace(/\/+$/, "").toLowerCase();
    return u && u !== primaryUrl;
  });
}

export function getEmailConfig() {
  const { merged: env, keySources } = getMergedEnvWithMeta();
  // Strip any stray invisible/zero-width chars or spaces from Gmail App Password
  const rawPass = env.SENDER_PASSWORD || "";
  const cleanPass = rawPass.replace(/[\s\u200B-\u200D\uFEFF]/g, "");
  return {
    host: (env.SMTP_SERVER || "smtp.gmail.com").trim(),
    port: parseInt(env.SMTP_PORT || "465", 10) || 465,
    user: (env.SENDER_EMAIL || "").replace(/[\s\u200B-\u200D\uFEFF]/g, ""),
    pass: cleanPass,
    userSource: keySources.SENDER_EMAIL || "unset",
    passSource: keySources.SENDER_PASSWORD || "unset",
  };
}

export function getSessionSecret() {
  const env = getMergedEnv();
  const explicit = (env.SESSION_SECRET || "").trim();
  if (explicit) return explicit;
  const seed =
    env.SUPABASE_KEY ||
    env.MAIN_SUPABASE_KEY ||
    process.env.SUPABASE_SOURCES_JSON ||
    "amsb-project-vercel-default-secret";
  return crypto.createHash("sha256").update(`pv-cookie-v1:${seed}`).digest("hex");
}

export function getDefaultOffDays(primary, env = getMergedEnv()) {
  const explicit = String(env.DEFAULT_OFF_DAYS || "").trim();
  if (explicit) {
    const parsed = explicit
      .split(",")
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (parsed.length) return [...new Set(parsed)];
  }
  const id = String(primary?.id || env.PROGRAM_ID || "").toLowerCase();
  const name = String(env.PROGRAM_NAME || primary?.label || "").toLowerCase();
  const url = String(primary?.url || env.SUPABASE_URL || "").toLowerCase();
  const isAfterSchool =
    id.includes("after") ||
    name.includes("after-school") ||
    name.includes("after school") ||
    name.includes("after_school") ||
    url.includes("plvqjblfupapsasopjej");
  return isAfterSchool ? [0, 6] : [0]; // Sun (0) & Sat (6) off in After-School; Sun (0) off elsewhere
}

export function isMukhayyamProgram(primary, env = getMergedEnv()) {
  const url = String(primary?.url || env.SUPABASE_URL || "").toLowerCase();
  if (url.includes("zpumlchzlyqdlxbgugcn")) return true;
  if (
    url.includes("cvjbbhezzcjmwhckucpu") || // Inter-School
    url.includes("plvqjblfupapsasopjej") || // After-School
    url.includes("fgvqhccghotlaqoosyfs")    // Atfaal
  ) {
    return false;
  }
  const name = String(env.PROGRAM_NAME || primary?.label || "").toLowerCase();
  return name.includes("mukhayyam");
}

export function getAppMeta() {
  const env = getMergedEnv();
  let primary = null;
  try {
    primary = getPrimarySource();
  } catch {
    primary = null;
  }
  return {
    app_mode: (env.APP_MODE || "teacher").trim().toLowerCase(),
    program_id: primary?.id || "main",
    program_name: normalizeProgramDisplayName(env.PROGRAM_NAME || primary?.label || "MSB Hifz"),
    program_color: (env.PROGRAM_COLOR || primary?.color || "#0E6B50").trim(),
    default_off_days: getDefaultOffDays(primary, env),
    enable_mukhayyam_split: isMukhayyamProgram(primary, env),
  };
}

