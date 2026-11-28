// Project Vercel — Upgraded 4-School Collective Admin USR Portal
// Features: Segment-Delta Jadeed Pages + Class & Teacher Filters + Student USR + Daily Email & Activity Log + 1-Click Paginated Backup

const state = {
  tab: "jp", // 'jp' | 'usr' | 'email'
  sources: [],
  students: [],
  // Jadeed Pages state
  jpMonths: 3,
  jpData: null,
  jpSchool: "all",
  jpTeacher: "",
  jpSort: "total_desc",
  jpQuery: "",
  // USR state
  usrStudent: null,
  usrCache: {},
  usrCurKey: "",
  usrFromJp: false,
  // Email Log state
  emDate: "",
  emData: null,
  emSchool: "all",
  emStatus: "all",
  emQuery: "",
  batchRunning: false,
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
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function getRecentUsr() {
  try {
    return JSON.parse(localStorage.getItem("pv_admin_recent_usr") || "[]");
  } catch {
    return [];
  }
}
function pushRecentUsr(st) {
  const item = {
    id: st.id,
    full_name: st.full_name,
    class_name: st.class_name || "",
    its: st.its || "",
    source_id: st.source_id,
    source_short: st.source_short || st.source_label,
    source_color: st.source_color || "#0E6B50",
  };
  const next = [item, ...getRecentUsr().filter((x) => !(x.id === item.id && x.source_id === item.source_id))].slice(0, 6);
  try {
    localStorage.setItem("pv_admin_recent_usr", JSON.stringify(next));
  } catch {}
}

function setWarnings(warnings) {
  if (warnings && warnings.length) {
    $("admWarnings").textContent = `⚠️ ${warnings.join(" | ")}`;
    $("admWarnings").classList.remove("hidden");
  } else {
    $("admWarnings").classList.add("hidden");
  }
}

function switchTab(tab) {
  state.tab = tab;
  $("admTabJp").classList.toggle("active", tab === "jp");
  $("admTabUsr").classList.toggle("active", tab === "usr");
  $("admTabEmail").classList.toggle("active", tab === "email");
  $("panelJp").classList.toggle("hidden", tab !== "jp");
  $("panelUsr").classList.toggle("hidden", tab !== "usr");
  $("panelEmail").classList.toggle("hidden", tab !== "email");

  if (tab === "usr") {
    if (!state.students.length) loadStudentsList();
    renderUsrRecents();
  } else if (tab === "email" && !state.emData) {
    loadEmailLog();
  }
}

$("admTabJp").addEventListener("click", () => switchTab("jp"));
$("admTabUsr").addEventListener("click", () => switchTab("usr"));
$("admTabEmail").addEventListener("click", () => switchTab("email"));

$("refreshBtn").addEventListener("click", () => {
  if (state.tab === "jp") loadJadeedPages();
  else if (state.tab === "email") loadEmailLog();
  else if (state.tab === "usr" && state.usrStudent) {
    state.usrCache = {};
    const [y, m] = state.usrCurKey.split("-").map(Number);
    loadUsr(state.usrStudent, y, m);
  }
});

// ============================================================================
// TAB 1: COLLECTIVE JADEED PAGES (SEGMENT-DELTA + CLASS + TEACHER)
// ============================================================================
async function loadJadeedPages() {
  $("jpTableWrap").innerHTML = `<div class="muted small" style="padding:20px;text-align:center;">Loading 4-school Jadeed Pages…</div>`;
  try {
    const data = await api(`/api/admin/jadeed-pages?months=${state.jpMonths}`);
    state.jpData = data;
    state.sources = data.sources || [];
    if (!state.emDate && data.today) {
      state.emDate = data.today;
      $("emDate").value = data.today;
    }
    setWarnings(data.warnings);
    renderJpFilters();
    renderJpTable();
    renderBackupModalButtons();
  } catch (err) {
    $("jpTableWrap").innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
  }
}

function renderJpFilters() {
  const sources = state.jpData?.sources || [];
  const totalAll = sources.reduce((a, s) => a + (s.count || 0), 0);
  $("jpSchoolPills").innerHTML = [
    `<button type="button" class="chip ${state.jpSchool === "all" ? "active" : ""}" data-jp-src="all">All (${totalAll})</button>`,
    ...sources.map(
      (s) =>
        `<button type="button" class="chip ${state.jpSchool === s.id ? "active" : ""}" data-jp-src="${esc(s.id)}" style="${state.jpSchool === s.id ? `background:${esc(s.color)};border-color:${esc(s.color)};color:#fff;` : ""}">${esc(s.short || s.label)} (${s.count})</button>`
    ),
  ].join("");

  const teachers = state.jpData?.teachers || [];
  $("jpTeacherFilter").innerHTML = [
    `<option value="">All Teachers (${teachers.length})</option>`,
    ...teachers.map((t) => `<option value="${esc(t)}" ${state.jpTeacher === t ? "selected" : ""}>👨‍🏫 ${esc(t)}</option>`),
  ].join("");
}

function renderJpTable() {
  if (!state.jpData) return;
  const months = state.jpData.months || [];
  const q = state.jpQuery.trim().toLowerCase();

  let list = (state.jpData.rows || []).filter((r) => {
    if (state.jpSchool !== "all" && r.source_id !== state.jpSchool) return false;
    if (state.jpTeacher && !(r.teachers || []).includes(state.jpTeacher) && r.latest_teacher !== state.jpTeacher) return false;
    if (q) {
      return (
        r.full_name.toLowerCase().includes(q) ||
        (r.class_name && r.class_name.toLowerCase().includes(q)) ||
        (r.its && r.its.includes(q)) ||
        (r.latest_teacher && r.latest_teacher.toLowerCase().includes(q))
      );
    }
    return true;
  });

  // Sort
  if (state.jpSort === "total_desc") {
    list.sort((a, b) => b.total - a.total || b.curr - a.curr || a.full_name.localeCompare(b.full_name));
  } else if (state.jpSort === "curr_desc") {
    list.sort((a, b) => b.curr - a.curr || b.total - a.total || a.full_name.localeCompare(b.full_name));
  } else if (state.jpSort === "zero_first") {
    list.sort((a, b) => a.total - b.total || a.full_name.localeCompare(b.full_name));
  } else {
    list.sort((a, b) => a.full_name.localeCompare(b.full_name));
  }

  // KPIs
  const totalPages = list.reduce((a, r) => a + r.total, 0);
  const activeCnt = list.filter((r) => r.total > 0).length;
  $("jpKpiStudents").textContent = String(list.length);
  $("jpKpiTotal").textContent = String(totalPages);
  $("jpKpiActive").textContent = `${activeCnt}`;
  $("jpKpiAvg").textContent = list.length ? (totalPages / list.length).toFixed(1) : "0";
  $("jpCountBadge").textContent = `${list.length} shown`;

  if (!list.length) {
    $("jpTableWrap").innerHTML = `<div class="muted small" style="padding:18px;text-align:center;">No matching students found.</div>`;
    return;
  }

  // Show at most 3 month columns cleanly on mobile (or all 6 when 6-Mo selected)
  const displayMonths = months;
  const thMonths = displayMonths.map((m) => `<th class="num-col">${esc(m.short)}</th>`).join("");

  const trs = list
    .map((r, i) => {
      const mCells = displayMonths
        .map((m) => {
          const v = r.months[m.key] || 0;
          return `<td class="num-col" style="font-weight:${v > 0 ? "700" : "400"};color:${v > 0 ? "var(--ink)" : "#B0A899"};">${v}</td>`;
        })
        .join("");

      const latestBadge = r.latest?.surah
        ? `<span class="badge badge-jadeed">✨ ${esc(r.latest.surah)}${r.latest.page ? ` P:${r.latest.page}` : ""}${r.latest.ayah ? ` A:${r.latest.ayah}` : ""}</span>`
        : `<span class="badge badge-its">No Jadeed</span>`;

      return `<tr class="clickable" data-drill-src="${esc(r.source_id)}" data-drill-id="${esc(r.id)}">
        <td style="width:24px;color:var(--muted);font-size:11px;font-weight:700;">${i + 1}</td>
        <td>
          <div style="font-weight:700;color:var(--ink);font-size:13px;">${esc(r.full_name)}</div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;">
            <span class="badge badge-school" style="background:${esc(r.source_color)}">${esc(r.source_short || r.source_label)}</span>
            ${r.class_name ? `<span class="badge badge-class">${esc(r.class_name)}</span>` : ""}
            ${r.latest_teacher ? `<span class="badge badge-teacher">👤 ${esc(r.latest_teacher.split(" ")[0])}</span>` : ""}
            ${latestBadge}
          </div>
        </td>
        ${mCells}
        <td class="num-col"><span class="tot-badge ${r.total === 0 ? "zero" : ""}">${r.total}</span></td>
      </tr>`;
    })
    .join("");

  $("jpTableWrap").innerHTML = `
    <table class="table-clean">
      <thead>
        <tr>
          <th style="width:24px;">#</th>
          <th>Student · School · Class · Jadeed</th>
          ${thMonths}
          <th class="num-col">Tot</th>
        </tr>
      </thead>
      <tbody>${trs}</tbody>
    </table>`;
}

$("jpSearch").addEventListener("input", (e) => {
  state.jpQuery = e.target.value;
  renderJpTable();
});
$("jpTeacherFilter").addEventListener("change", (e) => {
  state.jpTeacher = e.target.value;
  renderJpTable();
});
$("jpSortSelect").addEventListener("change", (e) => {
  state.jpSort = e.target.value;
  renderJpTable();
});

document.addEventListener("click", (e) => {
  const srcBtn = e.target.closest("[data-jp-src]");
  if (srcBtn) {
    state.jpSchool = srcBtn.dataset.jpSrc;
    renderJpFilters();
    renderJpTable();
    return;
  }

  const mBtn = e.target.closest("[data-jp-months]");
  if (mBtn) {
    state.jpMonths = Number(mBtn.dataset.jpMonths);
    document.querySelectorAll("[data-jp-months]").forEach((b) => b.classList.remove("active"));
    mBtn.classList.add("active");
    loadJadeedPages();
    return;
  }

  // 1-tap drill-down from Jadeed Pages row -> Student USR!
  const row = e.target.closest("[data-drill-id]");
  if (row) {
    const srcId = row.dataset.drillSrc;
    const stId = row.dataset.drillId;
    const found = (state.jpData?.rows || []).find((x) => x.id === stId && x.source_id === srcId);
    if (found) {
      state.usrFromJp = true;
      $("usrBackBtn").classList.remove("hidden");
      switchTab("usr");
      openStudentUsr(found);
    }
    return;
  }
});

// ============================================================================
// TAB 2: STUDENT USR (3-IN-1 MONTHLY REPORT WITH TEACHER & CLASS)
// ============================================================================
async function loadStudentsList() {
  try {
    const data = await api("/api/admin/students");
    state.students = data.students || [];
    if (!state.sources.length) {
      state.sources = data.sources || [];
      renderBackupModalButtons();
    }
  } catch (err) {
    showToast(err.message, "err");
  }
}

function renderUsrRecents() {
  const recents = getRecentUsr();
  if (!recents.length) {
    $("usrRecentsWrap").classList.add("hidden");
    return;
  }
  $("usrRecentsWrap").classList.remove("hidden");
  $("usrRecentsChips").innerHTML = recents
    .map(
      (r) =>
        `<button type="button" class="chip" data-usr-pick-src="${esc(r.source_id)}" data-usr-pick-id="${esc(r.id)}">
          <span style="width:8px;height:8px;border-radius:50%;background:${esc(r.source_color)};display:inline-block;"></span>
          ${esc(r.full_name.split(" ").slice(0, 2).join(" "))}
        </button>`
    )
    .join("");
}

$("usrSearch").addEventListener("input", (e) => {
  const q = e.target.value.trim().toLowerCase();
  const box = $("usrSearchResults");
  if (!q) {
    box.classList.add("hidden");
    return;
  }
  const pool = state.students.length ? state.students : state.jpData?.rows || [];
  const hits = pool
    .filter(
      (s) =>
        s.full_name.toLowerCase().includes(q) ||
        (s.class_name && s.class_name.toLowerCase().includes(q)) ||
        (s.its && s.its.includes(q))
    )
    .slice(0, 30);

  box.innerHTML = hits.length
    ? hits
        .map(
          (s) => `
          <button type="button" class="student-row" data-usr-pick-src="${esc(s.source_id)}" data-usr-pick-id="${esc(s.id)}">
            <div>
              <div style="font-weight:700;">${esc(s.full_name)}</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:3px;">
                <span class="badge badge-school" style="background:${esc(s.source_color)}">${esc(s.source_short || s.source_label)}</span>
                ${s.class_name ? `<span class="badge badge-class">${esc(s.class_name)}</span>` : ""}
                ${s.its ? `<span class="badge badge-its">ITS ${esc(s.its)}</span>` : ""}
              </div>
            </div>
            <span style="color:var(--emerald);font-weight:800;">›</span>
          </button>`
        )
        .join("")
    : `<div class="muted small" style="padding:10px;">No students found.</div>`;
  box.classList.remove("hidden");
});

$("usrBackBtn").addEventListener("click", () => {
  state.usrFromJp = false;
  $("usrBackBtn").classList.add("hidden");
  switchTab("jp");
});

document.addEventListener("click", (e) => {
  const pick = e.target.closest("[data-usr-pick-id]");
  if (pick) {
    const srcId = pick.dataset.usrPickSrc;
    const stId = pick.dataset.usrPickId;
    const pool = [...state.students, ...(state.jpData?.rows || []), ...getRecentUsr()];
    const st = pool.find((x) => x.id === stId && x.source_id === srcId);
    if (st) {
      $("usrSearchResults").classList.add("hidden");
      $("usrSearch").value = "";
      openStudentUsr(st);
    }
  }
});

async function openStudentUsr(student) {
  state.usrStudent = student;
  state.usrCache = {};
  pushRecentUsr(student);
  renderUsrRecents();
  $("usrDetailWrap").classList.remove("hidden");
  const today = state.jpData?.today || new Date().toISOString().slice(0, 10);
  const [y, m] = today.split("-").map(Number);
  await loadUsr(student, y, m);
}

async function loadUsr(student, year, month) {
  const key = `${year}-${String(month).padStart(2, "0")}`;
  state.usrCurKey = key;

  if (state.usrCache[key]) {
    renderUsrMonth(state.usrCache[key]);
    return;
  }

  $("usrTableWrap").innerHTML = `<div class="muted small" style="padding:18px;text-align:center;">Loading USR…</div>`;
  try {
    const res = await api(
      `/api/admin/usr?source_id=${encodeURIComponent(student.source_id)}&student_id=${encodeURIComponent(student.id)}&year=${year}&month=${month}&span=3`
    );
    state.usrStudent = res.student;
    for (const [mk, payload] of Object.entries(res.months || {})) {
      state.usrCache[mk] = payload;
    }
    renderUsrHeader(res.student);
    renderUsrMonth(state.usrCache[key]);
  } catch (err) {
    $("usrTableWrap").innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
  }
}

function renderUsrHeader(st) {
  $("usrStName").textContent = st.full_name;
  $("usrStBadges").innerHTML = [
    `<span class="badge badge-school" style="background:${esc(st.source_color)}">${esc(st.source_short || st.source_label)}</span>`,
    st.class_name ? `<span class="badge badge-class">${esc(st.class_name)}</span>` : "",
    st.its ? `<span class="badge badge-its">ITS ${esc(st.its)}</span>` : "",
  ].join("");
}

function renderUsrMonth(monthData) {
  if (!monthData) return;
  $("usrMonthLabel").textContent = monthData.label;
  $("usrJadeedKpi").textContent = String(monthData.kpis.jadeed_count);
  $("usrAttNote").textContent =
    monthData.kpis.attendance_pct !== null
      ? `Attendance (Mon–Sat): ${monthData.kpis.active_days}/${monthData.kpis.working_days} (${monthData.kpis.attendance_pct}%)`
      : "No working days yet";

  const rowsHtml = (monthData.days || [])
    .filter((d) => !d.is_future)
    .map((d) => {
      if (d.is_off_empty) {
        return `<tr style="background:#FAF8F2;color:var(--muted);">
          <td style="width:52px;font-weight:700;">${esc(d.day)} ${esc(d.weekday)}</td>
          <td colspan="3" style="font-style:italic;font-size:11.5px;">Sunday / Off</td>
        </tr>`;
      }
      if (d.is_absent) {
        return `<tr style="background:#FEF2F2;">
          <td style="width:52px;font-weight:700;color:var(--danger);">${esc(d.day)} ${esc(d.weekday)}</td>
          <td colspan="3"><span class="badge badge-absent">Absent</span></td>
        </tr>`;
      }

      const mrTxt = d.murajat
        .map((m) => {
          const pills = (m.pills || []).map((p) => p.label).join(", ");
          return `<div><b>${esc(m.label)}</b> ${m.marks !== null ? `<span style="color:var(--emerald);font-weight:800;">${m.marks}/10</span>` : ""}${pills ? `<div style="font-size:10.5px;color:#9B2C2C;">${esc(pills)}</div>` : ""}</div>`;
        })
        .join("") || `<span class="muted">—</span>`;

      const jhTxt = d.juzulhali
        .map((j) => {
          const pills = (j.pills || []).map((p) => p.label).join(", ");
          return `<div><b>${esc(j.label)}</b> ${j.marks !== null ? `<span style="color:var(--emerald);font-weight:800;">${j.marks}/10</span>` : ""}${pills ? `<div style="font-size:10.5px;color:#9B2C2C;">${esc(pills)}</div>` : ""}</div>`;
        })
        .join("") || `<span class="muted">—</span>`;

      const jdTxt = d.jadeed.length
        ? d.jadeed.map((j) => `<div><b>${esc(j.surah)}</b> <span class="muted">P:${esc(j.page)} A:${esc(j.ayah)}</span></div>`).join("")
        : d.no_jadeed
        ? `<span class="badge badge-unsent">No Jadeed${d.no_jadeed_reasons?.length ? `: ${esc(d.no_jadeed_reasons.join(", "))}` : ""}</span>`
        : `<span class="muted">—</span>`;

      const teacherChip = d.teachers?.length
        ? `<div style="margin-top:3px;"><span class="badge badge-teacher" style="font-size:10px;">👤 ${esc(d.teachers.map((t) => t.split(" ")[0]).join(", "))}</span></div>`
        : "";

      return `<tr>
        <td style="width:52px;font-weight:700;vertical-align:top;">${esc(d.day)} ${esc(d.weekday)}${teacherChip}</td>
        <td style="vertical-align:top;">${mrTxt}</td>
        <td style="vertical-align:top;">${jhTxt}</td>
        <td style="vertical-align:top;">${jdTxt}</td>
      </tr>`;
    })
    .join("");

  $("usrTableWrap").innerHTML = `
    <table class="table-clean">
      <thead>
        <tr>
          <th style="width:56px;">Date</th>
          <th>Murajat</th>
          <th>Juz'Hali</th>
          <th>Jadeed</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || `<tr><td colspan="4" class="muted" style="text-align:center;padding:16px;">No entries yet this month.</td></tr>`}</tbody>
    </table>`;
}

function shiftMonthKey(key, delta) {
  const [y, m] = key.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 + 1 };
}

