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
  state.quranMeta = qMeta;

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

function renderStudentPicker(query = "") {
  const rawQ = query.trim();
  const tokens = rawQ ? normSearch(rawQ).split(/\s+/).filter(Boolean) : [];
  const matches = tokens.length
    ? state.students.filter((s) => {
        const hay = normSearch(`${s.full_name} ${s.class_name || ""} ${s.its || ""}`);
        return tokens.every((t) => hay.includes(t));
      })
    : state.students;

  const limit = tokens.length ? 200 : 120;
  const shown = matches.slice(0, limit);
  $("studentCountNote").textContent =
    shown.length < matches.length
      ? `Showing ${shown.length} of ${matches.length} students — type name, class, or ITS to narrow`
      : `${matches.length} of ${state.students.length} students`;

  // Recent chips
  const recents = getRecentIds()
    .map((id) => state.students.find((s) => s.id === id))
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
                ${s.class_name ? `<span class="badge badge-class">${esc(s.class_name)}</span>` : ""}
                ${s.its ? `<span class="badge badge-its">ITS ${esc(s.its)}</span>` : ""}
                ${!s.email ? `<span class="badge badge-unsent">No Email</span>` : ""}
              </div>
            </div>
            <span style="color:var(--emerald);font-weight:800;font-size:16px;">›</span>
          </button>`
        )
        .join("")
    : `<div class="small muted" style="text-align:center;padding:18px 8px;">No student found for "${esc(rawQ)}". Tap <b>🔄</b> to refresh or <b>+ Add</b>.</div>`;
}

$("studentSearch").addEventListener("input", (e) => renderStudentPicker(e.target.value));
$("refreshStudentsBtn").addEventListener("click", () => refreshStudentsList({ silent: false }));

document.addEventListener("click", (e) => {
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
    student.class_name ? `<span class="badge badge-class">${esc(student.class_name)}</span>` : "",
    student.its ? `<span class="badge badge-its">ITS ${esc(student.its)}</span>` : "",
    student.email
      ? `<button type="button" class="badge badge-jadeed badge-btn" data-open-edit-student="email" title="Tap to edit email">✉️ ${esc(student.email)}</button>`
      : `<button type="button" class="badge badge-unsent badge-btn" data-open-edit-student="email">+ Add Parent Email</button>`,
  ].join("");
}

function renderHomeworkEmailStatus() {
  const data = state.dayData;
  const st = state.activeStudent;
  if (!st) return;
  if (data?.email_sent_today) {
    $("hwEmailStatus").innerHTML = `<span class="badge badge-sent">✓ Daily Email Sent Today</span>${st.email ? ` <span class="muted">(${esc(st.email)})</span>` : ""} <button type="button" class="inline-link-btn" data-open-edit-student="email">✏️ Change</button>`;
  } else if (st.email) {
    $("hwEmailStatus").innerHTML = `Recipient: <b>${esc(st.email)}</b> <button type="button" class="inline-link-btn" data-open-edit-student="email">✏️ Change</button>`;
  } else {
    $("hwEmailStatus").innerHTML = `<span class="badge badge-unsent">No email on file</span> <button type="button" class="inline-link-btn" data-open-edit-student="email">+ Add Parent Email</button>`;
  }
}

// ============================================================================
// ACTIVE STUDENT WORKSPACE
// ============================================================================
async function selectStudent(student) {
  state.activeStudent = student;
  state.activeTab = "tasmee";
  pushRecentId(student.id);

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
  setSaveBadge("mrSaveBadge", "saving", "Loading…");
  setSaveBadge("jhSaveBadge", "saving", "Loading…");
  setSaveBadge("jdSaveBadge", "saving", "Loading…");
  setSaveBadge("hwSaveBadge", "saving", "Loading…");

  try {
    const data = await api(`/api/teacher/student-day?student_id=${encodeURIComponent(state.activeStudent.id)}`);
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

    // Build Murajat Cards (at least 1 active card ready to tap!)
    const defaultSipara = data.recent_siparas?.[0] || 30;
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
    state.juzulhaliCard = {
      session_id: jh?.id || null,
      pages: jh ? Math.max(1, Math.min(10, Number(jh.page_number) || 1)) : 1,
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
  } catch (err) {
    showToast(err.message, "err");
  }
}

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
            ${card.session_id ? `<button type="button" class="btn btn-danger-soft btn-sm" data-del-mr="${idx}" style="min-height:28px;padding:2px 8px;font-size:11px;">🗑️ Remove</button>` : ""}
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
      card.session_id = res.session.id;
      if (card.marks === null) card.marks = res.session.marks;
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
      card.session_id = res.session.id;
      if (card.marks === null) card.marks = res.session.marks;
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

  // Delete Murajat session
  const delMr = e.target.closest("[data-del-mr]");
  if (delMr) {
    const idx = Number(delMr.dataset.delMr);
    const card = state.murajatCards[idx];
    if (card?.session_id) {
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
        setSaveBadge("mrSaveBadge", "idle", "Cleared");
        showToast("Murajat session removed");
      } catch (err) {
        showToast(err.message, "err");
      }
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
  // Keep Tab 2 Monthly Takhteet dropdown intact
  $("planStartSurah").innerHTML = state.surahs
    .map((s) => `<option value="${s.number}">${s.number}. ${esc(s.name_en)} (${esc(s.name_ar)})</option>`)
    .join("");

  // Build Surah wheel ordered 114 (An-Naas) -> 1 (Al-Fatihah) for Hifz ergonomics
  state.jadeedWheel.surahOrder = [...state.surahs].sort((a, b) => b.number - a.number);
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

function checkClientForwardGuard() {
  const latest = state.dayData?.latest_jadeed;
  const alertEl = $("jdGuardAlert");
  const overrideWrap = $("jdAdminOverrideWrap");
  const isAdmin = state.user?.role === "admin";

  if (!latest) {
    alertEl.classList.add("hidden");
    overrideWrap.classList.add("hidden");
    $("saveJadeedBtn").disabled = false;
    return;
  }

  const sNum = Number(state.jadeedWheel.surahNumber);
  const ay = Number(state.jadeedWheel.ayahNumber);
  const pg = Number(resolveClientMushafPage(sNum, ay));
  const lS = Number(latest.surah_number);
  const lP = Number(latest.page_number);
  const lA = Number(latest.ayah_number);

  let blockReason = "";
  if (sNum === lS) {
    if (pg < lP || ay <= lA) {
      blockReason = `🔒 Must move forward past ${latest.surah_name} Ayah ${lA} (P:${lP}).`;
    }
  } else if (lS >= 58 && lS <= 114 && sNum > lS && sNum <= 114) {
    blockReason = `🔒 Backward Surah blocked: student is already on ${latest.surah_name} (#${lS}).`;
  }

  if (blockReason) {
    alertEl.textContent = blockReason;
    alertEl.classList.remove("hidden");
    if (isAdmin) {
      overrideWrap.classList.remove("hidden");
      $("saveJadeedBtn").disabled = !$("jdAdminOverride").checked;
    } else {
      overrideWrap.classList.add("hidden");
      $("saveJadeedBtn").disabled = true;
    }
  } else {
    alertEl.classList.add("hidden");
    overrideWrap.classList.add("hidden");
    $("jdAdminOverride").checked = false;
    $("saveJadeedBtn").disabled = false;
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
      // Finished the last ayah of previous Surah -> advance to next logical Surah Ayah 1
      initSurah = lS >= 58 && lS <= 114 ? Math.max(1, lS - 1) : Math.min(114, lS + 1);
      initAyah = 1;
    }
  } else {
    $("jdLatestInfo").textContent = "No previous Jadeed logged yet — starting fresh.";
  }

  $("jdSurahJump").value = "";
  $("jdJumpResults").classList.add("hidden");
  setJadeedSelection(initSurah, initAyah, { instant: true });
  requestAnimationFrame(() => syncJadeedWheelScrolls(true));

  // Today's logged entries (single-row delete!)
  $("jdTodayList").innerHTML = (data.jadeed || [])
    .map(
      (j) => `
      <div class="jadeed-entry-item">
        <div>
          <div style="font-weight:800;color:var(--emerald);">${esc(j.surah_name)} <span class="arabic" style="color:var(--muted);">(${esc(j.surah_ar)})</span></div>
          <div class="small muted">Page <b>${j.page_number}</b> · Ayah <b>${j.ayah_number}</b>${j.teacher_name ? ` · ${esc(j.teacher_name)}` : ""}</div>
        </div>
        <button type="button" class="btn btn-danger-soft btn-sm" data-del-jadeed="${esc(j.id)}">🗑️</button>
      </div>`
    )
    .join("");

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

  if (e.target.closest("#clearNoJadeedBtn")) {
    try {
      await api("/api/teacher/jadeed", {
        method: "POST",
        body: JSON.stringify({
          action: "clear_no_jadeed",
          student_id: state.activeStudent.id,
          activity_date: state.today,
        }),
      });
      showToast("No Jadeed cleared");
      await loadStudentDay();
    } catch (err) {
      showToast(err.message, "err");
    }
  }
});

