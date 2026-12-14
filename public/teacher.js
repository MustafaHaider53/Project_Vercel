// Project Vercel — Ultra-Fast Mobile-First AMSB Teacher App (<45s Single-Scroll Tasmee + Mobile Monthly Takhteet)

const SIMPLE_TAJWEED = [
  { key: "irab", label: "I'rab" },
  { key: "ikhfa", label: "Ikhfa" },
  { key: "madd_lazim", label: "Mad" },
  { key: "iqlab", label: "Iqlab" },
];

const SIMPLE_MAKHARIJ = [
  { key: "makhraj_daad", ch: "ض" },
  { key: "makhraj_saad", ch: "ص" },
  { key: "makhraj_seen", ch: "س" },
  { key: "makhraj_thaa", ch: "ث" },
  { key: "makhraj_haa_weak", ch: "هـ" },
  { key: "makhraj_haa", ch: "ح" },
  { key: "makhraj_ain", ch: "ع" },
  { key: "makhraj_zaa_thick", ch: "ظ" },
  { key: "makhraj_taa_thick", ch: "ط" },
  { key: "makhraj_thaal", ch: "ذ" },
  { key: "makhraj_zaa", ch: "ز" },
  { key: "makhraj_kaaf", ch: "ك" },
  { key: "makhraj_qaaf", ch: "ق" },
];

const NO_JADEED_REASONS = [
  { key: "weak_hifz", label: "⚠️ Weak Hifz" },
  { key: "airab_mistakes", label: "🔤 Airab" },
  { key: "weak_murajat", label: "📖 Weak Murajat" },
  { key: "weak_juzulhali", label: "📑 Weak Juz'Hali" },
  { key: "time_exceeded", label: "⏱️ Other / Time" },
];

const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const state = {
  user: null,
  meta: null,
  today: "",
  students: [],
  surahs: [],
  quranMeta: null,
  activeStudent: null,
  activeTab: "tasmee", // 'tasmee' | 'takhteet'
  mukhayyamGroup: "all", // 'all' | 'pre' | 'main' (used ONLY on Mukhayyam URL)
  dayData: null,
  // Local mutable sessions for instant <5ms taps
  murajatCards: [],
  juzulhaliCard: null,
  noJadeedSelected: {},
  // Jadeed 2-column wheel picker state
  jadeedWheel: {
    surahOrder: [],
    surahNumber: 114,
    ayahNumber: 1,
    ayahs: [],
    ayahSurahRendered: null,
    surahLockUntil: 0,
    ayahLockUntil: 0,
  },
  // Serialized save queues prevent out-of-order race conditions
  saveChains: new Map(),
  // Planner state
  planner: {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    locked: false,
    paceMode: "pages",
    paceValue: 0.5,
    direction: "reverse",
    days: [],
    actuals: null,
    editingIdx: -1,
  },
};

const $ = (id) => document.getElementById(id);

function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let toastTimer = null;
function showToast(msg, type = "ok") {
  const el = $("toast");
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), type === "err" ? 9000 : 2800);
}

let audioCtx = null;
function tapFeedback() {
  const dot = $("tapPulse");
  dot.classList.add("show");
  setTimeout(() => dot.classList.remove("show"), 180);
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.04;
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.045);
  } catch {
    // Audio optional
  }
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// Keep screen awake during Tasmee on mobile phones
async function initWakeLock() {
  try {
    if ("wakeLock" in navigator) {
      await navigator.wakeLock.request("screen");
    }
  } catch {
    // Optional
  }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    initWakeLock();
    if (state.user && !state.activeStudent) {
      refreshStudentsList({ silent: true, minIntervalMs: 8000 });
    }
  }
});

// Recent students persistence
function getRecentIds() {
  try {
    return JSON.parse(localStorage.getItem("pv_recent_students") || "[]");
  } catch {
    return [];
  }
}
function pushRecentId(id) {
  const list = [id, ...getRecentIds().filter((x) => x !== id)].slice(0, 6);
  try {
    localStorage.setItem("pv_recent_students", JSON.stringify(list));
  } catch {}
}

// Serialized save queue per card key (eliminates rapid-click race conditions!)
function enqueueSave(key, fn) {
  const prev = state.saveChains.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  state.saveChains.set(key, next);
  return next;
}

function setSaveBadge(id, mode, text) {
  const el = $(id);
  if (!el) return;
  el.className = `save-badge ${mode}`;
  el.textContent = text;
}

// ============================================================================
// INIT & AUTH
// ============================================================================
async function boot() {
  try {
    const me = await api("/api/auth/me");
    state.meta = me.meta || {};
    state.today = me.today || new Date().toISOString().slice(0, 10);

    // If this Vercel deployment is configured as Admin USR Portal, go straight to /admin.html
    if (state.meta.app_mode === "admin") {
      window.location.replace("/admin.html");
      return;
    }

    $("progPill").textContent = state.meta.program_name || "Hifz";
    if (state.meta.program_color) {
      $("progPill").style.background = state.meta.program_color;
    }
    $("loginSubtitle").textContent = `MSB · ${state.meta.program_name || "Hifz Program"}`;

    if (!me.authenticated) {
      showView("login");
      return;
    }

    state.user = me.user;
    await onAuthenticated();
  } catch (err) {
    showView("login");
    showToast(err.message, "err");
  }
}

function showView(name) {
  $("viewLoading").classList.add("hidden");
  $("viewLogin").classList.toggle("hidden", name !== "login");
  $("viewPicker").classList.toggle("hidden", name !== "picker");
  $("viewStudent").classList.toggle("hidden", name !== "student");
}

async function onAuthenticated() {
  $("teacherChip").textContent = `👨‍🏫 ${state.user.teacher_name}`;
  $("teacherChip").classList.remove("hidden");
  $("logoutBtn").classList.remove("hidden");
  initWakeLock();

  // Load bootstrap + quran_metadata.json in parallel
  const [bootData, qMeta] = await Promise.all([
    api("/api/teacher/bootstrap"),
    state.quranMeta ? Promise.resolve(state.quranMeta) : fetch("/quran_metadata.json").then((r) => r.json()).then((d) => d.surahs),
  ]);

  state.students = bootData.students || [];
  state.surahs = bootData.surahs || [];
  state.today = bootData.today || state.today;
  if (bootData.meta) state.meta = bootData.meta;
  state.quranMeta = qMeta;
  state.mukhayyamGroup = state.meta?.enable_mukhayyam_split ? getSavedMukhayyamGroup() : "all";

  populateSurahDropdowns();
  populatePlannerMonthYear();
  renderStudentPicker();
  showView("picker");
}

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("loginSubmitBtn");
  const errBox = $("loginError");
  errBox.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Signing in…";
  try {
    const res = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: $("loginUser").value.trim(),
        password: $("loginPass").value,
      }),
    });
    state.user = res.user;
    await onAuthenticated();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.textContent = "Sign In";
  }
});

$("logoutBtn").addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST" }).catch(() => {});
  state.user = null;
  state.activeStudent = null;
  $("teacherChip").classList.add("hidden");
  $("logoutBtn").classList.add("hidden");
  showView("login");
});

// ============================================================================
// STUDENT PICKER (<5ms phonetic/spelling-tolerant search + live sync)
// ============================================================================
function normSearch(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/oo/g, "u")
    .replace(/ee/g, "i")
    .replace(/aa/g, "a")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

let lastStudentsRefreshAt = 0;
let studentsRefreshPromise = null;

async function refreshStudentsList({ silent = true, minIntervalMs = 0 } = {}) {
  if (!state.user) return;
  const now = Date.now();
  if (minIntervalMs && now - lastStudentsRefreshAt < minIntervalMs) return;
  if (studentsRefreshPromise) return studentsRefreshPromise;

  const btn = $("refreshStudentsBtn");
  if (!silent && btn) btn.disabled = true;

  studentsRefreshPromise = api("/api/teacher/students")
    .then((res) => {
      if (Array.isArray(res.students)) {
        state.students = res.students;
        lastStudentsRefreshAt = Date.now();
        if (state.activeStudent) {
          const updatedActive = state.students.find((s) => s.id === state.activeStudent.id);
          if (updatedActive) {
            state.activeStudent = updatedActive;
            renderActiveStudentMeta();
            renderHomeworkEmailStatus();
          }
        }
        renderStudentPicker($("studentSearch")?.value || "");
        if (!silent) showToast(`Synced ${state.students.length} students ✓`);
      }
    })
    .catch((err) => {
      if (!silent) showToast(err.message, "err");
    })
    .finally(() => {
      studentsRefreshPromise = null;
      if (!silent && btn) btn.disabled = false;
    });
  return studentsRefreshPromise;
}

function upsertLocalStudent(st) {
  const idx = state.students.findIndex((x) => x.id === st.id);
  if (idx >= 0) state.students[idx] = { ...state.students[idx], ...st };
  else state.students.push(st);
  state.students.sort((a, b) => a.full_name.localeCompare(b.full_name));
}

const MUKHAYYAM_GROUP_KEY = "pv_mukhayyam_group";

function getSavedMukhayyamGroup() {
  try {
    const v = localStorage.getItem(MUKHAYYAM_GROUP_KEY);
    return v === "pre" || v === "main" || v === "all" ? v : "all";
  } catch {
    return "all";
  }
}

function saveMukhayyamGroup(g) {
  try {
    localStorage.setItem(MUKHAYYAM_GROUP_KEY, g);
  } catch {
    // ignore storage errors
  }
}

function getMukhayyamGroup(st) {
  if (!state.meta?.enable_mukhayyam_split) return null;
  const cls = String(st?.class_name || "").trim();
  if (!cls) return null;
  // Class 5 (e.g. "Class 5-A", "5A", "5-A") = Pre-Mukhayyam; Class 6-9 = Main Mukhayyam
  if (/(?:^|\bclass\s*)5(?:\b|[-_\s]?[a-z]\b)/i.test(cls) || /^5[a-z]?$/i.test(cls)) {
    return "pre";
  }
  return "main";
}

function getMukhayyamGroupLabel(group) {
  if (group === "pre") return "Pre-Mukhayyam";
  if (group === "main") return "Main Mukhayyam";
  return "";
}

function getMukhayyamBadgeHtml(st) {
  const g = getMukhayyamGroup(st);
  if (g === "pre") return `<span class="badge badge-pre-mukh">Pre-Mukhayyam</span>`;
  if (g === "main") return `<span class="badge badge-main-mukh">Main Mukhayyam</span>`;
  return "";
}

function renderStudentPicker(query = "") {
  const splitEnabled = Boolean(state.meta?.enable_mukhayyam_split);
  const groupWrap = $("mukhayyamGroupWrap");

  if (splitEnabled && groupWrap) {
    let preCnt = 0;
    let mainCnt = 0;
    for (const s of state.students) {
      const g = getMukhayyamGroup(s);
      if (g === "pre") preCnt++;
      else if (g === "main") mainCnt++;
    }
    const tabs = [
      { id: "all", label: "All", cnt: state.students.length },
      { id: "pre", label: "Pre-Mukhayyam", cnt: preCnt },
      { id: "main", label: "Main Mukhayyam", cnt: mainCnt },
    ];
    groupWrap.classList.remove("hidden");
    groupWrap.innerHTML = tabs
      .map(
        (t) => `
          <button type="button" class="mukh-seg-btn${state.mukhayyamGroup === t.id ? " active" : ""}" data-mukh-group="${t.id}" role="tab" aria-selected="${state.mukhayyamGroup === t.id ? "true" : "false"}">
            <span class="mukh-seg-lbl">${esc(t.label)}</span>
            <span class="mukh-seg-cnt">${t.cnt}</span>
          </button>`
      )
      .join("");
  } else if (groupWrap) {
    groupWrap.classList.add("hidden");
    groupWrap.innerHTML = "";
    state.mukhayyamGroup = "all";
  }

  const groupPool =
    splitEnabled && state.mukhayyamGroup !== "all"
      ? state.students.filter((s) => getMukhayyamGroup(s) === state.mukhayyamGroup)
      : state.students;

  const rawQ = query.trim();
  const tokens = rawQ ? normSearch(rawQ).split(/\s+/).filter(Boolean) : [];
  const matches = tokens.length
    ? groupPool.filter((s) => {
        const gLabel = getMukhayyamGroupLabel(getMukhayyamGroup(s));
        const hay = normSearch(`${s.full_name} ${s.class_name || ""} ${s.its || ""} ${gLabel}`);
        return tokens.every((t) => hay.includes(t));
      })
    : groupPool;

  const limit = tokens.length ? 200 : 120;
  const shown = matches.slice(0, limit);
  const scopeLabel =
    splitEnabled && state.mukhayyamGroup !== "all"
      ? ` ${getMukhayyamGroupLabel(state.mukhayyamGroup)}`
      : "";
  $("studentCountNote").textContent =
    shown.length < matches.length
      ? `Showing ${shown.length} of ${matches.length}${scopeLabel} students — type name, class, or ITS to narrow`
      : `${matches.length} of ${groupPool.length}${scopeLabel} students`;

  // Recent chips (filtered by active Mukhayyam division when selected)
  const recents = getRecentIds()
    .map((id) => groupPool.find((s) => s.id === id))
    .filter(Boolean);
  if (recents.length && !rawQ) {
    $("recentStudentsWrap").classList.remove("hidden");
    $("recentStudentsChips").innerHTML = recents
      .map(
        (s) =>
          `<button type="button" class="chip" data-pick-id="${esc(s.id)}">${esc(s.full_name.split(" ").slice(0, 2).join(" "))}${s.class_name ? ` <span class="muted">(${esc(s.class_name.replace(/^Class\s*/i, ""))})</span>` : ""}</button>`
      )
      .join("");
  } else {
    $("recentStudentsWrap").classList.add("hidden");
  }

  $("studentList").innerHTML = shown.length
    ? shown
        .map(
          (s) => `
          <button type="button" class="student-row" data-pick-id="${esc(s.id)}">
            <div style="min-width:0;">
              <div style="font-weight:700;color:var(--ink);">${esc(s.full_name)}</div>
              <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:3px;">
                ${getMukhayyamBadgeHtml(s)}
                ${s.class_name ? `<span class="badge badge-class">${esc(s.class_name)}</span>` : ""}
                ${s.its ? `<span class="badge badge-its">ITS ${esc(s.its)}</span>` : ""}
                ${!s.email ? `<span class="badge badge-unsent">No Email</span>` : ""}
              </div>
            </div>
            <span style="color:var(--emerald);font-weight:800;font-size:16px;">›</span>
          </button>`
        )
        .join("")
    : `<div class="small muted" style="text-align:center;padding:18px 8px;">No student found${rawQ ? ` for "${esc(rawQ)}"` : ""}. Tap <b>🔄</b> to refresh or <b>+ Add</b>.</div>`;
}

$("studentSearch").addEventListener("input", (e) => renderStudentPicker(e.target.value));
$("refreshStudentsBtn").addEventListener("click", () => refreshStudentsList({ silent: false }));

