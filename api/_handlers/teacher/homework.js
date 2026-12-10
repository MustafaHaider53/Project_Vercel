import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseUpsert,
  normalizeText,
  nowPKT,
  nowUtcIso,
  logTeacherActivity,
} from "../../_lib/supabase.js";
import { getSpecialDayStatus } from "../../_lib/attendance.js";

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const source = getPrimarySource();
    const body = await readJsonBody(req);
    const studentId = String(body.student_id || "").trim();
    const activityDate = String(body.activity_date || nowPKT().iso).trim();
    if (!studentId) return res.status(400).json({ error: "student_id is required." });

    const dayStatus = await getSpecialDayStatus(source, studentId, activityDate);
    if (dayStatus) {
      return res.status(409).json({
        error: `Student is marked ${dayStatus.label} today — entries are locked. Contact Janab Mustafa Sabun (0313-2525352) to undo.`,
        code: "DAY_STATUS_LOCKED",
      });
    }

    const murajatRaw = String(body.murajat || "").trim();
    const juzulhaliRaw = String(body.juzulhali || "").trim();
    const jadeedRaw = String(body.jadeed || "").trim();

    await supabaseUpsert(
      source,
      "takhteet_daily",
      [
        {
          student_id: studentId,
          activity_date: activityDate,
          murajat_text_raw: murajatRaw,
          juzulhali_text_raw: juzulhaliRaw,
          jadeed_text_raw: jadeedRaw,
          murajat_text_clean: normalizeText(murajatRaw),
          juzulhali_text_clean: normalizeText(juzulhaliRaw),
          jadeed_text_clean: normalizeText(jadeedRaw),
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
      homework: {
        murajat: murajatRaw,
        juzulhali: juzulhaliRaw,
        jadeed: jadeedRaw,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

