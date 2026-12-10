import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseSelect,
  supabaseUpsert,
  supabaseDelete,
  nowPKT,
  nowUtcIso,
  logTeacherActivity,
} from "../../_lib/supabase.js";
import { parseSpecialDayStatus } from "../../_lib/attendance.js";

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const source = getPrimarySource();

  // DELETE: Undo Holiday / Uzur status (Admin only to protect locked Holiday/Uzur marks)
  if (req.method === "DELETE") {
    try {
      if (session.role !== "admin") {
        return res.status(403).json({
          error: "Only Janab Mustafa Sabun (0313-2525352) can undo a Holiday or Uzur mark.",
          code: "ADMIN_ONLY_UNDO",
        });
      }
      const studentId = String(req.query?.student_id || "").trim();
      const activityDate = String(req.query?.activity_date || nowPKT().iso).trim();
      if (!studentId) return res.status(400).json({ error: "student_id is required." });

      const existing = await supabaseSelect(source, "takhteet_daily", {
        select: "juzulhali_text_raw",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${activityDate}`,
        limit: "1",
      });
      if (parseSpecialDayStatus(existing[0])) {
        await supabaseDelete(source, "takhteet_daily", {
          student_id: studentId,
          activity_date: activityDate,
        });
      }
      return res.status(200).json({ ok: true, day_status: null });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const body = await readJsonBody(req);
    const studentId = String(body.student_id || "").trim();
    const status = String(body.status || "").trim().toLowerCase(); // "holiday" | "uzur"
    const reason = String(body.reason || "").trim().slice(0, 160);
    const activityDate = String(body.activity_date || nowPKT().iso).trim();

    if (!studentId) return res.status(400).json({ error: "student_id is required." });
    if (!["holiday", "uzur"].includes(status)) {
      return res.status(400).json({ error: "Status must be 'holiday' or 'uzur'." });
    }

    // Prevent marking Holiday/Uzur if the student already has Tasmee entries today
    const [existingSessions, existingJadeed] = await Promise.all([
      supabaseSelect(source, "listening_sessions", {
        select: "id",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${activityDate}`,
        limit: "1",
      }),
      supabaseSelect(source, "jadeed_entries", {
        select: "id",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${activityDate}`,
        limit: "1",
      }),
    ]);

    if (existingSessions.length > 0 || existingJadeed.length > 0) {
      return res.status(409).json({
        error: "This student already has Tasmee entries logged today. Remove today's entries first or contact Janab Mustafa Sabun (0313-2525352).",
        code: "ALREADY_HAS_ENTRIES",
      });
    }

    const marker = status === "holiday" ? "STATUS_HOLIDAY" : "STATUS_UZUR";
    const meta = {
      status,
      reason,
      marked_by: session.teacher_name,
      marked_at: nowUtcIso(),
    };

    await supabaseUpsert(
      source,
      "takhteet_daily",
      [
        {
          student_id: studentId,
          activity_date: activityDate,
          murajat_text_raw: JSON.stringify(meta),
          juzulhali_text_raw: marker,
          jadeed_text_raw: "",
          murajat_text_clean: "",
          juzulhali_text_clean: "",
          jadeed_text_clean: "",
          teacher_id: session.teacher_id,
          teacher_name: session.teacher_name,
          updated_at: nowUtcIso(),
        },
      ],
      { onConflict: "student_id,activity_date", returning: "minimal" }
    );

    await logTeacherActivity(source, session, activityDate);

    return res.status(200).json({
      ok: true,
      day_status: {
        status,
        label: status === "holiday" ? "Holiday" : "Uzur",
        reason,
        marked_by: session.teacher_name,
        marked_at: meta.marked_at,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
