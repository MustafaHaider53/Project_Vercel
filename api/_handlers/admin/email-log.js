import { getAllSources, getSourceById } from "../../_lib/config.js";
import { supabaseSelectAll, supabaseUpsert, nowPKT } from "../../_lib/supabase.js";
import { readJsonBody } from "../../_lib/auth.js";
import { isScheduledWorkingDay } from "../../_lib/quran.js";
import { buildStudentDailySummary } from "../teacher/send-email.js";
import { buildDailyProgressHtml, buildAbsenceHtml, sendHtmlEmail } from "../../_lib/email.js";
import { parseSpecialDayStatus } from "../../_lib/attendance.js";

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
      return await supabaseSelectAll(src, "students", {
        select: "id,full_name,its,email",
        order: "full_name.asc",
      });
    }
  }
}

export default async function handler(req, res) {
  // POST: Send single daily email from Admin Email Log (client drives batch loop so Vercel never times out!)
  if (req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const sourceId = String(body.source_id || "").trim();
      const studentId = String(body.student_id || "").trim();
      const activityDate = String(body.date || nowPKT().iso).trim();
      if (!sourceId || !studentId) {
        return res.status(400).json({ error: "source_id and student_id are required." });
      }
      const source = getSourceById(sourceId);
      if (!source) return res.status(404).json({ error: "Unknown school source." });

      const summary = await buildStudentDailySummary(source, studentId, activityDate);
      if (!summary.student_email) {
        return res.status(400).json({ error: `No email on file for ${summary.student_name}.` });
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
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // GET: Collective daily activity & email status across all 4 schools
  let sources;
  try {
    sources = getAllSources();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  const today = nowPKT();
  const dateIso = String(req.query?.date || today.iso).trim();

  const settled = await Promise.allSettled(
    sources.map(async (src) => {
      const [students, sessions, jadeed, jadeedDaily, hw, emailLogs] = await Promise.all([
        fetchStudentsSafe(src),
        supabaseSelectAll(src, "listening_sessions", {
          select: "student_id,mode,teacher_name,mistake_counts(session_id)",
          activity_date: `eq.${dateIso}`,
        }),
        supabaseSelectAll(src, "jadeed_entries", {
          select: "student_id,teacher_name",
          activity_date: `eq.${dateIso}`,
        }),
        supabaseSelectAll(src, "jadeed_daily", {
          select: "student_id,no_jadeed",
          activity_date: `eq.${dateIso}`,
        }),
        supabaseSelectAll(src, "takhteet_daily", {
          select: "student_id,murajat_text_raw,juzulhali_text_raw,jadeed_text_raw,murajat_text_clean,juzulhali_text_clean,jadeed_text_clean,teacher_name",
          activity_date: `eq.${dateIso}`,
        }),
        supabaseSelectAll(src, "email_logs", {
          select: "student_id,sent",
          activity_date: `eq.${dateIso}`,
        }),
      ]);
      return { src, students, sessions, jadeed, jadeedDaily, hw, emailLogs };
    })
  );

  const rows = [];
  const sourceSummaries = [];
  const warnings = [];

  settled.forEach((outcome, idx) => {
    const src = sources[idx];
    if (outcome.status !== "fulfilled") {
      const reason = outcome.reason?.message || "Connection failed";
      warnings.push(`${src.label}: ${reason}`);
      sourceSummaries.push({ id: src.id, label: src.label, short: src.short, color: src.color, ok: false, count: 0 });
      return;
    }

    const { students, sessions, jadeed, jadeedDaily, hw, emailLogs } = outcome.value;
    const murajatSet = new Set();
    const juzulhaliSet = new Set();
    const jadeedSet = new Set();
    const noJadeedSet = new Set();
    const hwSet = new Set();
    const sentSet = new Set();
    const teacherByStudent = new Map();

    const addTeacher = (sid, t) => {
      if (!sid || !t) return;
      const clean = String(t).trim();
      if (!clean) return;
      if (!teacherByStudent.has(sid)) teacherByStudent.set(sid, new Set());
      teacherByStudent.get(sid).add(clean);
    };

    // Exact same presence rule as send-email.js: session MUST have mistake_counts!
    for (const s of sessions) {
      const mc = Array.isArray(s.mistake_counts) ? s.mistake_counts[0] : s.mistake_counts;
      if (!mc) continue;
      if (s.mode === "murajat") murajatSet.add(s.student_id);
      else if (s.mode === "juzulhali") juzulhaliSet.add(s.student_id);
      addTeacher(s.student_id, s.teacher_name);
    }
    for (const j of jadeed) {
      jadeedSet.add(j.student_id);
      addTeacher(j.student_id, j.teacher_name);
    }
    for (const jd of jadeedDaily) {
      if (jd.no_jadeed) noJadeedSet.add(jd.student_id);
    }
    const dayStatusMap = new Map();
    for (const h of hw) {
      const sp = parseSpecialDayStatus(h);
      if (sp) {
        dayStatusMap.set(h.student_id, sp);
        addTeacher(h.student_id, h.teacher_name);
        continue;
      }
      const hasTxt = Boolean(
        (h.murajat_text_raw || h.murajat_text_clean || "").trim() ||
          (h.juzulhali_text_raw || h.juzulhali_text_clean || "").trim() ||
          (h.jadeed_text_raw || h.jadeed_text_clean || "").trim()
      );
      if (hasTxt) {
        hwSet.add(h.student_id);
        addTeacher(h.student_id, h.teacher_name);
      }
    }
    for (const el of emailLogs) {
      if (el.sent) sentSet.add(el.student_id);
    }

    const cleaned = students.filter(
      (s) => !IGNORED_NAMES.has(String(s.full_name || "").trim().toLowerCase())
    );
    sourceSummaries.push({ id: src.id, label: src.label, short: src.short, color: src.color, ok: true, count: cleaned.length });

    for (const st of cleaned) {
      const hasMurajat = murajatSet.has(st.id);
      const hasJuzulhali = juzulhaliSet.has(st.id);
      const hasJadeed = jadeedSet.has(st.id);
      const hasNoJadeed = !hasJadeed && noJadeedSet.has(st.id);
      const hasHw = hwSet.has(st.id);
      const dayStatus = dayStatusMap.get(st.id) || null;
      const hasAny = hasMurajat || hasJuzulhali || hasJadeed || hasNoJadeed || hasHw;
      const isWorking = isScheduledWorkingDay(dateIso, st);

      rows.push({
        id: st.id,
        full_name: String(st.full_name || "").trim(),
        its: st.its ? String(st.its).trim() : "",
        class_name: st.class_name ? String(st.class_name).trim() : "",
        email: st.email ? String(st.email).trim() : "",
        source_id: src.id,
        source_label: src.label,
        source_short: src.short,
        source_color: src.color,
        has_murajat: hasMurajat,
        has_juzulhali: hasJuzulhali,
        has_jadeed: hasJadeed,
        has_no_jadeed: hasNoJadeed,
        has_hw: hasHw,
        day_status: dayStatus ? dayStatus.status : null,
        day_status_label: dayStatus ? dayStatus.label : "",
        day_status_reason: dayStatus ? dayStatus.reason : "",
        is_working_day: isWorking,
        is_absent: isWorking && !hasAny && !dayStatus,
        is_off_day: !isWorking && !hasAny && !dayStatus,
        sent: sentSet.has(st.id),
        teachers: Array.from(teacherByStudent.get(st.id) || []),
      });
    }
  });

  rows.sort((a, b) => a.full_name.localeCompare(b.full_name, undefined, { sensitivity: "base" }));

  return res.status(200).json({
    date: dateIso,
    today: today.iso,
    sources: sourceSummaries,
    warnings,
    rows,
  });
}