document.addEventListener("click", (e) => {
  const mukhBtn = e.target.closest("[data-mukh-group]");
  if (mukhBtn) {
    state.mukhayyamGroup = mukhBtn.dataset.mukhGroup;
    saveMukhayyamGroup(state.mukhayyamGroup);
    renderStudentPicker($("studentSearch")?.value || "");
    return;
  }
  const pickBtn = e.target.closest("[data-pick-id]");
  if (pickBtn) {
    const st = state.students.find((s) => s.id === pickBtn.dataset.pickId);
    if (st) selectStudent(st);
  }
  const jumpBtn = e.target.closest("[data-jump]");
  if (jumpBtn) {
    const target = document.querySelector(jumpBtn.dataset.jump);
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const editEmailBtn = e.target.closest("[data-open-edit-student]");
  if (editEmailBtn && state.activeStudent) {
    openEditStudentModal(editEmailBtn.dataset.openEditStudent || "email");
  }
});

$("switchStudentBtn").addEventListener("click", () => {
  state.activeStudent = null;
  $("studentSearch").value = "";
  renderStudentPicker("");
  showView("picker");
  // Always sync latest students from DB so newly added students by other teachers show immediately!
  refreshStudentsList({ silent: true });
});

// Add Student Modal (with Same-Program & 4-Program ITS Restriction)
let pendingConflictStudent = null;

function resetAddStudentFeedback() {
  pendingConflictStudent = null;
  $("addStudentErr").classList.add("hidden");
  $("addStudentOpenWrap").classList.add("hidden");
  $("addStudentOverrideWrap").classList.add("hidden");
  $("addStudentOverride").checked = false;
}

$("openAddStudentBtn").addEventListener("click", () => {
  resetAddStudentFeedback();
  $("addStudentModal").classList.add("open");
  setTimeout(() => $("newStName").focus(), 60);
});
$("closeAddStudentBtn").addEventListener("click", () => $("addStudentModal").classList.remove("open"));
$("newStIts").addEventListener("input", () => {
  $("newStIts").value = $("newStIts").value.replace(/\D+/g, "").slice(0, 8);
  resetAddStudentFeedback();
});
$("newStName").addEventListener("input", resetAddStudentFeedback);

$("addStudentOpenExistingBtn").addEventListener("click", () => {
  if (!pendingConflictStudent) return;
  const st = pendingConflictStudent;
  upsertLocalStudent(st);
  renderStudentPicker($("studentSearch").value || "");
  $("addStudentForm").reset();
  resetAddStudentFeedback();
  $("addStudentModal").classList.remove("open");
  selectStudent(st);
});

$("addStudentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("addStudentSubmitBtn");
  const errBox = $("addStudentErr");
  errBox.classList.add("hidden");
  $("addStudentOpenWrap").classList.add("hidden");

  const itsClean = $("newStIts").value.replace(/\D+/g, "").trim();
  if (itsClean.length !== 8) {
    errBox.textContent = "Please enter a valid 8-digit ITS number.";
    errBox.classList.remove("hidden");
    return;
  }

  btn.disabled = true;
  btn.textContent = "Checking & Adding…";
  try {
    const res = await api("/api/teacher/students", {
      method: "POST",
      body: JSON.stringify({
        full_name: $("newStName").value.trim(),
        class_name: $("newStClass").value.trim(),
        its: itsClean,
        email: $("newStEmail").value.trim(),
        admin_override: Boolean($("addStudentOverride").checked),
      }),
    });
    const st = {
      id: res.student.id,
      full_name: res.student.full_name,
      class_name: res.student.class_name || $("newStClass").value.trim(),
      its: res.student.its || itsClean,
      email: res.student.email || $("newStEmail").value.trim().toLowerCase(),
    };
    upsertLocalStudent(st);
    lastStudentsRefreshAt = Date.now();
    renderStudentPicker("");
    $("addStudentForm").reset();
    resetAddStudentFeedback();
    $("addStudentModal").classList.remove("open");
    showToast(`Added ${st.full_name} ✓`);
    selectStudent(st);
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
    if (err.data?.existing_student) {
      pendingConflictStudent = err.data.existing_student;
      upsertLocalStudent(err.data.existing_student);
      renderStudentPicker($("studentSearch").value || "");
      $("addStudentOpenExistingBtn").textContent = `Open ${err.data.existing_student.full_name} →`;
      $("addStudentOpenWrap").classList.remove("hidden");
    }
    if (err.data?.can_override) {
      $("addStudentOverrideWrap").classList.remove("hidden");
    } else {
      $("addStudentOverrideWrap").classList.add("hidden");
      $("addStudentOverride").checked = false;
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "Add Student";
  }
});

// Edit Student Info Modal (Add / Update Email, Class, ITS in-app!)
function openEditStudentModal(focusField = "email") {
  const st = state.activeStudent;
  if (!st) return;
  const isAdmin = state.user?.role === "admin";
  $("editStStudentLabel").textContent = st.full_name;
  $("editStEmail").value = st.email || "";
  $("editStClass").value = st.class_name || "";
  $("editStIts").value = st.its || "";

  const hasValidIts = /^\d{8}$/.test(String(st.its || "").trim());
  const lockIts = hasValidIts && !isAdmin;
  $("editStIts").readOnly = lockIts;
  $("editStIts").style.opacity = lockIts ? "0.7" : "1";
  $("editStItsHint").textContent = lockIts
    ? "🔒 ITS is locked once set (contact Admin to change)."
    : "Enter 8-digit ITS if missing.";

  $("editStudentErr").classList.add("hidden");
  $("editStudentOverrideWrap").classList.add("hidden");
  $("editStudentOverride").checked = false;
  $("editStudentModal").classList.add("open");

  setTimeout(() => {
    if (focusField === "class") $("editStClass").focus();
    else if (focusField === "its" && !lockIts) $("editStIts").focus();
    else $("editStEmail").focus();
  }, 60);
}

$("editStudentBtn").addEventListener("click", () => openEditStudentModal("email"));
$("closeEditStudentBtn").addEventListener("click", () => $("editStudentModal").classList.remove("open"));
$("editStIts").addEventListener("input", () => {
  if (!$("editStIts").readOnly) {
    $("editStIts").value = $("editStIts").value.replace(/\D+/g, "").slice(0, 8);
  }
});

$("editStudentForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeStudent) return;
  const btn = $("editStudentSubmitBtn");
  const errBox = $("editStudentErr");
  errBox.classList.add("hidden");

  const payload = {
    student_id: state.activeStudent.id,
    email: $("editStEmail").value.trim(),
    class_name: $("editStClass").value.trim(),
    admin_override: Boolean($("editStudentOverride").checked),
  };
  if (!$("editStIts").readOnly) {
    payload.its = $("editStIts").value.replace(/\D+/g, "").trim();
  }

  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    const res = await api("/api/teacher/students", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    const updated = { ...state.activeStudent, ...res.student };
    state.activeStudent = updated;
    upsertLocalStudent(updated);
    renderActiveStudentMeta();
    renderHomeworkEmailStatus();
    $("editStudentModal").classList.remove("open");
    showToast(updated.email ? `Saved · ${updated.email}` : "Student details updated ✓");
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
    if (err.data?.can_override) {
      $("editStudentOverrideWrap").classList.remove("hidden");
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "💾 Save Details";
  }
});

function renderActiveStudentMeta() {
  const student = state.activeStudent;
  if (!student) return;
  $("activeStudentName").textContent = student.full_name;
  $("activeStudentMeta").innerHTML = [
    getMukhayyamBadgeHtml(student),
    student.class_name ? `<span class="badge badge-class">${esc(student.class_name)}</span>` : "",
    student.its ? `<span class="badge badge-its">ITS ${esc(student.its)}</span>` : "",
    student.email
      ? `<button type="button" class="badge badge-jadeed badge-btn" data-open-edit-student="email" title="Tap to edit email">✉️ ${esc(student.email)}</button>`
      : `<button type="button" class="badge badge-unsent badge-btn" data-open-edit-student="email">+ Add Parent Email</button>`,
  ].join("");
}

function renderHomeworkEmailStatus(errMsg = "") {
  const data = state.dayData;
  const st = state.activeStudent;
  if (!st) return;

  const sentBadge = data?.email_sent_today
    ? `<span class="badge badge-sent" style="margin-bottom:4px;">✓ Daily Email Sent Today</span>`
    : "";
  const addrHtml = st.email
    ? `<div class="hw-recipient-addr">${esc(st.email)}</div>`
    : `<div style="margin-top:3px;"><span class="badge badge-unsent">No email on file</span></div>`;
  const btnLbl = st.email ? "✏️ Edit Email" : "+ Add Email";
  const errHtml = errMsg
    ? `<div class="alert-box alert-error" style="word-break:break-word;margin-bottom:8px;">${esc(errMsg)}</div>`
    : "";

  $("hwEmailStatus").innerHTML = `
    <div class="hw-recipient-box">
      <div class="hw-recipient-info">
        ${sentBadge}
        <div class="hw-recipient-lbl">Parent Email</div>
        ${addrHtml}
      </div>
      <button type="button" class="hw-edit-email-btn" data-open-edit-student="email">${btnLbl}</button>
    </div>
    ${errHtml}`;
}

// ============================================================================
// ACTIVE STUDENT WORKSPACE
// ============================================================================
let studentDayLoadSeq = 0;

function resetStudentWorkspaceUI() {
  state.dayData = null;
  $("prevHwStrip").classList.add("hidden");
  $("prevHwStrip").innerHTML = "";
  $("mrTargetPill").classList.add("hidden");
  $("jhTargetPill").classList.add("hidden");
  $("jdTargetPill").classList.add("hidden");
  $("jdLatestInfo").textContent = "Loading last Jadeed…";
  $("jdGuardAlert").classList.add("hidden");
  $("jdGuardAlert").textContent = "";
  $("jdTodayList").innerHTML = "";
  $("jdLockedBanner").classList.add("hidden");
  $("jdLockedBanner").innerHTML = "";
  $("jdNoJadeedBanner").classList.add("hidden");
  $("jdNoJadeedBanner").innerHTML = "";
  $("jdFormWrap").classList.remove("hidden");
  $("saveJadeedBtn").disabled = true;
  $("hwMurajat").value = "";
  $("hwJuzulhali").value = "";
  $("hwJadeed").value = "";
  $("dayStatusBanner").classList.add("hidden");
  $("dayStatusBanner").innerHTML = "";
  $("tasmeeEntryContent").classList.remove("hidden");
}

async function selectStudent(student) {
  state.activeStudent = student;
  state.activeTab = "tasmee";
  pushRecentId(student.id);

  resetStudentWorkspaceUI();
  renderActiveStudentMeta();

  switchWorkspaceTab("tasmee");
  showView("student");
  window.scrollTo({ top: 0, behavior: "instant" });

  await loadStudentDay();
}

function switchWorkspaceTab(tab) {
  state.activeTab = tab;
  $("tabTasmee").classList.toggle("active", tab === "tasmee");
  $("tabTakhteet").classList.toggle("active", tab === "takhteet");
  $("panelTasmee").classList.toggle("hidden", tab !== "tasmee");
  $("panelTakhteet").classList.toggle("hidden", tab !== "takhteet");
  if (tab === "takhteet" && state.activeStudent) {
    loadPlannerMonth();
  } else if (tab === "tasmee" && state.activeStudent) {
    requestAnimationFrame(() => syncJadeedWheelScrolls(true));
  }
}

$("tabTasmee").addEventListener("click", () => switchWorkspaceTab("tasmee"));
$("tabTakhteet").addEventListener("click", () => switchWorkspaceTab("takhteet"));

async function loadStudentDay() {
  if (!state.activeStudent) return;
  const reqSeq = ++studentDayLoadSeq;
  const reqStudentId = state.activeStudent.id;
  setSaveBadge("mrSaveBadge", "saving", "Loading…");
  setSaveBadge("jhSaveBadge", "saving", "Loading…");
  setSaveBadge("jdSaveBadge", "saving", "Loading…");
  setSaveBadge("hwSaveBadge", "saving", "Loading…");

  try {
    const data = await api(`/api/teacher/student-day?student_id=${encodeURIComponent(reqStudentId)}`);
    // Discard stale out-of-order response if teacher already switched to another student
    if (reqSeq !== studentDayLoadSeq || state.activeStudent?.id !== reqStudentId) return;
    state.dayData = data;

    // Previous Homework Strip
    const phw = data.prev_homework;
    if (phw && (phw.murajat || phw.juzulhali || phw.jadeed)) {
      const bits = [];
      if (phw.murajat) bits.push(`<b>Mr:</b> ${esc(phw.murajat)}`);
      if (phw.juzulhali) bits.push(`<b>Jz:</b> ${esc(phw.juzulhali)}`);
      if (phw.jadeed) bits.push(`<b>Jd:</b> ${esc(phw.jadeed)}`);
      $("prevHwStrip").innerHTML = `📝 <b>Prev HW (${esc(phw.date)}):</b> ${bits.join(" · ")}`;
      $("prevHwStrip").classList.remove("hidden");
    } else {
      $("prevHwStrip").classList.add("hidden");
    }

    // Today's Takhteet Targets for Murajat & Juz'ul Hali (when Monthly Takhteet is locked)
    const tgts = data.today_takhteet_targets || {};
    if (tgts.murajat?.label) {
      $("mrTargetPill").textContent = `🎯 Today's Takhteet: ${tgts.murajat.label}`;
      $("mrTargetPill").classList.remove("hidden");
    } else {
      $("mrTargetPill").classList.add("hidden");
    }
    if (tgts.juzulhali?.label) {
      $("jhTargetPill").textContent = `🎯 Today's Takhteet: ${tgts.juzulhali.label}`;
      $("jhTargetPill").classList.remove("hidden");
    } else {
      $("jhTargetPill").classList.add("hidden");
    }

    // Build Murajat Cards (at least 1 active card ready to tap!)
    const plannedSipara = tgts.murajat?.siparas?.[0] || null;
    const defaultSipara = plannedSipara || data.recent_siparas?.[0] || 30;
    if (data.murajat.length > 0) {
      state.murajatCards = data.murajat.map((m) => ({
        session_id: m.id,
        sipara: Number(m.page_number) || defaultSipara,
        marks: m.marks,
        toggles: extractToggles(m.counts),
        drawerOpen: false,
      }));
    } else {
      state.murajatCards = [
        {
          session_id: null,
          sipara: defaultSipara,
          marks: null,
          toggles: {},
          drawerOpen: false,
        },
      ];
    }
    renderMurajatCards();
    setSaveBadge("mrSaveBadge", data.murajat.length ? "saved" : "idle", data.murajat.length ? "✓ Saved" : "Ready");

    // Build Juz'ul Hali Card (1 per day)
    const jh = data.juzulhali[0] || null;
    const plannedJhPages = tgts.juzulhali?.pages ? Math.max(1, Math.min(10, Number(tgts.juzulhali.pages))) : 1;
    state.juzulhaliCard = {
      session_id: jh?.id || null,
      pages: jh ? Math.max(1, Math.min(10, Number(jh.page_number) || 1)) : plannedJhPages,
      marks: jh ? jh.marks : null,
      toggles: extractToggles(jh?.counts),
      drawerOpen: false,
    };
    renderJuzulhaliCard();
    setSaveBadge("jhSaveBadge", jh ? "saved" : "idle", jh ? "✓ Saved" : "Ready");

    // Render Jadeed section
    renderJadeedSection();
    setSaveBadge("jdSaveBadge", data.jadeed.length || data.no_jadeed ? "saved" : "idle", data.jadeed.length ? "✓ Logged" : data.no_jadeed ? "No Jadeed" : "Ready");

    // Homework inputs
    $("hwMurajat").value = data.homework?.murajat || "";
    $("hwJuzulhali").value = data.homework?.juzulhali || "";
    $("hwJadeed").value = data.homework?.jadeed || "";
    renderHomeworkEmailStatus();
    setSaveBadge("hwSaveBadge", (data.homework?.murajat || data.homework?.juzulhali || data.homework?.jadeed) ? "saved" : "idle", (data.homework?.murajat || data.homework?.juzulhali || data.homework?.jadeed) ? "✓ Saved" : "Ready");

    // Special Day Status (Holiday / Uzur) lock state
    renderDayStatusUI();
  } catch (err) {
    if (reqSeq !== studentDayLoadSeq || state.activeStudent?.id !== reqStudentId) return;
    setSaveBadge("mrSaveBadge", "err", "Retry");
    setSaveBadge("jhSaveBadge", "err", "Retry");
    setSaveBadge("jdSaveBadge", "err", "Retry");
    setSaveBadge("hwSaveBadge", "err", "Retry");
    $("jdLatestInfo").innerHTML = `<span style="color:var(--danger);font-weight:700;">Could not load student data — check internet &amp; reopen student.</span>`;
    $("saveJadeedBtn").disabled = true;
    showToast(err.message, "err");
  }
}

function renderDayStatusUI() {
  const data = state.dayData;
  const ds = data?.day_status || null;
  const banner = $("dayStatusBanner");
  const entryWrap = $("tasmeeEntryContent");
  const footerWrap = $("dayStatusFooterWrap");
  const isAdmin = state.user?.role === "admin";

  if (ds) {
    const isHol = ds.status === "holiday";
    const title = isHol ? "🏖️ Marked Holiday Today" : "📝 Marked Uzur Today";
    const stName = state.activeStudent?.full_name || "student";
    const waText = encodeURIComponent(
      `Salaam Janab Mustafa Sabun, please undo today's ${ds.label} mark for ${stName}.`
    );
    entryWrap.classList.add("hidden");
    banner.innerHTML = `
      <div class="day-status-locked-card ${isHol ? "is-holiday" : "is-uzur"}">
        <div style="font-size:16px;font-weight:800;color:${isHol ? "#1d4ed8" : "#92400e"};">${title}</div>
        ${ds.reason ? `<div class="small" style="margin-top:4px;font-weight:700;color:var(--ink);">Note: ${esc(ds.reason)}</div>` : ""}
        <div class="small muted" style="margin-top:4px;line-height:1.45;">
          Tasmee entries are locked for today${ds.marked_by ? ` · Marked by <b>${esc(ds.marked_by)}</b>` : ""}.
        </div>
        ${
          isAdmin
            ? `<button type="button" id="undoDayStatusBtn" class="btn btn-danger-soft btn-sm" style="margin-top:12px;">↩️ Undo ${esc(ds.label)} &amp; Unlock Entries</button>`
            : `<div class="small" style="margin-top:10px;color:var(--ink);">Marked by mistake? Please contact:</div>
               <div class="admin-contact-card">
                 <div class="admin-contact-name">Janab Mustafa Sabun</div>
                 <div class="admin-contact-num">0313-2525352</div>
                 <div class="admin-contact-actions">
                   <button type="button" class="admin-contact-btn copy" data-copy-phone="03132525352">📋 Copy Number</button>
                   <a class="admin-contact-btn wa" href="https://wa.me/923132525352?text=${waText}" target="_blank" rel="noopener">💬 WhatsApp</a>
                   <a class="admin-contact-btn call" href="tel:03132525352">📞 Call</a>
                 </div>
               </div>`
        }
      </div>`;
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
    banner.innerHTML = "";
    entryWrap.classList.remove("hidden");
    // Hide Mark Uzur / Holiday trigger if student already has Tasmee entries today
    const hasTasmee = Boolean(
      (data?.murajat || []).length ||
      (data?.juzulhali || []).length ||
      (data?.jadeed || []).length
    );
    if (footerWrap) footerWrap.classList.toggle("hidden", hasTasmee);
  }
}

let selectedDayStatusChoice = null;

function openDayStatusModal() {
  selectedDayStatusChoice = null;
  $("dsStudentName").textContent = state.activeStudent?.full_name || "this student";
  $("dsReasonInput").value = "";
  $("dsModalErr").classList.add("hidden");
  document.querySelectorAll("[data-ds-pick]").forEach((b) => b.classList.remove("active"));
  const confirmBtn = $("confirmDayStatusBtn");
  confirmBtn.disabled = true;
  confirmBtn.textContent = "Select Uzur or Holiday above";
  $("dayStatusModal").classList.add("open");
}

$("openDayStatusBtn")?.addEventListener("click", openDayStatusModal);
$("closeDayStatusBtn")?.addEventListener("click", () => $("dayStatusModal").classList.remove("open"));
$("dayStatusModal")?.addEventListener("click", (e) => {
  if (e.target.id === "dayStatusModal") $("dayStatusModal").classList.remove("open");
});

document.addEventListener("click", async (e) => {
  const pickBtn = e.target.closest("[data-ds-pick]");
  if (pickBtn) {
    selectedDayStatusChoice = pickBtn.dataset.dsPick;
    document.querySelectorAll("[data-ds-pick]").forEach((b) => b.classList.toggle("active", b === pickBtn));
    const confirmBtn = $("confirmDayStatusBtn");
    confirmBtn.disabled = false;
    confirmBtn.textContent =
      selectedDayStatusChoice === "holiday" ? "🏖️ Confirm Holiday (Locks Today)" : "📝 Confirm Uzur (Locks Today)";
    return;
  }

  const undoBtn = e.target.closest("#undoDayStatusBtn");
  if (undoBtn) {
    if (!confirm("Undo Holiday / Uzur mark and unlock today's Tasmee entries?")) return;
    undoBtn.disabled = true;
    try {
      await api(
        `/api/teacher/day-status?student_id=${encodeURIComponent(state.activeStudent.id)}&activity_date=${encodeURIComponent(state.today)}`,
        { method: "DELETE" }
      );
      showToast("Unlocked for today ✓");
      await loadStudentDay();
    } catch (err) {
      showToast(err.message, "err");
      undoBtn.disabled = false;
    }
    return;
  }
});

$("confirmDayStatusBtn")?.addEventListener("click", async () => {
  if (!selectedDayStatusChoice || !state.activeStudent) return;
  const label = selectedDayStatusChoice === "holiday" ? "Holiday" : "Uzur";
  if (!confirm(`Mark ${state.activeStudent.full_name} as ${label} today?\n\nOnce marked, today's entries will be locked.`)) {
    return;
  }
  const btn = $("confirmDayStatusBtn");
  const errBox = $("dsModalErr");
  errBox.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    await api("/api/teacher/day-status", {
      method: "POST",
      body: JSON.stringify({
        student_id: state.activeStudent.id,
        status: selectedDayStatusChoice,
        reason: $("dsReasonInput").value.trim(),
        activity_date: state.today,
      }),
    });
    $("dayStatusModal").classList.remove("open");
    tapFeedback();
    showToast(`Marked ${label} today ✓`);
    await loadStudentDay();
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
    btn.disabled = false;
    btn.textContent =
      selectedDayStatusChoice === "holiday" ? "🏖️ Confirm Holiday (Locks Today)" : "📝 Confirm Uzur (Locks Today)";
  }
});