$("usrPrevMonth").addEventListener("click", () => {
  if (!state.usrStudent || !state.usrCurKey) return;
  const { year, month } = shiftMonthKey(state.usrCurKey, -1);
  loadUsr(state.usrStudent, year, month);
});
$("usrNextMonth").addEventListener("click", () => {
  if (!state.usrStudent || !state.usrCurKey) return;
  const { year, month } = shiftMonthKey(state.usrCurKey, 1);
  loadUsr(state.usrStudent, year, month);
});
$("usrPrintBtn").addEventListener("click", () => window.print());

// ============================================================================
// TAB 3: COLLECTIVE DAILY EMAIL & ACTIVITY LOG (NEW!)
// ============================================================================
async function loadEmailLog() {
  const dateParam = state.emDate ? `?date=${encodeURIComponent(state.emDate)}` : "";
  $("emCardsList").innerHTML = `<div class="card muted small" style="text-align:center;">Loading daily email & activity status…</div>`;
  try {
    const data = await api(`/api/admin/email-log${dateParam}`);
    state.emData = data;
    state.emDate = data.date;
    $("emDate").value = data.date;
    setWarnings(data.warnings);
    renderEmailLogPills();
    renderEmailLogList();
  } catch (err) {
    $("emCardsList").innerHTML = `<div class="alert-box alert-error">${esc(err.message)}</div>`;
  }
}

