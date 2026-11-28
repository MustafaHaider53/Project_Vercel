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

  // GET locked plan + actuals for month + latest position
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

      const [lockRow, monthActuals, latestBefore, latestAny] = await Promise.all([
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
      ]);

      let lockedPlan = null;
      if (lockRow?.juzulhali_text_raw === "LOCKED_PLAN" && lockRow?.murajat_text_raw) {
        try {
          lockedPlan = JSON.parse(lockRow.murajat_text_raw);
        } catch {
          lockedPlan = null;
        }
      }

      // Distinct recited days in this month (fixes Streamlit duplicate-day counting bug!)
      const distinctDates = new Set(monthActuals.map((a) => a.activity_date));
      const latestActual = monthActuals.length > 0 ? monthActuals[monthActuals.length - 1] : null;
      const latestActualSurah = latestActual
        ? (Array.isArray(latestActual.surahs) ? latestActual.surahs[0] : latestActual.surahs)
        : null;

      const startRef = latestBefore || latestAny;
      const startRefSurah = startRef
        ? (Array.isArray(startRef.surahs) ? startRef.surahs[0] : startRef.surahs)
        : null;

      return res.status(200).json({
        year,
        month,
        locked: Boolean(lockedPlan),
        plan: lockedPlan,
        actuals: {
          distinct_days: distinctDates.size,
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
        },
        suggested_start: startRef
          ? {
              surah_number: startRefSurah?.number || startRef.surah_id,
              surah_name: startRefSurah?.name_en || "",
              page: Number(startRef.page_number),
              ayah: Number(startRef.ayah_number),
            }
          : null,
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

  // POST: Lock plan (works even WITHOUT email!) OR send plan email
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

      if (action === "lock") {
        const planPayload = {
          version: 2,
          year,
          month,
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
        });
        await sendHtmlEmail({
          to: student.email.trim(),
          subject: `Monthly Jadeed Takhteet Plan — ${monthLabel} (${student.full_name})`,
          html,
        });
        return res.status(200).json({ ok: true, to: student.email.trim() });
      }

      return res.status(400).json({ error: "Unknown planner action." });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}

