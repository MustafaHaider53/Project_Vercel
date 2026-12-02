import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let _quranMetaCache = null;

export function getQuranMetadata() {
  if (_quranMetaCache) return _quranMetaCache;
  const metaPath = path.resolve(__dirname, "./quran_metadata.json");
  const raw = fs.readFileSync(metaPath, "utf8");
  _quranMetaCache = JSON.parse(raw).surahs;
  return _quranMetaCache;
}

export const SIPARA_TO_SURAH = {
  1: 1, 2: 2, 3: 2, 4: 3, 5: 4, 6: 4, 7: 5, 8: 6, 9: 7, 10: 8,
  11: 9, 12: 11, 13: 12, 14: 15, 15: 17, 16: 18, 17: 21, 18: 23, 19: 25, 20: 27,
  21: 29, 22: 33, 23: 36, 24: 39, 25: 41, 26: 46, 27: 51, 28: 58, 29: 67, 30: 78,
};

export const SIPARA_NAMES = {
  1: "Sipara 1 (الم)", 2: "Sipara 2 (سيقول)", 3: "Sipara 3 (تلك الرسل)", 4: "Sipara 4 (لن تنالوا)",
  5: "Sipara 5 (والمحصنات)", 6: "Sipara 6 (لا يحب الله)", 7: "Sipara 7 (وإذا سمعوا)", 8: "Sipara 8 (ولو أننا)",
  9: "Sipara 9 (قال الملأ)", 10: "Sipara 10 (واعلموا)", 11: "Sipara 11 (يعتذرون)", 12: "Sipara 12 (وما من دابة)",
  13: "Sipara 13 (وما أبرئ)", 14: "Sipara 14 (ربما)", 15: "Sipara 15 (سبحان الذي)", 16: "Sipara 16 (قال ألم)",
  17: "Sipara 17 (اقترب للناس)", 18: "Sipara 18 (قد أفلح)", 19: "Sipara 19 (وقال الذين)", 20: "Sipara 20 (أمن خلق)",
  21: "Sipara 21 (اتل ما أوحي)", 22: "Sipara 22 (ومن يقنت)", 23: "Sipara 23 (وما لي)", 24: "Sipara 24 (فمن أظلم)",
  25: "Sipara 25 (إليه يرد)", 26: "Sipara 26 (حم)", 27: "Sipara 27 (قال فما خطبكم)", 28: "Sipara 28 (قد سمع الله)",
  29: "Sipara 29 (تبارك الذي)", 30: "Sipara 30 (عم يتساءلون)",
};

export const SIPARA_SHORT = Object.fromEntries(
  Array.from({ length: 30 }, (_, i) => [i + 1, `Sipara ${i + 1}`])
);

// All 12 Ahkam DB columns (canonical spelling matching master_schema.sql)
export const AHKAM_MAP = {
  ikhfa: "Ikhfa",
  izhaar: "Izhaar",
  qalqalah: "Qalqalah",
  ism_jalalah: "Ism Jalal",
  tahreek_sakin: "Tahreek",
  gunnah: "Gunnah",
  idgham: "Idgham",
  madd_lazim: "Mad",
  madd_muttasil: "M. Mutta.",
  mad_tabaiee: "M. Tabai.",
  ikhfa_shafawi: "Ikhfa Shaf.",
  iqlab: "Iqlab",
};

// Simplified 4 Tajweed toggles for ultra-fast mobile teacher UI
export const SIMPLE_TAJWEED = [
  { key: "irab", label: "I'rab" },
  { key: "ikhfa", label: "Ikhfa" },
  { key: "madd_lazim", label: "Mad" },
  { key: "iqlab", label: "Iqlab" },
];

// All 28 Makharij DB columns (NOTE: makhraj_thaal — fixes legacy makhraj_dhaal typo!)
export const MAKHRAJ_MAP = {
  makhraj_alif: "أ",
  makhraj_baa: "ب",
  makhraj_taa: "ت",
  makhraj_thaa: "ث",
  makhraj_jeem: "ج",
  makhraj_haa: "ح",
  makhraj_khaa: "خ",
  makhraj_daal: "د",
  makhraj_thaal: "ذ",
  makhraj_raa: "ر",
  makhraj_zaa: "ز",
  makhraj_seen: "س",
  makhraj_sheen: "ش",
  makhraj_saad: "ص",
  makhraj_daad: "ض",
  makhraj_taa_thick: "ط",
  makhraj_zaa_thick: "ظ",
  makhraj_ain: "ع",
  makhraj_ghain: "غ",
  makhraj_faa: "ف",
  makhraj_qaaf: "ق",
  makhraj_kaaf: "ك",
  makhraj_laam: "ل",
  makhraj_meem: "م",
  makhraj_noon: "ن",
  makhraj_haa_weak: "هـ",
  makhraj_waw: "و",
  makhraj_yaa: "ي",
};

