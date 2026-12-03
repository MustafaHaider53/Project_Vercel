import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveMushafPage,
  getSurahLastAyah,
  inferStudentNizam,
  buildJadeedGuardContext,
  validateForwardJadeed,
  computeSegmentDeltaJadeedPages,
  orderMurajatSiparas,
  getSurahPageWeights,
  buildBalancedSurahChunks,
  parseLockedTakhteetPlan,
  evaluateJadeedVsTakhteet,
} from "../api/_lib/quran.js";

function entry(date, surah, ayah) {
  return {
    activity_date: date,
    surah_id: surah,
    page_number: resolveMushafPage(surah, ayah),
    ayah_number: ayah,
    surahs: { number: surah, name_en: `Surah ${surah}` },
  };
}

// ============================================================================
// 1. NEW NIZAM (Siparas 30->26 reverse: 114->46, then Siparas 1->25 forward: 2->45)
// ============================================================================
test("New Nizam: Sipara 30 reverse progression 114 -> 113 -> 78 allowed, backward blocked", () => {
  const hist = [entry("2026-11-01", 114, 6), entry("2026-11-02", 113, 5)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 112, newPage: resolveMushafPage(112, 4), newAyah: 4, historyEntries: hist }).allowed,
    true
  );
  // Cannot jump backward to 114 (already completed & reverse)
  const back = validateForwardJadeed({ newSurahNumber: 114, newPage: 604, newAyah: 1, historyEntries: hist });
  assert.equal(back.allowed, false);
});

test("New Nizam: Amatullah case — Al-Hadid (#57 A:29) -> Al-Waaqia (#56 A:9) allowed, then #56 -> #57 blocked", () => {
  const hist1 = [entry("2026-11-30", 57, 29)];
  const r1 = validateForwardJadeed({
    newSurahNumber: 56,
    newPage: resolveMushafPage(56, 9),
    newAyah: 9,
    historyEntries: hist1,
  });
  assert.equal(r1.allowed, true);

  // Once #56 is logged after #57, student is inferred as New Nizam -> returning to #57 or #58 is blocked!
  const hist2 = [...hist1, entry("2026-12-02", 56, 9)];
  assert.equal(inferStudentNizam(hist2), "new");
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 57, newPage: resolveMushafPage(57, 1), newAyah: 1, historyEntries: hist2 }).allowed,
    false
  );
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 58, newPage: resolveMushafPage(58, 1), newAyah: 1, historyEntries: hist2 }).allowed,
    false
  );
});

test("New Nizam: Malikulashter wrap — Al-Ahqaf (#46) -> Al-Baqarah (#2) -> Aal-i-Imraan (#3) allowed, #3 -> #2 blocked", () => {
  const hist = [entry("2026-08-10", 47, 38), entry("2026-08-15", 46, 35)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 2, newPage: resolveMushafPage(2, 12), newAyah: 12, historyEntries: hist }).allowed,
    true
  );
  const hist2 = [...hist, entry("2026-09-02", 2, 286), entry("2026-10-01", 3, 10)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 4, newPage: resolveMushafPage(4, 1), newAyah: 1, historyEntries: hist2 }).allowed,
    true
  );
  const back = validateForwardJadeed({ newSurahNumber: 2, newPage: resolveMushafPage(2, 5), newAyah: 5, historyEntries: hist2 });
  assert.equal(back.allowed, false);
});

// ============================================================================
// 2. OLD NIZAM (Sipara 30 reverse: 114->78, then Siparas 1->29 forward: 2->77)
// ============================================================================
test("Old Nizam: Sipara 30 -> Sipara 1 jump (#78 An-Naba -> #2 Al-Baqarah) allowed", () => {
  const hist = [entry("2026-05-01", 79, 46), entry("2026-05-10", 78, 40)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 2, newPage: resolveMushafPage(2, 5), newAyah: 5, historyEntries: hist }).allowed,
    true
  );
});

test("Old Nizam: Crossing into Sipara 26 (#45 -> #46 -> #47 -> #56 -> #57 -> #77) allowed, backward blocked", () => {
  const hist = [entry("2026-10-01", 45, 37), entry("2026-10-15", 46, 35)];
  assert.equal(inferStudentNizam(hist), "old");

  // #46 -> #47 MUST be allowed for Old Nizam!
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 47, newPage: resolveMushafPage(47, 5), newAyah: 5, historyEntries: hist }).allowed,
    true
  );

  // Moving forward to #56 then #57 allowed; going back to #46 or #45 blocked!
  const hist2 = [...hist, entry("2026-11-01", 47, 38), entry("2026-11-20", 56, 96)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 57, newPage: resolveMushafPage(57, 4), newAyah: 4, historyEntries: hist2 }).allowed,
    true
  );
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 55, newPage: resolveMushafPage(55, 1), newAyah: 1, historyEntries: hist2 }).allowed,
    false
  );
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 78, newPage: resolveMushafPage(78, 1), newAyah: 1, historyEntries: hist2 }).allowed,
    false
  );
});

