import { getPrimarySource, getSourceById } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseSelect,
  supabaseSelectSingle,
  supabaseUpsert,
  nowPKT,
} from "../../_lib/supabase.js";
import {
  buildDailyProgressHtml,
  buildAbsenceHtml,
  sendHtmlEmail,
} from "../../_lib/email.js";

/**
 * Shared exact daily summary loader used by BOTH Teacher Send Email and Admin Email Log
 * so UI status and actual email content NEVER disagree!
 */
export async function buildStudentDailySummary(source, studentId, activityDate) {
  const [student, sessions, jadeed, jadeedDaily, hw] = await Promise.all([
    supabaseSelectSingle(source, "students", {
      select: "id,full_name,email,its",
      id: `eq.${studentId}`,
    }),
    supabaseSelect(source, "listening_sessions", {
      select: "id,mode,surah_id,page_number,teacher_name,surahs(id,number,name_en,name_ar),mistake_counts(*)",
      student_id: `eq.${studentId}`,
      activity_date: `eq.${activityDate}`,
      order: "created_at.asc",
    }),
    supabaseSelect(source, "jadeed_entries", {
      select: "id,surah_id,page_number,ayah_number,weak_hifz,airab_mistakes,time_exceeded,weak_murajat,weak_juzulhali,surahs(id,number,name_en,name_ar)",
      student_id: `eq.${studentId}`,
      activity_date: `eq.${activityDate}`,
      order: "created_at.asc",
    }),
    supabaseSelectSingle(source, "jadeed_daily", {
      select: "no_jadeed,weak_hifz,airab_mistakes,time_exceeded,weak_murajat,weak_juzulhali",
      student_id: `eq.${studentId}`,
      activity_date: `eq.${activityDate}`,
    }),
    supabaseSelectSingle(source, "takhteet_daily", {
      select: "murajat_text_raw,juzulhali_text_raw,jadeed_text_raw,murajat_text_clean,juzulhali_text_clean,jadeed_text_clean",
      student_id: `eq.${studentId}`,
      activity_date: `eq.${activityDate}`,
    }),
  ]);

  if (!student) throw new Error("Student not found.");

  // Consistent presence filter: only listening sessions that actually have mistake_counts
  const validSessions = sessions.filter((s) => {
    const mc = Array.isArray(s.mistake_counts) ? s.mistake_counts[0] : s.mistake_counts;
    return Boolean(mc);
  });

  const murajat = validSessions.filter((s) => s.mode === "murajat");
  const juzulhali = validSessions.filter((s) => s.mode === "juzulhali");
  const noJadeed = Boolean(jadeedDaily?.no_jadeed && jadeed.length === 0);
  const hasHw = Boolean(
    (hw?.murajat_text_raw || hw?.murajat_text_clean || "").trim() ||
      (hw?.juzulhali_text_raw || hw?.juzulhali_text_clean || "").trim() ||
      (hw?.jadeed_text_raw || hw?.jadeed_text_clean || "").trim()
  );

  const isAbsent = !murajat.length && !juzulhali.length && !jadeed.length && !noJadeed && !hasHw;

  return {
    student_id: student.id,
    student_name: student.full_name,
    student_email: (student.email || "").trim(),
    activity_date: activityDate,
    murajat,
    juzulhali,
    jadeed,
    no_jadeed: noJadeed,
    no_jadeed_details: jadeedDaily || null,
    takhteet: hw || null,
    is_absent: isAbsent,
  };
}

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const body = await readJsonBody(req);
    const studentId = String(body.student_id || "").trim();
    const activityDate = String(body.activity_date || nowPKT().iso).trim();
    const sourceId = body.source_id ? String(body.source_id).trim() : "";

    if (!studentId) return res.status(400).json({ error: "student_id is required." });

    const source = sourceId ? getSourceById(sourceId) : getPrimarySource();
    if (!source) return res.status(404).json({ error: "Unknown school source." });

    const summary = await buildStudentDailySummary(source, studentId, activityDate);
    if (!summary.student_email) {
      return res.status(400).json({ error: `No email address on file for ${summary.student_name}.` });
    }

    const html = summary.is_absent ? buildAbsenceHtml(summary) : buildDailyProgressHtml(summary);
    const subject = summary.is_absent
      ? `URGENT: Absence Warning - ${activityDate} (${summary.student_name})`
      : `Daily Tasmee Report - ${activityDate} (${summary.student_name})`;

    await sendHtmlEmail({ to: summary.student_email, subject, html });

    await supabaseUpsert(
      source,
      "email_logs",
      [{ student_id: studentId, activity_date: activityDate, sent: true }],
      { onConflict: "student_id,activity_date", returning: "minimal" }
    );

    return res.status(200).json({
      ok: true,
      to: summary.student_email,
      type: summary.is_absent ? "absence" : "progress",
      message: `${summary.is_absent ? "Absence notice" : "Daily report"} sent to ${summary.student_email}`,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