function extractToggles(counts) {
  const out = {};
  if (!counts) return out;
  for (const t of SIMPLE_TAJWEED) if (Number(counts[t.key]) > 0) out[t.key] = true;
  for (const m of SIMPLE_MAKHARIJ) if (Number(counts[m.key]) > 0) out[m.key] = true;
  return out;
}

function countActiveToggles(toggles) {
  return Object.values(toggles || {}).filter(Boolean).length;
}

function buildMistakesDrawerHtml(prefix, idx, toggles, isOpen) {
  const count = countActiveToggles(toggles);
  return `
    <button type="button" class="mistakes-toggle ${count > 0 ? "has-items" : ""}" data-toggle-drawer="${prefix}:${idx}">
      <span>${isOpen ? "▾" : "▸"} Tajweed & Makharij (${count} selected)</span>
      <span>${count > 0 ? "Active" : "Optional"}</span>
    </button>
    <div class="mistakes-drawer ${isOpen ? "" : "hidden"}">
      <div class="small muted" style="font-weight:700;margin-bottom:5px;">TAJWEED</div>
      <div class="tajweed-grid">
        ${SIMPLE_TAJWEED.map(
          (t) => `<button type="button" class="mistake-btn ${toggles[t.key] ? "active" : ""}" data-mistake="${prefix}:${idx}:${t.key}">${esc(t.label)}</button>`
        ).join("")}
      </div>
      <div class="small muted" style="font-weight:700;margin-bottom:5px;">MAKHARIJ</div>
      <div class="makharij-grid">
        ${SIMPLE_MAKHARIJ.map(
          (m) => `<button type="button" class="mistake-btn arabic ${toggles[m.key] ? "active" : ""}" data-mistake="${prefix}:${idx}:${m.key}">${esc(m.ch)}</button>`
        ).join("")}
      </div>
    </div>`;
}

// ============================================================================
// 1. MURAJAT RENDER & INSTANT SAVE
// ============================================================================
function renderMurajatCards() {
  const quickSiparas = [30, 29, 28, 27, 26];
  const marksVals = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

  $("murajatList").innerHTML = state.murajatCards
    .map((card, idx) => {
      const isOtherSipara = !quickSiparas.includes(card.sipara);
      const otherOptions = [
        `<option value="" ${!isOtherSipara ? "selected" : ""}>Other Sipara (25–1)…</option>`,
        ...Array.from({ length: 25 }, (_, i) => 25 - i).map(
          (n) => `<option value="${n}" ${card.sipara === n ? "selected" : ""}>Sipara ${n}</option>`
        ),
      ].join("");

      return `
        <div style="${idx > 0 ? "margin-top:12px;padding-top:12px;border-top:1.5px dashed var(--border);" : ""}">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;">
            <span class="small muted" style="font-weight:700;">SIPARA ${state.murajatCards.length > 1 ? `#${idx + 1}` : ""}${isOtherSipara ? ` · <b style="color:var(--emerald);">Sipara ${card.sipara}</b>` : ""}</span>
            ${card.session_id || state.murajatCards.length > 1 ? `<button type="button" class="btn btn-danger-soft btn-sm" data-del-mr="${idx}" style="min-height:28px;padding:2px 8px;font-size:11px;">🗑️ Remove</button>` : ""}
          </div>
          <div class="pages-grid" style="margin-top:0;margin-bottom:8px;">
            ${quickSiparas.map((n) => `<button type="button" class="pill-btn ${card.sipara === n ? "active" : ""}" data-mr-sipara="${idx}:${n}">${n}</button>`).join("")}
          </div>
          <select class="select" data-mr-sipara-sel="${idx}" style="min-height:36px;padding:5px 9px;font-size:12.5px;margin-bottom:6px;">${otherOptions}</select>
          <div class="small muted" style="font-weight:700;margin-top:6px;">MARKS (1 TAP)</div>
          <div class="marks-grid">
            ${marksVals
              .map(
                (v) =>
                  `<button type="button" class="pill-btn ${v === 0 ? "zero" : ""} ${card.marks === v ? "active" : ""}" data-mr-mark="${idx}:${v}">${v}</button>`
              )
              .join("")}
          </div>
          ${buildMistakesDrawerHtml("mr", idx, card.toggles, card.drawerOpen)}
        </div>`;
    })
    .join("");
}

function saveMurajatCard(idx) {
  const card = state.murajatCards[idx];
  if (!card || !state.activeStudent) return;
  setSaveBadge("mrSaveBadge", "saving", "Saving…");
  enqueueSave(`mr:${idx}`, async () => {
    try {
      const res = await api("/api/teacher/session", {
        method: "POST",
        body: JSON.stringify({
          student_id: state.activeStudent.id,
          mode: "murajat",
          session_id: card.session_id,
          page_number: card.sipara,
          marks: card.marks ?? 10,
          toggles: card.toggles,
          activity_date: state.today,
        }),
      });
      const wasUnsaved = !card.session_id;
      card.session_id = res.session.id;
      if (card.marks === null) card.marks = res.session.marks;
      if (wasUnsaved) renderMurajatCards();
      if ($("dayStatusFooterWrap")) $("dayStatusFooterWrap").classList.add("hidden");
      setSaveBadge("mrSaveBadge", "saved", "✓ Saved");
    } catch (err) {
      setSaveBadge("mrSaveBadge", "err", "Save failed");
      showToast(err.message, "err");
    }
  });
}

$("addMurajatBtn").addEventListener("click", () => {
  const used = new Set(state.murajatCards.map((c) => c.sipara));
  let nextSip = Math.max(1, (state.murajatCards[state.murajatCards.length - 1]?.sipara || 30) - 1);
  while (used.has(nextSip) && nextSip > 1) nextSip--;
  state.murajatCards.push({
    session_id: null,
    sipara: nextSip,
    marks: null,
    toggles: {},
    drawerOpen: false,
  });
  renderMurajatCards();
});

// ============================================================================
// 2. JUZ'UL HALI RENDER & INSTANT SAVE
// ============================================================================
function renderJuzulhaliCard() {
  const card = state.juzulhaliCard;
  if (!card) return;
  const pageVals = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const marksVals = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

  $("juzulhaliBody").innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
      <span class="small muted" style="font-weight:700;">PAGES RECITED (1 TAP)</span>
      ${card.session_id ? `<button type="button" class="btn btn-danger-soft btn-sm" id="delJhBtn" style="min-height:28px;padding:2px 8px;font-size:11px;">🗑️ Clear</button>` : ""}
    </div>
    <div class="pages-grid">
      ${pageVals
        .map((p) => `<button type="button" class="pill-btn ${card.pages === p ? "active" : ""}" data-jh-page="${p}">${p}</button>`)
        .join("")}
    </div>
    <div class="small muted" style="font-weight:700;margin-top:10px;">MARKS (1 TAP)</div>
    <div class="marks-grid">
      ${marksVals
        .map((v) => `<button type="button" class="pill-btn ${v === 0 ? "zero" : ""} ${card.marks === v ? "active" : ""}" data-jh-mark="${v}">${v}</button>`)
        .join("")}
    </div>
    ${buildMistakesDrawerHtml("jh", 0, card.toggles, card.drawerOpen)}
  `;
}

function saveJuzulhaliCard() {
  const card = state.juzulhaliCard;
  if (!card || !state.activeStudent) return;
  setSaveBadge("jhSaveBadge", "saving", "Saving…");
  enqueueSave("jh:0", async () => {
    try {
      const res = await api("/api/teacher/session", {
        method: "POST",
        body: JSON.stringify({
          student_id: state.activeStudent.id,
          mode: "juzulhali",
          session_id: card.session_id,
          page_number: card.pages,
          marks: card.marks ?? 10,
          toggles: card.toggles,
          activity_date: state.today,
        }),
      });
      const wasUnsaved = !card.session_id;
      card.session_id = res.session.id;
      if (card.marks === null) card.marks = res.session.marks;
      if (wasUnsaved) renderJuzulhaliCard();
      if ($("dayStatusFooterWrap")) $("dayStatusFooterWrap").classList.add("hidden");
      setSaveBadge("jhSaveBadge", "saved", "✓ Saved");
    } catch (err) {
      setSaveBadge("jhSaveBadge", "err", "Save failed");
      showToast(err.message, "err");
    }
  });
}

// Delegated listeners for Murajat & Juz'ul Hali taps
document.addEventListener("click", async (e) => {
  // Murajat Sipara chip
  const mrSip = e.target.closest("[data-mr-sipara]");
  if (mrSip) {
    const [idx, sip] = mrSip.dataset.mrSipara.split(":").map(Number);
    state.murajatCards[idx].sipara = sip;
    renderMurajatCards();
    if (state.murajatCards[idx].session_id || state.murajatCards[idx].marks !== null) {
      saveMurajatCard(idx);
    }
    return;
  }

  // Murajat Mark pill
  const mrMark = e.target.closest("[data-mr-mark]");
  if (mrMark) {
    const [idx, val] = mrMark.dataset.mrMark.split(":").map(Number);
    state.murajatCards[idx].marks = val;
    tapFeedback();
    renderMurajatCards();
    saveMurajatCard(idx);
    return;
  }

  // Delete Murajat session (saved or unsaved extra Sipara card)
  const delMr = e.target.closest("[data-del-mr]");
  if (delMr) {
    const idx = Number(delMr.dataset.delMr);
    const card = state.murajatCards[idx];
    if (!card) return;
    if (card.session_id) {
      try {
        await api(`/api/teacher/session?id=${encodeURIComponent(card.session_id)}`, { method: "DELETE" });
        if (state.murajatCards.length > 1) {
          state.murajatCards.splice(idx, 1);
        } else {
          card.session_id = null;
          card.marks = null;
          card.toggles = {};
        }
        renderMurajatCards();
        const anySaved = state.murajatCards.some((c) => c.session_id);
        setSaveBadge("mrSaveBadge", anySaved ? "saved" : "idle", anySaved ? "✓ Saved" : "Cleared");
        showToast("Murajat session removed");
      } catch (err) {
        showToast(err.message, "err");
      }
    } else if (state.murajatCards.length > 1) {
      state.murajatCards.splice(idx, 1);
      renderMurajatCards();
      showToast("Sipara removed");
    }
    return;
  }

  // Juz'ul Hali Page pill
  const jhPage = e.target.closest("[data-jh-page]");
  if (jhPage) {
    state.juzulhaliCard.pages = Number(jhPage.dataset.jhPage);
    tapFeedback();
    renderJuzulhaliCard();
    if (state.juzulhaliCard.session_id || state.juzulhaliCard.marks !== null) {
      saveJuzulhaliCard();
    }
    return;
  }

  // Juz'ul Hali Mark pill
  const jhMark = e.target.closest("[data-jh-mark]");
  if (jhMark) {
    state.juzulhaliCard.marks = Number(jhMark.dataset.jhMark);
    tapFeedback();
    renderJuzulhaliCard();
    saveJuzulhaliCard();
    return;
  }

  // Delete Juz'ul Hali
  if (e.target.closest("#delJhBtn")) {
    const sid = state.juzulhaliCard?.session_id;
    if (sid) {
      try {
        await api(`/api/teacher/session?id=${encodeURIComponent(sid)}`, { method: "DELETE" });
        state.juzulhaliCard = { session_id: null, pages: 1, marks: null, toggles: {}, drawerOpen: false };
        renderJuzulhaliCard();
        setSaveBadge("jhSaveBadge", "idle", "Cleared");
        showToast("Juz'ul Hali cleared");
      } catch (err) {
        showToast(err.message, "err");
      }
    }
    return;
  }

  // Toggle Mistakes drawer
  const drawerBtn = e.target.closest("[data-toggle-drawer]");
  if (drawerBtn) {
    const [prefix, idxStr] = drawerBtn.dataset.toggleDrawer.split(":");
    const idx = Number(idxStr);
    if (prefix === "mr") {
      state.murajatCards[idx].drawerOpen = !state.murajatCards[idx].drawerOpen;
      renderMurajatCards();
    } else {
      state.juzulhaliCard.drawerOpen = !state.juzulhaliCard.drawerOpen;
      renderJuzulhaliCard();
    }
    return;
  }

  // Mistake button toggle (TRUE 0 <-> 1 toggle including I'rab!)
  const mBtn = e.target.closest("[data-mistake]");
  if (mBtn) {
    const [prefix, idxStr, key] = mBtn.dataset.mistake.split(":");
    const idx = Number(idxStr);
    tapFeedback();
    if (prefix === "mr") {
      const card = state.murajatCards[idx];
      card.toggles[key] = !card.toggles[key];
      if (card.marks === null) card.marks = 10;
      renderMurajatCards();
      saveMurajatCard(idx);
    } else {
      const card = state.juzulhaliCard;
      card.toggles[key] = !card.toggles[key];
      if (card.marks === null) card.marks = 10;
      renderJuzulhaliCard();
      saveJuzulhaliCard();
    }
    return;
  }
});

document.addEventListener("change", (e) => {
  const sel = e.target.closest("[data-mr-sipara-sel]");
  if (sel) {
    const val = Number(sel.value);
    if (!val || val < 1 || val > 30) return;
    const idx = Number(sel.dataset.mrSiparaSel);
    state.murajatCards[idx].sipara = val;
    renderMurajatCards();
    if (state.murajatCards[idx].session_id || state.murajatCards[idx].marks !== null) {
      saveMurajatCard(idx);
    }
  }
});

// ============================================================================
// 3. JADEED (E-Learning 2-Column Wheel Picker + Auto-Page + Forward-Only Guard)
// ============================================================================
const WHEEL_ITEM_H = 36;

function shortArabicSurah(nameAr) {
  return String(nameAr || "").replace(/^سُ?ورَ?ةُ?\s+/u, "").trim();
}

function getSurahAyahList(surahNum) {
  const meta = state.quranMeta?.[String(surahNum)];
  if (!meta?.pages) return [1];
  const pages = Object.keys(meta.pages).map(Number).sort((a, b) => a - b);
  const ayahs = [];
  for (const pg of pages) {
    for (const a of meta.pages[String(pg)]) ayahs.push(a);
  }
  return ayahs.length ? ayahs : [1];
}

function resolveClientMushafPage(surahNum, ayahNum) {
  const meta = state.quranMeta?.[String(surahNum)];
  if (!meta?.pages) return null;
  const ay = Number(ayahNum);
  for (const [pgStr, ayahs] of Object.entries(meta.pages)) {
    if (ayahs.includes(ay)) return Number(pgStr);
  }
  const pages = Object.keys(meta.pages).map(Number).sort((a, b) => a - b);
  return pages[0] || null;
}

function markWheelActive(wheelEl, activeIdx) {
  if (!wheelEl) return;
  const prev = wheelEl.querySelector(".wheel-item.is-active");
  const next = wheelEl.children[activeIdx];
  if (prev === next) return;
  if (prev) {
    prev.classList.remove("is-active");
    prev.setAttribute("aria-selected", "false");
  }
  if (next) {
    next.classList.add("is-active");
    next.setAttribute("aria-selected", "true");
  }
}

function populateSurahDropdowns() {
  // Populate Tab 2 Monthly Takhteet Surah dropdowns (Jadeed + Murajat Surah-wise + Juz'ul Hali Surah-wise)
  const surahOptsFwd = state.surahs
    .map((s) => `<option value="${s.number}">${s.number}. ${esc(s.name_en)} (${esc(s.name_ar)})</option>`)
    .join("");
  $("planStartSurah").innerHTML = surahOptsFwd;

  const surahsRev = [...state.surahs].sort((a, b) => b.number - a.number);
  const surahOptsRev = surahsRev
    .map((s) => `<option value="${s.number}">${s.number}. ${esc(s.name_en)}</option>`)
    .join("");
  ["planMrFromSurah", "planMrToSurah", "planJhFromSurah", "planJhToSurah"].forEach((id) => {
    const el = $(id);
    if (el) el.innerHTML = surahOptsRev;
  });
  if ($("planMrFromSurah")) $("planMrFromSurah").value = "114";
  if ($("planMrToSurah")) $("planMrToSurah").value = "78";
  if ($("planJhFromSurah")) $("planJhFromSurah").value = "114";
  if ($("planJhToSurah")) $("planJhToSurah").value = "78";

  // Build Surah wheel ordered 114 (An-Naas) -> 1 (Al-Fatihah) for Hifz ergonomics
  state.jadeedWheel.surahOrder = surahsRev;
  $("jdSurahWheel").innerHTML = state.jadeedWheel.surahOrder
    .map(
      (s) => `
      <div class="wheel-item" role="option" aria-selected="false" data-wheel-surah="${s.number}">
        <span class="wheel-surah-en"><span class="wheel-surah-num">${s.number}</span>${esc(s.name_en)}</span>
        <span class="wheel-surah-ar">${esc(shortArabicSurah(s.name_ar))}</span>
      </div>`
    )
    .join("");
}

function renderJadeedAyahWheel(surahNum) {
  const sNum = Number(surahNum);
  if (state.jadeedWheel.ayahSurahRendered === sNum) return;
  const ayahs = getSurahAyahList(sNum);
  state.jadeedWheel.ayahs = ayahs;
  state.jadeedWheel.ayahSurahRendered = sNum;
  $("jdAyahWheel").innerHTML = ayahs
    .map(
      (a) => `<div class="wheel-item" role="option" aria-selected="false" data-wheel-ayah="${a}">${a}</div>`
    )
    .join("");
}

function updateJadeedWheelReadout() {
  const sNum = state.jadeedWheel.surahNumber;
  const ay = state.jadeedWheel.ayahNumber;
  const pg = resolveClientMushafPage(sNum, ay);

  $("jdAutoPagePill").textContent = pg ? `📄 P:${pg}` : "📄 P:—";
  checkClientForwardGuard();
}

function syncJadeedWheelScrolls(instant = true) {
  const w = state.jadeedWheel;
  const surahIdx = w.surahOrder.findIndex((s) => s.number === w.surahNumber);
  const ayahIdx = w.ayahs.indexOf(w.ayahNumber);
  const behavior = instant ? "instant" : "smooth";
  const lockMs = instant ? 120 : 340;

  if (surahIdx >= 0) {
    const sw = $("jdSurahWheel");
    w.surahLockUntil = Date.now() + lockMs;
    sw.scrollTo({ top: surahIdx * WHEEL_ITEM_H, behavior });
    markWheelActive(sw, surahIdx);
  }
  if (ayahIdx >= 0) {
    const aw = $("jdAyahWheel");
    w.ayahLockUntil = Date.now() + lockMs;
    aw.scrollTo({ top: ayahIdx * WHEEL_ITEM_H, behavior });
    markWheelActive(aw, ayahIdx);
  }
}

function setJadeedSelection(surahNum, ayahNum = 1, { instant = false } = {}) {
  const w = state.jadeedWheel;
  const sNum = Math.max(1, Math.min(114, Number(surahNum) || 114));
  renderJadeedAyahWheel(sNum);
  const ayahs = w.ayahs.length ? w.ayahs : [1];
  const minA = ayahs[0];
  const maxA = ayahs[ayahs.length - 1];
  const clampedAyah = Math.max(minA, Math.min(maxA, Number(ayahNum) || minA));

  w.surahNumber = sNum;
  w.ayahNumber = clampedAyah;
  syncJadeedWheelScrolls(instant);
  updateJadeedWheelReadout();
}

// Native scroll-snap wheel handlers (zero heavy libraries, 60 FPS on budget phones)
let surahWheelTimer = null;
function commitSurahWheelFromScroll() {
  const w = state.jadeedWheel;
  if (!w.surahOrder.length) return;
  const sw = $("jdSurahWheel");
  const idx = Math.max(0, Math.min(w.surahOrder.length - 1, Math.round(sw.scrollTop / WHEEL_ITEM_H)));
  const picked = w.surahOrder[idx];
  if (!picked) return;
  markWheelActive(sw, idx);
  if (picked.number !== w.surahNumber) {
    w.surahNumber = picked.number;
    renderJadeedAyahWheel(picked.number);
    w.ayahNumber = w.ayahs[0] || 1;
    const aw = $("jdAyahWheel");
    w.ayahLockUntil = Date.now() + 140;
    aw.scrollTo({ top: 0, behavior: "instant" });
    markWheelActive(aw, 0);
    updateJadeedWheelReadout();
  }
}

$("jdSurahWheel").addEventListener(
  "scroll",
  () => {
    const w = state.jadeedWheel;
    if (!w.surahOrder.length || Date.now() < w.surahLockUntil) return;
    const sw = $("jdSurahWheel");
    const idx = Math.max(0, Math.min(w.surahOrder.length - 1, Math.round(sw.scrollTop / WHEEL_ITEM_H)));
    markWheelActive(sw, idx);
    clearTimeout(surahWheelTimer);
    surahWheelTimer = setTimeout(commitSurahWheelFromScroll, 85);
  },
  { passive: true }
);
$("jdSurahWheel").addEventListener("scrollend", () => {
  if (Date.now() < state.jadeedWheel.surahLockUntil) return;
  clearTimeout(surahWheelTimer);
  commitSurahWheelFromScroll();
});

$("jdAyahWheel").addEventListener(
  "scroll",
  () => {
    const w = state.jadeedWheel;
    if (!w.ayahs.length || Date.now() < w.ayahLockUntil) return;
    const aw = $("jdAyahWheel");
    const idx = Math.max(0, Math.min(w.ayahs.length - 1, Math.round(aw.scrollTop / WHEEL_ITEM_H)));
    markWheelActive(aw, idx);
    const pickedAyah = w.ayahs[idx];
    if (pickedAyah !== undefined && pickedAyah !== w.ayahNumber) {
      w.ayahNumber = pickedAyah;
      updateJadeedWheelReadout();
    }
  },
  { passive: true }
);

// Damped slow-scroll controller for Jadeed wheels (mobile touch + desktop trackpad/wheel)
// Reduces sensitivity (~45% drag speed) and caps flick inertia to max ±3 rows so it never flies past.
function attachDampedWheel(el, { getMaxIndex, onCommit }) {
  const DRAG_DAMP = 0.45;
  const DEADZONE_PX = 6;
  const MAX_FLICK_ROWS = 3;

  let dragging = false;
  let moved = false;
  let startY = 0;
  let startTop = 0;
  let lastY = 0;
  let lastTs = 0;
  let velocity = 0; // px/ms in damped scroll space
  let snapRestoreTimer = null;

  function clampIdx(idx) {
    const maxIdx = Math.max(0, getMaxIndex());
    return Math.max(0, Math.min(maxIdx, idx));
  }

  el.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      clearTimeout(snapRestoreTimer);
      dragging = true;
      moved = false;
      startY = e.touches[0].clientY;
      lastY = startY;
      lastTs = performance.now();
      startTop = el.scrollTop;
      velocity = 0;
      el.style.scrollSnapType = "none";
    },
    { passive: true }
  );

  el.addEventListener(
    "touchmove",
    (e) => {
      if (!dragging || e.touches.length !== 1) return;
      const curY = e.touches[0].clientY;
      const dyTotal = startY - curY;
      if (!moved && Math.abs(dyTotal) < DEADZONE_PX) return;
      moved = true;
      e.preventDefault();

      const now = performance.now();
      const dt = Math.max(8, now - lastTs);
      const stepDelta = (lastY - curY) * DRAG_DAMP;
      velocity = velocity * 0.55 + (stepDelta / dt) * 0.45;
      lastY = curY;
      lastTs = now;

      const maxTop = Math.max(0, getMaxIndex()) * WHEEL_ITEM_H;
      el.scrollTop = Math.max(0, Math.min(maxTop, startTop + dyTotal * DRAG_DAMP));
    },
    { passive: false }
  );

  function finishTouch() {
    if (!dragging) return;
    dragging = false;
    if (!moved) {
      el.style.scrollSnapType = "";
      return;
    }
    const baseIdx = Math.round(el.scrollTop / WHEEL_ITEM_H);
    const stale = performance.now() - lastTs > 90;
    const flickRows = stale
      ? 0
      : Math.max(-MAX_FLICK_ROWS, Math.min(MAX_FLICK_ROWS, Math.round((velocity * 110) / WHEEL_ITEM_H)));
    const targetIdx = clampIdx(baseIdx + flickRows);
    el.scrollTo({ top: targetIdx * WHEEL_ITEM_H, behavior: "smooth" });
    snapRestoreTimer = setTimeout(() => {
      el.style.scrollSnapType = "";
      if (onCommit) onCommit(targetIdx);
    }, 220);
  }

  el.addEventListener("touchend", finishTouch, { passive: true });
  el.addEventListener("touchcancel", finishTouch, { passive: true });

  // Damped mouse wheel / trackpad (calm 1–2 row steps instead of hyper-sensitive jumps)
  let wheelAccum = 0;
  let wheelResetTimer = null;
  let wheelCommitTimer = null;
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      let dy = e.deltaY;
      if (e.deltaMode === 1) dy *= 24;
      else if (e.deltaMode === 2) dy *= 120;

      wheelAccum += dy * 0.36;
      clearTimeout(wheelResetTimer);
      wheelResetTimer = setTimeout(() => {
        wheelAccum = 0;
      }, 180);

      if (Math.abs(wheelAccum) < WHEEL_ITEM_H) return;
      const rawSteps = Math.trunc(wheelAccum / WHEEL_ITEM_H);
      const steps = Math.max(-2, Math.min(2, rawSteps));
      wheelAccum -= rawSteps * WHEEL_ITEM_H;

      const curIdx = Math.round(el.scrollTop / WHEEL_ITEM_H);
      const nextIdx = clampIdx(curIdx + steps);
      el.scrollTo({ top: nextIdx * WHEEL_ITEM_H, behavior: "smooth" });
      clearTimeout(wheelCommitTimer);
      wheelCommitTimer = setTimeout(() => {
        if (onCommit) onCommit(nextIdx);
      }, 180);
    },
    { passive: false }
  );
}