$("saveJadeedBtn").addEventListener("click", async () => {
  const btn = $("saveJadeedBtn");
  btn.disabled = true;
  setSaveBadge("jdSaveBadge", "saving", "Saving…");
  try {
    const surahNumber = Number(state.jadeedWheel.surahNumber);
    const ayahNumber = Number(state.jadeedWheel.ayahNumber);
    const autoPage = resolveClientMushafPage(surahNumber, ayahNumber);
    await api("/api/teacher/jadeed", {
      method: "POST",
      body: JSON.stringify({
        action: "add",
        student_id: state.activeStudent.id,
        surah_number: surahNumber,
        ayah_number: ayahNumber,
        page_number: autoPage,
        admin_override: Boolean($("jdAdminOverride").checked),
        activity_date: state.today,
      }),
    });
    tapFeedback();
    showToast(`Jadeed saved ✓ (P:${autoPage} · A:${ayahNumber})`);
    $("noJadeedDrawer").classList.add("hidden");
    await loadStudentDay();
  } catch (err) {
    setSaveBadge("jdSaveBadge", "err", "Blocked");
    $("jdGuardAlert").textContent = err.message;
    $("jdGuardAlert").classList.remove("hidden");
    if (err.data?.can_override) {
      $("jdAdminOverrideWrap").classList.remove("hidden");
    }
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
    checkClientForwardGuard();
  }
});