// 13 key Makharij letters rendered in compact mobile grid
export const SIMPLE_MAKHARIJ = [
  "makhraj_daad", "makhraj_saad", "makhraj_seen", "makhraj_thaa",
  "makhraj_haa_weak", "makhraj_haa", "makhraj_ain",
  "makhraj_zaa_thick", "makhraj_taa_thick", "makhraj_thaal", "makhraj_zaa",
  "makhraj_kaaf", "makhraj_qaaf",
];

export const MUSAID_MAP = {
  musaid_end_part: "End Part",
  musaid_beg_part: "Beginning Part",
  musaid_ayat_after_ayat: "Ayat Linkage",
  musaid_page_after_page: "Page Transition",
  musaid_no_image: "No Page Image",
  musaid_lehen: "Lehen Only",
};

export const JADEED_REASON_LABELS = {
  weak_hifz: "Weak Hifz",
  airab_mistakes: "Airab Mistakes",
  time_exceeded: "Time Exceeded",
  weak_murajat: "Weak Murajat",
  weak_juzulhali: "Weak Juz'ul Hali",
  weak_jadeed: "Weak Jadeed",
};

/**
 * Single canonical marks calculation used everywhere (Teacher UI, Reports, Emails).
 */
export function calcMarks(counts) {
  if (!counts) return null;
  if (counts.manual_marks !== null && counts.manual_marks !== undefined && counts.manual_marks !== "") {
    const v = Number(counts.manual_marks);
    if (Number.isFinite(v)) return Math.max(0, Math.min(10, v));
  }
  if (counts.is_zero_marks) return 0;
  const tq = Number(counts.talqeen) || 0;
  const tb = Number(counts.tanbeeh) || 0;
  return Math.max(0, 10 - 0.5 * tq - 0.25 * tb);
}

/**
 * Formats a Murajat session display title cleanly (Sipara name when matching SIPARA_TO_SURAH).
 */
export function formatMurajatLabel(row, { short = false } = {}) {
  const page = Number(row.page_number) || 0;
  const surahObj = Array.isArray(row.surahs) ? row.surahs[0] : row.surahs;
  const surahNum = Number(surahObj?.number || row.surah_id) || 0;
  const surahName = surahObj?.name_en || "";
  if (page >= 1 && page <= 30 && (surahNum === SIPARA_TO_SURAH[page] || !surahName)) {
    return short ? `Sipara ${page}` : SIPARA_NAMES[page] || `Sipara ${page}`;
  }
  if (surahName && page > 0) return `${surahName} (p.${page})`;
  return surahName || (page > 0 ? `Sipara ${page}` : "Murajat");
}

/**
 * Formats a Juz'ul Hali session display title cleanly (handles both new 1-10 page counts & legacy rows).
 */
export function formatJuzulhaliLabel(row) {
  const page = Number(row.page_number) || 0;
  const surahObj = Array.isArray(row.surahs) ? row.surahs[0] : row.surahs;
  const surahNum = Number(surahObj?.number || row.surah_id) || 0;
  const surahName = surahObj?.name_en || "";
  if (surahNum && page >= 1 && page <= 30 && surahNum === SIPARA_TO_SURAH[page]) {
    return SIPARA_NAMES[page] || `Sipara ${page}`;
  }
  if (!surahName && page >= 1 && page <= 30) {
    return page === 1 ? "1 Page" : `${page} Pages`;
  }
  if (surahName && page > 0) return `${surahName} (${page}p)`;
  return page > 0 ? `${page} Pages` : "Juz'ul Hali";
}

/**
 * Resolves exact Madani Mushaf page for (surahNumber, ayahNumber) using quran_metadata.json.
 */
export function resolveMushafPage(surahNumber, ayahNumber, fallbackPage = null) {
  const meta = getQuranMetadata();
  const s = meta[String(surahNumber)];
  if (!s || !s.pages) return Number(fallbackPage) || null;
  const ay = Number(ayahNumber);
  if (Number.isFinite(ay)) {
    for (const [pgStr, ayahs] of Object.entries(s.pages)) {
      if (ayahs.includes(ay)) return Number(pgStr);
    }
  }
  if (fallbackPage && s.pages[String(fallbackPage)]) return Number(fallbackPage);
  const pageNums = Object.keys(s.pages).map(Number).sort((a, b) => a - b);
  return pageNums[0] || Number(fallbackPage) || null;
}

