import { getAllSources } from "../../_lib/config.js";
import { supabaseSelectAll } from "../../_lib/supabase.js";

const IGNORED_NAMES = new Set(["test_student"]);

async function fetchStudentsSafe(src) {
  try {
    return await supabaseSelectAll(src, "students", {
      select: "id,full_name,its,email,class_name,scheduled_days",
      order: "full_name.asc",
    });
  } catch {
    try {
      return await supabaseSelectAll(src, "students", {
        select: "id,full_name,its,email,class_name",
        order: "full_name.asc",
      });
    } catch {
      try {
        return await supabaseSelectAll(src, "students", {
          select: "id,full_name,its,email",
          order: "full_name.asc",
        });
      } catch {
        return await supabaseSelectAll(src, "students", {
          select: "id,full_name",
          order: "full_name.asc",
        });
      }
    }
  }
}

export default async function handler(req, res) {
  let sources;
  try {
    sources = getAllSources();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  const settled = await Promise.allSettled(sources.map((src) => fetchStudentsSafe(src)));
  const students = [];
  const sourceSummaries = [];
  const warnings = [];

  settled.forEach((outcome, idx) => {
    const src = sources[idx];
    if (outcome.status === "fulfilled") {
      const cleaned = outcome.value.filter(
        (r) => !IGNORED_NAMES.has(String(r.full_name || "").trim().toLowerCase())
      );
      sourceSummaries.push({
        id: src.id,
        label: src.label,
        short: src.short,
        color: src.color,
        count: cleaned.length,
        ok: true,
      });
      for (const r of cleaned) {
        students.push({
          id: r.id,
          full_name: String(r.full_name || "").trim(),
          its: r.its ? String(r.its).trim() : "",
          email: r.email ? String(r.email).trim() : "",
          class_name: r.class_name ? String(r.class_name).trim() : "",
          scheduled_days: r.scheduled_days ? String(r.scheduled_days).trim() : "",
          source_id: src.id,
          source_label: src.label,
          source_short: src.short,
          source_color: src.color,
        });
      }
    } else {
      const reason = outcome.reason?.message || "Connection failed";
      warnings.push(`${src.label}: ${reason}`);
      sourceSummaries.push({
        id: src.id,
        label: src.label,
        short: src.short,
        color: src.color,
        count: 0,
        ok: false,
        error: reason,
      });
    }
  });

  students.sort((a, b) => a.full_name.localeCompare(b.full_name, undefined, { sensitivity: "base" }));

  return res.status(200).json({
    total: students.length,
    sources: sourceSummaries,
    warnings,
    students,
    fetched_at: new Date().toISOString(),
  });
}