test("Old Nizam: Brand-new student starting in Sipara 27 (#56 A:96 -> #57 A:5) allowed, then #57 -> #56 blocked", () => {
  const hist1 = [entry("2026-12-01", 56, 96)];
  assert.equal(inferStudentNizam(hist1), "unknown");
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 57, newPage: resolveMushafPage(57, 5), newAyah: 5, historyEntries: hist1 }).allowed,
    true
  );

  // Once #57 is logged after #56, student is inferred as Old Nizam -> going back to #55 or #56 is blocked!
  const hist2 = [...hist1, entry("2026-12-02", 57, 5)];
  assert.equal(inferStudentNizam(hist2), "old");
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 55, newPage: resolveMushafPage(55, 1), newAyah: 1, historyEntries: hist2 }).allowed,
    false
  );
});

// ============================================================================
// 3. PARTIAL SURAH RETURN, AL-FATIHAH ONBOARDING, SAME-SURAH STRICTNESS
// ============================================================================
test("Partial Surah return (Ruqaiyah/Tasneem): returning to higher ayah of unfinished Surah allowed, lower/equal blocked", () => {
  const hist = [entry("2026-10-02", 69, 30), entry("2026-10-30", 68, 4)];
  const ctx = buildJadeedGuardContext(hist);
  assert.equal(ctx.partial_max_ayah["69"], 30);
  assert.equal(ctx.completed_surahs.includes(69), false);

  // Finishing remaining ayahs (48 > 30) -> ALLOWED
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 69, newPage: resolveMushafPage(69, 48), newAyah: 48, historyEntries: hist }).allowed,
    true
  );
  // Repeating <= 30 -> BLOCKED
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 69, newPage: resolveMushafPage(69, 25), newAyah: 25, historyEntries: hist }).allowed,
    false
  );
});

test("Al-Fatihah (#1) onboarding jump to any Surah (Sakina: #1 -> #64) allowed", () => {
  const hist = [entry("2026-11-24", 1, 1)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 64, newPage: resolveMushafPage(64, 7), newAyah: 7, historyEntries: hist }).allowed,
    true
  );
});

test("Same Surah strict guard: backward page or equal/lower ayah blocked, admin override allowed", () => {
  const hist = [entry("2026-12-01", 58, 12)];
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 58, newPage: resolveMushafPage(58, 12), newAyah: 12, historyEntries: hist }).allowed,
    false
  );
  assert.equal(
    validateForwardJadeed({ newSurahNumber: 58, newPage: resolveMushafPage(58, 1), newAyah: 1, historyEntries: hist }).allowed,
    false
  );
  assert.equal(
    validateForwardJadeed({
      newSurahNumber: 58,
      newPage: resolveMushafPage(58, 1),
      newAyah: 1,
      historyEntries: hist,
      isAdmin: true,
      adminOverride: true,
    }).allowed,
    true
  );
});

// ============================================================================
// 4. SURAH-AWARE JADEED PAGE COUNTING (Kumail reverse = 9, Old Nizam forward exact)
// ============================================================================
test("Page counter: Kumail Kapasi reverse Surahs (48 -> 47 -> 46) counts exact 9 Nov pages (not 14)", () => {
  const kumail = [
    entry("2026-10-26", 48, 6),  // P:511 (Oct baseline)
    entry("2026-11-04", 48, 15), // P:512
    entry("2026-11-04", 48, 15), // P:512 duplicate
    entry("2026-11-06", 48, 17), // P:513
    entry("2026-11-11", 48, 29), // P:515 (fills 514, 515)
    entry("2026-11-13", 47, 3),  // P:507 (must NOT re-count 511!)
    entry("2026-11-20", 47, 34), // P:510 (fills 508, 509, 510)
    entry("2026-11-30", 46, 5),  // P:502 (must NOT count 503-506!)
  ];
  const res = computeSegmentDeltaJadeedPages(kumail, ["2026-11"]);
  assert.equal(res.byMonth["2026-11"], 9);
});

test("Page counter: Old Nizam forward Surahs (46 -> 47) counts exact forward pages", () => {
  const oldSt = [
    entry("2026-10-30", 46, 35), // P:506 baseline
    entry("2026-11-02", 47, 11), // P:507
    entry("2026-11-05", 47, 29), // P:509 (fills 508, 509)
    entry("2026-11-08", 47, 38), // P:510
  ];
  const res = computeSegmentDeltaJadeedPages(oldSt, ["2026-11"]);
  assert.equal(res.byMonth["2026-11"], 4);
});