/**
 * Validates that a new Jadeed entry strictly moves FORWARD (for E-learning compatibility).
 * Teachers are strictly blocked from backward entries; Admin (Burooj) can pass adminOverride=true.
 */
export function validateForwardJadeed({
  newSurahNumber,
  newPage,
  newAyah,
  historyEntries = [],
  isAdmin = false,
  adminOverride = false,
}) {
  const meta = getQuranMetadata();
  const sNum = Number(newSurahNumber);
  const pg = Number(newPage);
  const ay = Number(newAyah);

  const surahMeta = meta[String(sNum)];
  if (!surahMeta) {
    return { allowed: false, reason: `Invalid Surah number (${sNum}).` };
  }
  const pageAyahs = surahMeta.pages?.[String(pg)];
  if (!pageAyahs) {
    const validPages = Object.keys(surahMeta.pages || {}).map(Number).sort((a, b) => a - b);
    return {
      allowed: false,
      reason: `Page ${pg} does not belong to ${surahMeta.name_en} (valid pages: ${validPages[0]}–${validPages[validPages.length - 1]}).`,
    };
  }
  if (!pageAyahs.includes(ay)) {
    return {
      allowed: false,
      reason: `Ayah ${ay} is not on Page ${pg} of ${surahMeta.name_en} (valid ayahs: ${pageAyahs[0]}–${pageAyahs[pageAyahs.length - 1]}).`,
    };
  }

  if (isAdmin && adminOverride) {
    return { allowed: true, overridden: true };
  }

  if (!historyEntries || historyEntries.length === 0) {
    return { allowed: true };
  }

  // Chronological order (oldest -> latest)
  const sorted = [...historyEntries].sort((a, b) => {
    const da = String(a.activity_date || "");
    const db = String(b.activity_date || "");
    if (da !== db) return da.localeCompare(db);
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });

  const latest = sorted[sorted.length - 1];
  const latestSurahObj = Array.isArray(latest.surahs) ? latest.surahs[0] : latest.surahs;
  const latestSurahNum = Number(latestSurahObj?.number || latest.surah_id);
  const latestPage = Number(latest.page_number);
  const latestAyah = Number(latest.ayah_number);
  const latestSurahName = latestSurahObj?.name_en || meta[String(latestSurahNum)]?.name_en || `Surah ${latestSurahNum}`;

  // Case 1: Same Surah — page and ayah MUST move strictly forward
  if (sNum === latestSurahNum) {
    if (pg < latestPage) {
      return {
        allowed: false,
        code: "BACKWARD_PAGE",
        reason: `Cannot move backward in ${latestSurahName}: latest is Page ${latestPage} Ayah ${latestAyah}, you selected Page ${pg}.`,
      };
    }
    if (pg === latestPage && ay <= latestAyah) {
      return {
        allowed: false,
        code: "BACKWARD_AYAH",
        reason: `Cannot go backward or repeat in ${latestSurahName}: latest is Page ${latestPage} Ayah ${latestAyah}, you selected Ayah ${ay}.`,
      };
    }
    return { allowed: true };
  }

  // Case 2: Different Surah — block returning to ANY Surah already memorized earlier
  const earlierVisited = sorted.slice(0, -1).find((e) => {
    const so = Array.isArray(e.surahs) ? e.surahs[0] : e.surahs;
    return Number(so?.number || e.surah_id) === sNum;
  });
  if (earlierVisited) {
    return {
      allowed: false,
      code: "REVISIT_COMPLETED_SURAH",
      reason: `Cannot move backward to ${surahMeta.name_en} (already recited on ${earlierVisited.activity_date}; student is now on ${latestSurahName}).`,
    };
  }

  // Case 3: Direction guard within reverse-memorized Juz 26–30 (Surahs 46–114 go 114 -> 46 unless student's history is forward)
  if (latestSurahNum >= 46 && latestSurahNum <= 114 && sNum > latestSurahNum && sNum <= 114) {
    let reverseTransitions = 0;
    let forwardTransitions = 0;
    for (let i = 1; i < sorted.length; i++) {
      const pS = Number((Array.isArray(sorted[i - 1].surahs) ? sorted[i - 1].surahs[0] : sorted[i - 1].surahs)?.number || sorted[i - 1].surah_id);
      const cS = Number((Array.isArray(sorted[i].surahs) ? sorted[i].surahs[0] : sorted[i].surahs)?.number || sorted[i].surah_id);
      if (pS >= 46 && pS <= 114 && cS >= 46 && cS <= 114 && pS !== cS) {
        if (cS < pS) reverseTransitions++;
        else forwardTransitions++;
      }
    }
    if (forwardTransitions <= reverseTransitions) {
      return {
        allowed: false,
        code: "BACKWARD_REVERSE_SURAH",
        reason: `Cannot move backward from ${latestSurahName} (#${latestSurahNum}) to ${surahMeta.name_en} (#${sNum}) in Juz 26–30.`,
      };
    }
  }

  // Case 4: Direction guard within forward-memorized Juz 1–25 (Surahs 2–45 go 2 -> 45 unless student's history is reverse)
  if (latestSurahNum >= 2 && latestSurahNum <= 45 && sNum >= 2 && sNum < latestSurahNum) {
    let reverseTransitions = 0;
    let forwardTransitions = 0;
    for (let i = 1; i < sorted.length; i++) {
      const pS = Number((Array.isArray(sorted[i - 1].surahs) ? sorted[i - 1].surahs[0] : sorted[i - 1].surahs)?.number || sorted[i - 1].surah_id);
      const cS = Number((Array.isArray(sorted[i].surahs) ? sorted[i].surahs[0] : sorted[i].surahs)?.number || sorted[i].surah_id);
      if (pS >= 2 && pS <= 45 && cS >= 2 && cS <= 45 && pS !== cS) {
        if (cS < pS) reverseTransitions++;
        else forwardTransitions++;
      }
    }
    if (reverseTransitions <= forwardTransitions) {
      return {
        allowed: false,
        code: "BACKWARD_FORWARD_SURAH",
        reason: `Cannot move backward from ${latestSurahName} (#${latestSurahNum}) to ${surahMeta.name_en} (#${sNum}).`,
      };
    }
  }

  return { allowed: true };
}