attachDampedWheel($("jdSurahWheel"), {
  getMaxIndex: () => state.jadeedWheel.surahOrder.length - 1,
  onCommit: () => commitSurahWheelFromScroll(),
});

attachDampedWheel($("jdAyahWheel"), {
  getMaxIndex: () => state.jadeedWheel.ayahs.length - 1,
  onCommit: (idx) => {
    const pickedAyah = state.jadeedWheel.ayahs[idx];
    if (pickedAyah !== undefined && pickedAyah !== state.jadeedWheel.ayahNumber) {
      state.jadeedWheel.ayahNumber = pickedAyah;
      updateJadeedWheelReadout();
    }
  },
});

// Tap any visible wheel row to smoothly snap it to center
$("jdSurahWheel").addEventListener("click", (e) => {
  const item = e.target.closest("[data-wheel-surah]");
  if (!item) return;
  const sNum = Number(item.dataset.wheelSurah);
  if (sNum !== state.jadeedWheel.surahNumber) {
    setJadeedSelection(sNum, 1, { instant: false });
  } else {
    syncJadeedWheelScrolls(false);
  }
});

$("jdAyahWheel").addEventListener("click", (e) => {
  const item = e.target.closest("[data-wheel-ayah]");
  if (!item) return;
  const ay = Number(item.dataset.wheelAyah);
  setJadeedSelection(state.jadeedWheel.surahNumber, ay, { instant: false });
});

// Quick Surah Jump Search (type name or # to leap instantly without spinning 100 rows)
function normSurahText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/['’\-_\s]+/g, "");
}

function renderSurahJumpMatches(query) {
  const box = $("jdJumpResults");
  const raw = String(query || "").trim();
  if (!raw) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  const qNorm = normSurahText(raw);
  const qLower = raw.toLowerCase();
  const matches = state.jadeedWheel.surahOrder
    .filter(
      (s) =>
        String(s.number) === raw ||
        String(s.number).startsWith(raw) ||
        s.name_en.toLowerCase().includes(qLower) ||
        normSurahText(s.name_en).includes(qNorm) ||
        String(s.name_ar || "").includes(raw)
    )
    .slice(0, 7);

  if (!matches.length) {
    box.innerHTML = `<div class="small muted" style="padding:9px 11px;">No matching Surah</div>`;
    box.classList.remove("hidden");
    return;
  }

  box.innerHTML = matches
    .map(
      (s) => `
      <button type="button" class="jd-jump-opt" data-jump-surah="${s.number}">
        <span><span class="wheel-surah-num">${s.number}</span>${esc(s.name_en)}</span>
        <span class="arabic" style="color:var(--emerald);font-size:15px;">${esc(shortArabicSurah(s.name_ar))}</span>
      </button>`
    )
    .join("");
  box.classList.remove("hidden");
}

$("jdSurahJump").addEventListener("input", (e) => renderSurahJumpMatches(e.target.value));
$("jdSurahJump").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    const first = $("jdJumpResults").querySelector("[data-jump-surah]");
    if (first) first.click();
  } else if (e.key === "Escape") {
    $("jdJumpResults").classList.add("hidden");
  }
});
document.addEventListener("click", (e) => {
  const opt = e.target.closest("[data-jump-surah]");
  if (opt) {
    const sNum = Number(opt.dataset.jumpSurah);
    $("jdSurahJump").value = "";
    $("jdJumpResults").classList.add("hidden");
    tapFeedback();
    setJadeedSelection(sNum, 1, { instant: false });
    return;
  }
  if (!e.target.closest(".jd-jump-wrap")) {
    $("jdJumpResults").classList.add("hidden");
  }
});

function renderMustafaContactCard(waMessage) {
  const waText = encodeURIComponent(waMessage);
  return `
    <div class="admin-contact-card">
      <div class="admin-contact-name">Janab Mustafa Sabun</div>
      <div class="admin-contact-num">0313-2525352</div>
      <div class="admin-contact-actions">
        <button type="button" class="admin-contact-btn copy" data-copy-phone="03132525352">📋 Copy Number</button>
        <a class="admin-contact-btn wa" href="https://wa.me/923132525352?text=${waText}" target="_blank" rel="noopener">💬 WhatsApp</a>
        <a class="admin-contact-btn call" href="tel:03132525352">📞 Call</a>
      </div>
    </div>`;
}

function renderJadeedGuardBox({ title, currentHtml, reasonHtml, mistakeNote, waMessage }) {
  return `
    <div style="font-weight:800;font-size:13.5px;margin-bottom:4px;">${title}</div>
    ${currentHtml ? `<div class="small" style="line-height:1.45;color:var(--ink);">${currentHtml}</div>` : ""}
    ${reasonHtml ? `<div class="small" style="margin-top:3px;line-height:1.45;color:var(--danger);font-weight:600;">${reasonHtml}</div>` : ""}
    <div class="small" style="margin-top:6px;line-height:1.45;color:var(--ink);">${mistakeNote}</div>
    ${renderMustafaContactCard(waMessage)}`;
}

function checkClientForwardGuard() {
  const alertEl = $("jdGuardAlert");
  const overrideWrap = $("jdAdminOverrideWrap");
  if (!state.dayData) {
    if (overrideWrap) overrideWrap.classList.add("hidden");
    $("saveJadeedBtn").disabled = true;
    return;
  }
  const latest = state.dayData?.latest_jadeed;

  if (!latest) {
    alertEl.classList.add("hidden");
    alertEl.innerHTML = "";
    if (overrideWrap) overrideWrap.classList.add("hidden");
    $("saveJadeedBtn").disabled = false;
    return;
  }

  const sNum = Number(state.jadeedWheel.surahNumber);
  const ay = Number(state.jadeedWheel.ayahNumber);
  const pg = Number(resolveClientMushafPage(sNum, ay));
  const lS = Number(latest.surah_number);
  const lP = Number(latest.page_number);
  const lA = Number(latest.ayah_number);
  const lDate = latest.activity_date ? ` (${esc(latest.activity_date)})` : "";
  const currentLabel = `<b>${esc(latest.surah_name)}</b> · Page <b>${lP}</b> · Ayah <b>${lA}</b>${lDate}`;
  const selectedName = getSurahDisplayName(sNum);

  const guard = state.dayData?.jadeed_guard || {};
  const inferredNizam = guard.inferred_nizam || "unknown";
  const completedSurahs = Array.isArray(guard.completed_surahs) ? guard.completed_surahs : [];
  const partialMaxAyah = guard.partial_max_ayah || {};

  let blockTitle = "";
  let blockDetail = "";

  if (sNum === lS) {
    if (pg < lP || ay <= lA) {
      blockTitle = ay === lA ? "⚠️ Repeat Jadeed Not Allowed" : "⚠️ Backward Jadeed Not Allowed";
      blockDetail =
        ay === lA
          ? `You selected <b>${esc(latest.surah_name)} · Ayah ${ay}</b> — which is the same Ayah already entered. Please select an Ayah after <b>${lA}</b>.`
          : `You selected <b>${esc(latest.surah_name)} · Ayah ${ay}</b> (Page ${pg}) — new Jadeed must move forward past Ayah <b>${lA}</b>.`;
    }
  } else if (lS === 1) {
    // Al-Fatihah onboarding never blocks
  } else if (completedSurahs.includes(sNum)) {
    blockTitle = "⚠️ Backward Surah Not Allowed";
    blockDetail = `<b>${esc(selectedName)} (#${sNum})</b> was already completed earlier — cannot go back to a completed Surah.`;
  } else if (partialMaxAyah[String(sNum)] !== undefined) {
    const prevMax = Number(partialMaxAyah[String(sNum)]) || 0;
    if (ay <= prevMax) {
      blockTitle = "⚠️ Backward Jadeed Not Allowed";
      blockDetail = `Student previously reached <b>${esc(selectedName)} · Ayah ${prevMax}</b> — you selected Ayah <b>${ay}</b>, which is not forward.`;
    }
  } else if (lS >= 78 && lS <= 114 && sNum > lS && sNum <= 114) {
    blockTitle = "⚠️ Backward Surah Not Allowed";
    blockDetail = `You selected <b>${esc(selectedName)} (#${sNum})</b> — cannot move backward from <b>${esc(latest.surah_name)} (#${lS})</b> in Sipara 30.`;
  } else if (lS >= 2 && lS <= 45 && sNum >= 2 && sNum < lS) {
    blockTitle = "⚠️ Backward Surah Not Allowed";
    blockDetail = `You selected <b>${esc(selectedName)} (#${sNum})</b> — cannot move backward from <b>${esc(latest.surah_name)} (#${lS})</b>.`;
  } else if (lS >= 46 && lS <= 77) {
    if (sNum >= 78 && sNum <= 114) {
      blockTitle = "⚠️ Backward Surah Not Allowed";
      blockDetail = `You selected <b>${esc(selectedName)} (#${sNum})</b> — cannot return to Sipara 30 after reaching <b>${esc(latest.surah_name)} (#${lS})</b>.`;
    } else if (inferredNizam === "new" && sNum > lS && sNum <= 77) {
      blockTitle = "⚠️ Backward Surah Not Allowed";
      blockDetail = `You selected <b>${esc(selectedName)} (#${sNum})</b> — cannot move backward from <b>${esc(latest.surah_name)} (#${lS})</b> (New Nizam).`;
    } else if (inferredNizam === "old" && sNum >= 2 && sNum < lS) {
      blockTitle = "⚠️ Backward Surah Not Allowed";
      blockDetail = `You selected <b>${esc(selectedName)} (#${sNum})</b> — cannot move backward from <b>${esc(latest.surah_name)} (#${lS})</b> (Old Nizam).`;
    }
  }

  if (blockDetail) {
    const stName = state.activeStudent?.full_name || "student";
    const stIts = state.activeStudent?.its ? ` (${state.activeStudent.its})` : "";
    alertEl.innerHTML = renderJadeedGuardBox({
      title: blockTitle,
      currentHtml: `Student is already on ${currentLabel}.`,
      reasonHtml: blockDetail,
      mistakeNote: "If the previous entry was a mistake, kindly contact:",
      waMessage: `Salaam Janab Mustafa Sabun, please rectify the Jadeed entry for ${stName}${stIts}. Current logged Jadeed is ${latest.surah_name} Page ${lP} Ayah ${lA}.`,
    });
    alertEl.classList.remove("hidden");
    if (overrideWrap) overrideWrap.classList.add("hidden");
    $("saveJadeedBtn").disabled = true;
    setSaveBadge("jdSaveBadge", "err", "Blocked");
  } else {
    alertEl.classList.add("hidden");
    alertEl.innerHTML = "";
    if (overrideWrap) overrideWrap.classList.add("hidden");
    $("saveJadeedBtn").disabled = false;
    const badgeEl = $("jdSaveBadge");
    if (badgeEl && badgeEl.textContent === "Blocked") {
      setSaveBadge("jdSaveBadge", "idle", "Ready");
    }
  }
}