function renderEmailLogPills() {
  const sources = state.emData?.sources || [];
  const totalAll = sources.reduce((a, s) => a + (s.count || 0), 0);
  $("emSchoolPills").innerHTML = [
    `<button type="button" class="chip ${state.emSchool === "all" ? "active" : ""}" data-em-src="all">All (${totalAll})</button>`,
    ...sources.map(
      (s) =>
        `<button type="button" class="chip ${state.emSchool === s.id ? "active" : ""}" data-em-src="${esc(s.id)}" style="${state.emSchool === s.id ? `background:${esc(s.color)};border-color:${esc(s.color)};color:#fff;` : ""}">${esc(s.short || s.label)}</button>`
    ),
  ].join("");
}

function getFilteredEmailRows() {
  const q = state.emQuery.trim().toLowerCase();
  return (state.emData?.rows || []).filter((r) => {
    if (state.emSchool !== "all" && r.source_id !== state.emSchool) return false;
    if (state.emStatus === "unsent" && r.sent) return false;
    if (state.emStatus === "sent" && !r.sent) return false;
    if (state.emStatus === "absent" && !r.is_absent) return false;
    if (state.emStatus === "present" && (r.is_absent || r.is_off_day)) return false;
    if (state.emStatus === "no_email" && r.email) return false;
    if (q) {
      return (
        r.full_name.toLowerCase().includes(q) ||
        (r.class_name && r.class_name.toLowerCase().includes(q)) ||
        (r.teachers || []).some((t) => t.toLowerCase().includes(q))
      );
    }
    return true;
  });
}

