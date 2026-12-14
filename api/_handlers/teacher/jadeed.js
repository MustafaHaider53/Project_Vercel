import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseSelect,
  supabaseSelectAll,
  supabaseInsert,
  supabaseUpsert,
  supabaseDelete,
  nowPKT,
  nowUtcIso,
  logTeacherActivity,
} from "../../_lib/supabase.js";
import { validateForwardJadeed, resolveMushafPage } from "../../_lib/quran.js";
import { getSpecialDayStatus } from "../../_lib/attendance.js";

// Warm in-memory cache for static surahs table (keyed by source.url + surahNumber)
const _surahRowCache = new Map();

async function getCachedSurahRow(source, surahNumber) {
  const key = `${source.url}:${surahNumber}`;
  if (_surahRowCache.has(key)) return _surahRowCache.get(key);
  const rows = await supabaseSelect(source, "surahs", {
    select: "id,number,name_en,name_ar",
    number: `eq.${surahNumber}`,
    limit: "1",
  });
  const row = rows[0] || null;
  if (row) _surahRowCache.set(key, row);
  return row;
}

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;
  const source = getPrimarySource();

  // DELETE disabled for all app logins (including Burooj) — must contact Janab Mustafa Sabun to rectify
  if (req.method === "DELETE") {
    return res.status(403).json({
      error: "Deleting a logged Jadeed entry is disabled. Kindly contact Janab Mustafa Sabun (0313-2525352).",
      code: "DELETE_DISABLED",
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const body = await readJsonBody(req);
    const action = String(body.action || "add").trim();
    const studentId = String(body.student_id || "").trim();
    const activityDate = String(body.activity_date || nowPKT().iso).trim();
    if (!studentId) return res.status(400).json({ error: "student_id is required." });

    // Action: clear No Jadeed status for today
    if (action === "clear_no_jadeed") {
      const dayStatus = await getSpecialDayStatus(source, studentId, activityDate);
      if (dayStatus) {
        return res.status(409).json({
          error: `Student is marked ${dayStatus.label} today — entries are locked. Contact Janab Mustafa Sabun (0313-2525352) to undo.`,
          code: "DAY_STATUS_LOCKED",
        });
      }
      await supabaseDelete(source, "jadeed_daily", {
        student_id: studentId,
        activity_date: activityDate,
      });
      return res.status(200).json({ ok: true, no_jadeed: false });
    }

    // Action: mark No Jadeed today with reasons (blocked for ALL users including admin if Jadeed already logged today)
    if (action === "no_jadeed") {
      const [dayStatus, existingToday] = await Promise.all([
        getSpecialDayStatus(source, studentId, activityDate),
        supabaseSelect(source, "jadeed_entries", {
          select: "id",
          student_id: `eq.${studentId}`,
          activity_date: `eq.${activityDate}`,
          limit: "1",
        }),
      ]);
      if (dayStatus) {
        return res.status(409).json({
          error: `Student is marked ${dayStatus.label} today — entries are locked. Contact Janab Mustafa Sabun (0313-2525352) to undo.`,
          code: "DAY_STATUS_LOCKED",
        });
      }
      if (existingToday.length > 0) {
        return res.status(409).json({
          error: "Jadeed for today is already entered. Double entry on the same day is not allowed. If this was a mistake, kindly contact Janab Mustafa Sabun (0313-2525352).",
          code: "DUPLICATE_TODAY_BLOCKED",
          can_override: false,
        });
      }
      const reasons = body.reasons && typeof body.reasons === "object" ? body.reasons : {};
      await Promise.all([
        supabaseUpsert(
          source,
          "jadeed_daily",
          [
            {
              student_id: studentId,
              activity_date: activityDate,
              no_jadeed: true,
              weak_hifz: Boolean(reasons.weak_hifz),
              airab_mistakes: Boolean(reasons.airab_mistakes),
              time_exceeded: Boolean(reasons.time_exceeded),
              weak_murajat: Boolean(reasons.weak_murajat),
              weak_juzulhali: Boolean(reasons.weak_juzulhali),
              updated_at: nowUtcIso(),
            },
          ],
          { onConflict: "student_id,activity_date", returning: "minimal" }
        ),
        logTeacherActivity(source, session, activityDate),
      ]);
      return res.status(200).json({ ok: true, no_jadeed: true, reasons });
    }

    // Action: add new Jadeed entry with STRICT Forward-Only Guard
    // page_number is optional from clients (wheel UI sends Surah + Ayah only);
    // server authoritatively resolves the exact Madani Mushaf page from quran_metadata.json
    // so Jadeed Page counting, Student USR, and E-learning Automation stay 100% accurate.
    const surahNumber = Number(body.surah_number);
    const ayahNumber = Number(body.ayah_number);

    if (!Number.isInteger(surahNumber) || !Number.isInteger(ayahNumber) || surahNumber < 1 || surahNumber > 114 || ayahNumber < 1) {
      return res.status(400).json({ error: "Valid Surah and Ayah are required." });
    }

    const resolvedPage = resolveMushafPage(surahNumber, ayahNumber);
    const pageNumber = Number.isFinite(resolvedPage) ? resolvedPage : Number(body.page_number);

    if (!Number.isFinite(pageNumber) || pageNumber < 1 || pageNumber > 604) {
      return res.status(400).json({ error: `Could not resolve Mushaf page for Surah #${surahNumber} Ayah ${ayahNumber}.` });
    }

    // Fetch special day status, full Jadeed history & cached surah row in ONE parallel round-trip
    const [dayStatus, historyEntries, surahDb] = await Promise.all([
      getSpecialDayStatus(source, studentId, activityDate),
      supabaseSelectAll(source, "jadeed_entries", {
        select: "id,activity_date,surah_id,page_number,ayah_number,created_at,surahs(number,name_en)",
        student_id: `eq.${studentId}`,
        order: "activity_date.asc,created_at.asc",
      }),
      getCachedSurahRow(source, surahNumber),
    ]);

    if (dayStatus) {
      return res.status(409).json({
        error: `Student is marked ${dayStatus.label} today — entries are locked. Contact Janab Mustafa Sabun (0313-2525352) to undo.`,
        code: "DAY_STATUS_LOCKED",
      });
    }

    if (!surahDb) return res.status(400).json({ error: `Surah #${surahNumber} not found in database.` });

    // Strict 1-Jadeed-Per-Day & Forward-Only Lock: completely disabled for ALL users (including admin/burooj)
    const todayEntries = (historyEntries || []).filter(
      (e) => String(e.activity_date || "") === activityDate
    );
    if (todayEntries.length > 0) {
      const ex = todayEntries[todayEntries.length - 1];
      const exObj = Array.isArray(ex.surahs) ? ex.surahs[0] : ex.surahs;
      const exSurah = exObj?.name_en || `Surah #${ex.surah_id}`;
      return res.status(409).json({
        error: `Jadeed for today is already entered (${exSurah} · Page ${ex.page_number} · Ayah ${ex.ayah_number}). Double entry on the same day is not allowed. If this was a mistake, kindly contact Janab Mustafa Sabun (0313-2525352).`,
        code: "DUPLICATE_TODAY_BLOCKED",
        can_override: false,
      });
    }

    const check = validateForwardJadeed({
      newSurahNumber: surahNumber,
      newPage: pageNumber,
      newAyah: ayahNumber,
      historyEntries,
      isAdmin: false,
      adminOverride: false,
    });

    if (!check.allowed) {
      return res.status(400).json({
        error: `${check.reason} If the previous entry was a mistake, kindly contact Janab Mustafa Sabun (0313-2525352).`,
        code: check.code || "BACKWARD_BLOCKED",
        can_override: false,
      });
    }

    // Insert single row cleanly (silent default volume='Kamil' satisfies NOT NULL & E-learning compatibility)
    const inserted = await supabaseInsert(source, "jadeed_entries", [
      {
        student_id: studentId,
        activity_date: activityDate,
        surah_id: surahDb.id,
        page_number: pageNumber,
        ayah_number: ayahNumber,
        volume: "Kamil",
        teacher_id: session.teacher_id,
        teacher_name: session.teacher_name,
        created_at: nowUtcIso(),
      },
    ]);

    // Clear today's no_jadeed & log teacher attendance in parallel (saves 2 sequential round-trips)
    await Promise.all([
      supabaseUpsert(
        source,
        "jadeed_daily",
        [
          {
            student_id: studentId,
            activity_date: activityDate,
            no_jadeed: false,
            weak_hifz: false,
            airab_mistakes: false,
            time_exceeded: false,
            weak_murajat: false,
            weak_juzulhali: false,
            updated_at: nowUtcIso(),
          },
        ],
        { onConflict: "student_id,activity_date", returning: "minimal" }
      ),
      logTeacherActivity(source, session, activityDate),
    ]);

    const row = inserted[0] || {};
    return res.status(201).json({
      ok: true,
      overridden: Boolean(check.overridden),
      entry: {
        id: row.id,
        activity_date: activityDate,
        surah_id: surahDb.id,
        surah_number: surahDb.number,
        surah_name: surahDb.name_en,
        surah_ar: surahDb.name_ar,
        page_number: pageNumber,
        ayah_number: ayahNumber,
        teacher_name: session.teacher_name,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