$("confirmNoJadeedBtn").addEventListener("click", async () => {
  setSaveBadge("jdSaveBadge", "saving", "Saving…");
  try {
    await api("/api/teacher/jadeed", {
      method: "POST",
      body: JSON.stringify({
        action: "no_jadeed",
        student_id: state.activeStudent.id,
        reasons: state.noJadeedSelected,
        activity_date: state.today,
      }),
    });
    $("noJadeedDrawer").classList.add("hidden");
    showToast("Marked No Jadeed today");
    await loadStudentDay();
  } catch (err) {
    setSaveBadge("jdSaveBadge", "err", "Error");
    showToast(err.message, "err");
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
  const btn = $("saveAndEmailBtn");
  btn.disabled = true;
  btn.textContent = "Saving & Sending Email…";
  try {
    await saveHomeworkOnly();
    const res = await api("/api/teacher/send-email", {
      method: "POST",
      body: JSON.stringify({
        student_id: state.activeStudent.id,
        activity_date: state.today,
      }),
    });
    $("hwEmailStatus").innerHTML = `<span class="badge badge-sent">✓ ${esc(res.message)}</span>`;
    showToast(res.message);
  } catch (err) {
    $("hwEmailStatus").innerHTML = `<div class="alert-box alert-error" style="word-break:break-word;">${esc(err.message)}</div>`;
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "💾 Save & ✉️ Send Daily Email";
  }
});

// ============================================================================
// TAB 2: MOBILE-FIRST MONTHLY TAKHTEET (1-Month Jadeed Planner)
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
}