function renderEmailLogList() {
  if (!state.emData) return;
  const schoolPool = (state.emData.rows || []).filter((r) => state.emSchool === "all" || r.source_id === state.emSchool);
  const presentCnt = schoolPool.filter((r) => !r.is_absent && !r.is_off_day).length;
  const absentCnt = schoolPool.filter((r) => r.is_absent).length;
  const sentCnt = schoolPool.filter((r) => r.sent).length;

  $("emKpiTotal").textContent = String(schoolPool.length);
  $("emKpiPresent").textContent = String(presentCnt);
  $("emKpiAbsent").textContent = String(absentCnt);
  $("emKpiSent").textContent = String(sentCnt);

  const list = getFilteredEmailRows();
  const sendableUnsent = list.filter((r) => !r.sent && r.email && !r.is_off_day);
  $("sendAllUnsentBtn").textContent = `⚡ Send All Unsent (${sendableUnsent.length})`;
  $("sendAllUnsentBtn").disabled = state.batchRunning || sendableUnsent.length === 0;

  if (!list.length) {
    $("emCardsList").innerHTML = `<div class="card muted small" style="text-align:center;">No matching students.</div>`;
    return;
  }

  $("emCardsList").innerHTML = list
    .map(
      (r) => `
      <div class="card" style="padding:10px 12px;margin-top:7px;">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
          <div style="min-width:0;flex:1;">
            <div style="font-weight:700;font-size:13.5px;">${esc(r.full_name)}</div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:3px;">
              <span class="badge badge-school" style="background:${esc(r.source_color)}">${esc(r.source_short || r.source_label)}</span>
              ${r.class_name ? `<span class="badge badge-class">${esc(r.class_name)}</span>` : ""}
              ${r.teachers?.length ? `<span class="badge badge-teacher">👤 ${esc(r.teachers.map((t) => t.split(" ")[0]).join(", "))}</span>` : ""}
              ${r.is_absent ? `<span class="badge badge-absent">Absent</span>` : r.is_off_day ? `<span class="badge badge-its">Off Day</span>` : ""}
            </div>
            <div class="act-pills">
              <span class="act-pill ${r.has_murajat ? "yes" : "no"}">Mr ${r.has_murajat ? "✓" : "–"}</span>
              <span class="act-pill ${r.has_juzulhali ? "yes" : "no"}">Jz ${r.has_juzulhali ? "✓" : "–"}</span>
              <span class="act-pill ${r.has_jadeed ? "yes" : "no"}">Jd ${r.has_jadeed ? "✓" : r.has_no_jadeed ? "No" : "–"}</span>
              <span class="act-pill ${r.has_hw ? "yes" : "no"}">HW ${r.has_hw ? "✓" : "–"}</span>
            </div>
          </div>
          <div style="text-align:right;flex-shrink:0;">
            ${r.sent ? `<div class="badge badge-sent" style="margin-bottom:5px;">✓ Sent</div>` : `<div class="badge badge-unsent" style="margin-bottom:5px;">Unsent</div>`}
            <div>
              ${
                r.email
                  ? `<button type="button" class="btn ${r.sent ? "btn-subtle" : "btn-primary"} btn-sm" data-em-send="${esc(r.source_id)}:${esc(r.id)}">${r.sent ? "Resend" : "✉️ Send"}</button>`
                  : `<span class="small muted">No email</span>`
              }
            </div>
          </div>
        </div>
      </div>`
    )
    .join("");
}