// ============================================================================
// 5. MURAJAT NON-CONTIGUOUS SIPARA POOL ORDERING (New Nizam & Old Nizam)
// ============================================================================
test("Murajat pool: New Nizam order (30->26, then 1->25)", () => {
  assert.deepEqual(orderMurajatSiparas([1, 26, 27, 28, 29, 30], "new_nizam"), [30, 29, 28, 27, 26, 1]);
  assert.deepEqual(orderMurajatSiparas([3, 1, 2, 26, 30, 28, 27, 29], "new_nizam"), [30, 29, 28, 27, 26, 1, 2, 3]);
});

test("Murajat pool: Old Nizam order (30, then 1->29)", () => {
  assert.deepEqual(orderMurajatSiparas([4, 2, 1, 3, 30], "old_nizam"), [30, 1, 2, 3, 4]);
  assert.deepEqual(orderMurajatSiparas([27, 26, 1, 2, 30], "old_nizam"), [30, 1, 2, 26, 27]);
});

test("Murajat pool: Strict Reverse and Strict Forward", () => {
  assert.deepEqual(orderMurajatSiparas([1, 30, 26], "reverse"), [30, 26, 1]);
  assert.deepEqual(orderMurajatSiparas([1, 30, 26], "forward"), [1, 26, 30]);
});

// ============================================================================
// 6. TAKHTEET PACE EVALUATION (new_nizam wrap & reverse Surah transitions)
// ============================================================================
test("Takhteet evaluator: accurately computes page delta across reverse Surah boundary", () => {
  const planJson = JSON.stringify({
    version: 3,
    tracks: { murajat: false, juzulhali: false, jadeed: true },
    settings: { jadeed: { direction: "new_nizam" } },
    days: [
      { date: "2026-11-02", include: true, surah_number: 48, surah_name: "Al-Fath", page: 513, from_ayah: 1, to_ayah: 20 },
      { date: "2026-11-03", include: true, surah_number: 48, surah_name: "Al-Fath", page: 515, from_ayah: 21, to_ayah: 29 },
    ],
  });
  const plan = parseLockedTakhteetPlan(planJson);
  assert.ok(plan);
  const ev = evaluateJadeedVsTakhteet({
    plan,
    jadeedEntries: [entry("2026-11-03", 48, 15)], // P:512 vs planned P:515 -> behind ~3p
    asOfDate: "2026-11-03",
  });
  assert.equal(ev.summary.status, "behind");
  assert.ok(ev.summary.delta_pages < 0);
});

test("Surah last ayah lookup matches Mushaf metadata", () => {
  assert.equal(getSurahLastAyah(114), 6);
  assert.equal(getSurahLastAyah(57), 29);
  assert.equal(getSurahLastAyah(46), 35);
  assert.equal(getSurahLastAyah(2), 286);
});

// ============================================================================
// 7. BALANCED SURAH-WISE GROUPING (Mushaf-page equalized daily workload)
// ============================================================================
test("Balanced Surah grouping: Juz 30 (114->78) @ ~3p/day produces 8 equal days with zero loss/duplication", () => {
  const juz30 = Array.from({ length: 37 }, (_, i) => 114 - i);
  const chunks = buildBalancedSurahChunks(juz30, 3);
  assert.equal(chunks.length, 8);
  // Flattened surahs must equal exact juz30 order (no missing, no duplicates)
  assert.deepEqual(
    chunks.flatMap((c) => c.surahs),
    juz30
  );
  // First day packs more short surahs than last day (long surahs)
  assert.ok(chunks[0].surahs.length > chunks[chunks.length - 1].surahs.length);
  // Every day stays tightly balanced around 3 pages (2.2p .. 3.8p)
  for (const c of chunks) {
    assert.ok(c.pages >= 2.2 && c.pages <= 3.8, `Unbalanced day: ${JSON.stringify(c)}`);
  }
});

test("Balanced Surah grouping: Juz 30 @ ~5p/day (quarter sipara) produces 5 balanced days", () => {
  const juz30 = Array.from({ length: 37 }, (_, i) => 114 - i);
  const chunks = buildBalancedSurahChunks(juz30, 5);
  assert.equal(chunks.length, 5);
  assert.deepEqual(
    chunks.flatMap((c) => c.surahs),
    juz30
  );
  for (const c of chunks) {
    assert.ok(c.pages >= 4.0 && c.pages <= 5.5, `Unbalanced day at 5p: ${JSON.stringify(c)}`);
  }
});

test("Balanced Surah grouping: Long Surah heavier than target (Al-Mulk ~2.2p @ 1p target) gets its own day", () => {
  const weights = getSurahPageWeights();
  assert.ok(weights[114] < 0.5 && weights[67] > 2.0 && weights[2] > 45);
  const chunks = buildBalancedSurahChunks([69, 68, 67], 1);
  assert.equal(chunks.length, 3);
  assert.deepEqual(chunks.map((c) => c.surahs), [[69], [68], [67]]);
});