$("jdAdminOverride").addEventListener("change", checkClientForwardGuard);

function renderJadeedSection() {
  const data = state.dayData;
  if (!data) return;

  // Target from locked Monthly Takhteet
  const tgt = data.today_takhteet_target;
  if (tgt && tgt.surah) {
    $("jdTargetPill").textContent = `🎯 Today's Takhteet: ${tgt.surah}${tgt.page ? ` · P:${tgt.page}` : ""}${tgt.to_ayah ? ` · A:${tgt.from_ayah || 1}–${tgt.to_ayah}` : ""}`;
    $("jdTargetPill").classList.remove("hidden");
  } else {
    $("jdTargetPill").classList.add("hidden");
  }

  // Latest Jadeed info + smart wheel pre-position to next forward Ayah (zero spinning!)
  const latest = data.latest_jadeed;
  let initSurah = 114;
  let initAyah = 1;
  if (latest) {
    $("jdLatestInfo").innerHTML = `Last Jadeed: <b>${esc(latest.surah_name)}</b> · Page <b>${latest.page_number}</b> · Ayah <b>${latest.ayah_number}</b> (${esc(latest.activity_date)})`;
    const lS = Number(latest.surah_number);
    const lA = Number(latest.ayah_number);
    const ayahs = getSurahAyahList(lS);
    const maxA = ayahs[ayahs.length - 1] || 1;
    if (lA < maxA) {
      initSurah = lS;
      initAyah = lA + 1;
    } else {
      // Finished the last ayah of previous Surah -> advance to next logical Surah Ayah 1 (respects Old vs New Nizam!)
      const nizam = data.jadeed_guard?.inferred_nizam || "unknown";
      if (lS >= 78 && lS <= 114) {
        initSurah = lS === 78 && nizam === "old" ? 2 : lS - 1;
      } else if (lS >= 46 && lS <= 77) {
        initSurah = nizam === "old" ? Math.min(77, lS + 1) : lS === 46 ? 2 : lS - 1;
      } else {
        initSurah = Math.min(114, lS + 1);
      }
      initAyah = 1;
    }
  } else {
    $("jdLatestInfo").textContent = "No previous Jadeed logged yet — starting fresh.";
  }

  $("jdSurahJump").value = "";
  $("jdJumpResults").classList.add("hidden");
  setJadeedSelection(initSurah, initAyah, { instant: true });
  requestAnimationFrame(() => syncJadeedWheelScrolls(true));

  // Today's logged entries (deletion disabled for all users including Burooj — must contact Janab Mustafa Sabun)
  const todayJadeed = data.jadeed || [];
  const hasTodayJadeed = todayJadeed.length > 0;

  $("jdTodayList").innerHTML = todayJadeed
    .map(
      (j) => `
      <div class="jadeed-entry-item">
        <div>
          <div style="font-weight:800;color:var(--emerald);">${esc(j.surah_name)} <span class="arabic" style="color:var(--muted);">(${esc(j.surah_ar)})</span></div>
          <div class="small muted">Page <b>${j.page_number}</b> · Ayah <b>${j.ayah_number}</b>${j.teacher_name ? ` · ${esc(j.teacher_name)}` : ""}</div>
        </div>
        <span class="badge badge-sent">✓ Logged</span>
      </div>`
    )
    .join("");

  // Strict 1-Jadeed-Per-Day Clean Saved UI (completely disables double Jadeed even for Burooj/Admin)
  const lockedEl = $("jdLockedBanner");
  const formWrap = $("jdFormWrap");
  if (hasTodayJadeed) {
    formWrap.classList.add("hidden");
    const stName = state.activeStudent?.full_name || "student";
    const stIts = state.activeStudent?.its ? ` (${state.activeStudent.its})` : "";
    const todayLatest = todayJadeed[todayJadeed.length - 1];
    const enteredSummary = todayLatest
      ? `<b>${esc(todayLatest.surah_name)}</b> · Page <b>${todayLatest.page_number}</b> · Ayah <b>${todayLatest.ayah_number}</b>${todayLatest.teacher_name ? ` (by ${esc(todayLatest.teacher_name)})` : ""}`
      : "today's entry";
    const waText = todayLatest
      ? `Salaam Janab Mustafa Sabun, today's Jadeed entry for ${stName}${stIts} (${todayLatest.surah_name} Page ${todayLatest.page_number} Ayah ${todayLatest.ayah_number}) was entered by mistake. Please rectify it.`
      : `Salaam Janab Mustafa Sabun, please rectify today's Jadeed entry for ${stName}${stIts}.`;
    lockedEl.innerHTML = `
      <div class="alert-box alert-ok" style="margin-top:8px;">
        <b>✅ Jadeed Already Entered for Today</b>
        <div class="small" style="margin-top:4px;line-height:1.45;color:var(--ink);">
          Today's Jadeed is already saved as ${enteredSummary}.
        </div>
        <div class="small" style="margin-top:3px;line-height:1.45;color:var(--muted);">
          Double Jadeed entry on the same day is not allowed. If this entry was a mistake, kindly contact:
        </div>
        ${renderMustafaContactCard(waText)}
      </div>`;
    lockedEl.classList.remove("hidden");
  } else {
    formWrap.classList.remove("hidden");
    lockedEl.classList.add("hidden");
    lockedEl.innerHTML = "";
  }

  // No Jadeed Banner
  if (data.no_jadeed) {
    const det = data.no_jadeed_details || {};
    const activeReasons = NO_JADEED_REASONS.filter((r) => det[r.key]).map((r) => r.label);
    $("jdNoJadeedBanner").innerHTML = `
      <div class="alert-box alert-warn" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
        <div>
          <b>No Jadeed Logged Today</b>
          ${activeReasons.length ? `<div class="small" style="margin-top:2px;">${esc(activeReasons.join(" · "))}</div>` : ""}
        </div>
        <button type="button" class="btn btn-subtle btn-sm" id="clearNoJadeedBtn">Clear</button>
      </div>`;
    $("jdNoJadeedBanner").classList.remove("hidden");
  } else {
    $("jdNoJadeedBanner").classList.add("hidden");
  }

  // Reason chips
  state.noJadeedSelected = {};
  renderNoJadeedChips();
}

function renderNoJadeedChips() {
  $("noJadeedReasonChips").innerHTML = NO_JADEED_REASONS.map(
    (r) => `<button type="button" class="chip ${state.noJadeedSelected[r.key] ? "active" : ""}" data-nj-reason="${r.key}">${esc(r.label)}</button>`
  ).join("");
}

$("toggleNoJadeedBtn").addEventListener("click", () => {
  $("noJadeedDrawer").classList.toggle("hidden");
});

