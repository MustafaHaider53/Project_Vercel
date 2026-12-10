import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseInsert,
  supabaseUpsert,
  supabaseUpdate,
  supabaseDelete,
  nowPKT,
  nowUtcIso,
  logTeacherActivity,
} from "../../_lib/supabase.js";
import { SIPARA_TO_SURAH, SIMPLE_TAJWEED, SIMPLE_MAKHARIJ } from "../../_lib/quran.js";
import { getSpecialDayStatus } from "../../_lib/attendance.js";

const ALLOWED_MISTAKE_KEYS = new Set([
  ...SIMPLE_TAJWEED.map((t) => t.key),
  ...SIMPLE_MAKHARIJ,
]);

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const source = getPrimarySource();

  // DELETE a listening session cleanly by ID
  if (req.method === "DELETE") {
    try {
      const id = String(req.query?.id || "").trim();
      if (!id) return res.status(400).json({ error: "Session id is required." });
      await supabaseDelete(source, "listening_sessions", { id });
      return res.status(200).json({ ok: true, id });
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
    const mode = String(body.mode || "").trim(); // 'murajat' | 'juzulhali'
    const activityDate = String(body.activity_date || nowPKT().iso).trim();
    const pageNumber = Number(body.page_number);

    if (!studentId || !["murajat", "juzulhali"].includes(mode)) {
      return res.status(400).json({ error: "Valid student_id and mode ('murajat' or 'juzulhali') are required." });
    }
    if (!Number.isFinite(pageNumber) || pageNumber < 1 || pageNumber > 30) {
      return res.status(400).json({ error: mode === "murajat" ? "Sipara must be 1–30." : "Pages must be 1–10." });
    }

    const dayStatus = await getSpecialDayStatus(source, studentId, activityDate);
    if (dayStatus) {
      return res.status(409).json({
        error: `Student is marked ${dayStatus.label} today — entries are locked. Contact Janab Mustafa Sabun (0313-2525352) to undo.`,
        code: "DAY_STATUS_LOCKED",
      });
    }

    const surahId = mode === "murajat" ? SIPARA_TO_SURAH[pageNumber] || null : null;
    let sessionId = body.session_id ? String(body.session_id).trim() : null;

    if (!sessionId) {
      // Create a fresh listening session
      const created = await supabaseInsert(source, "listening_sessions", [
        {
          student_id: studentId,
          activity_date: activityDate,
          mode,
          surah_id: surahId,
          page_number: pageNumber,
          teacher_id: session.teacher_id,
          teacher_name: session.teacher_name,
          created_at: nowUtcIso(),
        },
      ]);
      sessionId = created[0]?.id;
      if (!sessionId) throw new Error("Failed to create listening session.");
    } else {
      // Update page_number / surah_id if changed (e.g., Juz'ul Hali pages changed from 2 -> 3)
      await supabaseUpdate(
        source,
        "listening_sessions",
        { id: sessionId },
        {
          page_number: pageNumber,
          surah_id: surahId,
          teacher_id: session.teacher_id,
          teacher_name: session.teacher_name,
        }
      );
    }

    // Build clean mistake_counts row (whole-int coercion on manual_marks; true 0/1 toggles; NO fake talqeen fabrication!)
    const marksRaw = body.marks;
    let manualMarks = null;
    let isZero = false;
    if (marksRaw !== null && marksRaw !== undefined && marksRaw !== "") {
      const mNum = Math.max(0, Math.min(10, Number(marksRaw)));
      if (Number.isFinite(mNum)) {
        manualMarks = Number.isInteger(mNum) ? mNum : mNum;
        isZero = mNum === 0;
      }
    }

    const toggles = body.toggles && typeof body.toggles === "object" ? body.toggles : {};
    const countsRow = {
      session_id: sessionId,
      manual_marks: manualMarks,
      is_zero_marks: isZero,
      // Keep talqeen/tanbeeh synced ONLY if manual_marks is set for legacy E-learning/Streamlit compatibility
      // without corrupting irab (irab stays a clean 0 or 1 toggle!)
      talqeen: manualMarks !== null ? Math.max(0, Math.round((10 - manualMarks) * 2)) : 0,
      tanbeeh: 0,
      updated_at: nowUtcIso(),
    };

    for (const key of ALLOWED_MISTAKE_KEYS) {
      countsRow[key] = toggles[key] ? 1 : 0;
    }

    await supabaseUpsert(source, "mistake_counts", [countsRow], {
      onConflict: "session_id",
      returning: "minimal",
    });

    await logTeacherActivity(source, session, activityDate);

    return res.status(200).json({
      ok: true,
      session: {
        id: sessionId,
        mode,
        surah_id: surahId,
        page_number: pageNumber,
        teacher_name: session.teacher_name,
        marks: manualMarks,
        counts: countsRow,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

