import { supabaseSelect } from "./supabase.js";

export const STATUS_MARKERS = {
  STATUS_HOLIDAY: "holiday",
  STATUS_UZUR: "uzur",
};

/**
 * Parse a `takhteet_daily` row to check if it represents a Holiday / Uzur marker.
 * Uses `juzulhali_text_raw` = 'STATUS_HOLIDAY' | 'STATUS_UZUR' (zero-migration sentinel,
 * same pattern as 'LOCKED_PLAN', completely ignored by eLearning automation).
 */
export function parseSpecialDayStatus(hwRow) {
  if (!hwRow) return null;
  const marker = String(hwRow.juzulhali_text_raw || "").trim();
  const status = STATUS_MARKERS[marker];
  if (!status) return null;

  let meta = {};
  if (hwRow.murajat_text_raw) {
    try {
      const parsed = JSON.parse(hwRow.murajat_text_raw);
      if (parsed && typeof parsed === "object") meta = parsed;
    } catch {
      // Ignore malformed JSON; fall back to defaults
    }
  }
  return {
    status, // "holiday" | "uzur"
    label: status === "holiday" ? "Holiday" : "Uzur",
    reason: String(meta.reason || "").trim(),
    marked_by: String(meta.marked_by || hwRow.teacher_name || "").trim(),
    marked_at: String(meta.marked_at || hwRow.updated_at || "").trim(),
  };
}

/**
 * Check if a student is currently marked Holiday / Uzur on a given date.
 */
export async function getSpecialDayStatus(source, studentId, activityDate) {
  if (!studentId || !activityDate) return null;
  const rows = await supabaseSelect(source, "takhteet_daily", {
    select: "murajat_text_raw,juzulhali_text_raw,teacher_name,updated_at",
    student_id: `eq.${studentId}`,
    activity_date: `eq.${activityDate}`,
    limit: "1",
  });
  return parseSpecialDayStatus(rows[0] || null);
}
