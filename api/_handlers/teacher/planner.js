import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseSelect,
  supabaseSelectSingle,
  supabaseUpsert,
  supabaseDelete,
  nowPKT,
  nowUtcIso,
} from "../../_lib/supabase.js";
import { calcMarks } from "../../_lib/quran.js";
import { buildTakhteetPlanHtml, sendHtmlEmail } from "../../_lib/email.js";

function sentinelDate(year, month) {
  return `30${String(year).slice(-2)}-${String(month).padStart(2, "0")}-01`;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const source = getPrimarySource();

  // GET locked plan + 3-track actuals for month + smart suggestions
  if (req.method === "GET") {
    try {
      const today = nowPKT();
      const studentId = String(req.query?.student_id || "").trim();
      const year = parseInt(req.query?.year, 10) || today.year;
      const month = parseInt(req.query?.month, 10) || today.month;
      if (!studentId) return res.status(400).json({ error: "student_id is required." });

      const fromDate = `${year}-${String(month).padStart(2, "0")}-01`;
      const toDate = `${year}-${String(month).padStart(2, "0")}-${String(daysInMonth(year, month)).padStart(2, "0")}`;
      const lockDate = sentinelDate(year, month);

      const [
        lockRow,
        monthActuals,
        latestBefore,
        latestAny,
        monthSessions,
        recentMurajat,
        recentJuzulhali,
      ] = await Promise.all([
        supabaseSelectSingle(source, "takhteet_daily", {
          select: "murajat_text_raw,juzulhali_text_raw,updated_at",
          student_id: `eq.${studentId}`,
          activity_date: `eq.${lockDate}`,
        }),
        supabaseSelect(source, "jadeed_entries", {
          select: "id,activity_date,surah_id,page_number,ayah_number,surahs(number,name_en)",
          student_id: `eq.${studentId}`,
          and: `(activity_date.gte.${fromDate},activity_date.lte.${toDate})`,
          order: "activity_date.asc,created_at.asc",
        }),
        supabaseSelectSingle(source, "jadeed_entries", {
          select: "activity_date,surah_id,page_number,ayah_number,surahs(number,name_en)",
          student_id: `eq.${studentId}`,
          activity_date: `lt.${fromDate}`,
          order: "activity_date.desc,created_at.desc",
        }),
        supabaseSelectSingle(source, "jadeed_entries", {
          select: "activity_date,surah_id,page_number,ayah_number,surahs(number,name_en)",
          student_id: `eq.${studentId}`,
          order: "activity_date.desc,created_at.desc",
        }),
        supabaseSelect(source, "listening_sessions", {
          select: "id,activity_date,mode,page_number,mistake_counts(manual_marks,talqeen,tanbeeh,is_zero_marks)",
          student_id: `eq.${studentId}`,
          and: `(activity_date.gte.${fromDate},activity_date.lte.${toDate})`,
          order: "activity_date.asc,created_at.asc",
        }),
        supabaseSelect(source, "listening_sessions", {
          select: "page_number",
          student_id: `eq.${studentId}`,
          mode: "eq.murajat",
          order: "activity_date.desc,created_at.desc",
          limit: "30",
        }),
        supabaseSelect(source, "listening_sessions", {
          select: "page_number",
          student_id: `eq.${studentId}`,
          mode: "eq.juzulhali",
          order: "activity_date.desc,created_at.desc",
          limit: "10",
        }),
      ]);

      let lockedPlan = null;
      if (lockRow?.juzulhali_text_raw === "LOCKED_PLAN" && lockRow?.murajat_text_raw) {
        try {
          lockedPlan = JSON.parse(lockRow.murajat_text_raw);
        } catch {
          lockedPlan = null;
        }
      }

      // Jadeed actuals
      const distinctJadeedDates = new Set(monthActuals.map((a) => a.activity_date));
      const latestActual = monthActuals.length > 0 ? monthActuals[monthActuals.length - 1] : null;
      const latestActualSurah = latestActual
        ? (Array.isArray(latestActual.surahs) ? latestActual.surahs[0] : latestActual.surahs)
        : null;

      const startRef = latestBefore || latestAny;
      const startRefSurah = startRef
        ? (Array.isArray(startRef.surahs) ? startRef.surahs[0] : startRef.surahs)
        : null;

      // Murajat & Juz'ul Hali monthly actuals
      const mrDates = new Set();
      let mrCount = 0;
      let mrMarksSum = 0;
      let mrMarksCnt = 0;

      const jhDates = new Set();
      let jhPages = 0;
      let jhMarksSum = 0;
      let jhMarksCnt = 0;

      for (const s of monthSessions) {
        const mc = Array.isArray(s.mistake_counts) ? s.mistake_counts[0] : s.mistake_counts;
        if (!mc) continue;
        const m = calcMarks(mc);
        if (s.mode === "murajat") {
          mrDates.add(s.activity_date);
          mrCount++;
          if (typeof m === "number") {
            mrMarksSum += m;
            mrMarksCnt++;
          }
        } else if (s.mode === "juzulhali") {
          jhDates.add(s.activity_date);
          const pVal = Number(s.page_number);
          jhPages += pVal >= 1 && pVal <= 30 ? pVal : 1;
          if (typeof m === "number") {
            jhMarksSum += m;
            jhMarksCnt++;
          }
        }
      }

      // Infer student's memorized Murajat Sipara range from history
      const seenSiparas = [];
      for (const r of recentMurajat) {
        const p = Number(r.page_number);
        if (p >= 1 && p <= 30 && !seenSiparas.includes(p)) seenSiparas.push(p);
      }
      const fromSipara = seenSiparas.length ? Math.max(...seenSiparas) : 30;
      const toSipara = seenSiparas.length ? Math.min(...seenSiparas) : 28;

      // Infer student's typical Juz'ul Hali daily pages
      const validJh = recentJuzulhali.map((r) => Number(r.page_number)).filter((p) => p >= 1 && p <= 10);
      const suggestedJhPages = validJh.length ? validJh[0] : 3;

      return res.status(200).json({
        year,
        month,
        locked: Boolean(lockedPlan),
        plan: lockedPlan,
        actuals: {
          distinct_days: distinctJadeedDates.size,
          total_entries: monthActuals.length,
          latest: latestActual
            ? {
                date: latestActual.activity_date,
                surah_number: latestActualSurah?.number || latestActual.surah_id,
                surah_name: latestActualSurah?.name_en || "",
                page: Number(latestActual.page_number),
                ayah: Number(latestActual.ayah_number),
              }
            : null,
          murajat: {
            distinct_days: mrDates.size,
            total_sessions: mrCount,
            avg_marks: mrMarksCnt > 0 ? Number((mrMarksSum / mrMarksCnt).toFixed(1)) : null,
          },
          juzulhali: {
            distinct_days: jhDates.size,
            total_pages: jhPages,
            avg_marks: jhMarksCnt > 0 ? Number((jhMarksSum / jhMarksCnt).toFixed(1)) : null,
          },
        },
        suggested_start: startRef
          ? {
              surah_number: startRefSurah?.number || startRef.surah_id,
              surah_name: startRefSurah?.name_en || "",
              page: Number(startRef.page_number),
              ayah: Number(startRef.ayah_number),
            }
          : null,
        suggested_murajat: {
          from_sipara: fromSipara,
          to_sipara: toSipara,
          recent_siparas: seenSiparas.sort((a, b) => b - a),
        },
        suggested_juzulhali: {
          pages: suggestedJhPages,
        },
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // DELETE unlocks the monthly plan
  if (req.method === "DELETE") {
    try {
      const studentId = String(req.query?.student_id || "").trim();
      const year = parseInt(req.query?.year, 10);
      const month = parseInt(req.query?.month, 10);
      if (!studentId || !year || !month) {
        return res.status(400).json({ error: "student_id, year, and month are required." });
      }
      await supabaseDelete(source, "takhteet_daily", {
        student_id: studentId,
        activity_date: sentinelDate(year, month),
      });
      return res.status(200).json({ ok: true, locked: false });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // POST: Lock unified 3-track plan OR send unified plan email
  if (req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const action = String(body.action || "lock").trim();
      const studentId = String(body.student_id || "").trim();
      const year = parseInt(body.year, 10);
      const month = parseInt(body.month, 10);
      if (!studentId || !year || !month) {
        return res.status(400).json({ error: "student_id, year, and month are required." });
      }

      async function persistLockedPlan() {
        const tracks = {
          murajat: Boolean(body.tracks?.murajat),
          juzulhali: Boolean(body.tracks?.juzulhali),
          jadeed: body.tracks?.jadeed !== undefined ? Boolean(body.tracks.jadeed) : true,
        };
        const planPayload = {
          version: 3,
          year,
          month,
          tracks,
          settings: body.settings || null,
          pace_mode: body.pace_mode || "pages",
          pace_value: body.pace_value || 0.5,
          days: Array.isArray(body.days) ? body.days : [],
          locked_by: session.teacher_name,
          locked_at: nowUtcIso(),
        };

        await supabaseUpsert(
          source,
          "takhteet_daily",
          [
            {
              student_id: studentId,
              activity_date: sentinelDate(year, month),
              murajat_text_raw: JSON.stringify(planPayload),
              juzulhali_text_raw: "LOCKED_PLAN",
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
        return planPayload;
      }

      if (action === "lock") {
        const planPayload = await persistLockedPlan();
        return res.status(200).json({ ok: true, locked: true, plan: planPayload });
      }

      if (action === "email") {
        const student = await supabaseSelectSingle(source, "students", {
          select: "full_name,email",
          id: `eq.${studentId}`,
        });
        if (!student?.email || !student.email.trim()) {
          return res.status(400).json({ error: `No email address on file for ${student?.full_name || "this student"}.` });
        }
        const monthLabel = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", {
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        });
        const html = buildTakhteetPlanHtml({
          studentName: student.full_name,
          monthLabel,
          days: body.days || [],
          tracks: body.tracks || null,
        });
        await sendHtmlEmail({
          to: student.email.trim(),
          subject: `Monthly Takhteet Plan — ${monthLabel} (${student.full_name})`,
          html,
        });
        // Automatically lock & persist the Monthly Takhteet plan once emailed
        const planPayload = await persistLockedPlan();
        return res.status(200).json({ ok: true, to: student.email.trim(), locked: true, plan: planPayload });
      }

      return res.status(400).json({ error: "Unknown planner action." });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
