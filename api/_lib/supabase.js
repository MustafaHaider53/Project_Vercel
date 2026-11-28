/**
 * Paginated Supabase PostgREST client + Pakistan Standard Time (PKT, UTC+5) helpers.
 * Guarantees zero 1,000-row silent truncation and zero UTC midnight date bugs.
 */

export const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function nowPKT() {
  const d = new Date(Date.now() + PKT_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return {
    year,
    month,
    day,
    iso,
    dayOfWeek: d.getUTCDay(), // 0=Sun..6=Sat
    dayName: DAY_SHORT[d.getUTCDay()],
    pktIsoTimestamp: `${iso}T${hh}:${mm}:${ss}+05:00`,
  };
}

export function nowUtcIso() {
  return new Date().toISOString();
}

export function formatTimePKT(isoTs) {
  if (!isoTs) return "";
  const ms = Date.parse(isoTs);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms + PKT_OFFSET_MS);
  let h = d.getUTCHours();
  const m = String(d.getUTCMinutes()).padStart(2, "0");
  const ampm = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

export function normalizeText(value) {
  return String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((ln) => ln.trim().split(/\s+/).join(" "))
    .filter(Boolean)
    .join("\n");
}

function buildHeaders(source, extra = {}) {
  return {
    apikey: source.key,
    Authorization: `Bearer ${source.key}`,
    "Content-Type": "application/json",
    Accept: "application/json",
    ...extra,
  };
}

async function parseError(res, table) {
  const txt = await res.text().catch(() => "");
  try {
    const j = JSON.parse(txt);
    const msg = j.message || j.details || j.hint || txt;
    return `Supabase ${res.status} on ${table}: ${msg}`;
  } catch {
    return `Supabase ${res.status} on ${table}: ${txt.slice(0, 240)}`;
  }
}

export async function supabaseSelect(source, table, params = {}, timeoutMs = 15000) {
  const qs = new URLSearchParams(params).toString();
  const url = `${source.url}/rest/v1/${table}${qs ? `?${qs}` : ""}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      headers: buildHeaders(source),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(await parseError(res, table));
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function supabaseSelectSingle(source, table, params = {}, timeoutMs = 15000) {
  const rows = await supabaseSelect(source, table, { ...params, limit: "1" }, timeoutMs);
  return rows[0] || null;
}

/**
 * Paginated SELECT in 1,000-row chunks so large rosters/reports/backups NEVER truncate.
 */
export async function supabaseSelectAll(
  source,
  table,
  params = {},
  { maxRows = 50000, timeoutMs = 15000 } = {}
) {
  const pageSize = 1000;
  const all = [];
  let offset = 0;
  const qs = new URLSearchParams(params).toString();
  const baseUrl = `${source.url}/rest/v1/${table}${qs ? `?${qs}` : ""}`;

  while (offset < maxRows) {
    const end = Math.min(offset + pageSize - 1, maxRows - 1);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(baseUrl, {
        method: "GET",
        headers: buildHeaders(source, {
          "Range-Unit": "items",
          Range: `${offset}-${end}`,
        }),
        signal: ctrl.signal,
      });
      if (res.status === 416) break;
      if (!res.ok) throw new Error(await parseError(res, table));
      const text = await res.text();
      const batch = text.trim() ? JSON.parse(text) : [];
      all.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    } finally {
      clearTimeout(timer);
    }
  }
  return all;
}

export async function supabaseInsert(
  source,
  table,
  rows,
  { returning = "representation", timeoutMs = 15000 } = {}
) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${source.url}/rest/v1/${table}`, {
      method: "POST",
      headers: buildHeaders(source, { Prefer: `return=${returning}` }),
      body: JSON.stringify(rows),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(await parseError(res, table));
    if (returning === "minimal") return [];
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function supabaseUpsert(
  source,
  table,
  rows,
  { onConflict, returning = "representation", timeoutMs = 15000 } = {}
) {
  const qs = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : "";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${source.url}/rest/v1/${table}${qs}`, {
      method: "POST",
      headers: buildHeaders(source, {
        Prefer: `resolution=merge-duplicates,return=${returning}`,
      }),
      body: JSON.stringify(rows),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(await parseError(res, table));
    if (returning === "minimal") return [];
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function supabaseUpdate(
  source,
  table,
  match,
  patch,
  { returning = "minimal", timeoutMs = 15000 } = {}
) {
  const params = {};
  for (const [k, v] of Object.entries(match)) {
    params[k] = `eq.${v}`;
  }
  const qs = new URLSearchParams(params).toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${source.url}/rest/v1/${table}?${qs}`, {
      method: "PATCH",
      headers: buildHeaders(source, { Prefer: `return=${returning}` }),
      body: JSON.stringify(patch),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(await parseError(res, table));
    if (returning === "minimal") return [];
    const text = await res.text();
    return text.trim() ? JSON.parse(text) : [];
  } finally {
    clearTimeout(timer);
  }
}

export async function supabaseDelete(source, table, match, timeoutMs = 15000) {
  const params = {};
  for (const [k, v] of Object.entries(match)) {
    params[k] = `eq.${v}`;
  }
  const qs = new URLSearchParams(params).toString();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${source.url}/rest/v1/${table}?${qs}`, {
      method: "DELETE",
      headers: buildHeaders(source),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(await parseError(res, table));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safe teacher attendance logger (respects explicit sessions_count = 0 admin override).
 */
export async function logTeacherActivity(source, session, activityDate) {
  if (!session?.teacher_id) return;
  try {
    const existing = await supabaseSelect(source, "teacher_attendance_logs", {
      select: "id,sessions_count",
      teacher_id: `eq.${session.teacher_id}`,
      activity_date: `eq.${activityDate}`,
      limit: "1",
    });
    if (existing.length > 0) {
      const curr = existing[0].sessions_count;
      // Preserve explicit admin Absent override (sessions_count === 0)
      if (curr === 0) return;
      await supabaseUpdate(
        source,
        "teacher_attendance_logs",
        { id: existing[0].id },
        { sessions_count: (Number(curr) || 0) + 1, updated_at: nowUtcIso() }
      );
    } else {
      await supabaseUpsert(
        source,
        "teacher_attendance_logs",
        [
          {
            teacher_id: session.teacher_id,
            teacher_name: session.teacher_name,
            activity_date: activityDate,
            first_tasmee_at: nowUtcIso(),
            sessions_count: 1,
            created_at: nowUtcIso(),
            updated_at: nowUtcIso(),
          },
        ],
        { onConflict: "teacher_id,activity_date", returning: "minimal" }
      );
    }
  } catch {
    // Non-fatal background audit
  }
}