document.addEventListener("click", async (e) => {
  const copyBtn = e.target.closest("[data-copy-phone]");
  if (copyBtn) {
    const phone = copyBtn.dataset.copyPhone || "03132525352";
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(phone);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = phone;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (ok) {
      const prev = copyBtn.textContent;
      copyBtn.textContent = "✓ Copied!";
      showToast(`Copied ${phone} ✓`);
      setTimeout(() => { copyBtn.textContent = prev; }, 1600);
    } else {
      showToast(`Janab Mustafa Sabun: ${phone}`);
    }
    return;
  }

  const njChip = e.target.closest("[data-nj-reason]");
  if (njChip) {
    const k = njChip.dataset.njReason;
    state.noJadeedSelected[k] = !state.noJadeedSelected[k];
    renderNoJadeedChips();
    return;
  }

  const delJd = e.target.closest("[data-del-jadeed]");
  if (delJd) {
    const id = delJd.dataset.delJadeed;
    setSaveBadge("jdSaveBadge", "saving", "Deleting…");
    try {
      await api(`/api/teacher/jadeed?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      showToast("Jadeed entry deleted");
      await loadStudentDay();
    } catch (err) {
      setSaveBadge("jdSaveBadge", "err", "Error");
      showToast(err.message, "err");
    }
    return;
  }

  if (e.target.closest("#jdAdminAddAnotherBtn")) {
    state.jadeedAdminAddingAnother = true;
    $("jdAdminOverride").checked = true;
    $("jdLockedBanner").classList.add("hidden");
    $("jdFormWrap").classList.remove("hidden");
    checkClientForwardGuard();
    requestAnimationFrame(() => syncJadeedWheelScrolls(true));
    return;
  }

  if (e.target.closest("#clearNoJadeedBtn")) {
    setSaveBadge("jdSaveBadge", "saving", "Clearing…");
    try {
      await api("/api/teacher/jadeed", {
        method: "POST",
        body: JSON.stringify({
          action: "clear_no_jadeed",
          student_id: state.activeStudent.id,
          activity_date: state.today,
        }),
      });
      if (state.dayData) {
        state.dayData.no_jadeed = false;
        state.dayData.no_jadeed_details = null;
      }
      renderJadeedSection();
      setSaveBadge("jdSaveBadge", "idle", "Ready");
      showToast("No Jadeed cleared");
    } catch (err) {
      setSaveBadge("jdSaveBadge", "err", "Error");
      showToast(err.message, "err");
    }
  }
});

$("saveJadeedBtn").addEventListener("click", async () => {
  const btn = $("saveJadeedBtn");
  btn.disabled = true;
  let savedOk = false;
  let serverErrorShown = false;
  setSaveBadge("jdSaveBadge", "saving", "Saving…");
  try {
    const surahNumber = Number(state.jadeedWheel.surahNumber);
    const ayahNumber = Number(state.jadeedWheel.ayahNumber);
    const autoPage = resolveClientMushafPage(surahNumber, ayahNumber);
    const res = await api("/api/teacher/jadeed", {
      method: "POST",
      body: JSON.stringify({
        action: "add",
        student_id: state.activeStudent.id,
        surah_number: surahNumber,
        ayah_number: ayahNumber,
        page_number: autoPage,
        activity_date: state.today,
      }),
    });
    savedOk = true;
    tapFeedback();
    showToast(`Jadeed saved ✓ (P:${autoPage} · A:${ayahNumber})`);
    $("noJadeedDrawer").classList.add("hidden");
    // Apply saved entry directly to local state (avoids redundant 9-query loadStudentDay reload!)
    if (state.dayData && res?.entry) {
      const ent = res.entry;
      state.dayData.jadeed = [...(state.dayData.jadeed || []), ent];
      state.dayData.latest_jadeed = {
        id: ent.id,
        activity_date: ent.activity_date,
        surah_id: ent.surah_id,
        surah_number: Number(ent.surah_number),
        surah_name: ent.surah_name,
        page_number: Number(ent.page_number),
        ayah_number: Number(ent.ayah_number),
      };
      state.dayData.no_jadeed = false;
      state.dayData.no_jadeed_details = null;
      renderJadeedSection();
      setSaveBadge("jdSaveBadge", "saved", "✓ Logged");
      renderDayStatusUI();
    } else {
      await loadStudentDay();
    }
  } catch (err) {
    serverErrorShown = true;
    setSaveBadge("jdSaveBadge", "err", "Blocked");
    const rawMsg = String(err.message || "Jadeed entry was blocked.");
    const isDup = /already been entered|already entered|double entry/i.test(rawMsg);
    const stName = state.activeStudent?.full_name || "student";
    const stIts = state.activeStudent?.its ? ` (${state.activeStudent.its})` : "";
    const cleanReason = rawMsg.replace(/\s*(?:If .*?mistake,?\s*)?Kindly contact Janab Mustafa Sabun[^.]*\.?/i, "").trim();
    $("jdGuardAlert").innerHTML = renderJadeedGuardBox({
      title: isDup ? "⚠️ Double Jadeed Entry Not Allowed" : "⚠️ Jadeed Entry Blocked",
      currentHtml: "",
      reasonHtml: esc(cleanReason || rawMsg),
      mistakeNote: isDup
        ? "If today's entry was a mistake, kindly contact:"
        : "If the previous entry was a mistake, kindly contact:",
      waMessage: `Salaam Janab Mustafa Sabun, please rectify the Jadeed entry for ${stName}${stIts}. (${cleanReason || rawMsg})`,
    });
    $("jdGuardAlert").classList.remove("hidden");
    showToast(rawMsg, "err");
  } finally {
    btn.disabled = false;
    if (!savedOk && !serverErrorShown) {
      checkClientForwardGuard();
    }
  }
});

$("confirmNoJadeedBtn").addEventListener("click", async () => {
  const btn = $("confirmNoJadeedBtn");
  btn.disabled = true;
  setSaveBadge("jdSaveBadge", "saving", "Saving…");
  try {
    const reasonsSnapshot = { ...state.noJadeedSelected };
    await api("/api/teacher/jadeed", {
      method: "POST",
      body: JSON.stringify({
        action: "no_jadeed",
        student_id: state.activeStudent.id,
        reasons: reasonsSnapshot,
        activity_date: state.today,
      }),
    });
    $("noJadeedDrawer").classList.add("hidden");
    if (state.dayData) {
      state.dayData.no_jadeed = true;
      state.dayData.no_jadeed_details = { no_jadeed: true, ...reasonsSnapshot };
      renderJadeedSection();
      setSaveBadge("jdSaveBadge", "saved", "No Jadeed");
    } else {
      await loadStudentDay();
    }
    showToast("Marked No Jadeed today");
  } catch (err) {
    setSaveBadge("jdSaveBadge", "err", "Error");
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

// ============================================================================
// 4. HOMEWORK & DAILY EMAIL
// ============================================================================
async function saveHomeworkOnly() {
  setSaveBadge("hwSaveBadge", "saving", "Saving…");
  await api("/api/teacher/homework", {
    method: "POST",
    body: JSON.stringify({
      student_id: state.activeStudent.id,
      murajat: $("hwMurajat").value.trim(),
      juzulhali: $("hwJuzulhali").value.trim(),
      jadeed: $("hwJadeed").value.trim(),
      activity_date: state.today,
    }),
  });
  setSaveBadge("hwSaveBadge", "saved", "✓ Saved");
}

$("saveHwOnlyBtn").addEventListener("click", async () => {
  const btn = $("saveHwOnlyBtn");
  btn.disabled = true;
  try {
    await saveHomeworkOnly();
    showToast("Homework saved ✓");
  } catch (err) {
    setSaveBadge("hwSaveBadge", "err", "Error");
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

$("saveAndEmailBtn").addEventListener("click", async () => {
  const st = state.activeStudent;
  if (state.dayData?.email_sent_today && st?.email) {
    if (!confirm(`Daily email was already sent today to ${st.email}. Send again?`)) return;
  }
  const btn = $("saveAndEmailBtn");
  btn.disabled = true;
  btn.textContent = "Saving & Sending Email…";
  setSaveBadge("hwSaveBadge", "saving", "Saving…");
  try {
    const hwPayload = {
      murajat: $("hwMurajat").value.trim(),
      juzulhali: $("hwJuzulhali").value.trim(),
      jadeed: $("hwJadeed").value.trim(),
    };
    // Combined single request: saves Homework + sends Email in parallel on the server!
    const res = await api("/api/teacher/send-email", {
      method: "POST",
      body: JSON.stringify({
        student_id: state.activeStudent.id,
        activity_date: state.today,
        homework: hwPayload,
      }),
    });
    setSaveBadge("hwSaveBadge", "saved", "✓ Saved");
    if (state.dayData) {
      state.dayData.homework = hwPayload;
      state.dayData.email_sent_today = true;
    }
    renderHomeworkEmailStatus();
    showToast(res.message);
  } catch (err) {
    setSaveBadge("hwSaveBadge", "err", "Error");
    renderHomeworkEmailStatus(err.message);
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "✉️ Save & Send Daily Email";
  }
});

// ============================================================================
// TAB 2: UNIFIED MONTHLY TAKHTEET (Murajat + Juz'ul Hali + Jadeed Generator)
// ============================================================================
function populatePlannerMonthYear() {
  const [yNow, mNow] = (state.today || "2026-11-01").split("-").map(Number);
  state.planner.year = yNow;
  state.planner.month = mNow;

  $("planMonth").innerHTML = MONTHS_LONG.map(
    (name, idx) => `<option value="${idx + 1}" ${idx + 1 === mNow ? "selected" : ""}>${name}</option>`
  ).join("");
  const years = [yNow - 1, yNow, yNow + 1];
  $("planYear").innerHTML = years.map((y) => `<option value="${y}" ${y === yNow ? "selected" : ""}>${y}</option>`).join("");

  // Populate Sipara 30 -> 1 dropdown for Juz'ul Hali + 30-Sipara tap grid for Murajat
  const sipOpts = Array.from({ length: 30 }, (_, i) => 30 - i)
    .map((n) => `<option value="${n}">Sipara ${n}</option>`)
    .join("");
  $("planJhSipara").innerHTML = `<option value="">None (Pages only)</option>${sipOpts}`;
  renderMrSiparaGrid();
}

const MR_GRID_ORDER = [
  30, 29, 28, 27, 26,
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
];

function orderMurajatSiparas(siparas, direction = "new_nizam") {
  const unique = [
    ...new Set(
      (Array.isArray(siparas) ? siparas : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 30)
    ),
  ];
  if (unique.length === 0) return [30];
  if (direction === "forward") return unique.sort((a, b) => a - b);
  if (direction === "reverse") return unique.sort((a, b) => b - a);
  if (direction === "old_nizam") {
    const has30 = unique.includes(30);
    const rest = unique.filter((n) => n !== 30).sort((a, b) => a - b);
    return has30 ? [30, ...rest] : rest;
  }
  const top = unique.filter((n) => n >= 26).sort((a, b) => b - a);
  const low = unique.filter((n) => n <= 25).sort((a, b) => a - b);
  return [...top, ...low];
}

function renderMrSiparaGrid() {
  const grid = $("mrSiparaGrid");
  if (!grid) return;
  const selected = new Set(Array.isArray(state.planner.mrSiparas) ? state.planner.mrSiparas : [30, 29, 28]);
  grid.innerHTML = MR_GRID_ORDER.map((n) => {
    const cls = ["sipara-grid-btn", n >= 26 ? "top5" : "", selected.has(n) ? "active" : ""].filter(Boolean).join(" ");
    return `<button type="button" class="${cls}" data-plan-mr-sipara="${n}" aria-pressed="${selected.has(n)}">${n}</button>`;
  }).join("");
  updateMrSiparaPreview();
}

function updateMrSiparaPreview() {
  const el = $("mrSiparaPreview");
  if (!el) return;
  const raw = Array.isArray(state.planner.mrSiparas) ? state.planner.mrSiparas : [];
  if (!raw.length) {
    el.textContent = "Tap at least 1 Sipara above (defaults to Sipara 30)";
    return;
  }
  const dir = $("planMrDirection")?.value || state.planner.mrDirection || "new_nizam";
  const ordered = orderMurajatSiparas(raw, dir);
  const shown = ordered.length > 12 ? `${ordered.slice(0, 10).join(" → ")} → … → ${ordered[ordered.length - 1]}` : ordered.join(" → ");
  el.textContent = `Selected (${ordered.length}): ${shown}`;
}

function switchPlannerSettingsTab(tab) {
  state.planner.activeSettingsTab = tab;
  $("setTabMr").classList.toggle("active", tab === "murajat");
  $("setTabJh").classList.toggle("active", tab === "juzulhali");
  $("setTabJd").classList.toggle("active", tab === "jadeed");
  $("setPanelMr").classList.toggle("hidden", tab !== "murajat");
  $("setPanelJh").classList.toggle("hidden", tab !== "juzulhali");
  $("setPanelJd").classList.toggle("hidden", tab !== "jadeed");
}

function syncMrModeInputs() {
  const m = state.planner.mrMode || "sipara";
  $("mrSiparaWrap")?.classList.toggle("hidden", m !== "sipara");
  $("mrSurahWrap")?.classList.toggle("hidden", m !== "surah");
  syncMrSurahGroupUI();
}

function syncMrSurahGroupUI() {
  const grp = state.planner.mrSurahGroup || "balanced";
  $("mrSurahBalancedWrap")?.classList.toggle("hidden", grp !== "balanced");
  $("mrSurahFixedWrap")?.classList.toggle("hidden", grp !== "fixed");
  updateSurahCyclePreview("mr");
}

function syncJhModeInputs() {
  const m = state.planner.jhMode || "fixed";
  $("jhFixedWrap").classList.toggle("hidden", m !== "fixed");
  $("jhRotateWrap").classList.toggle("hidden", m !== "rotate");
  $("jhProgWrap").classList.toggle("hidden", m !== "progressive");
  $("jhSurahWrap")?.classList.toggle("hidden", m !== "surah");
  syncJhSurahGroupUI();
}

function syncJhSurahGroupUI() {
  const grp = state.planner.jhSurahGroup || "balanced";
  $("jhSurahBalancedWrap")?.classList.toggle("hidden", grp !== "balanced");
  $("jhSurahFixedWrap")?.classList.toggle("hidden", grp !== "fixed");
  updateSurahCyclePreview("jh");
}

function syncTrackButtons() {
  const t = state.planner.tracks;
  const setPill = (id, on, txt) => {
    const el = $(id);
    if (!el) return;
    el.classList.toggle("active", Boolean(on));
    el.textContent = `${on ? "✓ " : ""}${txt}`;
    el.disabled = state.planner.locked;
  };
  setPill("trkBtnMr", t.murajat, "📖 Murajat");
  setPill("trkBtnJh", t.juzulhali, "📑 Juz'Hali");
  setPill("trkBtnJd", t.jadeed, "✨ Jadeed");
}

$("planMonth").addEventListener("change", () => {
  state.planner.month = Number($("planMonth").value);
  loadPlannerMonth();
});
$("planYear").addEventListener("change", () => {
  state.planner.year = Number($("planYear").value);
  loadPlannerMonth();
});

// Track include toggles
document.addEventListener("click", (e) => {
  const trkBtn = e.target.closest("[data-plan-track]");
  if (trkBtn && !state.planner.locked) {
    const key = trkBtn.dataset.planTrack;
    const t = state.planner.tracks;
    // Always keep at least 1 track active
    const nextVal = !t[key];
    const nextCount = ["murajat", "juzulhali", "jadeed"].filter((k) => (k === key ? nextVal : t[k])).length;
    if (nextCount === 0) {
      showToast("Keep at least one track selected", "err");
      return;
    }
    t[key] = nextVal;
    if (nextVal) switchPlannerSettingsTab(key);
    syncTrackButtons();
    regeneratePlanFromUI({ keepExistingLayout: true });
    return;
  }

  const setTab = e.target.closest("[data-set-tab]");
  if (setTab) {
    switchPlannerSettingsTab(setTab.dataset.setTab);
    return;
  }
});

// Murajat mode chips (Sipara-wise vs Surah-wise)
$("mrModeChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mr-mode]");
  if (!btn) return;
  state.planner.mrMode = btn.dataset.mrMode;
  $("mrModeChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  syncMrModeInputs();
});

// Murajat Sipara pace chips
$("mrPaceChips").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mr-pace]");
  if (!btn) return;
  state.planner.mrPace = Number(btn.dataset.mrPace);
  $("mrPaceChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
});

// Murajat Sipara tap-grid & 1-tap presets
$("mrSiparaGrid")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-plan-mr-sipara]");
  if (!btn) return;
  const n = Number(btn.dataset.planMrSipara);
  const set = new Set(Array.isArray(state.planner.mrSiparas) ? state.planner.mrSiparas : [30, 29, 28]);
  if (set.has(n)) set.delete(n);
  else set.add(n);
  state.planner.mrSiparas = [...set];
  renderMrSiparaGrid();
});

$("mrPresetRow")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mr-preset]");
  if (!btn) return;
  const p = btn.dataset.mrPreset;
  if (p === "30_26") state.planner.mrSiparas = [30, 29, 28, 27, 26];
  else if (p === "30_28") state.planner.mrSiparas = [30, 29, 28];
  else if (p === "all") state.planner.mrSiparas = Array.from({ length: 30 }, (_, i) => i + 1);
  else if (p === "clear") state.planner.mrSiparas = [];
  renderMrSiparaGrid();
});

$("planMrDirection")?.addEventListener("change", () => {
  state.planner.mrDirection = $("planMrDirection").value || "new_nizam";
  updateMrSiparaPreview();
});

// Murajat Surah grouping mode (Balanced ~Pages vs Fixed Count)
$("mrSurahGroupChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mr-surah-group]");
  if (!btn) return;
  state.planner.mrSurahGroup = btn.dataset.mrSurahGroup || "balanced";
  $("mrSurahGroupChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  syncMrSurahGroupUI();
});

// Murajat Surah balanced target pages chips
$("mrSurahPagesChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mr-surah-pages]");
  if (!btn) return;
  state.planner.mrSurahPages = Number(btn.dataset.mrSurahPages) || 3;
  $("mrSurahPagesChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  updateSurahCyclePreview("mr");
});

// Murajat Surah fixed pace chips
$("mrSurahPaceChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-mr-surah-pace]");
  if (!btn) return;
  state.planner.mrSurahPace = Number(btn.dataset.mrSurahPace) || 1;
  $("mrSurahPaceChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  updateSurahCyclePreview("mr");
});

["planMrFromSurah", "planMrToSurah", "planMrSurahDirection"].forEach((id) => {
  $(id)?.addEventListener("change", () => updateSurahCyclePreview("mr"));
});

// Juz'ul Hali mode chips
$("jhModeChips").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-jh-mode]");
  if (!btn) return;
  state.planner.jhMode = btn.dataset.jhMode;
  $("jhModeChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  syncJhModeInputs();
});

// Juz'ul Hali Surah grouping mode (Balanced ~Pages vs Fixed Count)
$("jhSurahGroupChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-jh-surah-group]");
  if (!btn) return;
  state.planner.jhSurahGroup = btn.dataset.jhSurahGroup || "balanced";
  $("jhSurahGroupChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  syncJhSurahGroupUI();
});

// Juz'ul Hali Surah balanced target pages chips
$("jhSurahPagesChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-jh-surah-pages]");
  if (!btn) return;
  state.planner.jhSurahPages = Number(btn.dataset.jhSurahPages) || 3;
  $("jhSurahPagesChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  updateSurahCyclePreview("jh");
});

// Juz'ul Hali Surah fixed pace chips
$("jhSurahPaceChips")?.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-jh-surah-pace]");
  if (!btn) return;
  state.planner.jhSurahPace = Number(btn.dataset.jhSurahPace) || 1;
  $("jhSurahPaceChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  updateSurahCyclePreview("jh");
});

["planJhFromSurah", "planJhToSurah", "planJhSurahDirection"].forEach((id) => {
  $(id)?.addEventListener("change", () => updateSurahCyclePreview("jh"));
});

// Jadeed pace chips
$("pacePresetChips").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-pace-mode]");
  if (!btn) return;
  state.planner.paceMode = btn.dataset.paceMode;
  state.planner.paceValue = Number(btn.dataset.paceVal);
  $("pacePresetChips").querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  $("customAyahsWrap").classList.toggle("hidden", state.planner.paceMode !== "ayahs");
});

function getSurahAllAyahs(surahNum) {
  const meta = state.quranMeta?.[String(surahNum)];
  if (!meta?.pages) return [];
  const entries = [];
  const pages = Object.keys(meta.pages).map(Number).sort((a, b) => a - b);
  for (const pg of pages) {
    for (const ay of meta.pages[String(pg)]) {
      entries.push({ surah: surahNum, surah_name: meta.name_en, page: pg, ayah: ay });
    }
  }
  return entries;
}

function buildMurajatPool(fromSip, toSip, direction) {
  const a = Math.max(1, Math.min(30, Number(fromSip) || 30));
  const b = Math.max(1, Math.min(30, Number(toSip) || 30));
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  const pool = [];
  if (direction === "forward") {
    for (let s = lo; s <= hi; s++) pool.push(s);
  } else {
    for (let s = hi; s >= lo; s--) pool.push(s);
  }
  return pool.length ? pool : [30];
}

function buildSurahPool(fromSurah, toSurah, direction) {
  const a = Math.max(1, Math.min(114, Number(fromSurah) || 114));
  const b = Math.max(1, Math.min(114, Number(toSurah) || 78));
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  const pool = [];
  if (direction === "forward") {
    for (let s = lo; s <= hi; s++) pool.push(s);
  } else {
    for (let s = hi; s >= lo; s--) pool.push(s);
  }
  return pool.length ? pool : [114];
}

function getSurahDisplayName(surahNum) {
  const meta = state.quranMeta?.[String(surahNum)];
  if (meta?.name_en) return meta.name_en;
  const found = (state.surahs || []).find((s) => Number(s.number) === Number(surahNum));
  return found?.name_en || `Surah ${surahNum}`;
}

function formatSurahChunkLabel(nums) {
  if (!nums.length) return "";
  const first = getSurahDisplayName(nums[0]);
  if (nums.length === 1) return first;
  const last = getSurahDisplayName(nums[nums.length - 1]);
  if (nums.length === 2) return `${first} & ${last}`;
  return `${first} – ${last} (${nums.length})`;
}

let _clientSurahWeights = null;
function getClientSurahPageWeights() {
  if (_clientSurahWeights && Object.keys(_clientSurahWeights).length > 0) return _clientSurahWeights;
  const meta = state.quranMeta || {};
  const keys = Object.keys(meta);
  if (!keys.length) return {};
  const pageTotalAyahs = {};
  for (const info of Object.values(meta)) {
    for (const [pg, ays] of Object.entries(info.pages || {})) {
      pageTotalAyahs[pg] = (pageTotalAyahs[pg] || 0) + (ays?.length || 0);
    }
  }
  const weights = {};
  for (const [sStr, info] of Object.entries(meta)) {
    let w = 0;
    for (const [pg, ays] of Object.entries(info.pages || {})) {
      w += (ays?.length || 0) / (pageTotalAyahs[pg] || 1);
    }
    weights[Number(sStr)] = Number(w.toFixed(3));
  }
  _clientSurahWeights = weights;
  return weights;
}

function buildBalancedSurahChunks(surahList, targetPages = 3) {
  const list = Array.isArray(surahList) ? surahList.map(Number).filter((n) => n >= 1 && n <= 114) : [];
  const n = list.length;
  if (n === 0) return [];
  const target = Math.max(0.5, Math.min(20, Number(targetPages) || 3));
  const weightsMap = getClientSurahPageWeights();
  const weights = list.map((s) => weightsMap[s] || 1);

  const pref = [0];
  for (const w of weights) pref.push(pref[pref.length - 1] + w);
  const totalW = pref[n];
  const k = Math.max(1, Math.min(n, Math.round(totalW / target)));
  const ideal = totalW / k;

  const dp = Array.from({ length: k + 1 }, () => Array(n + 1).fill(Infinity));
  const parent = Array.from({ length: k + 1 }, () => Array(n + 1).fill(0));
  dp[0][0] = 0;

  for (let d = 1; d <= k; d++) {
    for (let i = d; i <= n; i++) {
      for (let j = d - 1; j < i; j++) {
        const dayW = pref[i] - pref[j];
        const cost = dp[d - 1][j] + (dayW - ideal) * (dayW - ideal);
        if (cost < dp[d][i]) {
          dp[d][i] = cost;
          parent[d][i] = j;
        }
      }
    }
  }

  const chunks = [];
  let idx = n;
  for (let d = k; d >= 1; d--) {
    const start = parent[d][idx];
    chunks.unshift({
      surahs: list.slice(start, idx),
      pages: Number((pref[idx] - pref[start]).toFixed(1)),
    });
    idx = start;
  }
  return chunks;
}

function updateSurahCyclePreview(prefix) {
  const isMr = prefix === "mr";
  const el = $(isMr ? "mrSurahPreview" : "jhSurahPreview");
  if (!el) return;
  const fromS = Number($(isMr ? "planMrFromSurah" : "planJhFromSurah")?.value) || 114;
  const toS = Number($(isMr ? "planMrToSurah" : "planJhToSurah")?.value) || 78;
  const dir = $(isMr ? "planMrSurahDirection" : "planJhSurahDirection")?.value || "reverse";
  const grp = (isMr ? state.planner.mrSurahGroup : state.planner.jhSurahGroup) || "balanced";
  const pool = buildSurahPool(fromS, toS, dir);
  if (!pool.length) {
    el.textContent = "Select a Surah range above";
    return;
  }
  if (grp === "balanced") {
    const targetP = Number(isMr ? state.planner.mrSurahPages : state.planner.jhSurahPages) || 3;
    const chunks = buildBalancedSurahChunks(pool, targetP);
    const minP = Math.min(...chunks.map((c) => c.pages));
    const maxP = Math.max(...chunks.map((c) => c.pages));
    const pRange = minP === maxP ? `~${minP}p/day` : `~${minP}–${maxP}p/day`;
    const d1 = formatSurahChunkLabel(chunks[0]?.surahs || []);
    el.textContent = `Balanced Cycle: ${chunks.length} ${chunks.length === 1 ? "day" : "days"} (${pRange}) · Day 1: ${d1}`;
  } else {
    const pace = Math.max(1, Number(isMr ? state.planner.mrSurahPace : state.planner.jhSurahPace) || 1);
    const daysCnt = Math.ceil(pool.length / pace);
    const d1 = formatSurahChunkLabel(pool.slice(0, Math.min(pace, pool.length)));
    el.textContent = `Fixed Cycle: ${daysCnt} ${daysCnt === 1 ? "day" : "days"} (${pace} ${pace === 1 ? "Surah" : "Surahs"}/day) · Day 1: ${d1}`;
  }
}

function readPlannerSettingsFromUI() {
  const p = state.planner;
  p.mrMode = p.mrMode || "sipara";
  p.mrDirection = $("planMrDirection").value || "new_nizam";
  p.mrSiparas = Array.isArray(p.mrSiparas) && p.mrSiparas.length ? p.mrSiparas : [30];
  p.mrSurahGroup = p.mrSurahGroup || "balanced";
  p.mrSurahPages = Number(p.mrSurahPages) || 3;
  p.mrSurahPace = Number(p.mrSurahPace) || 1;
  p.mrFromSurah = Number($("planMrFromSurah")?.value) || 114;
  p.mrToSurah = Number($("planMrToSurah")?.value) || 78;
  p.mrSurahDirection = $("planMrSurahDirection")?.value || "reverse";

  p.jhMode = p.jhMode || "fixed";
  p.jhSipara = $("planJhSipara").value || "";
  p.jhFixedPages = Math.max(1, Math.min(10, Number($("planJhFixedPages").value) || 3));
  p.jhTotalMem = Math.max(2, Math.min(20, Number($("planJhTotalMem").value) || 12));
  p.jhChunk = Math.max(1, Math.min(10, Number($("planJhChunk").value) || 4));
  p.jhStartPages = Math.max(1, Math.min(10, Number($("planJhStartPages").value) || 3));
  p.jhMaxCap = Math.max(p.jhStartPages, Math.min(20, Number($("planJhMaxCap").value) || 10));
  p.jhGrowEvery = Math.max(1, Number($("planJhGrowEvery").value) || 2);
  p.jhSurahGroup = p.jhSurahGroup || "balanced";
  p.jhSurahPages = Number(p.jhSurahPages) || 3;
  p.jhSurahPace = Number(p.jhSurahPace) || 1;
  p.jhFromSurah = Number($("planJhFromSurah")?.value) || 114;
  p.jhToSurah = Number($("planJhToSurah")?.value) || 78;
  p.jhSurahDirection = $("planJhSurahDirection")?.value || "reverse";

  p.direction = $("planDirection").value || "new_nizam";
  const orderedMr = orderMurajatSiparas(p.mrSiparas, p.mrDirection);
  return {
    murajat: {
      mode: p.mrMode,
      pace: p.mrPace,
      siparas: orderedMr,
      from: orderedMr[0],
      to: orderedMr[orderedMr.length - 1],
      direction: p.mrDirection,
      surah_group: p.mrSurahGroup,
      surah_pages: p.mrSurahPages,
      surah_pace: p.mrSurahPace,
      from_surah: p.mrFromSurah,
      to_surah: p.mrToSurah,
      surah_direction: p.mrSurahDirection,
    },
    juzulhali: {
      mode: p.jhMode,
      sipara: p.jhSipara,
      fixed_pages: p.jhFixedPages,
      total_mem: p.jhTotalMem,
      chunk: p.jhChunk,
      start_pages: p.jhStartPages,
      max_cap: p.jhMaxCap,
      grow_every: p.jhGrowEvery,
      surah_group: p.jhSurahGroup,
      surah_pages: p.jhSurahPages,
      surah_pace: p.jhSurahPace,
      from_surah: p.jhFromSurah,
      to_surah: p.jhToSurah,
      surah_direction: p.jhSurahDirection,
    },
    jadeed: {
      pace_mode: p.paceMode,
      pace_value: p.paceMode === "ayahs" ? Number($("planCustomAyahs").value) || 5 : p.paceValue,
      start_surah: Number($("planStartSurah").value) || 114,
      start_ayah: Math.max(1, Number($("planStartAyah").value) || 1),
      direction: p.direction,
    },
  };
}

// Unified 3-Track Generator: Murajat + Juz'ul Hali + Jadeed (shared holiday & pin ripple!)
function isDefaultOffDay(wd) {
  if (Array.isArray(state.meta?.default_off_days)) {
    return state.meta.default_off_days.includes(wd);
  }
  const pid = String(state.meta?.program_id || "").toLowerCase();
  const pname = String(state.meta?.program_name || "").toLowerCase();
  const isAfterSchool =
    pid.includes("after") ||
    pname.includes("after-school") ||
    pname.includes("after school") ||
    pname.includes("after_school");
  return isAfterSchool ? wd === 0 || wd === 6 : wd === 0;
}

function generatePlanDays({ year, month, tracks, settings, existingDays = null }) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = [];

  // 1. Murajat cursor (supports non-contiguous Sipara pool + legacy from/to plans!)
  const mrMode = settings.murajat.mode || "sipara";
  const mrPool = Array.isArray(settings.murajat.siparas) && settings.murajat.siparas.length
    ? orderMurajatSiparas(settings.murajat.siparas, settings.murajat.direction || "new_nizam")
    : buildMurajatPool(settings.murajat.from, settings.murajat.to, settings.murajat.direction);
  const mrPace = Number(settings.murajat.pace) || 1;
  const mrSurahPool = buildSurahPool(
    settings.murajat.from_surah ?? 114,
    settings.murajat.to_surah ?? 78,
    settings.murajat.surah_direction || "reverse"
  );
  const mrSurahGroup = settings.murajat.surah_group || "balanced";
  const mrSurahPages = Number(settings.murajat.surah_pages) || 3;
  const mrSurahPace = Math.max(1, Math.min(10, Number(settings.murajat.surah_pace) || 1));
  const mrBalancedChunks = mrMode === "surah" && mrSurahGroup === "balanced"
    ? buildBalancedSurahChunks(mrSurahPool, mrSurahPages)
    : [];
  let mrStepIdx = 0;

  const advanceMurajatDay = () => {
    if (!tracks.murajat) return { murajat_siparas: [], murajat_label: "" };
    if (mrMode === "surah") {
      if (mrSurahGroup === "balanced" && mrBalancedChunks.length) {
        const blk = mrBalancedChunks[mrStepIdx % mrBalancedChunks.length];
        mrStepIdx++;
        return {
          murajat_siparas: [],
          murajat_label: `${formatSurahChunkLabel(blk.surahs)} (~${blk.pages}p)`,
        };
      }
      const count = Math.min(mrSurahPace, mrSurahPool.length);
      const chunk = [];
      for (let i = 0; i < count; i++) {
        chunk.push(mrSurahPool[(mrStepIdx + i) % mrSurahPool.length]);
      }
      mrStepIdx += count;
      return { murajat_siparas: [], murajat_label: formatSurahChunkLabel(chunk) };
    }
    if (mrPace === 0.25) {
      const qLabels = ["1st Qtr", "2nd Qtr", "3rd Qtr", "4th Qtr"];
      const sip = mrPool[Math.floor(mrStepIdx / 4) % mrPool.length];
      const qLbl = qLabels[mrStepIdx % 4];
      mrStepIdx++;
      return { murajat_siparas: [sip], murajat_label: `Sipara ${sip} (${qLbl})` };
    }
    if (mrPace === 0.5) {
      const hLabels = ["1st Half", "2nd Half"];
      const sip = mrPool[Math.floor(mrStepIdx / 2) % mrPool.length];
      const hLbl = hLabels[mrStepIdx % 2];
      mrStepIdx++;
      return { murajat_siparas: [sip], murajat_label: `Sipara ${sip} (${hLbl})` };
    }
    if (mrPace === 2) {
      const s1 = mrPool[mrStepIdx % mrPool.length];
      const s2 = mrPool[(mrStepIdx + 1) % mrPool.length];
      mrStepIdx += 2;
      if (mrPool.length === 1 || s1 === s2) {
        return { murajat_siparas: [s1], murajat_label: `Sipara ${s1}` };
      }
      return { murajat_siparas: [s1, s2], murajat_label: `Sipara ${s1} & ${s2}` };
    }
    const sip = mrPool[mrStepIdx % mrPool.length];
    mrStepIdx++;
    return { murajat_siparas: [sip], murajat_label: `Sipara ${sip}` };
  };

  // 2. Juz'ul Hali cursor
  const jhCfg = settings.juzulhali;
  const jhSipSuffix = jhCfg.sipara ? ` (Sipara ${jhCfg.sipara})` : "";
  const jhSurahPool = buildSurahPool(
    jhCfg.from_surah ?? 114,
    jhCfg.to_surah ?? 78,
    jhCfg.surah_direction || "reverse"
  );
  const jhSurahGroup = jhCfg.surah_group || "balanced";
  const jhSurahPages = Number(jhCfg.surah_pages) || 3;
  const jhSurahPace = Math.max(1, Math.min(10, Number(jhCfg.surah_pace) || 1));
  const jhBalancedChunks = jhCfg.mode === "surah" && jhSurahGroup === "balanced"
    ? buildBalancedSurahChunks(jhSurahPool, jhSurahPages)
    : [];
  let jhWorkDayIdx = 0;
  let jhRotCursor = 1;
  let jhSurahIdx = 0;

  const advanceJuzulhaliDay = () => {
    if (!tracks.juzulhali) return { juzulhali_pages: null, juzulhali_label: "" };
    if (jhCfg.mode === "surah") {
      if (jhSurahGroup === "balanced" && jhBalancedChunks.length) {
        const blk = jhBalancedChunks[jhSurahIdx % jhBalancedChunks.length];
        jhSurahIdx++;
        jhWorkDayIdx++;
        return {
          juzulhali_pages: null,
          juzulhali_label: `${formatSurahChunkLabel(blk.surahs)} (~${blk.pages}p)${jhSipSuffix}`,
        };
      }
      const count = Math.min(jhSurahPace, jhSurahPool.length);
      const chunk = [];
      for (let i = 0; i < count; i++) {
        chunk.push(jhSurahPool[(jhSurahIdx + i) % jhSurahPool.length]);
      }
      jhSurahIdx += count;
      jhWorkDayIdx++;
      return {
        juzulhali_pages: null,
        juzulhali_label: `${formatSurahChunkLabel(chunk)}${jhSipSuffix}`,
      };
    }
    if (jhCfg.mode === "rotate") {
      const total = Math.max(2, Number(jhCfg.total_mem) || 12);
      const chunk = Math.max(1, Math.min(total, Number(jhCfg.chunk) || 4));
      const startP = jhRotCursor;
      const endP = Math.min(total, startP + chunk - 1);
      const pgCount = endP - startP + 1;
      jhRotCursor = endP >= total ? 1 : endP + 1;
      jhWorkDayIdx++;
      return {
        juzulhali_pages: pgCount,
        juzulhali_label: `P.${startP}–${endP} (${pgCount}p)${jhSipSuffix}`,
      };
    }
    if (jhCfg.mode === "progressive") {
      const startP = Math.max(1, Number(jhCfg.start_pages) || 3);
      const cap = Math.max(startP, Number(jhCfg.max_cap) || 10);
      const every = Math.max(1, Number(jhCfg.grow_every) || 2);
      const pgs = Math.min(cap, startP + Math.floor(jhWorkDayIdx / every));
      jhWorkDayIdx++;
      return {
        juzulhali_pages: pgs,
        juzulhali_label: `${pgs} ${pgs === 1 ? "Page" : "Pages"}${jhSipSuffix}`,
      };
    }
    const pgs = Math.max(1, Math.min(10, Number(jhCfg.fixed_pages) || 3));
    jhWorkDayIdx++;
    return {
      juzulhali_pages: pgs,
      juzulhali_label: `${pgs} ${pgs === 1 ? "Page" : "Pages"}${jhSipSuffix}`,
    };
  };

  // 3. Jadeed cursor
  const jdCfg = settings.jadeed;
  let curSurah = Number(jdCfg.start_surah) || 114;
  let curAyah = Math.max(1, Number(jdCfg.start_ayah) || 1);

  const nextJadeedSurah = (sn, dir) => {
    if (dir === "forward") return Math.min(114, sn + 1);
    if (dir === "new_nizam") {
      if (sn > 46) return sn - 1;
      if (sn === 46) return 2;
      return Math.min(45, sn + 1);
    }
    return Math.max(1, sn - 1);
  };

  const advanceJadeedDay = () => {
    if (!tracks.jadeed) {
      return { surah_number: null, surah_name: "", page: null, from_ayah: null, to_ayah: null };
    }
    const sMeta = state.quranMeta?.[String(curSurah)];
    if (!sMeta?.pages) return { surah_number: curSurah, surah_name: `Surah ${curSurah}`, page: 1, from_ayah: 1, to_ayah: 1 };
    const flat = getSurahAllAyahs(curSurah);
    let idx = flat.findIndex((x) => x.ayah >= curAyah);
    if (idx < 0) idx = flat.length - 1;

    const startItem = flat[idx];
    let stepCount = 5;
    if (jdCfg.pace_mode === "surahs") {
      stepCount = flat.length - idx;
    } else if (jdCfg.pace_mode === "ayahs") {
      stepCount = Math.max(1, Math.round(Number(jdCfg.pace_value) || 5));
    } else {
      const ayahsOnPage = sMeta.pages[String(startItem.page)]?.length || 12;
      stepCount = Math.max(1, Math.round(ayahsOnPage * (Number(jdCfg.pace_value) || 0.5)));
    }

    const endIdx = Math.min(flat.length - 1, idx + stepCount - 1);
    const endItem = flat[endIdx];

    if (endIdx + 1 < flat.length) {
      curAyah = flat[endIdx + 1].ayah;
    } else {
      curSurah = nextJadeedSurah(curSurah, jdCfg.direction);
      curAyah = 1;
    }

    return {
      surah_number: startItem.surah,
      surah_name: startItem.surah_name,
      page: endItem.page,
      from_ayah: startItem.ayah,
      to_ayah: endItem.ayah,
    };
  };

  for (let d = 1; d <= lastDay; d++) {
    const iso = `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const wd = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    const prevRow = existingDays?.[d - 1];
    const include = prevRow ? Boolean(prevRow.include) : !isDefaultOffDay(wd); // Sundays off by default (+ Saturdays in After-School)

    if (!include) {
      days.push({
        date: iso,
        day: DAY_NAMES[wd],
        include: false,
        murajat_siparas: [],
        murajat_label: "",
        juzulhali_pages: null,
        juzulhali_label: "",
        surah_number: null,
        surah_name: "",
        page: null,
        from_ayah: null,
        to_ayah: null,
      });
    } else if (prevRow?.pinned) {
      const mrFallback = advanceMurajatDay();
      const jhFallback = advanceJuzulhaliDay();
      const row = {
        ...prevRow,
        date: iso,
        day: DAY_NAMES[wd],
        include: true,
        murajat_label: tracks.murajat ? (prevRow.murajat_label || mrFallback.murajat_label) : "",
        murajat_siparas: tracks.murajat ? (prevRow.murajat_siparas?.length ? prevRow.murajat_siparas : mrFallback.murajat_siparas) : [],
        juzulhali_label: tracks.juzulhali ? (prevRow.juzulhali_label || jhFallback.juzulhali_label) : "",
        juzulhali_pages: tracks.juzulhali ? (prevRow.juzulhali_pages || jhFallback.juzulhali_pages) : null,
      };
      if (tracks.jadeed && prevRow.surah_number) {
        const flat = getSurahAllAyahs(prevRow.surah_number);
        const nextPos = flat.find((x) => x.ayah > Number(prevRow.to_ayah));
        if (nextPos) {
          curSurah = prevRow.surah_number;
          curAyah = nextPos.ayah;
        } else {
          curSurah = nextJadeedSurah(prevRow.surah_number, jdCfg.direction);
          curAyah = 1;
        }
      } else if (!tracks.jadeed) {
        row.surah_number = null;
        row.surah_name = "";
        row.page = null;
        row.from_ayah = null;
        row.to_ayah = null;
      }
      days.push(row);
    } else {
      const mrSeg = advanceMurajatDay();
      const jhSeg = advanceJuzulhaliDay();
      const jdSeg = advanceJadeedDay();
      days.push({
        date: iso,
        day: DAY_NAMES[wd],
        include: true,
        ...mrSeg,
        ...jhSeg,
        ...jdSeg,
      });
    }
  }
  return days;
}

function regeneratePlanFromUI({ keepExistingLayout = false } = {}) {
  const settings = readPlannerSettingsFromUI();
  state.planner.days = generatePlanDays({
    year: state.planner.year,
    month: state.planner.month,
    tracks: state.planner.tracks,
    settings,
    existingDays: keepExistingLayout ? state.planner.days : null,
  });
  state.planner.editingIdx = -1;
  renderPlannerUI();
}

function applyPlannerSettingsToUI(settings) {
  if (!settings) return;
  const p = state.planner;
  if (settings.murajat) {
    p.mrMode = settings.murajat.mode || "sipara";
    p.mrPace = Number(settings.murajat.pace) || 1;
    p.mrDirection = settings.murajat.direction || "new_nizam";
    p.mrSiparas = Array.isArray(settings.murajat.siparas) && settings.murajat.siparas.length
      ? settings.murajat.siparas
      : buildMurajatPool(settings.murajat.from || 30, settings.murajat.to || 28, p.mrDirection);
    p.mrSurahGroup = settings.murajat.surah_group || (settings.murajat.surah_pace ? "fixed" : "balanced");
    p.mrSurahPages = Number(settings.murajat.surah_pages) || 3;
    p.mrSurahPace = Number(settings.murajat.surah_pace) || 1;
    p.mrFromSurah = Number(settings.murajat.from_surah) || 114;
    p.mrToSurah = Number(settings.murajat.to_surah) || 78;
    p.mrSurahDirection = settings.murajat.surah_direction || "reverse";
    $("planMrDirection").value = p.mrDirection;
    renderMrSiparaGrid();
    if ($("planMrFromSurah")) $("planMrFromSurah").value = String(p.mrFromSurah);
    if ($("planMrToSurah")) $("planMrToSurah").value = String(p.mrToSurah);
    if ($("planMrSurahDirection")) $("planMrSurahDirection").value = p.mrSurahDirection;
    $("mrModeChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.mrMode === p.mrMode);
    });
    $("mrPaceChips").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.mrPace) === p.mrPace);
    });
    $("mrSurahGroupChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.mrSurahGroup === p.mrSurahGroup);
    });
    $("mrSurahPagesChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.mrSurahPages) === p.mrSurahPages);
    });
    $("mrSurahPaceChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.mrSurahPace) === p.mrSurahPace);
    });
    syncMrModeInputs();
  }
  if (settings.juzulhali) {
    p.jhMode = settings.juzulhali.mode || "fixed";
    p.jhSipara = String(settings.juzulhali.sipara || "");
    p.jhFixedPages = Number(settings.juzulhali.fixed_pages) || 3;
    p.jhTotalMem = Number(settings.juzulhali.total_mem) || 12;
    p.jhChunk = Number(settings.juzulhali.chunk) || 4;
    p.jhStartPages = Number(settings.juzulhali.start_pages) || 3;
    p.jhMaxCap = Number(settings.juzulhali.max_cap) || 10;
    p.jhGrowEvery = Number(settings.juzulhali.grow_every) || 2;
    p.jhSurahGroup = settings.juzulhali.surah_group || (settings.juzulhali.surah_pace ? "fixed" : "balanced");
    p.jhSurahPages = Number(settings.juzulhali.surah_pages) || 3;
    p.jhSurahPace = Number(settings.juzulhali.surah_pace) || 1;
    p.jhFromSurah = Number(settings.juzulhali.from_surah) || 114;
    p.jhToSurah = Number(settings.juzulhali.to_surah) || 78;
    p.jhSurahDirection = settings.juzulhali.surah_direction || "reverse";
    $("planJhSipara").value = p.jhSipara;
    $("planJhFixedPages").value = String(p.jhFixedPages);
    $("planJhTotalMem").value = String(p.jhTotalMem);
    $("planJhChunk").value = String(p.jhChunk);
    $("planJhStartPages").value = String(p.jhStartPages);
    $("planJhMaxCap").value = String(p.jhMaxCap);
    $("planJhGrowEvery").value = String(p.jhGrowEvery);
    if ($("planJhFromSurah")) $("planJhFromSurah").value = String(p.jhFromSurah);
    if ($("planJhToSurah")) $("planJhToSurah").value = String(p.jhToSurah);
    if ($("planJhSurahDirection")) $("planJhSurahDirection").value = p.jhSurahDirection;
    $("jhModeChips").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.jhMode === p.jhMode);
    });
    $("jhSurahGroupChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.jhSurahGroup === p.jhSurahGroup);
    });
    $("jhSurahPagesChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.jhSurahPages) === p.jhSurahPages);
    });
    $("jhSurahPaceChips")?.querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.jhSurahPace) === p.jhSurahPace);
    });
    syncJhModeInputs();
  }
  if (settings.jadeed) {
    p.paceMode = settings.jadeed.pace_mode || "pages";
    p.paceValue = Number(settings.jadeed.pace_value) || 0.5;
    p.direction = settings.jadeed.direction || "reverse";
    $("planStartSurah").value = String(settings.jadeed.start_surah || 114);
    $("planStartAyah").value = String(settings.jadeed.start_ayah || 1);
    $("planDirection").value = p.direction;
    if (p.paceMode === "ayahs") $("planCustomAyahs").value = String(p.paceValue);
    $("pacePresetChips").querySelectorAll(".chip").forEach((c) => {
      c.classList.toggle(
        "active",
        c.dataset.paceMode === p.paceMode && (p.paceMode === "ayahs" || Number(c.dataset.paceVal) === p.paceValue)
      );
    });
    $("customAyahsWrap").classList.toggle("hidden", p.paceMode !== "ayahs");
  }
}