$("planMonth").addEventListener("change", () => {
  state.planner.month = Number($("planMonth").value);
  loadPlannerMonth();
});
$("planYear").addEventListener("change", () => {
  state.planner.year = Number($("planYear").value);
  loadPlannerMonth();
});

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

// Compute exact ayahs per day based on paceMode ('pages' or 'ayahs') & advance cleanly across Surahs
function generatePlanDays({ year, month, startSurah, startAyah, paceMode, paceValue, direction, existingDays = null }) {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = [];

  // Build ordered Surah sequence starting at startSurah
  let curSurah = Number(startSurah) || 114;
  let curAyah = Math.max(1, Number(startAyah) || 1);

  const advanceOneDay = () => {
    const sMeta = state.quranMeta?.[String(curSurah)];
    if (!sMeta?.pages) return { surah: curSurah, surah_name: `Surah ${curSurah}`, page: 1, from_ayah: 1, to_ayah: 1 };
    const flat = getSurahAllAyahs(curSurah);
    let idx = flat.findIndex((x) => x.ayah >= curAyah);
    if (idx < 0) idx = flat.length - 1;

    const startItem = flat[idx];
    let stepCount = 5;
    if (paceMode === "ayahs") {
      stepCount = Math.max(1, Math.round(Number(paceValue) || 5));
    } else {
      // Estimate ayahs on current page scaled by fraction (1, 0.5, 0.25)
      const ayahsOnPage = sMeta.pages[String(startItem.page)]?.length || 12;
      stepCount = Math.max(1, Math.round(ayahsOnPage * (Number(paceValue) || 0.5)));
    }

    const endIdx = Math.min(flat.length - 1, idx + stepCount - 1);
    const endItem = flat[endIdx];

    // Advance pointer for next day
    if (endIdx + 1 < flat.length) {
      curAyah = flat[endIdx + 1].ayah;
    } else {
      curSurah = direction === "forward" ? Math.min(114, curSurah + 1) : Math.max(1, curSurah - 1);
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
    const include = prevRow ? Boolean(prevRow.include) : wd !== 0; // Sundays off by default

    if (!include) {
      days.push({
        date: iso,
        day: DAY_NAMES[wd],
        include: false,
        surah_number: null,
        surah_name: "",
        page: null,
        from_ayah: null,
        to_ayah: null,
      });
    } else if (prevRow?.pinned) {
      // Respect user-edited pinned day and ripple pointer after it
      days.push({ ...prevRow, date: iso, day: DAY_NAMES[wd], include: true });
      const flat = getSurahAllAyahs(prevRow.surah_number);
      const nextPos = flat.find((x) => x.ayah > Number(prevRow.to_ayah));
      if (nextPos) {
        curSurah = prevRow.surah_number;
        curAyah = nextPos.ayah;
      } else {
        curSurah = direction === "forward" ? Math.min(114, prevRow.surah_number + 1) : Math.max(1, prevRow.surah_number - 1);
        curAyah = 1;
      }
    } else {
      const seg = advanceOneDay();
      days.push({
        date: iso,
        day: DAY_NAMES[wd],
        include: true,
        ...seg,
      });
    }
  }
  return days;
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

    // Pre-fill Start Surah & Ayah cleanly
    const startSurah = res.suggested_start?.surah_number || 114;
    const startAyah = res.suggested_start?.ayah || 1;
    $("planStartSurah").value = String(startSurah);
    $("planStartAyah").value = String(startAyah);
    $("planDirection").value = startSurah >= 58 ? "reverse" : "forward";
    state.planner.direction = $("planDirection").value;

    if (res.locked && res.plan) {
      const rawDays = res.plan.days || res.plan.rows || [];
      // Normalize both v2 and legacy Streamlit locked JSON rows!
      state.planner.days = rawDays.map((r) => ({
        date: r.date || r.Date || "",
        day: r.day || r.Day || "",
        include: r.include ?? r["Include?"] ?? true,
        surah_number: r.surah_number || null,
        surah_name: r.surah_name || r.Surah || "",
        page: r.page || r.Page || "",
        from_ayah: r.from_ayah ?? r["From Ayah"] ?? "",
        to_ayah: r.to_ayah ?? r["To Ayah"] ?? "",
      }));
    } else {
      state.planner.days = generatePlanDays({
        year: state.planner.year,
        month: state.planner.month,
        startSurah,
        startAyah,
        paceMode: state.planner.paceMode,
        paceValue: state.planner.paceMode === "ayahs" ? Number($("planCustomAyahs").value) : state.planner.paceValue,
        direction: state.planner.direction,
      });
    }

    renderPlannerUI();
  } catch (err) {
    showToast(err.message, "err");
  }
}