$("emDate").addEventListener("change", () => {
  state.emDate = $("emDate").value;
  loadEmailLog();
});
$("emStatusFilter").addEventListener("change", (e) => {
  state.emStatus = e.target.value;
  renderEmailLogList();
});
$("emSearch").addEventListener("input", (e) => {
  state.emQuery = e.target.value;
  renderEmailLogList();
});

document.addEventListener("click", async (e) => {
  const emSrc = e.target.closest("[data-em-src]");
  if (emSrc) {
    state.emSchool = emSrc.dataset.emSrc;
    renderEmailLogPills();
    renderEmailLogList();
    return;
  }

  const sendBtn = e.target.closest("[data-em-send]");
  if (sendBtn) {
    const [sourceId, studentId] = sendBtn.dataset.emSend.split(":");
    sendBtn.disabled = true;
    sendBtn.textContent = "…";
    try {
      const res = await api("/api/admin/email-log", {
        method: "POST",
        body: JSON.stringify({ source_id: sourceId, student_id: studentId, date: state.emDate }),
      });
      const row = (state.emData?.rows || []).find((x) => x.id === studentId && x.source_id === sourceId);
      if (row) row.sent = true;
      renderEmailLogList();
      showToast(`Sent ${res.type} email to ${res.to}`);
    } catch (err) {
      sendBtn.disabled = false;
      sendBtn.textContent = "✉️ Send";
      showToast(err.message, "err");
    }
  }
});