async function loadPlannerMonth() {
  if (!state.activeStudent) return;
  $("planDaysList").innerHTML = `<div class="muted small" style="padding:12px;text-align:center;">Loading Monthly Takhteet…</div>`;
  try {
    const res = await api(
      `/api/teacher/planner?student_id=${encodeURIComponent(state.activeStudent.id)}&year=${state.planner.year}&month=${state.planner.month}`
    );
    state.planner.locked = Boolean(res.locked);
    state.planner.actuals = res.actuals;
    state.planner.editingIdx = -1;

    // Pre-fill smart defaults from student history (respects Old vs New Nizam!)
    const startSurah = res.suggested_start?.surah_number || 114;
    const startAyah = res.suggested_start?.ayah || 1;
    const inferredNizam = state.dayData?.jadeed_guard?.inferred_nizam || "unknown";
    $("planStartSurah").value = String(startSurah);
    $("planStartAyah").value = String(startAyah);
    $("planDirection").value =
      inferredNizam === "old" && startSurah <= 77
        ? "forward"
        : startSurah >= 46
        ? "new_nizam"
        : "forward";
    state.planner.direction = $("planDirection").value;

    const recentMr = Array.isArray(res.suggested_murajat?.recent_siparas) ? res.suggested_murajat.recent_siparas : [];
    state.planner.mrSiparas = recentMr.length ? recentMr : [30, 29, 28];
    state.planner.mrDirection = inferredNizam === "old" ? "old_nizam" : "new_nizam";
    $("planMrDirection").value = state.planner.mrDirection;
    renderMrSiparaGrid();
    $("planJhFixedPages").value = String(res.suggested_juzulhali?.pages || 3);

    if (res.locked && res.plan) {
      const rawDays = res.plan.days || res.plan.rows || [];
      // Restore track toggles (backward-compatible with v2 Jadeed-only locked plans!)
      if (res.plan.tracks) {
        state.planner.tracks = {
          murajat: Boolean(res.plan.tracks.murajat),
          juzulhali: Boolean(res.plan.tracks.juzulhali),
          jadeed: Boolean(res.plan.tracks.jadeed),
        };
      } else {
        state.planner.tracks = {
          murajat: rawDays.some((r) => Boolean(r.murajat_label)),
          juzulhali: rawDays.some((r) => Boolean(r.juzulhali_label)),
          jadeed: true,
        };
      }
      if (res.plan.settings) applyPlannerSettingsToUI(res.plan.settings);

      state.planner.days = rawDays.map((r) => ({
        date: r.date || r.Date || "",
        day: r.day || r.Day || "",
        include: r.include ?? r["Include?"] ?? true,
        murajat_siparas: Array.isArray(r.murajat_siparas) ? r.murajat_siparas : [],
        murajat_label: r.murajat_label || "",
        juzulhali_pages: r.juzulhali_pages ?? null,
        juzulhali_label: r.juzulhali_label || "",
        surah_number: r.surah_number || null,
        surah_name: r.surah_name || r.Surah || "",
        page: r.page || r.Page || "",
        from_ayah: r.from_ayah ?? r["From Ayah"] ?? "",
        to_ayah: r.to_ayah ?? r["To Ayah"] ?? "",
      }));
    } else {
      state.planner.tracks = { murajat: true, juzulhali: true, jadeed: true };
      const settings = readPlannerSettingsFromUI();
      state.planner.days = generatePlanDays({
        year: state.planner.year,
        month: state.planner.month,
        tracks: state.planner.tracks,
        settings,
      });
    }

    syncMrModeInputs();
    syncJhModeInputs();
    renderPlannerUI();
  } catch (err) {
    showToast(err.message, "err");
  }
}

