import { getSourceById } from "../../_lib/config.js";
import { supabaseSelect, supabaseSelectSingle, nowPKT } from "../../_lib/supabase.js";
import { parseSpecialDayStatus } from "../../_lib/attendance.js";
import {
  AHKAM_MAP,
  MAKHRAJ_MAP,
  MUSAID_MAP,
  JADEED_REASON_LABELS,
  calcMarks,
  formatMurajatLabel,
  formatJuzulhaliLabel,
  isScheduledWorkingDay,
  computeSegmentDeltaJadeedPages,
  parseLockedTakhteetPlan,
  evaluateJadeedVsTakhteet,
} from "../../_lib/quran.js";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function pad2(n) {
  return String(n).padStart(2, "0");
}
function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function shiftMonth(year, month, delta) {
  const total = year * 12 + (month - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12 + 1;
  return { year: ny, month: nm };
}

function collectMistakePills(counts) {
  if (!counts) return [];
  const pills = [];
  if (Number(counts.irab) > 0) pills.push({ type: "tajweed", label: "I'rab" });
  for (const [col, label] of Object.entries(AHKAM_MAP)) {
    const v = Number(counts[col]) || 0;
    if (v > 0) pills.push({ type: "ahkam", label: v > 1 ? `${label} (${v})` : label });
  }
  for (const [col, ch] of Object.entries(MAKHRAJ_MAP)) {
    const v = Number(counts[col]) || 0;
    if (v > 0) pills.push({ type: "makhraj", label: v > 1 ? `${ch} (${v})` : ch });
  }
  for (const [col, label] of Object.entries(MUSAID_MAP)) {
    const v = Number(counts[col]) || 0;
    if (v > 0) pills.push({ type: "musaid", label });
  }
  return pills;
}

function sentinelDateForMonth(year, month) {
  return `30${String(year).slice(-2)}-${pad2(month)}-01`;
}

function buildMonthPayload(year, month, grouped, todayIso, student, takhteetEval = null, jadeedPages = 0) {
  const lastDay = daysInMonth(year, month);
  const days = [];

  let totalWorkingDays = 0;
  let totalActiveDays = 0;
  let murajatCount = 0;
  let murajatMarksSum = 0;
  let murajatMarksCount = 0;
  let juzulhaliPages = 0;
  let juzulhaliMarksSum = 0;
  let juzulhaliMarksCount = 0;
  let jadeedCount = 0;

  for (let d = 1; d <= lastDay; d++) {
    const iso = `${year}-${pad2(month)}-${pad2(d)}`;
    const jsWd = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    const dayName = DAY_SHORT[jsWd];
    const isWorkingDay = isScheduledWorkingDay(iso, student);

    const rec = grouped[iso] || {
      murajat: [],
      juzulhali: [],
      jadeed: [],
      no_jadeed: false,
      no_jadeed_reasons: [],
      has_hw: false,
      teachers: [],
    };

    if (isWorkingDay && iso <= todayIso) {
      totalWorkingDays++;
    }

    const hasActivity = Boolean(
      rec.murajat.length || rec.juzulhali.length || rec.jadeed.length || rec.no_jadeed || rec.has_hw
    );
    if (hasActivity && isWorkingDay && iso <= todayIso) {
      totalActiveDays++;
    }

    for (const m of rec.murajat) {
      murajatCount++;
      if (typeof m.marks === "number") {
        murajatMarksSum += m.marks;
        murajatMarksCount++;
      }
    }
    for (const j of rec.juzulhali) {
      const pVal = Number(j.page);
      juzulhaliPages += pVal >= 1 && pVal <= 30 ? pVal : 1;
      if (typeof j.marks === "number") {
        juzulhaliMarksSum += j.marks;
        juzulhaliMarksCount++;
      }
    }
    jadeedCount += rec.jadeed.length;

    const isSpecialDay = Boolean(rec.day_status);
    const isAbsent = isWorkingDay && iso <= todayIso && !hasActivity && !isSpecialDay;
    const isOffEmpty = !isWorkingDay && !hasActivity && !isSpecialDay;

    const planForDay = takhteetEval?.byDate?.[iso] || null;
    days.push({
      date: iso,
      day: pad2(d),
      weekday: dayName,
      is_off_day: !isWorkingDay,
      is_off_empty: isOffEmpty,
      is_absent: isAbsent,
      day_status: rec.day_status || null,
      day_status_reason: rec.day_status_reason || "",
      is_future: iso > todayIso,
      murajat: rec.murajat,
      juzulhali: rec.juzulhali,
      jadeed: rec.jadeed,
      jadeed_plan: planForDay,
      no_jadeed: rec.no_jadeed,
      no_jadeed_reasons: rec.no_jadeed_reasons,
      has_hw: rec.has_hw,
      teachers: rec.teachers,
    });
  }

  return {
    key: `${year}-${pad2(month)}`,
    year,
    month,
    label: `${MONTH_LONG[month - 1]} ${year}`,
    short_label: `${MONTH_SHORT[month - 1]} ${year}`,
    takhteet: takhteetEval?.summary || null,
    kpis: {
      murajat_count: murajatCount,
      murajat_avg: murajatMarksCount > 0 ? Number((murajatMarksSum / murajatMarksCount).toFixed(1)) : null,
      juzulhali_pages: juzulhaliPages,
      juzulhali_avg: juzulhaliMarksCount > 0 ? Number((juzulhaliMarksSum / juzulhaliMarksCount).toFixed(1)) : null,
      jadeed_count: jadeedCount,
      jadeed_pages: jadeedPages,
      active_days: totalActiveDays,
      working_days: totalWorkingDays,
      attendance_pct: totalWorkingDays > 0 ? Math.round((totalActiveDays / totalWorkingDays) * 100) : null,
    },
    days,
  };
}

async function fetchStudentSafe(source, studentId) {
  try {
    return await supabaseSelectSingle(source, "students", {
      select: "id,full_name,its,email,class_name,scheduled_days",
      id: `eq.${studentId}`,
    });
  } catch {
    try {
      return await supabaseSelectSingle(source, "students", {
        select: "id,full_name,its,email,class_name",
        id: `eq.${studentId}`,
      });
    } catch {
      return await supabaseSelectSingle(source, "students", {
        select: "id,full_name,its,email",
        id: `eq.${studentId}`,
      });
    }
  }
}

export default async function handler(req, res) {
  const sourceId = String(req.query?.source_id || "").trim();
  const studentId = String(req.query?.student_id || "").trim();
  if (!sourceId || !studentId) {
    return res.status(400).json({ error: "source_id and student_id are required." });
  }

  let source;
  try {
    source = getSourceById(sourceId);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
  if (!source) return res.status(404).json({ error: `Unknown source_id: ${sourceId}` });

  const today = nowPKT();
  const targetYear = parseInt(req.query?.year, 10) || today.year;
  const targetMonth = parseInt(req.query?.month, 10) || today.month;
  const span = Math.max(1, Math.min(3, parseInt(req.query?.span, 10) || 3));

  const targetList = [];
  for (let i = 0; i < span; i++) {
    targetList.push(shiftMonth(targetYear, targetMonth, -i));
  }
  const oldest = targetList[targetList.length - 1];
  const newest = targetList[0];
  const fromDate = `${oldest.year}-${pad2(oldest.month)}-01`;
  const toDate = `${newest.year}-${pad2(newest.month)}-${pad2(daysInMonth(newest.year, newest.month))}`;
  const dateFilter = `(activity_date.gte.${fromDate},activity_date.lte.${toDate})`;

  const sentinelDates = targetList.map((m) => sentinelDateForMonth(m.year, m.month));

  try {
    const [student, sessions, jadeedRows, jadeedDaily, hwRows, lockRows, baselineJadeed] = await Promise.all([
      fetchStudentSafe(source, studentId),
      supabaseSelect(source, "listening_sessions", {
        select: "id,activity_date,mode,surah_id,page_number,teacher_name,created_at,surahs(id,number,name_en,name_ar),mistake_counts(*)",
        student_id: `eq.${studentId}`,
        and: dateFilter,
        order: "activity_date.asc,created_at.asc",
      }),
      supabaseSelect(source, "jadeed_entries", {
        select: "id,activity_date,surah_id,page_number,ayah_number,teacher_name,weak_hifz,airab_mistakes,time_exceeded,weak_murajat,weak_juzulhali,created_at,surahs(id,number,name_en,name_ar)",
        student_id: `eq.${studentId}`,
        and: dateFilter,
        order: "activity_date.asc,created_at.asc",
      }),
      supabaseSelect(source, "jadeed_daily", {
        select: "activity_date,no_jadeed,weak_hifz,airab_mistakes,time_exceeded,weak_murajat,weak_juzulhali",
        student_id: `eq.${studentId}`,
        and: dateFilter,
      }),
      supabaseSelect(source, "takhteet_daily", {
        select: "activity_date,murajat_text_raw,juzulhali_text_raw,jadeed_text_raw,murajat_text_clean,juzulhali_text_clean,jadeed_text_clean,teacher_name",
        student_id: `eq.${studentId}`,
        and: dateFilter,
      }),
      supabaseSelect(source, "takhteet_daily", {
        select: "activity_date,murajat_text_raw,juzulhali_text_raw",
        student_id: `eq.${studentId}`,
        activity_date: `in.(${sentinelDates.join(",")})`,
      }),
      supabaseSelectSingle(source, "jadeed_entries", {
        select: "id,activity_date,surah_id,page_number,ayah_number,created_at,surahs(id,number,name_en,name_ar)",
        student_id: `eq.${studentId}`,
        activity_date: `lt.${fromDate}`,
        order: "activity_date.desc,created_at.desc",
      }),
    ]);

    if (!student) return res.status(404).json({ error: "Student not found." });

    const grouped = {};
    const ensure = (iso) => {
      if (!grouped[iso]) {
        grouped[iso] = {
          murajat: [],
          juzulhali: [],
          jadeed: [],
          no_jadeed: false,
          no_jadeed_reasons: [],
          has_hw: false,
          teachers: new Set(),
        };
      }
      return grouped[iso];
    };

    for (const s of sessions) {
      const counts = Array.isArray(s.mistake_counts) ? s.mistake_counts[0] : s.mistake_counts;
      if (!counts) continue;
      const g = ensure(s.activity_date);
      const tName = s.teacher_name ? String(s.teacher_name).trim() : "";
      if (tName) g.teachers.add(tName);

      const entry = {
        label: s.mode === "murajat" ? formatMurajatLabel(s, { short: true }) : formatJuzulhaliLabel(s),
        page: s.page_number,
        marks: calcMarks(counts),
        teacher: tName,
        pills: collectMistakePills(counts),
      };
      if (s.mode === "murajat") g.murajat.push(entry);
      else if (s.mode === "juzulhali") g.juzulhali.push(entry);
    }

    for (const j of jadeedRows) {
      const g = ensure(j.activity_date);
      const so = Array.isArray(j.surahs) ? j.surahs[0] : j.surahs;
      const tName = j.teacher_name ? String(j.teacher_name).trim() : "";
      if (tName) g.teachers.add(tName);
      const flags = [];
      for (const [k, lbl] of Object.entries(JADEED_REASON_LABELS)) {
        if (j[k]) flags.push(lbl);
      }
      g.jadeed.push({
        surah: so?.name_en || "Surah",
        page: j.page_number,
        ayah: j.ayah_number,
        teacher: tName,
        flags,
      });
    }

    for (const jd of jadeedDaily) {
      if (!jd.no_jadeed) continue;
      const g = ensure(jd.activity_date);
      if (g.jadeed.length === 0) {
        g.no_jadeed = true;
        for (const [k, lbl] of Object.entries(JADEED_REASON_LABELS)) {
          if (jd[k]) g.no_jadeed_reasons.push(lbl);
        }
      }
    }

    for (const hw of hwRows) {
      if (hw.activity_date >= "2900-01-01") continue; // Skip locked monthly plan sentinel rows!
      const sp = parseSpecialDayStatus(hw);
      if (sp) {
        const g = ensure(hw.activity_date);
        g.day_status = sp.status;
        g.day_status_reason = sp.reason || "";
        if (hw.teacher_name) g.teachers.add(String(hw.teacher_name).trim());
        continue;
      }
      const hasText = Boolean(
        (hw.murajat_text_raw || hw.murajat_text_clean || "").trim() ||
          (hw.juzulhali_text_raw || hw.juzulhali_text_clean || "").trim() ||
          (hw.jadeed_text_raw || hw.jadeed_text_clean || "").trim()
      );
      if (hasText) {
        const g = ensure(hw.activity_date);
        g.has_hw = true;
        if (hw.teacher_name) g.teachers.add(String(hw.teacher_name).trim());
      }
    }

    // Convert teacher Sets -> arrays
    for (const g of Object.values(grouped)) {
      g.teachers = Array.from(g.teachers);
    }

    const lockMap = new Map();
    for (const lr of lockRows || []) {
      if (lr.juzulhali_text_raw === "LOCKED_PLAN" && lr.murajat_text_raw) {
        const parsedPlan = parseLockedTakhteetPlan(lr.murajat_text_raw);
        if (parsedPlan) lockMap.set(lr.activity_date, parsedPlan);
      }
    }
    const allJadeedChron = baselineJadeed ? [baselineJadeed, ...jadeedRows] : jadeedRows;
    const monthKeysAsc = [...targetList].reverse().map((m) => `${m.year}-${pad2(m.month)}`);
    const jadeedPagesByMonth = computeSegmentDeltaJadeedPages(allJadeedChron, monthKeysAsc).byMonth;

    const monthsMap = {};
    for (const { year, month } of targetList) {
      const mKey = `${year}-${pad2(month)}`;
      const sent = sentinelDateForMonth(year, month);
      const plan = lockMap.get(sent) || null;
      const monthEndIso = `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`;
      const asOf = monthEndIso < today.iso ? monthEndIso : today.iso;
      const takhteetEval = plan
        ? evaluateJadeedVsTakhteet({ plan, jadeedEntries: allJadeedChron, asOfDate: asOf })
        : null;
      const payload = buildMonthPayload(
        year,
        month,
        grouped,
        today.iso,
        student,
        takhteetEval,
        jadeedPagesByMonth[mKey] || 0
      );
      monthsMap[payload.key] = payload;
    }

    return res.status(200).json({
      student: {
        id: student.id,
        full_name: student.full_name,
        its: student.its || "",
        email: student.email || "",
        class_name: student.class_name || "",
        scheduled_days: student.scheduled_days || "",
        source_id: source.id,
        source_label: source.label,
        source_short: source.short,
        source_color: source.color,
      },
      today: today.iso,
      requested_key: `${targetYear}-${pad2(targetMonth)}`,
      months: monthsMap,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