/**
 * Segment-Delta Mushaf Page Counter.
 * Accurately credits skipped/unmarked days (e.g. Thu p.564 -> Mon p.567 = +3 pages),
 * avoids short-Surah double-counting (Surahs 112/113/114 on p.604 = 1 page),
 * and handles Juz wrap jumps cleanly (e.g. p.582 -> Surah Al-Baqarah p.2 != 580 pages!).
 *
 * @param {Array} allEntriesChronological - All Jadeed entries for 1 student up to range end (incl. baseline before range).
 * @param {Array<string>} monthKeys - e.g. ["2026-09", "2026-10", "2026-11"].
 * @returns {{ byMonth: Record<string, number>, total: number }}
 */
let _surahPageBounds = null;
function getSurahPageBounds(surahNum) {
  if (!_surahPageBounds) {
    _surahPageBounds = new Map();
    const meta = getQuranMetadata();
    for (const [k, info] of Object.entries(meta)) {
      const pgs = Object.keys(info.pages || {})
        .map(Number)
        .filter((n) => n >= 1 && n <= 604);
      if (pgs.length > 0) {
        _surahPageBounds.set(Number(k), {
          first: Math.min(...pgs),
          last: Math.max(...pgs),
        });
      }
    }
  }
  return _surahPageBounds.get(Number(surahNum)) || null;
}