function renderPlannerUI() {
  const p = state.planner;
  const t = p.tracks;
  const activeDays = p.days.filter((d) => d.include);
  const workCount = activeDays.length;

  syncTrackButtons();
  $("planLockBadge").className = `save-badge ${p.locked ? "saved" : "idle"}`;
  $("planLockBadge").textContent = p.locked ? "🔒 Locked" : "Draft";
  $("planSettingsCard").classList.toggle("hidden", p.locked);
  $("unlockPlanBtn").classList.toggle("hidden", !p.locked);
  const actionsGrid = $("planActionsGrid");
  if (actionsGrid) actionsGrid.style.gridTemplateColumns = p.locked ? "1fr 1fr" : "1fr";
  const emailBtn = $("emailPlanBtn");
  if (emailBtn && !emailBtn.disabled) {
    emailBtn.className = p.locked ? "btn btn-outline" : "btn btn-primary";
    emailBtn.textContent = p.locked ? "✉️ Re-send Email" : "✉️ Email & Lock Plan";
  }

  // 3-Track KPIs
  const mrActualDays = p.actuals?.murajat?.distinct_days || 0;
  const mrAvg = p.actuals?.murajat?.avg_marks;
  $("planKpiMr").textContent = t.murajat ? `${mrActualDays} / ${workCount}` : "Off";
  $("planKpiMrSub").textContent = t.murajat ? (mrAvg !== null && mrAvg !== undefined ? `avg ${mrAvg}/10` : "days") : "excluded";

  const jhActualDays = p.actuals?.juzulhali?.distinct_days || 0;
  const jhActualPages = p.actuals?.juzulhali?.total_pages || 0;
  const jhPlannedPages = activeDays.reduce((acc, d) => acc + (Number(d.juzulhali_pages) || 0), 0);
  const jhAvg = p.actuals?.juzulhali?.avg_marks;
  const jhIsSurahMode = jhPlannedPages === 0 && activeDays.some((d) => Boolean(d.juzulhali_label));
  $("planKpiJh").textContent = t.juzulhali
    ? jhIsSurahMode
      ? `${jhActualDays} / ${workCount}`
      : `${jhActualPages}/${jhPlannedPages}p`
    : "Off";
  $("planKpiJhSub").textContent = t.juzulhali
    ? jhAvg !== null && jhAvg !== undefined
      ? `avg ${jhAvg}/10`
      : jhIsSurahMode
      ? "days"
      : "pages"
    : "excluded";

  const jdActualDays = p.actuals?.distinct_days || 0;
  const jdPct = workCount > 0 ? Math.min(100, Math.round((jdActualDays / workCount) * 100)) : 0;
  $("planKpiDays").textContent = t.jadeed ? `${jdActualDays} / ${workCount}` : "Off";
  $("planKpiPct").textContent = t.jadeed ? `${jdPct}%` : "excluded";

  // Overall progress bar across enabled tracks
  const trackPcts = [];
  if (t.murajat && workCount > 0) trackPcts.push(Math.min(100, (mrActualDays / workCount) * 100));
  if (t.juzulhali) {
    if (jhPlannedPages > 0) trackPcts.push(Math.min(100, (jhActualPages / jhPlannedPages) * 100));
    else if (jhIsSurahMode && workCount > 0) trackPcts.push(Math.min(100, (jhActualDays / workCount) * 100));
  }
  if (t.jadeed && workCount > 0) trackPcts.push(Math.min(100, (jdActualDays / workCount) * 100));
  const avgPct = trackPcts.length ? Math.round(trackPcts.reduce((a, b) => a + b, 0) / trackPcts.length) : 0;
  $("planProgressFill").style.width = `${avgPct}%`;

  $("planJdSummaryRow").classList.toggle("hidden", !t.jadeed);
  const lastPlanned = activeDays[activeDays.length - 1];
  $("planKpiEnd").textContent = lastPlanned && lastPlanned.surah_name ? `${lastPlanned.surah_name} P:${lastPlanned.page}` : "—";
  const actLatest = p.actuals?.latest;
  $("planKpiActual").textContent = actLatest ? `${actLatest.surah_name} P:${actLatest.page}` : "None yet";

  // Unified Vertical Mobile Day Cards (ZERO horizontal scroll on 360px!)
  $("planDaysList").innerHTML = p.days
    .map((d, idx) => {
      const dd = d.date.slice(8, 10);
      if (!d.include) {
        return `
          <div class="plan-day-card off">
            <div class="plan-day-row">
              <div class="plan-day-left">
                ${!p.locked ? `<input type="checkbox" data-plan-toggle="${idx}" style="width:18px;height:18px;" />` : ""}
                <span class="small"><b>${esc(d.day)} ${esc(dd)}</b> · Off / Holiday</span>
              </div>
            </div>
          </div>`;
      }

      const isEditing = !p.locked && p.editingIdx === idx;
      const lines = [];
      if (t.murajat && d.murajat_label) {
        lines.push(`<div class="plan-track-line mr">📖 Mr: ${esc(d.murajat_label)}</div>`);
      }
      if (t.juzulhali && d.juzulhali_label) {
        lines.push(`<div class="plan-track-line jh">📑 Jz: ${esc(d.juzulhali_label)}</div>`);
      }
      if (t.jadeed && d.surah_name) {
        lines.push(`<div class="plan-track-line jd">✨ Jd: ${esc(d.surah_name)} · P:${esc(d.page)} · A:${esc(d.from_ayah)}–${esc(d.to_ayah)}</div>`);
      }

      return `
        <div class="plan-day-card">
          <div class="plan-day-row">
            <div class="plan-day-left" style="align-items:flex-start;">
              ${!p.locked ? `<input type="checkbox" checked data-plan-toggle="${idx}" style="width:18px;height:18px;flex-shrink:0;margin-top:2px;" />` : ""}
              <div style="min-width:0;flex:1;">
                <div class="plan-day-main">${esc(d.day)} ${esc(dd)}</div>
                <div class="plan-tracks-stack">${lines.join("")}</div>
              </div>
            </div>
            ${!p.locked ? `<button type="button" class="btn btn-subtle btn-sm" data-plan-edit="${idx}" style="min-height:30px;padding:2px 8px;flex-shrink:0;">${isEditing ? "Done" : "✎"}</button>` : ""}
          </div>
          ${
            isEditing
              ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);">
                  ${
                    t.murajat
                      ? `<div class="field" style="margin-bottom:6px;">
                          <label>Murajat Target</label>
                          <input type="text" class="input" id="editMr_${idx}" value="${esc(d.murajat_label)}" style="min-height:36px;padding:6px 8px;" />
                        </div>`
                      : ""
                  }
                  ${
                    t.juzulhali
                      ? `<div class="field" style="margin-bottom:6px;">
                          <label>Juz'ul Hali Target</label>
                          <input type="text" class="input" id="editJh_${idx}" value="${esc(d.juzulhali_label)}" style="min-height:36px;padding:6px 8px;" />
                        </div>`
                      : ""
                  }
                  ${
                    t.jadeed
                      ? `<div class="two-col">
                          <div class="field" style="margin-bottom:6px;">
                            <label>Jadeed From Ayah</label>
                            <input type="number" class="input" id="editFrom_${idx}" min="1" value="${esc(d.from_ayah)}" style="min-height:36px;padding:6px 8px;" />
                          </div>
                          <div class="field" style="margin-bottom:6px;">
                            <label>Jadeed To Ayah</label>
                            <input type="number" class="input" id="editTo_${idx}" min="1" value="${esc(d.to_ayah)}" style="min-height:36px;padding:6px 8px;" />
                          </div>
                        </div>`
                      : ""
                  }
                  <button type="button" class="btn btn-primary btn-sm btn-block" data-plan-apply="${idx}">Apply & Ripple Forward</button>
                </div>`
              : ""
          }
        </div>`;
    })
    .join("");
}

$("generatePlanBtn").addEventListener("click", () => {
  regeneratePlanFromUI({ keepExistingLayout: false });
  showToast("Monthly Takhteet generated ✓");
});

document.addEventListener("change", (e) => {
  const tgl = e.target.closest("[data-plan-toggle]");
  if (tgl) {
    const idx = Number(tgl.dataset.planToggle);
    state.planner.days[idx].include = tgl.checked;
    regeneratePlanFromUI({ keepExistingLayout: true });
  }
});

document.addEventListener("click", (e) => {
  const editBtn = e.target.closest("[data-plan-edit]");
  if (editBtn) {
    const idx = Number(editBtn.dataset.planEdit);
    state.planner.editingIdx = state.planner.editingIdx === idx ? -1 : idx;
    renderPlannerUI();
    return;
  }

  const applyBtn = e.target.closest("[data-plan-apply]");
  if (applyBtn) {
    const idx = Number(applyBtn.dataset.planApply);
    const d = state.planner.days[idx];
    const t = state.planner.tracks;
    if (t.murajat && $(`editMr_${idx}`)) {
      d.murajat_label = $(`editMr_${idx}`).value.trim();
      const sipMatches = d.murajat_label.match(/\d+/g);
      if (sipMatches) d.murajat_siparas = sipMatches.map(Number).filter((n) => n >= 1 && n <= 30);
    }
    if (t.juzulhali && $(`editJh_${idx}`)) {
      d.juzulhali_label = $(`editJh_${idx}`).value.trim();
      const pgMatch = d.juzulhali_label.match(/(\d+)\s*(?:p|page)/i);
      if (pgMatch) d.juzulhali_pages = Number(pgMatch[1]);
    }
    if (t.jadeed && $(`editFrom_${idx}`) && $(`editTo_${idx}`)) {
      d.from_ayah = Math.max(1, Number($(`editFrom_${idx}`).value) || 1);
      d.to_ayah = Math.max(d.from_ayah, Number($(`editTo_${idx}`).value) || d.from_ayah);
    }
    d.pinned = true;
    regeneratePlanFromUI({ keepExistingLayout: true });
    showToast("Updated & rippled forward ✓");
  }
});

$("unlockPlanBtn").addEventListener("click", async () => {
  const btn = $("unlockPlanBtn");
  btn.disabled = true;
  try {
    await api(
      `/api/teacher/planner?student_id=${encodeURIComponent(state.activeStudent.id)}&year=${state.planner.year}&month=${state.planner.month}`,
      { method: "DELETE" }
    );
    state.planner.locked = false;
    renderPlannerUI();
    showToast("Plan unlocked for editing");
  } catch (err) {
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
  }
});

$("emailPlanBtn").addEventListener("click", async () => {
  const btn = $("emailPlanBtn");
  const errBox = $("planEmailErr");
  errBox.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Sending…";
  try {
    const settings = readPlannerSettingsFromUI();
    const res = await api("/api/teacher/planner", {
      method: "POST",
      body: JSON.stringify({
        action: "email",
        student_id: state.activeStudent.id,
        year: state.planner.year,
        month: state.planner.month,
        tracks: state.planner.tracks,
        settings,
        pace_mode: state.planner.paceMode,
        pace_value: state.planner.paceValue,
        days: state.planner.days,
      }),
    });
    state.planner.locked = true;
    showToast(`Plan emailed & locked ✓ (${res.to})`);
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
    renderPlannerUI();
  }
});

$("printPlanBtn").addEventListener("click", () => window.print());

boot();

