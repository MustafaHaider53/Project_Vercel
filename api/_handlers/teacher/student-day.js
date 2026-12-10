import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth } from "../../_lib/auth.js";
import { supabaseSelect, nowPKT } from "../../_lib/supabase.js";
import { calcMarks, buildJadeedGuardContext } from "../../_lib/quran.js";
import { parseSpecialDayStatus } from "../../_lib/attendance.js";

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const studentId = String(req.query?.student_id || "").trim();
  if (!studentId) return res.status(400).json({ error: "student_id is required." });

  const today = nowPKT();
  const dateIso = String(req.query?.date || today.iso).trim();
  const lockSentinelDate = `30${String(today.year).slice(-2)}-${String(today.month).padStart(2, "0")}-01`;

  try {
    const source = getPrimarySource();

    const [
      todaySessions,
      recentMurajat,
      todayJadeed,
      latestJadeed,
      todayJadeedDaily,
      todayHw,
      prevHw,
      lockedPlanRow,
      todayEmailLog,
    ] = await Promise.all([
      supabaseSelect(source, "listening_sessions", {
        select: "id,mode,surah_id,page_number,teacher_name,created_at,surahs(id,number,name_en,name_ar),mistake_counts(*)",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${dateIso}`,
        order: "created_at.asc",
      }),
      supabaseSelect(source, "listening_sessions", {
        select: "page_number,activity_date",
        student_id: `eq.${studentId}`,
        mode: "eq.murajat",
        order: "activity_date.desc,created_at.desc",
        limit: "8",
      }),
      supabaseSelect(source, "jadeed_entries", {
        select: "id,activity_date,surah_id,page_number,ayah_number,teacher_name,created_at,surahs(id,number,name_en,name_ar)",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${dateIso}`,
        order: "created_at.asc",
      }),
      supabaseSelect(source, "jadeed_entries", {
        select: "id,activity_date,surah_id,page_number,ayah_number,created_at,surahs(id,number,name_en,name_ar)",
        student_id: `eq.${studentId}`,
        order: "activity_date.desc,created_at.desc",
        limit: "250",
      }),
      supabaseSelect(source, "jadeed_daily", {
        select: "no_jadeed,weak_hifz,airab_mistakes,time_exceeded,weak_murajat,weak_juzulhali",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${dateIso}`,
        limit: "1",
      }),
      supabaseSelect(source, "takhteet_daily", {
        select: "murajat_text_raw,juzulhali_text_raw,jadeed_text_raw,murajat_text_clean,juzulhali_text_clean,jadeed_text_clean,teacher_name,updated_at",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${dateIso}`,
        limit: "1",
      }),
      supabaseSelect(source, "takhteet_daily", {
        select: "activity_date,murajat_text_raw,juzulhali_text_raw,jadeed_text_raw,murajat_text_clean,juzulhali_text_clean,jadeed_text_clean",
        student_id: `eq.${studentId}`,
        activity_date: `lt.${dateIso}`,
        order: "activity_date.desc",
        limit: "6",
      }),
      supabaseSelect(source, "takhteet_daily", {
        select: "murajat_text_raw,juzulhali_text_raw",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${lockSentinelDate}`,
        limit: "1",
      }),
      supabaseSelect(source, "email_logs", {
        select: "sent",
        student_id: `eq.${studentId}`,
        activity_date: `eq.${dateIso}`,
        limit: "1",
      }),
    ]);

    const murajat = [];
    const juzulhali = [];
    for (const s of todaySessions) {
      const counts = Array.isArray(s.mistake_counts) ? s.mistake_counts[0] || null : s.mistake_counts || null;
      const item = {
        id: s.id,
        mode: s.mode,
        surah_id: s.surah_id,
        page_number: s.page_number,
        teacher_name: s.teacher_name || "",
        marks: calcMarks(counts),
        counts: counts || {},
      };
      if (s.mode === "murajat") murajat.push(item);
      else if (s.mode === "juzulhali") juzulhali.push(item);
    }

    // Recent unique Siparas for quick 1-tap chips
    const recentSiparas = [];
    for (const r of recentMurajat) {
      const p = Number(r.page_number);
      if (p >= 1 && p <= 30 && !recentSiparas.includes(p)) {
        recentSiparas.push(p);
        if (recentSiparas.length >= 4) break;
      }
    }

    // Parse today's target(s) from locked monthly Takhteet plan (supports both v2 Jadeed-only & v3 3-track plans)
    let todayTarget = null;
    let todayTargets = { murajat: null, juzulhali: null, jadeed: null };
    if (lockedPlanRow[0]?.juzulhali_text_raw === "LOCKED_PLAN" && lockedPlanRow[0]?.murajat_text_raw) {
      try {
        const plan = JSON.parse(lockedPlanRow[0].murajat_text_raw);
        const rows = plan.days || plan.rows || [];
        const match = rows.find((r) => (r.date || r.Date) === dateIso && (r.include ?? r["Include?"] ?? true));
        if (match) {
          const jSurah = match.surah_name || match.Surah || "";
          if (jSurah) {
            todayTarget = {
              surah: jSurah,
              page: match.page || match.Page || "",
              from_ayah: match.from_ayah ?? match["From Ayah"] ?? "",
              to_ayah: match.to_ayah ?? match["To Ayah"] ?? "",
            };
            todayTargets.jadeed = todayTarget;
          }
          if (match.murajat_label) {
            todayTargets.murajat = {
              label: String(match.murajat_label),
              siparas: Array.isArray(match.murajat_siparas) ? match.murajat_siparas : [],
            };
          }
          if (match.juzulhali_label) {
            todayTargets.juzulhali = {
              label: String(match.juzulhali_label),
              pages: Number(match.juzulhali_pages) || null,
            };
          }
        }
      } catch {
        // Ignore malformed legacy plan JSON
      }
    }

    const latestRow = latestJadeed[0] || null;
    const latestSurahObj = latestRow ? (Array.isArray(latestRow.surahs) ? latestRow.surahs[0] : latestRow.surahs) : null;
    const jadeedGuard = buildJadeedGuardContext(latestJadeed);
    const dayStatus = parseSpecialDayStatus(todayHw[0] || null);
    const prevHwRow = (prevHw || []).find(
      (r) => !parseSpecialDayStatus(r) && r.juzulhali_text_raw !== "LOCKED_PLAN"
    ) || null;

    return res.status(200).json({
      date: dateIso,
      day_status: dayStatus,
      murajat,
      juzulhali,
      recent_siparas: recentSiparas,
      jadeed: todayJadeed.map((j) => {
        const so = Array.isArray(j.surahs) ? j.surahs[0] : j.surahs;
        return {
          id: j.id,
          activity_date: j.activity_date,
          surah_id: j.surah_id,
          surah_number: so?.number || j.surah_id,
          surah_name: so?.name_en || "",
          surah_ar: so?.name_ar || "",
          page_number: j.page_number,
          ayah_number: j.ayah_number,
          teacher_name: j.teacher_name || "",
        };
      }),
      latest_jadeed: latestRow
        ? {
            id: latestRow.id,
            activity_date: latestRow.activity_date,
            surah_id: latestRow.surah_id,
            surah_number: latestSurahObj?.number || latestRow.surah_id,
            surah_name: latestSurahObj?.name_en || "",
            page_number: Number(latestRow.page_number),
            ayah_number: Number(latestRow.ayah_number),
          }
        : null,
      jadeed_guard: jadeedGuard,
      no_jadeed: Boolean(todayJadeedDaily[0]?.no_jadeed && todayJadeed.length === 0),
      no_jadeed_details: todayJadeedDaily[0] || null,
      homework: !dayStatus && todayHw[0]
        ? {
            murajat: todayHw[0].murajat_text_raw || todayHw[0].murajat_text_clean || "",
            juzulhali: todayHw[0].juzulhali_text_raw || todayHw[0].juzulhali_text_clean || "",
            jadeed: todayHw[0].jadeed_text_raw || todayHw[0].jadeed_text_clean || "",
          }
        : { murajat: "", juzulhali: "", jadeed: "" },
      prev_homework: prevHwRow
        ? {
            date: prevHwRow.activity_date,
            murajat: prevHwRow.murajat_text_raw || prevHwRow.murajat_text_clean || "",
            juzulhali: prevHwRow.juzulhali_text_raw || prevHwRow.juzulhali_text_clean || "",
            jadeed: prevHwRow.jadeed_text_raw || prevHwRow.jadeed_text_clean || "",
          }
        : null,
      today_takhteet_target: todayTarget,
      today_takhteet_targets: todayTargets,
      email_sent_today: Boolean(todayEmailLog[0]?.sent),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