export function computeSegmentDeltaJadeedPages(allEntriesChronological, monthKeys) {
  const byMonth = Object.fromEntries(monthKeys.map((k) => [k, 0]));
  if (!allEntriesChronological || allEntriesChronological.length === 0) {
    return { byMonth, total: 0 };
  }

  const monthSet = new Set(monthKeys);
  const firstMonthStart = `${monthKeys[0]}-01`;

  // Sort chronologically
  const sorted = [...allEntriesChronological].sort((a, b) => {
    const da = String(a.activity_date || "");
    const db = String(b.activity_date || "");
    if (da !== db) return da.localeCompare(db);
    return String(a.created_at || "").localeCompare(String(b.created_at || ""));
  });

  // Track unique credited Mushaf pages per month so same page isn't double-counted in the same month
  const creditedPagesByMonth = new Map(monthKeys.map((k) => [k, new Set()]));
  let prevPage = null;
  let prevSurah = null;
  let prevDate = null;

  for (const entry of sorted) {
    const dt = String(entry.activity_date || "");
    const so = Array.isArray(entry.surahs) ? entry.surahs[0] : entry.surahs;
    const sNum = Number(so?.number || entry.surah_id) || null;
    const pg = resolveMushafPage(sNum, entry.ayah_number, entry.page_number);
    if (!pg || pg < 1 || pg > 604) continue;

    if (dt < firstMonthStart) {
      prevPage = pg;
      prevSurah = sNum;
      prevDate = dt;
      continue;
    }

    const mk = dt.slice(0, 7);
    if (!monthSet.has(mk)) {
      prevPage = pg;
      prevSurah = sNum;
      prevDate = dt;
      continue;
    }

    const mSet = creditedPagesByMonth.get(mk);

    if (prevPage === null) {
      // First-ever entry for this student in window
      mSet.add(pg);
    } else if (sNum && prevSurah && sNum === prevSurah) {
      // Staying inside the same Surah (always memorized forward: increasing pages)
      if (pg > prevPage) {
        if (pg - prevPage <= 20) {
          for (let p = prevPage + 1; p <= pg; p++) mSet.add(p);
        } else {
          mSet.add(pg);
        }
      } else if (pg === prevPage) {
        if (mSet.size === 0) mSet.add(pg);
      } else {
        // Rare backward revision/re-test inside the same Surah: never fill backward pages
        if (mSet.size === 0) mSet.add(pg);
      }
    } else if (sNum && prevSurah && sNum > prevSurah) {
      // Forward Surah progression (e.g., Al-Baqarah -> Aal-e-Imran)
      if (pg === prevPage) {
        mSet.add(pg);
      } else if (pg > prevPage && pg - prevPage <= 20) {
        for (let p = prevPage + 1; p <= pg; p++) mSet.add(p);
      } else {
        mSet.add(pg);
      }
    } else if (sNum && prevSurah && sNum < prevSurah) {
      // Reverse Surah progression (e.g., Al-Fath -> Muhammad -> Al-Ahqaf):
      // NEVER fill backward across unmemorized tail pages of the new Surah or already-done start pages of the previous Surah!
      const prevBounds = getSurahPageBounds(prevSurah);
      const curBounds = getSurahPageBounds(sNum);
      const gapDays = prevDate ? Math.round((Date.parse(dt) - Date.parse(prevDate)) / 86400000) : 999;

      // 1. If immediately adjacent reverse Surah within 14 days, credit any unlogged final page(s) of the completed previous Surah
      if (
        prevSurah - sNum === 1 &&
        gapDays <= 14 &&
        prevBounds &&
        prevBounds.last > prevPage &&
        prevBounds.last - prevPage <= 5
      ) {
        for (let p = prevPage + 1; p <= prevBounds.last; p++) mSet.add(p);
      }

      // 2. Credit forward from the start of the new Surah up to the reached page `pg`
      if (curBounds && pg >= curBounds.first && pg - curBounds.first <= 20) {
        for (let p = curBounds.first; p <= pg; p++) mSet.add(p);
      } else {
        mSet.add(pg);
      }
    } else {
      // Fallback when Surah number is missing: only credit forward deltas, never backward fill
      if (pg > prevPage && pg - prevPage <= 20) {
        for (let p = prevPage + 1; p <= pg; p++) mSet.add(p);
      } else if (pg !== prevPage || mSet.size === 0) {
        mSet.add(pg);
      }
    }

    prevPage = pg;
    prevSurah = sNum;
    prevDate = dt;
  }

  let total = 0;
  for (const mk of monthKeys) {
    const cnt = creditedPagesByMonth.get(mk).size;
    byMonth[mk] = cnt;
    total += cnt;
  }

  return { byMonth, total };
}

/**
 * Working-day schedule helper (Mon–Sat default, Sunday off; future-ready for per-student scheduled_days).
 */
const DEFAULT_SCHEDULE_DAYS = new Set(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
const JS_DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function getStudentScheduleSet(student) {
  const raw = String(student?.scheduled_days || "").trim();
  if (!raw) return DEFAULT_SCHEDULE_DAYS;
  const parts = raw
    .split(/[,\s]+/)
    .map((s) => s.trim().slice(0, 3))
    .map((s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ""))
    .filter((d) => JS_DAY_NAMES.includes(d));
  return parts.length > 0 ? new Set(parts) : DEFAULT_SCHEDULE_DAYS;
}

export function isScheduledWorkingDay(isoDate, student = null) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const dayName = JS_DAY_NAMES[jsDay];
  const sched = getStudentScheduleSet(student);
  return sched.has(dayName);
}

