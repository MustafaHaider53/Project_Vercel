import { getPrimarySource, getAppMeta } from "../../_lib/config.js";
import { requireAuth } from "../../_lib/auth.js";
import { supabaseSelectAll, nowPKT } from "../../_lib/supabase.js";

const IGNORED_NAMES = new Set(["test_student"]);

async function fetchStudentsSafe(source) {
  try {
    return await supabaseSelectAll(source, "students", {
      select: "id,full_name,its,email,class_name,scheduled_days",
      order: "full_name.asc",
    });
  } catch {
    try {
      return await supabaseSelectAll(source, "students", {
        select: "id,full_name,its,email,class_name",
        order: "full_name.asc",
      });
    } catch {
      try {
        return await supabaseSelectAll(source, "students", {
          select: "id,full_name,its,email",
          order: "full_name.asc",
        });
      } catch {
        return await supabaseSelectAll(source, "students", {
          select: "id,full_name,email",
          order: "full_name.asc",
        });
      }
    }
  }
}

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  try {
    const source = getPrimarySource();
    const [studentsRaw, surahs] = await Promise.all([
      fetchStudentsSafe(source),
      supabaseSelectAll(source, "surahs", {
        select: "id,number,name_en,name_ar",
        order: "number.asc",
      }),
    ]);

    const students = studentsRaw
      .filter((s) => session.role === "admin" || !IGNORED_NAMES.has(String(s.full_name || "").trim().toLowerCase()))
      .map((s) => ({
        id: s.id,
        full_name: s.full_name,
        its: s.its || "",
        email: s.email || "",
        class_name: s.class_name || "",
        scheduled_days: s.scheduled_days || "",
      }));

    return res.status(200).json({
      students,
      surahs,
      today: nowPKT().iso,
      meta: getAppMeta(),
      user: session,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