// Client-driven sequential Batch Send (never hits Vercel serverless timeout!)
$("sendAllUnsentBtn").addEventListener("click", async () => {
  const queue = getFilteredEmailRows().filter((r) => !r.sent && r.email && !r.is_off_day);
  if (!queue.length) return;
  if (!confirm(`Send daily emails to ${queue.length} unsent students for ${state.emDate}?`)) return;

  state.batchRunning = true;
  $("sendAllUnsentBtn").disabled = true;
  $("batchProgressWrap").classList.remove("hidden");

  let okCnt = 0;
  let failCnt = 0;
  for (let i = 0; i < queue.length; i++) {
    const r = queue[i];
    $("batchProgressText").textContent = `Sending ${i + 1} / ${queue.length}: ${r.full_name}…`;
    $("batchProgressFill").style.width = `${Math.round(((i + 1) / queue.length) * 100)}%`;
    try {
      await api("/api/admin/email-log", {
        method: "POST",
        body: JSON.stringify({ source_id: r.source_id, student_id: r.id, date: state.emDate }),
      });
      r.sent = true;
      okCnt++;
    } catch {
      failCnt++;
    }
  }

  state.batchRunning = false;
  $("batchProgressText").textContent = `Done: ${okCnt} sent${failCnt ? `, ${failCnt} failed` : ""}.`;
  renderEmailLogList();
  showToast(`Batch complete: ${okCnt} sent`, failCnt ? "err" : "ok");
});

// ============================================================================
// 1-CLICK FULL-DB BACKUP MODAL
// ============================================================================
function renderBackupModalButtons() {
  $("backupProgramBtns").innerHTML = (state.sources || [])
    .map(
      (s) =>
        `<a class="btn btn-outline btn-block" style="text-decoration:none;border-color:${esc(s.color)};color:${esc(s.color)};" href="/api/admin/backup?source_id=${encodeURIComponent(s.id)}">⬇️ Download ${esc(s.label)} Backup (.json)</a>`
    )
    .join("");
}

$("openBackupBtn").addEventListener("click", () => $("backupModal").classList.add("open"));
$("closeBackupBtn").addEventListener("click", () => $("backupModal").classList.remove("open"));

// Boot Admin Portal (Jadeed Pages default!)
loadJadeedPages();