// ============================================================================
// JADEED VS PLANNED TAKHTEET COMPARATOR (Supports Legacy Streamlit, v2 & v3)
// ============================================================================
let _surahNameLookup = null;
function normSurahLookupKey(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/['’`\-_\s]+/g, "")
    .replace(/aa/g, "a")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u");
}

function resolveSurahNumberByName(name) {
  if (!name) return null;
  if (!_surahNameLookup) {
    _surahNameLookup = new Map();
    const meta = getQuranMetadata();
    for (const [numStr, info] of Object.entries(meta)) {
      const n = Number(numStr);
      _surahNameLookup.set(normSurahLookupKey(info.name_en), n);
      _surahNameLookup.set(String(info.name_en || "").toLowerCase().trim(), n);
    }
  }
  const rawLower = String(name).toLowerCase().trim();
  if (_surahNameLookup.has(rawLower)) return _surahNameLookup.get(rawLower);
  const norm = normSurahLookupKey(name);
  if (_surahNameLookup.has(norm)) return _surahNameLookup.get(norm);
  // Prefix fallback (e.g. "Al-Jumu'ah" vs "Al-Jumu'a")
  for (const [k, num] of _surahNameLookup.entries()) {
    if (k.length >= 4 && norm.length >= 4 && (k.startsWith(norm) || norm.startsWith(k))) {
      return num;
    }
  }
  return null;
}

/**
 * Parses a locked monthly Takhteet row (takhteet_daily.murajat_text_raw) across
 * legacy Streamlit JSON arrays, v2 Jadeed objects, and v3 3-track objects.
 * Returns { direction, days } or null if no Jadeed plan exists.
 */
export function parseLockedTakhteetPlan(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }
  if (!parsed) return null;

  // v3 explicit Jadeed-disabled plan
  if (!Array.isArray(parsed) && parsed.tracks && parsed.tracks.jadeed === false) {
    return null;
  }

  const rawRows = Array.isArray(parsed) ? parsed : parsed.days || parsed.rows || [];
  if (!Array.isArray(rawRows) || rawRows.length === 0) return null;

  const meta = getQuranMetadata();
  const days = [];
  for (const r of rawRows) {
    const date = String(r.date || r.Date || "").trim();
    if (!date) continue;
    const include = Boolean(r.include ?? r["Include?"] ?? true);
    const rawSurahName = String(r.surah_name || r.Surah || "").trim();
    const sNum = Number(r.surah_number) || resolveSurahNumberByName(rawSurahName) || null;
    const fromAyah = Number(r.from_ayah ?? r["From Ayah"]) || 0;
    const toAyah = Number(r.to_ayah ?? r["To Ayah"]) || 0;
    const rawPage = Number(r.page || r.Page) || null;
    const resolvedPage = sNum && toAyah > 0 ? resolveMushafPage(sNum, toAyah, rawPage) : rawPage;
    const surahName = rawSurahName || (sNum ? meta[String(sNum)]?.name_en || `Surah ${sNum}` : "");

    days.push({
      date,
      day: String(r.day || r.Day || "").trim(),
      include,
      surah_number: sNum,
      surah_name: surahName,
      page: resolvedPage,
      from_ayah: fromAyah,
      to_ayah: toAyah,
    });
  }

  const validWorkDays = days.filter((d) => d.include && d.surah_number && d.to_ayah > 0);
  if (validWorkDays.length === 0) return null;

  // Determine plan direction (explicit setting -> observed Surah transitions -> Surah >= 58 reverse default)
  let direction = !Array.isArray(parsed) ? parsed.settings?.jadeed?.direction || parsed.direction || "" : "";
  if (direction !== "forward" && direction !== "reverse") {
    let rev = 0;
    let fwd = 0;
    for (let i = 1; i < validWorkDays.length; i++) {
      const prevS = validWorkDays[i - 1].surah_number;
      const curS = validWorkDays[i].surah_number;
      if (curS < prevS) rev++;
      else if (curS > prevS) fwd++;
    }
    if (rev > fwd) direction = "reverse";
    else if (fwd > rev) direction = "forward";
    else direction = validWorkDays[0].surah_number >= 46 ? "reverse" : "forward";
  }

  return { direction, days };
}

/**
 * Compares Actual Jadeed entries against a student's locked Monthly Takhteet plan.
 * Accurately handles reverse (Juz 28-30: 114->1) and forward (Juz 1-27: 2->57)
 * Surah orderings — even when Mushaf page numbers jump backward on Surah change!
 *
 * @param {Object} params
 * @param {{ direction: string, days: Array }} params.plan - Parsed plan from parseLockedTakhteetPlan
 * @param {Array} params.jadeedEntries - Chronological Jadeed entries (including pre-month baseline!)
 * @param {string} params.asOfDate - ISO date (YYYY-MM-DD): today for current month, month-end for past months
 * @param {number} [params.toleranceAyahs=2] - Gentle +- ayah window treated as On Target
 */
