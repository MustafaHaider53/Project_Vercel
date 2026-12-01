import { getAllSources } from "../../_lib/config.js";
import { supabaseSelectAll, nowPKT } from "../../_lib/supabase.js";
import {
  computeSegmentDeltaJadeedPages,
  parseLockedTakhteetPlan,
  evaluateJadeedVsTakhteet,
} from "../../_lib/quran.js";

const IGNORED_NAMES = new Set(["test_student"]);
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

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

async function fetchStudentsSafe(src) {
  try {
    return await supabaseSelectAll(src, "students", {
      select: "id,full_name,its,class_name",
      order: "full_name.asc",
    });
  } catch {
    try {
      return await supabaseSelectAll(src, "students", {
        select: "id,full_name,its",
        order: "full_name.asc",
      });
    } catch {
      return await supabaseSelectAll(src, "students", {
        select: "id,full_name",
        order: "full_name.asc",
      });
    }
  }
}

export default async function handler(req, res) {
  let sources;
  try {
    sources = getAllSources();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }

  const rawMonths = parseInt(req.query?.months, 10);
  const numMonths = Number.isFinite(rawMonths) ? Math.max(1, Math.min(12, rawMonths)) : 3;

  const today = nowPKT();
  const reqYear = parseInt(req.query?.year, 10);
  const reqMonth = parseInt(req.query?.month, 10);
  const anchorYear = Number.isFinite(reqYear) && reqYear >= 2020 && reqYear <= 2099 ? reqYear : today.year;
  const anchorMonth = Number.isFinite(reqMonth) && reqMonth >= 1 && reqMonth <= 12 ? reqMonth : today.month;

  const months = [];
  for (let delta = -(numMonths - 1); delta <= 0; delta++) {
    const { year, month } = shiftMonth(anchorYear, anchorMonth, delta);
    months.push({
      key: `${year}-${pad2(month)}`,
      year,
      month,
      short: MONTH_SHORT[month - 1],
      short_yr: `${MONTH_SHORT[month - 1]} '${String(year).slice(2)}`,
      full: `${MONTH_LONG[month - 1]} ${year}`,
    });
  }

  const monthKeys = months.map((m) => m.key);
  const oldest = months[0];
  const newest = months[months.length - 1];
  // Fetch 1 prior month for baseline delta at the start of oldest month
  const baselineStart = shiftMonth(oldest.year, oldest.month, -1);
  const fromDate = `${baselineStart.year}-${pad2(baselineStart.month)}-01`;
  const toDate = `${newest.year}-${pad2(newest.month)}-${pad2(daysInMonth(newest.year, newest.month))}`;
  const dateFilter = `(activity_date.gte.${fromDate},activity_date.lte.${toDate})`;
  const currSentinel = `30${String(newest.year).slice(-2)}-${pad2(newest.month)}-01`;
  const takhteetAsOf = toDate < today.iso ? toDate : today.iso;

  const settled = await Promise.allSettled(
    sources.map(async (src) => {
      const [students, jadeedRows, lockedPlans] = await Promise.all([
        fetchStudentsSafe(src),
        supabaseSelectAll(
          src,
          "jadeed_entries",
          {
            select: "student_id,activity_date,surah_id,page_number,ayah_number,teacher_name,created_at,surahs(number,name_en)",
            and: dateFilter,
            order: "activity_date.asc,created_at.asc",
          },
          { maxRows: 50000, timeoutMs: 20000 }
        ),
        supabaseSelectAll(
          src,
          "takhteet_daily",
          {
            select: "student_id,murajat_text_raw,juzulhali_text_raw",
            activity_date: `eq.${currSentinel}`,
            juzulhali_text_raw: "eq.LOCKED_PLAN",
          },
          { maxRows: 5000, timeoutMs: 15000 }
        ).catch(() => []),
      ]);
      return { src, students, jadeedRows, lockedPlans };
    })
  );

  const sourceSummaries = [];
  const rows = [];
  const warnings = [];
  const teacherSet = new Set();
  const currMonthKey = newest.key;

  settled.forEach((outcome, idx) => {
    const src = sources[idx];
    if (outcome.status !== "fulfilled") {
      const reason = outcome.reason?.message || "Connection failed";
      warnings.push(`${src.label}: ${reason}`);
      sourceSummaries.push({ id: src.id, label: src.label, short: src.short, color: src.color, count: 0, ok: false, error: reason });
      return;
    }

    const { students, jadeedRows, lockedPlans } = outcome.value;
    const planByStudent = new Map();
    for (const lp of lockedPlans || []) {
      if (!lp.student_id || !lp.murajat_text_raw) continue;
      const parsed = parseLockedTakhteetPlan(lp.murajat_text_raw);
      if (parsed) planByStudent.set(lp.student_id, parsed);
    }
    const byStudent = new Map();
    for (const j of jadeedRows) {
      if (!j.student_id) continue;
      if (!byStudent.has(j.student_id)) byStudent.set(j.student_id, []);
      byStudent.get(j.student_id).push(j);
      if (j.teacher_name && String(j.teacher_name).trim()) {
        teacherSet.add(String(j.teacher_name).trim());
      }
    }

    const cleaned = students.filter(
      (s) => !IGNORED_NAMES.has(String(s.full_name || "").trim().toLowerCase())
    );
    sourceSummaries.push({
      id: src.id,
      label: src.label,
      short: src.short,
      color: src.color,
      count: cleaned.length,
      ok: true,
    });

    for (const st of cleaned) {
      const entries = byStudent.get(st.id) || [];
      const { byMonth, total } = computeSegmentDeltaJadeedPages(entries, monthKeys);

      // Latest entry (and teacher who listened)
      const latestEntry = entries.length > 0 ? entries[entries.length - 1] : null;
      const latestSurahObj = latestEntry
        ? (Array.isArray(latestEntry.surahs) ? latestEntry.surahs[0] : latestEntry.surahs)
        : null;

      // Teachers who listened to this student in window
      const studentTeachers = new Set();
      for (const e of entries) {
        if (e.activity_date >= `${oldest.year}-${pad2(oldest.month)}-01` && e.teacher_name) {
          studentTeachers.add(String(e.teacher_name).trim());
        }
      }

      // Compare actual Jadeed vs current month's locked Takhteet (if present)
      const stPlan = planByStudent.get(st.id) || null;
      let takhteetInfo = null;
      if (stPlan) {
        const evalRes = evaluateJadeedVsTakhteet({
          plan: stPlan,
          jadeedEntries: entries,
          asOfDate: takhteetAsOf,
        });
        if (evalRes.summary) {
          const pt = evalRes.summary.planned_target;
          takhteetInfo = {
            status: evalRes.summary.status,
            delta_days: evalRes.summary.delta_days,
            delta_pages: evalRes.summary.delta_pages,
            planned_label: pt ? `${pt.surah} P:${pt.page || "-"} A:${pt.to_ayah}` : "",
          };
        }
      }

      rows.push({
        id: st.id,
        full_name: String(st.full_name || "").trim(),
        its: st.its ? String(st.its).trim() : "",
        class_name: st.class_name ? String(st.class_name).trim() : "",
        source_id: src.id,
        source_label: src.label,
        source_short: src.short,
        source_color: src.color,
        months: byMonth,
        total,
        curr: byMonth[currMonthKey] || 0,
        latest_teacher: latestEntry?.teacher_name ? String(latestEntry.teacher_name).trim() : "",
        teachers: Array.from(studentTeachers),
        takhteet: takhteetInfo,
        latest: latestEntry
          ? {
              date: latestEntry.activity_date,
              surah: latestSurahObj?.name_en || "",
              page: Number(latestEntry.page_number) || null,
              ayah: Number(latestEntry.ayah_number) || null,
            }
          : null,
      });
    }
  });

  rows.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (b.curr !== a.curr) return b.curr - a.curr;
    return a.full_name.localeCompare(b.full_name, undefined, { sensitivity: "base" });
  });

  const teachers = Array.from(teacherSet).sort((a, b) => a.localeCompare(b));

  // Count unique individuals across all schools (unique non-empty ITS + rows without ITS)
  const seenIts = new Set();
  let noItsRows = 0;
  for (const r of rows) {
    const cleanIts = String(r.its || "").replace(/\D+/g, "");
    if (cleanIts) seenIts.add(cleanIts);
    else noItsRows++;
  }
  const uniqueStudents = seenIts.size + noItsRows;

  if (!req.query?.refresh) {
    res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=30");
  } else {
    res.setHeader("Cache-Control", "no-store");
  }

  return res.status(200).json({
    today: today.iso,
    anchor_year: anchorYear,
    anchor_month: anchorMonth,
    num_months: numMonths,
    months,
    sources: sourceSummaries,
    teachers,
    warnings,
    unique_students: uniqueStudents,
    rows,
    fetched_at: new Date().toISOString(),
  });
}