function renderPlannerUI() {
  const p = state.planner;
  const activeDays = p.days.filter((d) => d.include);
  const actualDays = p.actuals?.distinct_days || 0;
  const pct = activeDays.length > 0 ? Math.min(100, Math.round((actualDays / activeDays.length) * 100)) : 0;

  $("planLockBadge").className = `save-badge ${p.locked ? "saved" : "idle"}`;
  $("planLockBadge").textContent = p.locked ? "🔒 Locked" : "Draft";
  $("planSettingsCard").classList.toggle("hidden", p.locked);
  $("lockPlanBtn").classList.toggle("hidden", p.locked);
  $("unlockPlanBtn").classList.toggle("hidden", !p.locked);

  $("planKpiDays").textContent = `${actualDays} / ${activeDays.length}`;
  $("planKpiPct").textContent = `${pct}%`;
  $("planProgressFill").style.width = `${pct}%`;

  const lastPlanned = activeDays[activeDays.length - 1];
  $("planKpiEnd").textContent = lastPlanned ? `${lastPlanned.surah_name} P:${lastPlanned.page}` : "—";
  const actLatest = p.actuals?.latest;
  $("planKpiActual").textContent = actLatest ? `${actLatest.surah_name} P:${actLatest.page}` : "None yet";

  // Vertical 1-line Mobile Day Cards (ZERO horizontal scroll!)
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
      return `
        <div class="plan-day-card">
          <div class="plan-day-row">
            <div class="plan-day-left">
              ${!p.locked ? `<input type="checkbox" checked data-plan-toggle="${idx}" style="width:18px;height:18px;flex-shrink:0;" />` : ""}
              <div style="min-width:0;">
                <div class="plan-day-main">${esc(d.day)} ${esc(dd)} · ${esc(d.surah_name)}</div>
                <div class="plan-day-sub">Page ${esc(d.page)} · Ayah ${esc(d.from_ayah)}–${esc(d.to_ayah)}</div>
              </div>
            </div>
            ${!p.locked ? `<button type="button" class="btn btn-subtle btn-sm" data-plan-edit="${idx}" style="min-height:30px;padding:2px 8px;">${isEditing ? "Done" : "✎"}</button>` : ""}
          </div>
          ${
            isEditing
              ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);">
                  <div class="two-col">
                    <div class="field" style="margin-bottom:6px;">
                      <label>From Ayah</label>
                      <input type="number" class="input" id="editFrom_${idx}" min="1" value="${esc(d.from_ayah)}" style="min-height:36px;padding:6px 8px;" />
                    </div>
                    <div class="field" style="margin-bottom:6px;">
                      <label>To Ayah</label>
                      <input type="number" class="input" id="editTo_${idx}" min="1" value="${esc(d.to_ayah)}" style="min-height:36px;padding:6px 8px;" />
                    </div>
                  </div>
                  <button type="button" class="btn btn-primary btn-sm btn-block" data-plan-apply="${idx}">Apply & Ripple Forward</button>
                </div>`
              : ""
          }
        </div>`;
    })
    .join("");
}

$("generatePlanBtn").addEventListener("click", () => {
  state.planner.direction = $("planDirection").value;
  const paceVal = state.planner.paceMode === "ayahs" ? Number($("planCustomAyahs").value) : state.planner.paceValue;
  state.planner.days = generatePlanDays({
    year: state.planner.year,
    month: state.planner.month,
    startSurah: Number($("planStartSurah").value),
    startAyah: Number($("planStartAyah").value),
    paceMode: state.planner.paceMode,
    paceValue: paceVal,
    direction: state.planner.direction,
  });
  state.planner.editingIdx = -1;
  renderPlannerUI();
  showToast("Plan generated ✓");
});

document.addEventListener("change", (e) => {
  const tgl = e.target.closest("[data-plan-toggle]");
  if (tgl) {
    const idx = Number(tgl.dataset.planToggle);
    state.planner.days[idx].include = tgl.checked;
    const paceVal = state.planner.paceMode === "ayahs" ? Number($("planCustomAyahs").value) : state.planner.paceValue;
    state.planner.days = generatePlanDays({
      year: state.planner.year,
      month: state.planner.month,
      startSurah: Number($("planStartSurah").value),
      startAyah: Number($("planStartAyah").value),
      paceMode: state.planner.paceMode,
      paceValue: paceVal,
      direction: $("planDirection").value,
      existingDays: state.planner.days,
    });
    renderPlannerUI();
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
    d.from_ayah = Math.max(1, Number($(`editFrom_${idx}`).value) || 1);
    d.to_ayah = Math.max(d.from_ayah, Number($(`editTo_${idx}`).value) || d.from_ayah);
    d.pinned = true;
    const paceVal = state.planner.paceMode === "ayahs" ? Number($("planCustomAyahs").value) : state.planner.paceValue;
    state.planner.days = generatePlanDays({
      year: state.planner.year,
      month: state.planner.month,
      startSurah: Number($("planStartSurah").value),
      startAyah: Number($("planStartAyah").value),
      paceMode: state.planner.paceMode,
      paceValue: paceVal,
      direction: $("planDirection").value,
      existingDays: state.planner.days,
    });
    state.planner.editingIdx = -1;
    renderPlannerUI();
    showToast("Updated & rippled forward ✓");
  }
});

$("lockPlanBtn").addEventListener("click", async () => {
  const btn = $("lockPlanBtn");
  btn.disabled = true;
  try {
    await api("/api/teacher/planner", {
      method: "POST",
      body: JSON.stringify({
        action: "lock",
        student_id: state.activeStudent.id,
        year: state.planner.year,
        month: state.planner.month,
        pace_mode: state.planner.paceMode,
        pace_value: state.planner.paceValue,
        days: state.planner.days,
      }),
    });
    state.planner.locked = true;
    renderPlannerUI();
    showToast("Monthly Takhteet Locked ✓");
  } catch (err) {
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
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
    const res = await api("/api/teacher/planner", {
      method: "POST",
      body: JSON.stringify({
        action: "email",
        student_id: state.activeStudent.id,
        year: state.planner.year,
        month: state.planner.month,
        days: state.planner.days,
      }),
    });
    showToast(`Plan emailed to ${res.to} ✓`);
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
    showToast(err.message, "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "✉️ Email Plan";
  }
});

$("printPlanBtn").addEventListener("click", () => window.print());

boot();