export function evaluateJadeedVsTakhteet({ plan, jadeedEntries = [], asOfDate, toleranceAyahs = 2 }) {
  if (!plan || !Array.isArray(plan.days) || plan.days.length === 0) {
    return { summary: null, byDate: {} };
  }

  const direction = plan.direction === "forward" ? "forward" : "reverse";
  const workDays = plan.days
    .filter((d) => d.include && d.surah_number && d.to_ayah > 0)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (workDays.length === 0) return { summary: null, byDate: {} };

  // Build plan's ordered unique Surah sequence (handles custom Juz jumps cleanly)
  const surahOrderMap = new Map();
  for (const wd of workDays) {
    if (!surahOrderMap.has(wd.surah_number)) {
      surahOrderMap.set(wd.surah_number, surahOrderMap.size);
    }
  }

  const meta = getQuranMetadata();

  // Exact fractional Mushaf pages covered within a single Surah up to `ayahNum`
  const surahPagesStats = (surahNum, ayahNum) => {
    const sMeta = meta[String(surahNum)];
    if (!sMeta?.pages) return { covered: 0, total: 1 };
    const pageNums = Object.keys(sMeta.pages).map(Number).sort((a, b) => a - b);
    const total = pageNums.length;
    let covered = 0;
    for (const pg of pageNums) {
      const ayahs = sMeta.pages[String(pg)] || [];
      if (!ayahs.length) continue;
      const lastAy = ayahs[ayahs.length - 1];
      if (ayahNum >= lastAy) {
        covered += 1;
      } else if (ayahNum >= ayahs[0]) {
        const idx = ayahs.findIndex((a) => a >= ayahNum);
        covered += (idx >= 0 ? idx + 1 : 1) / ayahs.length;
        break;
      } else {
        break;
      }
    }
    return { covered, total };
  };

  // Exact signed Mushaf pages between `actual` and `target` along plan direction
  // (works cleanly even across Reverse Juz 28-30 Surah transitions where page numbers drop!)
  const computeSignedPageDelta = (actual, target) => {
    if (!actual || !target) return 0;
    const cmp = comparePos(actual, target);
    if (cmp === 0) return 0;

    if (actual.surah === target.surah) {
      const aStats = surahPagesStats(actual.surah, actual.ayah);
      const tStats = surahPagesStats(target.surah, target.ayah);
      return aStats.covered - tStats.covered;
    }

    // Order the two positions as (earlier -> later) along progression direction
    const sign = cmp > 0 ? 1 : -1;
    const earlier = sign > 0 ? target : actual;
    const later = sign > 0 ? actual : target;

    const eStats = surahPagesStats(earlier.surah, earlier.ayah);
    const lStats = surahPagesStats(later.surah, later.ayah);
    let pagesBetween = Math.max(0, eStats.total - eStats.covered) + lStats.covered;

    // Add full pages of any intermediate Surahs between earlier.surah and later.surah
    const step = direction === "reverse" ? -1 : 1;
    let s = earlier.surah + step;
    let guard = 0;
    while (s !== later.surah && s >= 1 && s <= 114 && guard < 114) {
      const sMeta = meta[String(s)];
      if (sMeta?.pages) pagesBetween += Object.keys(sMeta.pages).length;
      s += step;
      guard++;
    }
    // Cap absurd wrap jumps (e.g. Juz 30 -> Baqarah) cleanly using planned pages estimate
    if (guard >= 30) pagesBetween = Math.min(pagesBetween, 20);
    return sign * pagesBetween;
  };

  const roundHalf = (val, minAbs = 0.5) => {
    const r = Math.round(val * 2) / 2;
    if (r === 0 && val !== 0) return val > 0 ? minAbs : -minAbs;
    return r;
  };

  const comparePos = (actual, target) => {
    if (actual.surah === target.surah) {
      return actual.ayah - target.ayah;
    }
    const aIdx = surahOrderMap.get(actual.surah);
    const bIdx = surahOrderMap.get(target.surah);
    if (aIdx !== undefined && bIdx !== undefined) {
      return (aIdx - bIdx) * 1000;
    }
    return direction === "reverse"
      ? (target.surah - actual.surah) * 1000
      : (actual.surah - target.surah) * 1000;
  };

  // Normalize & sort actual Jadeed entries chronologically
  const sortedActuals = [...(jadeedEntries || [])]
    .map((e) => {
      const so = Array.isArray(e.surahs) ? e.surahs[0] : e.surahs;
      const sNum = Number(so?.number || e.surah_number || e.surah_id) || 0;
      const ay = Number(e.ayah_number ?? e.ayah) || 0;
      const pg = resolveMushafPage(sNum, ay, e.page_number ?? e.page);
      const sName = so?.name_en || e.surah_name || e.surah || meta[String(sNum)]?.name_en || `Surah ${sNum}`;
      return {
        date: String(e.activity_date || e.date || ""),
        created_at: String(e.created_at || ""),
        surah: sNum,
        surah_name: sName,
        ayah: ay,
        page: pg,
      };
    })
    .filter((e) => e.date && e.surah >= 1 && e.surah <= 114 && e.ayah >= 1)
    .sort((a, b) => (a.date !== b.date ? a.date.localeCompare(b.date) : a.created_at.localeCompare(b.created_at)));

  const latestActualUpTo = (iso) => {
    let best = null;
    for (const e of sortedActuals) {
      if (e.date <= iso) best = e;
      else break;
    }
    return best;
  };

  const gradeAgainstIdx = (actualPos, expectedIdx) => {
    const target = workDays[expectedIdx];
    const targetPos = { surah: target.surah_number, ayah: target.to_ayah };

    if (!actualPos) {
      // No Jadeed logged yet -> compute planned pages from Day 0 start to expectedIdx end
      const first = workDays[0];
      const startBeforeFirst = { surah: first.surah_number, ayah: Math.max(0, (first.from_ayah || 1) - 1) };
      const plannedPgs = Math.max(0.5, computeSignedPageDelta(targetPos, startBeforeFirst));
      return { status: "behind", delta_days: -(expectedIdx + 1), delta_pages: -roundHalf(plannedPgs) };
    }
    const cmpToday = comparePos(actualPos, targetPos);
    const rawPageDiff = computeSignedPageDelta(actualPos, targetPos);

    // Highest planned working day reached (within gentle toleranceAyahs)
    let reachedIdx = -1;
    for (let j = 0; j < workDays.length; j++) {
      const d = workDays[j];
      if (comparePos(actualPos, { surah: d.surah_number, ayah: d.to_ayah }) >= -toleranceAyahs) {
        reachedIdx = j;
      }
    }

    if (reachedIdx > expectedIdx) {
      return {
        status: "ahead",
        delta_days: reachedIdx - expectedIdx,
        delta_pages: Math.max(0.5, roundHalf(rawPageDiff)),
      };
    }
    if (cmpToday > toleranceAyahs) {
      return {
        status: "ahead",
        delta_days: 1,
        delta_pages: Math.max(0.5, roundHalf(rawPageDiff)),
      };
    }
    if (cmpToday >= -toleranceAyahs) {
      return { status: "on_target", delta_days: 0, delta_pages: 0 };
    }
    const behindDays = reachedIdx >= 0 ? reachedIdx - expectedIdx : -(expectedIdx + 1);
    return {
      status: "behind",
      delta_days: Math.min(-1, behindDays),
      delta_pages: Math.min(-0.5, roundHalf(rawPageDiff)),
    };
  };

  // Per-day map for Student USR table
  const byDate = {};
  workDays.forEach((wd, idx) => {
    const base = {
      surah: wd.surah_name,
      surah_number: wd.surah_number,
      page: wd.page,
      from_ayah: wd.from_ayah,
      to_ayah: wd.to_ayah,
    };
    if (wd.date > asOfDate) {
      byDate[wd.date] = { ...base, status: "upcoming", delta_days: 0, delta_pages: 0 };
    } else {
      const cumAct = latestActualUpTo(wd.date);
      const res = gradeAgainstIdx(cumAct, idx);
      byDate[wd.date] = { ...base, status: res.status, delta_days: res.delta_days, delta_pages: res.delta_pages };
    }
  });

  // Overall month-level summary as of asOfDate
  let asOfIdx = -1;
  for (let i = 0; i < workDays.length; i++) {
    if (workDays[i].date <= asOfDate) asOfIdx = i;
  }

  if (asOfIdx < 0) {
    const first = workDays[0];
    return {
      summary: {
        has_plan: true,
        status: "upcoming",
        delta_days: 0,
        delta_pages: 0,
        planned_days_so_far: 0,
        total_planned_days: workDays.length,
        planned_target: {
          date: first.date,
          surah: first.surah_name,
          page: first.page,
          from_ayah: first.from_ayah,
          to_ayah: first.to_ayah,
        },
        actual_latest: null,
      },
      byDate,
    };
  }

  const plannedNow = workDays[asOfIdx];
  const latestAct = latestActualUpTo(asOfDate);
  const overall = gradeAgainstIdx(latestAct, asOfIdx);

  return {
    summary: {
      has_plan: true,
      status: overall.status,
      delta_days: overall.delta_days,
      delta_pages: overall.delta_pages,
      planned_days_so_far: asOfIdx + 1,
      total_planned_days: workDays.length,
      planned_target: {
        date: plannedNow.date,
        surah: plannedNow.surah_name,
        page: plannedNow.page,
        from_ayah: plannedNow.from_ayah,
        to_ayah: plannedNow.to_ayah,
      },
      actual_latest: latestAct
        ? {
            date: latestAct.date,
            surah: latestAct.surah_name,
            page: latestAct.page,
            ayah: latestAct.ayah,
          }
        : null,
    },
    byDate,
  };
}

