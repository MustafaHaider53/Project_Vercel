// MSB Collective Admin USR Portal — Original Beloved USR Report Style + Class + Teacher + Daily Email Log + Backup

const RECENT_KEY = "msb_usr_recent_v2";
const MAX_RECENT = 8;
const MONTH_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

const state = {
  activeTab: "jpages", // 'jpages' (default) | 'usr' | 'email'
  cameFromJpages: false,
  drillBackTab: "jpages",
  jpScrollY: 0,

  sources: [],
  students: [],
  activeSourceFilter: "all",
  selectedStudent: null,
  usrCache: new Map(),
  activeMonthKey: null,
  viewMode: window.innerWidth >= 760 ? "full" : "compact",

  jpMonthsCount: 3,
  jpYear: null,
  jpMonth: null,
  jpCache: new Map(),
  jpSourceFilter: "all",
  jpTeacherFilter: "",
  jpTakhteetFilter: "all",
  jpSort: "total",
  jpLimit: 100,
  jpFiltered: [],

  emDate: "",
  emData: null,
  emSourceFilter: "all",
  emStatusFilter: "all",
  emViewMode: "students", // 'students' | 'class'
  emExpandedClasses: new Set(),
  emLimit: 100,
  batchRunning: false,
};

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isPreMukhayyamClass(className) {
  const cls = String(className || "").trim();
  if (!cls) return false;
  return /(?:^|\bclass\s*)5(?:\b|[-_\s]?[a-z]\b)/i.test(cls) || /^5[a-z]?$/i.test(cls);
}

// Virtual display grouping for Admin Portal: splits "main" DB into Pre-Mukhayyam (Class 5) & Main Mukhayyam (Class 6-9)
// while keeping real r.source_id ("main") intact for all /api/admin/* calls (USR, Email, Backup).
function getAdminGroupMeta(r) {
  if (r.source_id === "main") {
    if (isPreMukhayyamClass(r.class_name)) {
      return { id: "main_pre", label: "Pre-Mukhayyam", short: "Pre-Mukh", color: "#0891b2" };
    }
    return { id: "main_mukh", label: "Main Mukhayyam", short: "Main Mukh", color: "#0E6B50" };
  }
  return {
    id: r.source_id,
    label: r.source_label || r.source_id,
    short: r.source_short || r.source_label || r.source_id,
    color: r.source_color || "#0E6B50",
  };
}

function buildAdminGroups(sources, rows) {
  const counts = new Map();
  for (const r of rows || []) {
    const g = getAdminGroupMeta(r);
    counts.set(g.id, (counts.get(g.id) || 0) + 1);
  }
  const out = [];
  for (const s of sources || []) {
    if (s.id === "main") {
      out.push({
        id: "main_pre",
        label: "Pre-Mukhayyam",
        short: "Pre-Mukh",
        color: "#0891b2",
        ok: s.ok,
        count: counts.get("main_pre") || 0,
      });
      out.push({
        id: "main_mukh",
        label: "Main Mukhayyam",
        short: "Main Mukh",
        color: "#0E6B50",
        ok: s.ok,
        count: counts.get("main_mukh") || 0,
      });
    } else {
      out.push({ ...s, count: counts.has(s.id) ? counts.get(s.id) : (s.count || 0) });
    }
  }
  return out;
}

function fmtPageDelta(val) {
  const n = Math.abs(Number(val) || 0);
  const s = Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, "");
  return `${s}p`;
}

function takhteetStatusMeta(tk) {
  if (!tk || !tk.status) return null;
  const p = Number(tk.delta_pages);
  const hasP = Number.isFinite(p) && p !== 0;
  if (tk.status === "ahead") {
    const mag = hasP ? fmtPageDelta(Math.max(0.5, Math.abs(p))) : `${Math.max(1, Number(tk.delta_days) || 1)}d`;
    return {
      cls: "tk-ahead",
      jdCls: "jd-ahead",
      short: `🚀 +${mag}`,
      label: `🚀 Ahead (+${mag})`,
    };
  }
  if (tk.status === "on_target") {
    return { cls: "tk-on", jdCls: "jd-on", short: "✅ On Target", label: "✅ On Target" };
  }
  if (tk.status === "behind") {
    const mag = hasP ? fmtPageDelta(Math.max(0.5, Math.abs(p))) : `${Math.max(1, Math.abs(Number(tk.delta_days) || 1))}d`;
    return {
      cls: "tk-behind",
      jdCls: "jd-behind",
      short: `🔴 -${mag}`,
      label: `🔴 Behind (-${mag})`,
    };
  }
  return { cls: "tk-upcoming", jdCls: "", short: "🗓️ Planned", label: "🗓️ Upcoming" };
}

function takhteetBadgeHtml(tk, { compact = false } = {}) {
  const m = takhteetStatusMeta(tk);
  if (!m) return "";
  const title = tk.planned_label ? ` title="Planned: ${esc(tk.planned_label)}"` : "";
  return `<span class="tk-badge ${m.cls}"${title}>${esc(compact ? m.short : m.label)}</span>`;
}

let toastTimer = null;
function showToast(msg, type = "ok") {
  const el = $("toast");
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), type === "err" ? 7000 : 2800);
}

function gradeClass(m) {
  if (m >= 9.0) return "grade-exc";
  if (m >= 7.5) return "grade-ok";
  return "grade-low";
}

function jpPgClass(v) {
  if (v >= 8) return "jp-pg jp-pg-high";
  if (v > 0) return "jp-pg jp-pg-mid";
  return "jp-pg jp-pg-zero";
}

function updatePrintVisibility() {
  const show =
    state.activeTab === "jpages" ||
    (state.activeTab === "usr" && Boolean(state.selectedStudent));
  $("printBtn").classList.toggle("hidden", !show);
}

function switchTab(tab, opts = {}) {
  if (state.activeTab === "jpages" && tab === "usr") {
    state.jpScrollY = window.scrollY;
  }
  state.activeTab = tab;
  $("tabBtnJpages").classList.toggle("active", tab === "jpages");
  $("tabBtnUsr").classList.toggle("active", tab === "usr");
  $("tabBtnEmail").classList.toggle("active", tab === "email");
  $("panelJpages").classList.toggle("active", tab === "jpages");
  $("panelUsr").classList.toggle("active", tab === "usr");
  $("panelEmail").classList.toggle("active", tab === "email");

  if (!opts.keepDrillBack) state.cameFromJpages = false;
  $("drillBackWrap").classList.toggle("visible", tab === "usr" && state.cameFromJpages);
  if (tab === "usr" && state.cameFromJpages) {
    $("drillBackBtn").textContent =
      state.drillBackTab === "email" ? "← Back to Daily & Email" : "← Back to Jadeed Pages";
  }
  updatePrintVisibility();

  if (tab === "jpages") {
    loadJadeedPages(state.jpMonthsCount, false);
    if (opts.restoreScroll) setTimeout(() => window.scrollTo(0, state.jpScrollY), 20);
  } else if (tab === "usr") {
    if (!state.students.length) loadDirectory(false);
    renderRecent();
  } else if (tab === "email" && !state.emData) {
    loadEmailLog();
  }
}

/* ==================== TAB 1: COLLECTIVE JADEED PAGES ==================== */
function getJpCacheKey(monthsCount = state.jpMonthsCount) {
  return `${state.jpYear || "cur"}-${state.jpMonth || "cur"}::${monthsCount}`;
}

function getActiveJpPayload() {
  return state.jpCache.get(getJpCacheKey(state.jpMonthsCount)) || null;
}

function populateJpMonthSelect(todayIso, anchorYear, anchorMonth) {
  const sel = $("jpMonthSelect");
  if (!sel || !todayIso) return;
  const list = getLast18Months(todayIso).slice(0, 12);
  const selectedVal = `${anchorYear}-${anchorMonth}`;
  sel.innerHTML = list
    .map(
      (m, idx) =>
        `<option value="${m.year}-${m.month}" ${`${m.year}-${m.month}` === selectedVal ? "selected" : ""}>${esc(m.label)}${idx === 0 ? " (Current)" : ""}</option>`
    )
    .join("");
}

async function loadJadeedPages(monthsCount = 3, forceRefresh = false) {
  state.jpMonthsCount = monthsCount;
  const key = getJpCacheKey(monthsCount);
  if (!forceRefresh && state.jpCache.has(key)) {
    renderJadeedPages(state.jpCache.get(key));
    return;
  }

  $("jpBody").innerHTML = `<div class="loading-box"><div class="spinner"></div>Loading ${monthsCount}-month Jadeed pages across all schools...</div>`;
  try {
    const qs = new URLSearchParams({ months: String(monthsCount) });
    if (state.jpYear && state.jpMonth) {
      qs.set("year", String(state.jpYear));
      qs.set("month", String(state.jpMonth));
    }
    if (forceRefresh) qs.set("refresh", "1");

    const res = await fetch(`/api/admin/jadeed-pages?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    state.jpYear = data.anchor_year || state.jpYear;
    state.jpMonth = data.anchor_month || state.jpMonth;
    const resolvedKey = getJpCacheKey(monthsCount);
    state.jpCache.set(resolvedKey, data);
    if (resolvedKey !== key) state.jpCache.set(key, data);

    populateJpMonthSelect(data.today, state.jpYear, state.jpMonth);
    state.sources = data.sources || [];
    // Populate student directory immediately from Jadeed Pages (avoids duplicate 4-DB boot query!)
    state.students = (data.rows || []).map((r) => ({
      id: r.id,
      full_name: r.full_name,
      its: r.its || "",
      class_name: r.class_name || "",
      source_id: r.source_id,
      source_label: r.source_label,
      source_short: r.source_short,
      source_color: r.source_color,
    }));
    renderSourcePills();

    if (!state.emDate && data.today) {
      state.emDate = data.today;
      $("emDate").value = data.today;
    }

    const totalSt = (data.rows || []).length;
    const progCount = buildAdminGroups(state.sources, data.rows || []).filter((s) => s.ok).length;
    $("directoryStatus").textContent = `${totalSt} students across ${progCount} program${progCount === 1 ? "" : "s"}`;

    renderBackupModalButtons();
    state.jpLimit = 100;
    renderJadeedPages(data);
  } catch (err) {
    $("jpBody").innerHTML = `<div class="loading-box" style="color:#b91c1c;">❌ ${esc(err.message)}</div>`;
  }
}

function renderJpPills(payload) {
  const total = (payload.rows || []).length;
  const groups = buildAdminGroups(payload.sources || [], payload.rows || []);
  const pills = [
    `<button class="pill${state.jpSourceFilter === "all" ? " active" : ""}" data-src="all">All <span class="cnt">(${total})</span></button>`,
  ];
  for (const s of groups) {
    pills.push(
      `<button class="pill${state.jpSourceFilter === s.id ? " active" : ""}" data-src="${esc(s.id)}" style="--pill-color:${esc(s.color)};border-color:${esc(s.color)}55;">
        <span class="dot" style="background:${esc(s.color)}"></span>
        ${esc(s.short || s.label)} <span class="cnt">(${s.count})</span>
      </button>`
    );
  }
  $("jpSourcePills").innerHTML = pills.join("");
  $("jpSourcePills").querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.jpSourceFilter = btn.dataset.src;
      renderJadeedPages(payload);
    });
  });

  // Teacher dropdown
  const teachers = payload.teachers || [];
  $("jpTeacherSelect").innerHTML = [
    `<option value="">All Teachers</option>`,
    ...teachers.map((t) => `<option value="${esc(t)}" ${state.jpTeacherFilter === t ? "selected" : ""}>👤 ${esc(t)}</option>`),
  ].join("");
}

function renderJadeedPages(payload) {
  renderJpPills(payload);

  if (payload.warnings && payload.warnings.length) {
    $("jpWarnBanner").textContent = "⚠️ " + payload.warnings.join(" | ");
    $("jpWarnBanner").classList.add("visible");
  } else {
    $("jpWarnBanner").classList.remove("visible");
  }

  const months = payload.months || [];
  const newest = months[months.length - 1];
  if (newest) $("jpSortCurrentBtn").textContent = `${newest.short} ↓`;

  const q = $("jpFilterInput").value.trim().toLowerCase();
  $("jpClearFilterBtn").classList.toggle("visible", q.length > 0);
  const normSearch = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/oo/g, "u")
      .replace(/ee/g, "i")
      .replace(/aa/g, "a")
      .replace(/([a-z])\1+/g, "$1")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const tokens = q ? normSearch(q).split(/\s+/).filter(Boolean) : [];

  let baseFiltered = (payload.rows || []).filter((r) => {
    const g = getAdminGroupMeta(r);
    if (state.jpSourceFilter !== "all" && g.id !== state.jpSourceFilter) return false;
    if (state.jpTeacherFilter && !(r.teachers || []).includes(state.jpTeacherFilter) && r.latest_teacher !== state.jpTeacherFilter) return false;
    if (tokens.length) {
      const hay = normSearch(`${r.full_name} ${r.its} ${r.class_name} ${r.latest_teacher} ${g.label} ${g.short}`);
      if (!tokens.every((t) => hay.includes(t))) return false;
    }
    return true;
  });

  // Render Quick Filter Chips: always include 0 Pages chip + Macro Takhteet Pace chips when plans exist
  const tkCounts = { behind: 0, on_target: 0, ahead: 0, has_plan: 0 };
  let zeroPagesCount = 0;
  for (const r of baseFiltered) {
    if ((r.total || 0) === 0) zeroPagesCount++;
    if (r.takhteet) {
      tkCounts.has_plan++;
      if (r.takhteet.status === "behind") tkCounts.behind++;
      else if (r.takhteet.status === "on_target") tkCounts.on_target++;
      else if (r.takhteet.status === "ahead") tkCounts.ahead++;
    }
  }
  const tkBar = $("jpTakhteetFilterBar");
  if (tkCounts.has_plan === 0 && !["all", "zero_pages"].includes(state.jpTakhteetFilter)) {
    state.jpTakhteetFilter = "all";
  }
  if (baseFiltered.length > 0) {
    const chips = [
      { id: "all", cls: "", label: `All (${baseFiltered.length})` },
      { id: "zero_pages", cls: "chip-zero", label: `⚠️ 0 Pages (${zeroPagesCount})` },
    ];
    if (tkCounts.has_plan > 0) {
      chips.push(
        { id: "behind", cls: "chip-behind", label: `🔴 Behind (${tkCounts.behind})` },
        { id: "on_target", cls: "chip-on", label: `✅ On Target (${tkCounts.on_target})` },
        { id: "ahead", cls: "chip-ahead", label: `🚀 Ahead (${tkCounts.ahead})` },
        { id: "has_plan", cls: "", label: `🎯 Has Plan (${tkCounts.has_plan})` }
      );
    }
    tkBar.innerHTML =
      `<span style="font-size:10.5px;font-weight:800;color:var(--muted);text-transform:uppercase;">Filter:</span>` +
      chips
        .map(
          (c) =>
            `<button type="button" class="tk-chip ${c.cls}${state.jpTakhteetFilter === c.id ? " active" : ""}" data-tk-filter="${c.id}">${esc(c.label)}</button>`
        )
        .join("");
  } else {
    state.jpTakhteetFilter = "all";
    tkBar.innerHTML = "";
  }

  let filtered = baseFiltered.filter((r) => {
    if (state.jpTakhteetFilter === "all") return true;
    if (state.jpTakhteetFilter === "zero_pages") return (r.total || 0) === 0;
    if (state.jpTakhteetFilter === "has_plan") return Boolean(r.takhteet);
    return r.takhteet?.status === state.jpTakhteetFilter;
  });

  if (state.jpSort === "total") {
    filtered.sort((a, b) => b.total - a.total || b.curr - a.curr || a.full_name.localeCompare(b.full_name));
  } else if (state.jpSort === "current") {
    filtered.sort((a, b) => b.curr - a.curr || b.total - a.total || a.full_name.localeCompare(b.full_name));
  } else if (state.jpSort === "zero") {
    filtered.sort((a, b) => a.total - b.total || a.curr - b.curr || a.full_name.localeCompare(b.full_name));
  } else {
    filtered.sort((a, b) => a.full_name.localeCompare(b.full_name));
  }

  // Banner summary KPIs
  const jpGroups = buildAdminGroups(payload.sources || [], payload.rows || []);
  const srcLabel =
    state.jpSourceFilter === "all"
      ? "All Programs"
      : (jpGroups.find((s) => s.id === state.jpSourceFilter)?.label || state.jpSourceFilter);
  const mRangeStr = months.length >= 2 ? `${months[0].short} – ${newest.short} ${newest.year}` : newest?.full || "";
  // Compute unique ITS within filtered view so leadership sees both enrollments & unique students
  const uniqFiltered = (() => {
    const seen = new Set();
    let noIts = 0;
    for (const r of filtered) {
      const c = String(r.its || "").replace(/\D+/g, "");
      if (c) seen.add(c);
      else noIts++;
    }
    return seen.size + noIts;
  })();
  const countTxt =
    state.jpSourceFilter === "all" && uniqFiltered < filtered.length
      ? `${filtered.length} enrollments · ${uniqFiltered} unique`
      : `${filtered.length}`;
  $("jpRangeLabel").textContent = `${mRangeStr} • ${srcLabel}${state.jpTeacherFilter ? ` • ${state.jpTeacherFilter}` : ""} (${countTxt})`;

  const totalPages = filtered.reduce((acc, r) => acc + r.total, 0);
  const activeStudents = filtered.filter((r) => r.total > 0).length;
  const avg = filtered.length ? (totalPages / filtered.length).toFixed(1) : "0.0";
  const topRow = filtered.reduce((best, r) => (!best || r.total > best.total ? r : best), null);
  const topShort = topRow && topRow.total > 0 ? topRow.full_name.split(" ")[0] : "—";

  $("jpKpiStrip").innerHTML = `
    <div class="jp-kpi">
      <div class="kpi-lbl">Total Pgs</div>
      <div class="kpi-val">${totalPages}</div>
      <div class="kpi-sub">${months.length} mo sum</div>
    </div>
    <div class="jp-kpi">
      <div class="kpi-lbl">Active</div>
      <div class="kpi-val">${activeStudents}/${filtered.length}</div>
      <div class="kpi-sub">${filtered.length ? Math.round((activeStudents / filtered.length) * 100) : 0}%</div>
    </div>
    <div class="jp-kpi">
      <div class="kpi-lbl">Avg / St</div>
      <div class="kpi-val">${avg}</div>
      <div class="kpi-sub">pages</div>
    </div>
    <div class="jp-kpi">
      <div class="kpi-lbl">Top</div>
      <div class="kpi-val">${topRow && topRow.total > 0 ? topRow.total : 0}</div>
      <div class="kpi-sub">${esc(topShort)}</div>
    </div>
  `;

  state.jpFiltered = filtered;

  if (!filtered.length) {
    $("jpBody").innerHTML = `<div class="loading-box">No students match the current filter.</div>`;
    return;
  }

  const visibleSlice = filtered.slice(0, state.jpLimit);
  const remaining = filtered.length - visibleSlice.length;

  const isSingle = months.length === 1;
  const headCols = isSingle ? "" : months.map((m) => `<th>${esc(m.short)}</th>`).join("");
  const bodyRows = visibleSlice
    .map((r, idx) => {
      const hasLatest = Boolean(r.latest && r.latest.surah);
      const latestTxt = hasLatest
        ? `✨ ${r.latest.surah}${r.latest.page ? ` P:${r.latest.page}` : ""}${r.latest.ayah ? ` A:${r.latest.ayah}` : ""}`
        : "No Jadeed";
      const mCells = isSingle
        ? ""
        : months
            .map((m) => {
              const v = r.months[m.key] || 0;
              return `<td><span class="${jpPgClass(v)}">${v}</span></td>`;
            })
            .join("");

      const g = getAdminGroupMeta(r);
      return `<tr data-jpidx="${idx}">
        <td class="jp-rank">${idx + 1}</td>
        <td class="jp-st-cell">
          <span class="jp-st-name">${esc(r.full_name)}</span>
          <div class="jp-st-tags">
            <span class="jp-school-tag" style="background:${esc(g.color)}">${esc(g.short)}</span>
            ${r.class_name ? `<span class="class-tag">${esc(r.class_name)}</span>` : ""}
            ${r.latest_teacher ? `<span class="teacher-tag">👤 ${esc(r.latest_teacher.split(" ")[0])}</span>` : ""}
            <span class="jp-jadeed-tag${hasLatest ? "" : " none"}">${esc(latestTxt)}</span>
            ${takhteetBadgeHtml(r.takhteet)}
          </div>
        </td>
        ${mCells}
        <td class="jp-tot-cell"><span class="jp-tot-badge${r.total === 0 ? " zero" : ""}">${r.total}</span></td>
      </tr>`;
    })
    .join("");

  const colgroup =
    months.length <= 3
      ? `<colgroup><col style="width:24px" /><col />${isSingle ? "" : months.map(() => `<col style="width:40px" />`).join("")}<col style="width:48px" /></colgroup>`
      : "";

  const loadMoreHtml =
    remaining > 0
      ? `<div class="load-more-bar">
          <button type="button" class="load-more-btn" id="jpLoadMoreBtn">Load More (+${Math.min(150, remaining)} of ${remaining} remaining)</button>
          <button type="button" class="load-more-btn" id="jpShowAllBtn" style="margin-left:6px;border-color:#94a3b8;color:#475569;">Show All (${filtered.length})</button>
        </div>`
      : "";

  $("jpBody").innerHTML = `
    <div class="table-scroll${months.length <= 3 ? " fit-no-x" : ""}">
      <table class="jp-table ${months.length <= 3 ? "cols-3" : "cols-6"}">
        ${colgroup}
        <thead>
          <tr>
            <th class="jp-rank">#</th>
            <th class="th-st">Student</th>
            ${headCols}
            <th class="th-tot">${isSingle ? esc(months[0].short) : "Tot"}</th>
          </tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
    ${loadMoreHtml}
    <div class="table-footer-note">
      <span>Tap any student row to open their full Monthly USR</span>
      <span>Showing ${visibleSlice.length} of ${filtered.length}</span>
    </div>`;
}

/* ==================== TAB 2: STUDENT USR (ORIGINAL REPORT STYLE) ==================== */
function getRecent() {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function pushRecent(st) {
  const key = `${st.source_id}::${st.id}`;
  const list = getRecent().filter((x) => `${x.source_id}::${x.id}` !== key);
  list.unshift({
    id: st.id,
    full_name: st.full_name,
    its: st.its || "",
    class_name: st.class_name || "",
    source_id: st.source_id,
    source_label: st.source_label,
    source_short: st.source_short,
    source_color: st.source_color,
  });
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT))); } catch {}
  renderRecent();
}
function renderRecent() {
  const list = getRecent();
  const wrap = $("recentWrap");
  const box = $("recentChips");
  if (!list.length) { wrap.classList.remove("visible"); return; }
  wrap.classList.add("visible");
  const activeKey = state.selectedStudent ? `${state.selectedStudent.source_id}::${state.selectedStudent.id}` : "";
  box.innerHTML = list
    .map((st, idx) => {
      const isAct = `${st.source_id}::${st.id}` === activeKey;
      const g = getAdminGroupMeta(st);
      const shortName = st.full_name.split(" ").slice(0, 2).join(" ");
      return `<button class="recent-chip${isAct ? " active" : ""}" data-ridx="${idx}">
        <span class="r-dot" style="background:${esc(g.color || "#0E6B50")}"></span>
        <span>${esc(shortName)}</span>
      </button>`;
    })
    .join("");
  box.querySelectorAll(".recent-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      const st = list[Number(btn.dataset.ridx)];
      if (st) selectStudent(st);
    });
  });
}

function renderSourcePills() {
  const total = state.students.length;
  const groups = buildAdminGroups(state.sources, state.students);
  const pills = [
    `<button class="pill${state.activeSourceFilter === "all" ? " active" : ""}" data-src="all">All <span class="cnt">(${total})</span></button>`,
  ];
  for (const s of groups) {
    pills.push(
      `<button class="pill${state.activeSourceFilter === s.id ? " active" : ""}" data-src="${esc(s.id)}" style="--pill-color:${esc(s.color)};border-color:${esc(s.color)}55;">
        <span class="dot" style="background:${esc(s.color)}"></span>
        ${esc(s.short || s.label)} <span class="cnt">(${s.count})</span>
      </button>`
    );
  }
  $("sourcePills").innerHTML = pills.join("");
  $("sourcePills").querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeSourceFilter = btn.dataset.src;
      renderSourcePills();
      renderSearchResults();
    });
  });
}

function renderSearchResults() {
  const q = $("searchInput").value.trim().toLowerCase();
  const box = $("searchResults");
  $("clearSearchBtn").classList.toggle("visible", q.length > 0);
  if (!q) { box.classList.remove("open"); box.innerHTML = ""; return; }

  const tokens = q.split(/\s+/).filter(Boolean);
  const matches = [];
  for (const st of state.students) {
    const g = getAdminGroupMeta(st);
    if (state.activeSourceFilter !== "all" && g.id !== state.activeSourceFilter) continue;
    const hay = `${st.full_name} ${st.its} ${st.class_name} ${g.label} ${g.short}`.toLowerCase();
    if (tokens.every((t) => hay.includes(t))) {
      matches.push(st);
      if (matches.length >= 25) break;
    }
  }

  box.classList.add("open");
  if (!matches.length) {
    box.innerHTML = `<div class="no-results">No students match "<strong>${esc(q)}</strong>"</div>`;
    return;
  }

  box.innerHTML = matches
    .map((st, idx) => {
      const g = getAdminGroupMeta(st);
      return `
      <div class="result-item" data-midx="${idx}">
        <div>
          <div class="res-name">${esc(st.full_name)}</div>
          <div class="res-its">
            <span>${st.its ? "ITS: " + esc(st.its) : "No ITS"}</span>
            ${st.class_name ? `<span class="class-tag">${esc(st.class_name)}</span>` : ""}
          </div>
        </div>
        <span class="school-badge" style="background:${esc(g.color)}">${esc(g.short)}</span>
      </div>`;
    })
    .join("");

  box.querySelectorAll(".result-item").forEach((el) => {
    el.addEventListener("click", () => {
      const st = matches[Number(el.dataset.midx)];
      if (st) {
        $("searchInput").value = "";
        $("clearSearchBtn").classList.remove("visible");
        box.classList.remove("open");
        $("searchInput").blur();
        selectStudent(st);
      }
    });
  });
}

async function loadDirectory(forceRefresh = false) {
  try {
    const res = await fetch(`/api/admin/students${forceRefresh ? "?refresh=1" : ""}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.sources = data.sources || [];
    state.students = data.students || [];
    renderSourcePills();
    renderRecent();
    renderBackupModalButtons();
    if (data.warnings && data.warnings.length) {
      $("warnBanner").textContent = "⚠️ " + data.warnings.join(" | ");
      $("warnBanner").classList.add("visible");
    } else {
      $("warnBanner").classList.remove("visible");
    }
  } catch (err) {
    $("warnBanner").textContent = `❌ ${err.message}`;
    $("warnBanner").classList.add("visible");
  }
}

function getLast18Months(todayIso) {
  const [y0, m0] = todayIso.split("-").map(Number);
  const list = [];
  for (let i = 0; i < 18; i++) {
    const total = y0 * 12 + (m0 - 1) - i;
    const y = Math.floor(total / 12);
    const m = ((total % 12) + 12) % 12 + 1;
    list.push({ year: y, month: m, key: `${y}-${String(m).padStart(2, "0")}`, label: `${MONTH_SHORT[m - 1]} ${y}` });
  }
  return list;
}

async function selectStudent(st, forceRefresh = false, preferredMonthKey = null) {
  state.selectedStudent = st;
  pushRecent(st);

  $("emptyState").style.display = "none";
  $("reportCard").classList.add("visible");
  updatePrintVisibility();

  $("stName").textContent = st.full_name;
  $("stIts").textContent = st.its ? `ITS: ${st.its}` : "ITS: —";
  if (st.class_name) {
    $("stClass").textContent = st.class_name;
    $("stClass").style.display = "inline-block";
  } else {
    $("stClass").style.display = "none";
  }
  const stGroup = getAdminGroupMeta(st);
  $("stSchool").textContent = stGroup.label || stGroup.short;
  $("stSchool").style.background = stGroup.color || "#0E6B50";

  const cacheKey = `${st.source_id}::${st.id}`;
  if (!forceRefresh && state.usrCache.has(cacheKey)) {
    const cached = state.usrCache.get(cacheKey);
    const keys = Object.keys(cached.months).sort().reverse();
    if (preferredMonthKey && cached.months[preferredMonthKey]) {
      state.activeMonthKey = preferredMonthKey;
    } else if (preferredMonthKey) {
      const [py, pm] = preferredMonthKey.split("-").map(Number);
      await switchMonth(py, pm);
      return;
    } else if (!state.activeMonthKey || !cached.months[state.activeMonthKey]) {
      state.activeMonthKey = keys[0];
    }
    renderCurrentMonth();
    return;
  }

  $("kpiGrid").innerHTML = "";
  $("monthPills").innerHTML = "";
  $("usrBody").innerHTML = `<div class="loading-box"><div class="spinner"></div>Loading 3-month USR...</div>`;

  try {
    const qs = new URLSearchParams({
      source_id: st.source_id,
      student_id: st.id,
      span: "3",
    });
    if (preferredMonthKey) {
      const [py, pm] = preferredMonthKey.split("-").map(Number);
      if (py && pm) {
        qs.set("year", String(py));
        qs.set("month", String(pm));
      }
    }
    const res = await fetch(`/api/admin/usr?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    if (data.student) {
      state.selectedStudent = data.student;
      if (data.student.class_name) {
        $("stClass").textContent = data.student.class_name;
        $("stClass").style.display = "inline-block";
      }
    }

    state.usrCache.set(cacheKey, { today_iso: data.today, months: data.months || {} });
    const keys = Object.keys(data.months || {}).sort().reverse();
    state.activeMonthKey = preferredMonthKey && data.months?.[preferredMonthKey] ? preferredMonthKey : keys[0];
    renderCurrentMonth();
  } catch (err) {
    $("usrBody").innerHTML = `<div class="loading-box" style="color:#b91c1c;">❌ ${esc(err.message)}</div>`;
  }
}

async function switchMonth(year, month) {
  const st = state.selectedStudent;
  if (!st) return;
  const cacheKey = `${st.source_id}::${st.id}`;
  const entry = state.usrCache.get(cacheKey);
  const mKey = `${year}-${String(month).padStart(2, "0")}`;

  if (entry && entry.months[mKey]) {
    state.activeMonthKey = mKey;
    renderCurrentMonth();
    return;
  }

  $("usrBody").innerHTML = `<div class="loading-box"><div class="spinner"></div>Loading ${MONTH_SHORT[month - 1]} ${year}...</div>`;
  try {
    const res = await fetch(
      `/api/admin/usr?source_id=${encodeURIComponent(st.source_id)}&student_id=${encodeURIComponent(st.id)}&year=${year}&month=${month}&span=1`
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (entry && data.months[mKey]) entry.months[mKey] = data.months[mKey];
    state.activeMonthKey = mKey;
    renderCurrentMonth();
  } catch (err) {
    $("usrBody").innerHTML = `<div class="loading-box" style="color:#b91c1c;">❌ ${esc(err.message)}</div>`;
  }
}

function renderMonthControls(entry) {
  const all18 = getLast18Months(entry.today_iso);
  const quick3 = all18.slice(0, 3);
  const older = all18.slice(3);

  let html = quick3
    .map((m) => `<button class="m-pill${m.key === state.activeMonthKey ? " active" : ""}" data-y="${m.year}" data-m="${m.month}">${MONTH_SHORT[m.month - 1]} '${String(m.year).slice(2)}</button>`)
    .join("");

  const isOlderSelected = older.some((m) => m.key === state.activeMonthKey);
  html += `<select class="older-select" id="olderMonthSelect" aria-label="Older months">
    <option value="" ${!isOlderSelected ? "selected" : ""}>Older ▾</option>
    ${older.map((m) => `<option value="${m.year}-${m.month}" ${m.key === state.activeMonthKey ? "selected" : ""}>${m.label}</option>`).join("")}
  </select>`;

  $("monthPills").innerHTML = html;
  $("monthPills").querySelectorAll(".m-pill").forEach((btn) => {
    btn.addEventListener("click", () => switchMonth(Number(btn.dataset.y), Number(btn.dataset.m)));
  });
  $("olderMonthSelect").addEventListener("change", (e) => {
    if (!e.target.value) return;
    const [y, m] = e.target.value.split("-").map(Number);
    switchMonth(y, m);
  });
}

function renderCompactCellMurOrJh(items) {
  if (!items.length) return `<span class="dash">—</span>`;
  return `<div class="entry-stack">${items
    .map((it) => {
      const gr = typeof it.marks === "number" ? `<span class="grade ${gradeClass(it.marks)}">${it.marks.toFixed(1)}</span>` : "";
      const mists = (it.pills || []).slice(0, 3).map((p) => `<span class="mist-tag">${esc(p.label)}</span>`).join("");
      return `<div class="entry-item">
        <span class="entry-surah">${esc(it.label)}</span>
        <div class="entry-meta">${gr}${mists}</div>
      </div>`;
    })
    .join("")}</div>`;
}

function renderCompactCellJadeed(day) {
  const plan = day.jadeed_plan;
  const planHeader = plan
    ? `<div class="jd-plan-ref"><span>🎯 ${esc(plan.surah)} A:${esc(plan.from_ayah)}–${esc(plan.to_ayah)}</span>${takhteetBadgeHtml(plan, { compact: true })}</div>`
    : "";

  if (day.jadeed.length) {
    const entries = day.jadeed
      .map((jd) => {
        const pa = `<span class="pg-tag">P:${esc(jd.page)} A:${esc(jd.ayah)}</span>`;
        const flg = (jd.flags || []).map((f) => `<span class="flag-tag">${esc(f)}</span>`).join("");
        return `<div class="entry-item">
          <span class="entry-surah">${esc(jd.surah)}</span>
          <div class="entry-meta">${pa}${flg}</div>
        </div>`;
      })
      .join("");
    return `${planHeader}<div class="entry-stack">${entries}</div>`;
  }
  if (day.no_jadeed) {
    const rs = (day.no_jadeed_reasons || []).map((r) => `<span class="flag-tag">${esc(r)}</span>`).join(" ");
    return `${planHeader}<div class="no-jadeed-box">No Jadeed${rs ? `<div style="margin-top:2px;">${rs}</div>` : ""}</div>`;
  }
  return planHeader ? `${planHeader}<span class="dash">—</span>` : `<span class="dash">—</span>`;
}

function buildCompactTable(visibleDays) {
  const rowsHtml = visibleDays
    .map((day) => {
      const isSun = day.weekday === "Sun";
      const rowCls = isSun ? ' class="week-end"' : "";
      const tShort = day.teachers?.length ? `<div class="d-tch">${esc(day.teachers[0].split(" ")[0])}</div>` : "";
      const dateCell = `<td class="date-cell">
        <div class="d-num">${esc(day.day)}</div>
        <div class="d-dow">${esc(day.weekday)}</div>
        ${tShort}
      </td>`;

      const plan = day.jadeed_plan;
      const planMeta = takhteetStatusMeta(plan);
      if (day.day_status) {
        const isHol = day.day_status === "holiday";
        const lbl = isHol ? "🏖️ Holiday / رخصت" : "📝 Uzur / عذر";
        const rsn = day.day_status_reason ? ` — ${esc(day.day_status_reason)}` : "";
        return `<tr${rowCls}>${dateCell}<td colspan="3" class="weekend-cell" style="background:${isHol ? "#eff6ff" : "#fefce8"};color:${isHol ? "#1d4ed8" : "#92400e"};font-weight:700;">${lbl}${rsn}</td></tr>`;
      }
      if (day.is_absent) {
        const missTxt = plan
          ? ` <span style="font-weight:700;color:#991b1b;">· 🎯 ${esc(plan.surah)} A:${esc(plan.from_ayah)}–${esc(plan.to_ayah)}</span> ${takhteetBadgeHtml(plan, { compact: true })}`
          : "";
        return `<tr${rowCls}>${dateCell}<td colspan="3" class="absent-cell">Absent / غائب${missTxt}</td></tr>`;
      }
      if (day.is_off_empty) return `<tr${rowCls}>${dateCell}<td colspan="3" class="weekend-cell">${day.weekday === "Sun" ? "Sunday" : day.weekday} — Off</td></tr>`;
      const jdTdCls = `col-jd${planMeta?.jdCls ? ` ${planMeta.jdCls}` : ""}`;
      return `<tr${rowCls}>
        ${dateCell}
        <td class="col-mur">${renderCompactCellMurOrJh(day.murajat)}</td>
        <td class="col-jh">${renderCompactCellMurOrJh(day.juzulhali)}</td>
        <td class="${jdTdCls}">${renderCompactCellJadeed(day)}</td>
      </tr>`;
    })
    .join("");

  return `<div class="table-scroll fit-no-x">
    <table class="usr-table mode-compact">
      <colgroup><col style="width:48px" /><col style="width:31%" /><col style="width:31%" /><col style="width:38%" /></colgroup>
      <thead>
        <tr>
          <th class="th-date">Date</th>
          <th class="th-mur">Murajat</th>
          <th class="th-jh">Juz'Hali</th>
          <th class="th-jd">Jadeed</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div>`;
}

function buildFull10ColTable(visibleDays, hasPlan = false) {
  const totalDataCols = hasPlan ? 10 : 9;
  const rowsHtml = [];
  for (const day of visibleDays) {
    const isSun = day.weekday === "Sun";
    const rowCls = isSun ? ' class="week-end"' : "";
    const tShort = day.teachers?.length ? `<div class="d-tch">${esc(day.teachers.map((t) => t.split(" ")[0]).join(", "))}</div>` : "";
    const dateTd = (rs) => `<td class="date-cell"${rs > 1 ? ` rowspan="${rs}"` : ""}>
      <div class="d-num">${esc(day.day)}/${esc(day.date.slice(5, 7))}</div>
      <div class="d-dow">${esc(day.weekday)}</div>
      ${tShort}
    </td>`;

    const plan = day.jadeed_plan;
    const planMeta = takhteetStatusMeta(plan);
    const renderPlanCell = (rs) => {
      if (!hasPlan) return "";
      if (!plan) return `<td class="col-tk"${rs > 1 ? ` rowspan="${rs}"` : ""} style="text-align:center;"><span class="dash">—</span></td>`;
      return `<td class="col-tk ${planMeta?.cls || ""}"${rs > 1 ? ` rowspan="${rs}"` : ""}>
        <div style="font-weight:700;">${esc(plan.surah)}</div>
        <div style="font-size:10.5px;opacity:0.9;">P:${esc(plan.page || "-")} · A:${esc(plan.from_ayah)}–${esc(plan.to_ayah)}</div>
        <div style="margin-top:2px;">${takhteetBadgeHtml(plan, { compact: true })}</div>
      </td>`;
    };

    if (day.day_status) {
      const isHol = day.day_status === "holiday";
      const lbl = isHol ? "🏖️ Holiday / رخصت" : "📝 Uzur / عذر";
      const rsn = day.day_status_reason ? ` — ${esc(day.day_status_reason)}` : "";
      const style = `background:${isHol ? "#eff6ff" : "#fefce8"};color:${isHol ? "#1d4ed8" : "#92400e"};font-weight:700;`;
      if (hasPlan) {
        rowsHtml.push(`<tr${rowCls}>${dateTd(1)}<td colspan="9" class="weekend-cell" style="${style}">${lbl}${rsn}</td>${renderPlanCell(1)}</tr>`);
      } else {
        rowsHtml.push(`<tr${rowCls}>${dateTd(1)}<td colspan="${totalDataCols}" class="weekend-cell" style="${style}">${lbl}${rsn}</td></tr>`);
      }
      continue;
    }
    if (day.is_absent) {
      if (hasPlan) {
        rowsHtml.push(`<tr${rowCls}>${dateTd(1)}<td colspan="9" class="absent-cell">Absent / غائب</td>${renderPlanCell(1)}</tr>`);
      } else {
        rowsHtml.push(`<tr${rowCls}>${dateTd(1)}<td colspan="${totalDataCols}" class="absent-cell">Absent / غائب</td></tr>`);
      }
      continue;
    }
    if (day.is_off_empty) {
      rowsHtml.push(`<tr${rowCls}>${dateTd(1)}<td colspan="${totalDataCols}" class="weekend-cell">${day.weekday === "Sun" ? "Sunday" : day.weekday} — Off</td></tr>`);
      continue;
    }

    const n = Math.max(day.murajat.length, day.juzulhali.length, day.jadeed.length, 1);
    for (let i = 0; i < n; i++) {
      const trCls = i === n - 1 && isSun ? ' class="week-end"' : "";
      const c = [];
      if (i === 0) c.push(dateTd(n));

      if (i < day.murajat.length) {
        const m = day.murajat[i];
        const mists = (m.pills || []).map((p) => `<span class="mist-tag">${esc(p.label)}</span>`).join(" ");
        c.push(`<td class="col-mur" style="font-weight:700;">${esc(m.label)}${mists ? `<div style="margin-top:2px;">${mists}</div>` : ""}</td>`);
        c.push(`<td style="text-align:center;">${esc(m.page || "-")}</td>`);
        c.push(`<td style="text-align:center;">${typeof m.marks === "number" ? `<span class="grade ${gradeClass(m.marks)}">${m.marks.toFixed(1)}/10</span>` : "-"}</td>`);
      } else if (day.murajat.length === 0 && i === 0) {
        c.push(`<td class="col-mur"><span class="dash">-</span></td><td><span class="dash">-</span></td><td><span class="dash">-</span></td>`);
      } else {
        c.push(`<td class="col-mur"></td><td></td><td></td>`);
      }

      if (i < day.juzulhali.length) {
        const j = day.juzulhali[i];
        const mists = (j.pills || []).map((p) => `<span class="mist-tag">${esc(p.label)}</span>`).join(" ");
        c.push(`<td class="col-jh" style="font-weight:700;">${esc(j.label)}${mists ? `<div style="margin-top:2px;">${mists}</div>` : ""}</td>`);
        c.push(`<td style="text-align:center;">${esc(j.page || "-")}</td>`);
        c.push(`<td style="text-align:center;">${typeof j.marks === "number" ? `<span class="grade ${gradeClass(j.marks)}">${j.marks.toFixed(1)}/10</span>` : "-"}</td>`);
      } else if (day.juzulhali.length === 0 && i === 0) {
        c.push(`<td class="col-jh"><span class="dash">-</span></td><td><span class="dash">-</span></td><td><span class="dash">-</span></td>`);
      } else {
        c.push(`<td class="col-jh"></td><td></td><td></td>`);
      }

      if (i < day.jadeed.length) {
        const jd = day.jadeed[i];
        const flg = (jd.flags || []).map((f) => `<span class="flag-tag">${esc(f)}</span>`).join(" ");
        c.push(`<td class="col-jd" style="font-weight:700;">${esc(jd.surah)}${flg ? `<div style="margin-top:2px;">${flg}</div>` : ""}</td>`);
        c.push(`<td style="text-align:center;">${esc(jd.page)}</td>`);
        c.push(`<td style="text-align:center;">${esc(jd.ayah)}</td>`);
      } else if (day.jadeed.length === 0 && i === 0) {
        if (day.no_jadeed) {
          const rs = (day.no_jadeed_reasons || []).join(", ");
          c.push(`<td colspan="3" class="col-jd"><div class="no-jadeed-box">No Jadeed${rs ? ` (${esc(rs)})` : ""}</div></td>`);
        } else {
          c.push(`<td class="col-jd"><span class="dash">-</span></td><td><span class="dash">-</span></td><td><span class="dash">-</span></td>`);
        }
      } else {
        c.push(`<td class="col-jd"></td><td></td><td></td>`);
      }

      if (i === 0 && hasPlan) c.push(renderPlanCell(n));

      rowsHtml.push(`<tr${trCls}>${c.join("")}</tr>`);
    }
  }

  return `<div class="table-scroll">
    <table class="usr-table mode-full">
      <thead>
        <tr>
          <th rowspan="2" class="th-date">Date</th>
          <th colspan="3" class="th-mur">Murajat</th>
          <th colspan="3" class="th-jh">Juz'ul Hali</th>
          <th colspan="3" class="th-jd">Jadeed</th>
          ${hasPlan ? `<th rowspan="2" class="th-tk">🎯 Takhteet Plan</th>` : ""}
        </tr>
        <tr>
          <th class="th-sub col-mur">Sipara / Surah</th><th class="th-sub">Pg</th><th class="th-sub">Marks</th>
          <th class="th-sub col-jh">Recitation</th><th class="th-sub">Pg</th><th class="th-sub">Marks</th>
          <th class="th-sub col-jd">Surah</th><th class="th-sub">Pg</th><th class="th-sub">Ayah</th>
        </tr>
      </thead>
      <tbody>${rowsHtml.join("")}</tbody>
    </table>
  </div>`;
}

function renderUsrTakhteetBanner(mData) {
  const el = $("usrTakhteetBanner");
  const tk = mData.takhteet;
  if (!tk || !tk.has_plan) {
    el.innerHTML = "";
    return;
  }
  const meta = takhteetStatusMeta(tk);
  const pt = tk.planned_target;
  const act = tk.actual_latest;
  const plannedStr = pt
    ? `<b>${esc(pt.surah)}</b> · P:${esc(pt.page || "-")} · A:${esc(pt.from_ayah)}–${esc(pt.to_ayah)} <span style="opacity:0.75;">(${esc(pt.date)})</span>`
    : "—";
  const actualStr = act
    ? `<b>${esc(act.surah)}</b> · P:${esc(act.page || "-")} · A:${esc(act.ayah)} <span style="opacity:0.75;">(${esc(act.date)})</span>`
    : `<span style="color:#991b1b;font-weight:700;">No Jadeed logged yet</span>`;

  el.innerHTML = `
    <div class="tk-pace-banner ${meta.cls}">
      <div style="min-width:0;flex:1;">
        <div class="tk-pace-title">🎯 Jadeed Takhteet Pace · ${esc(mData.label)} (${tk.planned_days_so_far}/${tk.total_planned_days} plan days)</div>
        <div class="tk-pace-meta">
          Planned Target: ${plannedStr}<br />
          Actual Latest: ${actualStr}
        </div>
      </div>
      <span class="tk-pace-pill ${meta.cls}">${esc(meta.label)}</span>
    </div>`;
}

function renderCurrentMonth() {
  const st = state.selectedStudent;
  if (!st) return;
  const entry = state.usrCache.get(`${st.source_id}::${st.id}`);
  if (!entry) return;
  const mData = entry.months[state.activeMonthKey];
  if (!mData) return;

  $("stMonthLabel").textContent = `• ${mData.label}`;
  renderMonthControls(entry);
  renderUsrTakhteetBanner(mData);

  const jdPgs = typeof mData.kpis.jadeed_pages === "number" ? mData.kpis.jadeed_pages : mData.kpis.jadeed_count;
  const jdEnt = mData.kpis.jadeed_count || 0;
  $("kpiGrid").innerHTML = `
    <div class="kpi-box">
      <div class="kpi-lbl">Jadeed</div>
      <div class="kpi-val">${jdPgs} <span style="font-size:11px;font-weight:700;opacity:0.85;">${jdPgs === 1 ? "pg" : "pgs"}</span></div>
      <div class="kpi-sub">${jdEnt} ${jdEnt === 1 ? "entry" : "entries"}</div>
    </div>`;

  const hasPlan = Boolean(mData.takhteet?.has_plan);
  const visibleDays = (mData.days || []).filter((d) => !d.is_future);
  const tableHtml = state.viewMode === "full" ? buildFull10ColTable(visibleDays, hasPlan) : buildCompactTable(visibleDays);
  const attStr =
    mData.kpis.attendance_pct !== null
      ? `Attendance (Mon–Sat): ${mData.kpis.active_days}/${mData.kpis.working_days} (${mData.kpis.attendance_pct}%)`
      : "No working days yet";

  $("usrBody").innerHTML = `
    ${tableHtml}
    <div class="table-footer-note">
      <span>${esc(attStr)}</span>
      <span>Murajat Avg: ${mData.kpis.murajat_avg ?? "—"} · Juz'Hali Avg: ${mData.kpis.juzulhali_avg ?? "—"}</span>
    </div>`;
}

/* ==================== TAB 3: DAILY ENTRIES & EMAIL LOG ==================== */
function classifyEmailRow(r) {
  const isSpecial = Boolean(r.day_status);
  const isOff = Boolean(r.is_off_day) || isSpecial;
  const isAbsent = Boolean(r.is_absent) && !isSpecial;
  const hasAllCore = Boolean(r.has_murajat && r.has_juzulhali && (r.has_jadeed || r.has_no_jadeed));
  const isFull = !isAbsent && !isOff && hasAllCore;
  const isPartial = !isAbsent && !isOff && !hasAllCore;
  return { isSpecial, isOff, isAbsent, isFull, isPartial };
}

function matchesEmailStatus(r, status) {
  if (status === "all") return true;
  const cls = classifyEmailRow(r);
  if (status === "unsent") return !r.sent && !cls.isOff;
  if (status === "sent") return Boolean(r.sent);
  if (status === "absent") return cls.isAbsent;
  if (status === "partial") return cls.isPartial;
  if (status === "full") return cls.isFull;
  if (status === "present") return !cls.isAbsent && !cls.isOff;
  if (status === "no_email") return !r.email;
  return true;
}

async function loadEmailLog() {
  const qs = state.emDate ? `?date=${encodeURIComponent(state.emDate)}` : "";
  $("emBody").innerHTML = `<div class="loading-box"><div class="spinner"></div>Loading daily email & activity status...</div>`;
  try {
    const res = await fetch(`/api/admin/email-log${qs}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    state.emData = data;
    state.emDate = data.date;
    state.emExpandedClasses.clear();
    $("emDate").value = data.date;
    $("emDateLabel").textContent = `Date: ${data.date}`;
    if (data.warnings?.length) {
      $("emWarnBanner").textContent = "⚠️ " + data.warnings.join(" | ");
      $("emWarnBanner").classList.add("visible");
    } else {
      $("emWarnBanner").classList.remove("visible");
    }
    renderEmailLog();
  } catch (err) {
    $("emBody").innerHTML = `<div class="loading-box" style="color:#b91c1c;">❌ ${esc(err.message)}</div>`;
  }
}

function getSearchFilteredEmailPool() {
  const q = $("emSearch").value.trim().toLowerCase();
  $("emClearBtn").classList.toggle("visible", q.length > 0);
  return (state.emData?.rows || []).filter((r) => {
    const g = getAdminGroupMeta(r);
    if (state.emSourceFilter !== "all" && g.id !== state.emSourceFilter) return false;
    if (q) {
      const hay = `${r.full_name} ${r.class_name} ${(r.teachers || []).join(" ")} ${r.its || ""} ${g.label} ${g.short}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function getFilteredEmailRows() {
  return getSearchFilteredEmailPool().filter((r) => matchesEmailStatus(r, state.emStatusFilter));
}

function renderEmailRowHtml(r) {
  const g = getAdminGroupMeta(r);
  const cls = classifyEmailRow(r);
  const statusBadge = r.day_status
    ? `<span class="pg-tag" style="background:${r.day_status === "holiday" ? "#dbeafe" : "#fef3c7"};color:${r.day_status === "holiday" ? "#1d4ed8" : "#92400e"};font-weight:700;">${r.day_status === "holiday" ? "🏖️ Holiday" : "📝 Uzur"}${r.day_status_reason ? ` · ${esc(r.day_status_reason)}` : ""}</span>`
    : cls.isAbsent
      ? `<span class="badge-absent">No Entry</span>`
      : cls.isOff
        ? `<span class="pg-tag">Off</span>`
        : cls.isPartial
          ? `<span class="badge-partial">Partial</span>`
          : `<span class="badge-full">Full</span>`;
  return `
      <div class="em-row">
        <div style="min-width:0;flex:1;">
          <button type="button" class="em-st-link" data-em-usr="${esc(r.source_id)}:${esc(r.id)}" title="Open Student USR">${esc(r.full_name)}</button>
          <div class="jp-st-tags">
            <span class="jp-school-tag" style="background:${esc(g.color)}">${esc(g.short)}</span>
            ${r.class_name ? `<span class="class-tag">${esc(r.class_name)}</span>` : ""}
            ${r.teachers?.length ? `<span class="teacher-tag">👤 ${esc(r.teachers.map((t) => t.split(" ")[0]).join(", "))}</span>` : ""}
            ${statusBadge}
          </div>
          <div class="act-pills">
            <span class="act-pill ${r.has_murajat ? "yes" : "no"}">Mr ${r.has_murajat ? "✓" : "–"}</span>
            <span class="act-pill ${r.has_juzulhali ? "yes" : "no"}">Jz ${r.has_juzulhali ? "✓" : "–"}</span>
            <span class="act-pill ${r.has_jadeed || r.has_no_jadeed ? "yes" : "no"}">Jd ${r.has_jadeed ? "✓" : r.has_no_jadeed ? "No" : "–"}</span>
            <span class="act-pill ${r.has_hw ? "yes" : "no"}">HW ${r.has_hw ? "✓" : "–"}</span>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="margin-bottom:4px;">${r.sent ? `<span class="badge-sent">✓ Sent</span>` : `<span class="badge-unsent">Unsent</span>`}</div>
          ${
            r.email
              ? `<button class="em-btn ${r.sent ? "em-btn-subtle" : "em-btn-primary"}" data-em-send="${esc(r.source_id)}:${esc(r.id)}">${r.sent ? "Resend" : "✉️ Send"}</button>`
              : `<span style="font-size:10.5px;color:var(--muted);">No email</span>`
          }
        </div>
      </div>`;
}

function renderEmailLog() {
  if (!state.emData) return;
  const allRows = state.emData.rows || [];
  const sources = state.emData.sources || [];
  const groups = buildAdminGroups(sources, allRows);
  const totalAll = allRows.length;

  // Sync status dropdown & view toggle buttons
  if ($("emStatusFilter").value !== state.emStatusFilter) {
    $("emStatusFilter").value = state.emStatusFilter;
  }
  $("emViewStudentsBtn").classList.toggle("active", state.emViewMode === "students");
  $("emViewClassBtn").classList.toggle("active", state.emViewMode === "class");

  $("emSourcePills").innerHTML = [
    `<button class="pill${state.emSourceFilter === "all" ? " active" : ""}" data-emsrc="all">All <span class="cnt">(${totalAll})</span></button>`,
    ...groups.map(
      (s) =>
        `<button class="pill${state.emSourceFilter === s.id ? " active" : ""}" data-emsrc="${esc(s.id)}" style="--pill-color:${esc(s.color)};border-color:${esc(s.color)}55;">
          <span class="dot" style="background:${esc(s.color)}"></span>
          ${esc(s.short || s.label)}
        </button>`
    ),
  ].join("");

  $("emSourcePills").querySelectorAll(".pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.emSourceFilter = btn.dataset.emsrc;
      state.emLimit = 100;
      renderEmailLog();
    });
  });

  // Upgrade #1: Per-Program Missing Entries Summary Strip (includes Pre-Mukh & Main Mukh split)
  const scWrap = $("emSchoolBreakdown");
  if (groups.length > 0) {
    const bySchool = new Map();
    for (const s of groups) {
      bySchool.set(s.id, { src: s, total: 0, working: 0, entered: 0, missing: 0, partial: 0 });
    }
    for (const r of allRows) {
      const g = getAdminGroupMeta(r);
      const b = bySchool.get(g.id);
      if (!b) continue;
      b.total++;
      const c = classifyEmailRow(r);
      if (!c.isOff) b.working++;
      if (c.isAbsent) b.missing++;
      else if (!c.isOff) {
        b.entered++;
        if (c.isPartial) b.partial++;
      }
    }
    scWrap.style.display = "grid";
    scWrap.innerHTML = Array.from(bySchool.values())
      .map((b) => {
        const isAllOff = b.total > 0 && b.working === 0;
        const pct = b.working > 0 ? Math.round((b.entered / b.working) * 100) : 0;
        const isActive = state.emSourceFilter === b.src.id;
        const missTxt = isAllOff
          ? `<span class="em-sc-miss zero">Off Day</span>`
          : b.missing === 0
            ? `<span class="em-sc-miss zero">0 missing ✓</span>`
            : `<span class="em-sc-miss">${b.missing} missing</span>`;
        return `
          <button type="button" class="em-school-card${isActive ? " active" : ""}" data-em-sc-card="${esc(b.src.id)}" style="--sc-color:${esc(b.src.color)};">
            <div class="em-sc-top">
              <span class="em-sc-name"><span class="em-sc-dot" style="background:${esc(b.src.color)};"></span>${esc(b.src.short || b.src.label)}</span>
              <span class="em-sc-pct">${isAllOff ? "Off" : `${pct}%`}</span>
            </div>
            <div class="em-sc-nums">
              <span>${b.entered}/${b.working || b.total}</span>
              ${missTxt}
            </div>
            <div class="em-sc-bar">
              <div class="em-sc-bar-fill" style="width:${isAllOff ? 0 : pct}%;background:${esc(b.src.color)};"></div>
            </div>
          </button>`;
      })
      .join("");
  } else {
    scWrap.style.display = "none";
  }

  // Banner KPIs + Upgrade #2: 1-Tap Entry Status Quick Filter Chips
  const pool = allRows.filter((r) => state.emSourceFilter === "all" || getAdminGroupMeta(r).id === state.emSourceFilter);
  let presentCnt = 0;
  let absentCnt = 0;
  let partialCnt = 0;
  let fullCnt = 0;
  let unsentCnt = 0;
  let sentCnt = 0;
  for (const r of pool) {
    const c = classifyEmailRow(r);
    if (c.isAbsent) absentCnt++;
    else if (!c.isOff) {
      presentCnt++;
      if (c.isFull) fullCnt++;
      else partialCnt++;
    }
    if (r.sent) sentCnt++;
    else if (!c.isOff) unsentCnt++;
  }

  $("emKpiStrip").innerHTML = `
    <div class="jp-kpi"><div class="kpi-lbl">Total</div><div class="kpi-val">${pool.length}</div></div>
    <div class="jp-kpi"><div class="kpi-lbl">Entered</div><div class="kpi-val">${presentCnt}</div></div>
    <div class="jp-kpi"><div class="kpi-lbl">No Entry</div><div class="kpi-val" style="color:#fecaca;">${absentCnt}</div></div>
    <div class="jp-kpi"><div class="kpi-lbl">Sent</div><div class="kpi-val">${sentCnt}</div></div>
  `;

  const quickChips = [
    { id: "all", cls: "", label: `All (${pool.length})` },
    { id: "absent", cls: "chip-absent", label: `🔴 No Entry (${absentCnt})` },
    { id: "partial", cls: "chip-partial", label: `🟡 Partial (${partialCnt})` },
    { id: "full", cls: "chip-full", label: `✅ Full (${fullCnt})` },
    { id: "unsent", cls: "chip-unsent", label: `✉️ Unsent (${unsentCnt})` },
  ];
  $("emQuickChips").innerHTML = quickChips
    .map(
      (c) =>
        `<button type="button" class="tk-chip ${c.cls}${state.emStatusFilter === c.id ? " active" : ""}" data-em-chip="${c.id}">${esc(c.label)}</button>`
    )
    .join("");

  const searchPool = getSearchFilteredEmailPool();
  const list = searchPool.filter((r) => matchesEmailStatus(r, state.emStatusFilter));
  const sendable = list.filter((r) => !r.sent && r.email && !r.is_off_day && !r.day_status);
  $("sendAllUnsentBtn").textContent = `⚡ Send All (${sendable.length})`;
  $("sendAllUnsentBtn").disabled = state.batchRunning || sendable.length === 0;

  if (state.emViewMode === "class") {
    // Upgrade #3: "By Class" Missing View (grouped by program + class, sorted worst-first)
    const groupsMap = new Map();
    for (const r of searchPool) {
      const gm = getAdminGroupMeta(r);
      const clsName = r.class_name || "Unassigned";
      const key = `${gm.id}::${clsName}`;
      if (!groupsMap.has(key)) {
        groupsMap.set(key, {
          key,
          source_id: r.source_id,
          source_short: gm.short,
          source_color: gm.color,
          class_name: clsName,
          all: [],
          matching: [],
          working: 0,
          entered: 0,
          missing: 0,
          partial: 0,
          unsent: 0,
        });
      }
      const g = groupsMap.get(key);
      g.all.push(r);
      const c = classifyEmailRow(r);
      if (!c.isOff) g.working++;
      if (c.isAbsent) g.missing++;
      else if (!c.isOff) {
        g.entered++;
        if (c.isPartial) g.partial++;
      }
      if (!r.sent && !c.isOff) g.unsent++;
      if (matchesEmailStatus(r, state.emStatusFilter)) g.matching.push(r);
    }

    const groups = Array.from(groupsMap.values())
      .filter((g) => g.matching.length > 0)
      .sort((a, b) => {
        const aPct = a.working ? a.missing / a.working : 0;
        const bPct = b.working ? b.missing / b.working : 0;
        return (
          b.missing - a.missing ||
          bPct - aPct ||
          b.partial - a.partial ||
          a.class_name.localeCompare(b.class_name, undefined, { numeric: true, sensitivity: "base" })
        );
      });

    $("emToolbarInfo").textContent = `${groups.length} class${groups.length === 1 ? "" : "es"} · ${list.length} student${list.length === 1 ? "" : "s"}`;

    if (!groups.length) {
      $("emBody").innerHTML = `<div class="loading-box">No classes match this filter.</div>`;
      return;
    }

    const statusRank = (r) => {
      const c = classifyEmailRow(r);
      if (c.isAbsent) return 0;
      if (c.isPartial) return 1;
      if (c.isFull) return 2;
      return 3;
    };

    $("emBody").innerHTML = groups
      .map((g) => {
        const isOpen = state.emExpandedClasses.has(g.key);
        const denom = g.working || g.all.length;
        const missPct = denom ? Math.round((g.missing / denom) * 100) : 0;
        const enteredPct = denom ? Math.round((g.entered / denom) * 100) : 0;
        const rowsToShow = [...g.matching].sort(
          (a, b) => statusRank(a) - statusRank(b) || a.full_name.localeCompare(b.full_name)
        );
        return `
          <div class="em-class-group">
            <button type="button" class="em-class-hdr${isOpen ? " open" : ""}" data-em-class-toggle="${esc(g.key)}">
              <div class="em-class-left">
                <div class="em-class-title">
                  <span class="jp-school-tag" style="background:${esc(g.source_color)}">${esc(g.source_short)}</span>
                  <span>${esc(g.class_name)}</span>
                </div>
                <div class="em-class-meta">
                  ${
                    g.missing > 0
                      ? `<span class="badge-absent">${g.missing} / ${denom} missing (${missPct}%)</span>`
                      : g.working === 0
                        ? `<span class="pg-tag">Off Day (${g.all.length})</span>`
                        : `<span class="badge-full">All ${denom} entered ✓</span>`
                  }
                  ${g.partial > 0 ? `<span class="badge-partial">${g.partial} partial</span>` : ""}
                  ${g.unsent > 0 ? `<span class="badge-unsent">${g.unsent} unsent</span>` : ""}
                  ${state.emStatusFilter !== "all" ? `<span style="color:var(--muted);">· ${g.matching.length} shown</span>` : ""}
                </div>
                <div class="em-class-bar">
                  <div class="em-class-bar-fill" style="width:${enteredPct}%;"></div>
                </div>
              </div>
              <span class="em-class-chev">${isOpen ? "▾" : "▸"}</span>
            </button>
            ${isOpen ? `<div class="em-class-children">${rowsToShow.map(renderEmailRowHtml).join("")}</div>` : ""}
          </div>`;
      })
      .join("");
    return;
  }

  // Default: Individual Students List
  $("emToolbarInfo").textContent = `Showing ${Math.min(state.emLimit, list.length)} of ${list.length} student${list.length === 1 ? "" : "s"}`;

  if (!list.length) {
    $("emBody").innerHTML = `<div class="loading-box">No students match this filter.</div>`;
    return;
  }

  const emVisible = list.slice(0, state.emLimit);
  const emRem = list.length - emVisible.length;

  $("emBody").innerHTML =
    emVisible.map(renderEmailRowHtml).join("") +
    (emRem > 0
      ? `<div class="load-more-bar">
          <button type="button" class="load-more-btn" id="emLoadMoreBtn">Load More (+${Math.min(150, emRem)} of ${emRem} remaining)</button>
        </div>`
      : "");
}

/* ==================== BACKUP MODAL & EVENT WIRING ==================== */
function renderBackupModalButtons() {
  $("backupProgramBtns").innerHTML = (state.sources || [])
    .map(
      (s) =>
        `<a class="backup-link" style="border-color:${esc(s.color)};color:${esc(s.color)};" href="/api/admin/backup?source_id=${encodeURIComponent(s.id)}">⬇️ Download ${esc(s.label)} Backup (.json)</a>`
    )
    .join("");
}

$("tabBtnJpages").addEventListener("click", () => switchTab("jpages"));
$("tabBtnUsr").addEventListener("click", () => switchTab("usr"));
$("tabBtnEmail").addEventListener("click", () => switchTab("email"));
$("drillBackBtn").addEventListener("click", () =>
  switchTab(state.drillBackTab || "jpages", { restoreScroll: state.drillBackTab !== "email" })
);

$("printBtn").addEventListener("click", () => window.print());
$("refreshBtn").addEventListener("click", () => {
  if (state.activeTab === "jpages") {
    state.jpCache.clear();
    loadJadeedPages(state.jpMonthsCount, true);
  } else if (state.activeTab === "email") {
    loadEmailLog();
  } else {
    loadDirectory(true);
    if (state.selectedStudent) selectStudent(state.selectedStudent, true);
  }
});

$("openBackupBtn").addEventListener("click", () => $("backupModal").classList.add("open"));
$("closeBackupBtn").addEventListener("click", () => $("backupModal").classList.remove("open"));

let jpDebTimer = null;
$("jpFilterInput").addEventListener("input", () => {
  clearTimeout(jpDebTimer);
  jpDebTimer = setTimeout(() => {
    state.jpLimit = 100;
    const p = getActiveJpPayload();
    if (p) renderJadeedPages(p);
  }, 80);
});
$("jpClearFilterBtn").addEventListener("click", () => {
  $("jpFilterInput").value = "";
  state.jpLimit = 100;
  const p = getActiveJpPayload();
  if (p) renderJadeedPages(p);
});
$("jpMonthSelect").addEventListener("change", (e) => {
  if (!e.target.value) return;
  const [y, m] = e.target.value.split("-").map(Number);
  if (!y || !m) return;
  state.jpYear = y;
  state.jpMonth = m;
  state.jpLimit = 100;
  state.jpTakhteetFilter = "all";
  loadJadeedPages(state.jpMonthsCount, false);
});
$("jpTeacherSelect").addEventListener("change", (e) => {
  state.jpTeacherFilter = e.target.value;
  state.jpLimit = 100;
  const p = getActiveJpPayload();
  if (p) renderJadeedPages(p);
});
$("jpSortPills").querySelectorAll(".m-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.jpSort = btn.dataset.sort;
    state.jpLimit = 100;
    $("jpSortPills").querySelectorAll(".m-pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const p = getActiveJpPayload();
    if (p) renderJadeedPages(p);
  });
});

$("jpTakhteetFilterBar").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-tk-filter]");
  if (!chip) return;
  state.jpTakhteetFilter = chip.dataset.tkFilter;
  state.jpLimit = 100;
  const p = getActiveJpPayload();
  if (p) renderJadeedPages(p);
});

// Single delegated click handler for Jadeed Pages rows & Load More buttons (replaces 635 individual listeners!)
$("jpBody").addEventListener("click", (e) => {
  if (e.target.closest("#jpLoadMoreBtn")) {
    state.jpLimit += 150;
    const p = getActiveJpPayload();
    if (p) renderJadeedPages(p);
    return;
  }
  if (e.target.closest("#jpShowAllBtn")) {
    state.jpLimit = 10000;
    const p = getActiveJpPayload();
    if (p) renderJadeedPages(p);
    return;
  }
  const tr = e.target.closest("tbody tr[data-jpidx]");
  if (tr) {
    const row = state.jpFiltered[Number(tr.dataset.jpidx)];
    if (!row) return;
    const targetKey =
      state.jpYear && state.jpMonth
        ? `${state.jpYear}-${String(state.jpMonth).padStart(2, "0")}`
        : null;
    state.drillBackTab = "jpages";
    state.cameFromJpages = true;
    switchTab("usr", { keepDrillBack: true });
    selectStudent(
      {
        id: row.id,
        full_name: row.full_name,
        its: row.its,
        class_name: row.class_name,
        source_id: row.source_id,
        source_label: row.source_label,
        source_short: row.source_short,
        source_color: row.source_color,
      },
      false,
      targetKey
    );
  }
});
[$("jpBtn1m"), $("jpBtn3m"), $("jpBtn6m")].forEach((btn) => {
  btn.addEventListener("click", () => {
    const mVal = btn.dataset.m;
    $("jpBtn1m").classList.toggle("active", mVal === "1");
    $("jpBtn3m").classList.toggle("active", mVal === "3");
    $("jpBtn6m").classList.toggle("active", mVal === "6");
    loadJadeedPages(Number(mVal), false);
  });
});

$("searchInput").addEventListener("input", renderSearchResults);
$("clearSearchBtn").addEventListener("click", () => {
  $("searchInput").value = "";
  renderSearchResults();
  $("searchInput").focus();
});
$("clearRecentBtn").addEventListener("click", () => {
  try { localStorage.removeItem(RECENT_KEY); } catch {}
  renderRecent();
});

[$("btnModeCompact"), $("btnModeFull")].forEach((btn) => {
  btn.addEventListener("click", () => {
    state.viewMode = btn.dataset.mode;
    $("btnModeCompact").classList.toggle("active", state.viewMode === "compact");
    $("btnModeFull").classList.toggle("active", state.viewMode === "full");
    renderCurrentMonth();
  });
});
$("btnModeCompact").classList.toggle("active", state.viewMode === "compact");
$("btnModeFull").classList.toggle("active", state.viewMode === "full");

$("emDate").addEventListener("change", () => { state.emDate = $("emDate").value; state.emLimit = 100; loadEmailLog(); });
$("emStatusFilter").addEventListener("change", (e) => { state.emStatusFilter = e.target.value; state.emLimit = 100; renderEmailLog(); });
$("emSchoolBreakdown").addEventListener("click", (e) => {
  const card = e.target.closest("[data-em-sc-card]");
  if (!card) return;
  const scId = card.dataset.emScCard;
  state.emSourceFilter = state.emSourceFilter === scId ? "all" : scId;
  state.emLimit = 100;
  renderEmailLog();
});
$("emQuickChips").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-em-chip]");
  if (!chip) return;
  state.emStatusFilter = chip.dataset.emChip;
  $("emStatusFilter").value = state.emStatusFilter;
  state.emLimit = 100;
  renderEmailLog();
});
[$("emViewStudentsBtn"), $("emViewClassBtn")].forEach((btn) => {
  btn.addEventListener("click", () => {
    state.emViewMode = btn.dataset.emview;
    renderEmailLog();
  });
});
let emDebTimer = null;
$("emSearch").addEventListener("input", () => {
  clearTimeout(emDebTimer);
  emDebTimer = setTimeout(() => { state.emLimit = 100; renderEmailLog(); }, 80);
});
$("emClearBtn").addEventListener("click", () => { $("emSearch").value = ""; state.emLimit = 100; renderEmailLog(); });

document.addEventListener("click", async (e) => {
  if (e.target.closest("#emLoadMoreBtn")) {
    state.emLimit += 150;
    renderEmailLog();
    return;
  }
  const classToggle = e.target.closest("[data-em-class-toggle]");
  if (classToggle) {
    const key = classToggle.dataset.emClassToggle;
    if (state.emExpandedClasses.has(key)) state.emExpandedClasses.delete(key);
    else state.emExpandedClasses.add(key);
    renderEmailLog();
    return;
  }
  const usrLink = e.target.closest("[data-em-usr]");
  if (usrLink) {
    const [sourceId, studentId] = usrLink.dataset.emUsr.split(":");
    const row = (state.emData?.rows || []).find((x) => x.id === studentId && x.source_id === sourceId);
    if (!row) return;
    const targetKey = state.emDate ? String(state.emDate).slice(0, 7) : null;
    state.drillBackTab = "email";
    state.cameFromJpages = true;
    switchTab("usr", { keepDrillBack: true });
    selectStudent(
      {
        id: row.id,
        full_name: row.full_name,
        its: row.its,
        class_name: row.class_name,
        source_id: row.source_id,
        source_label: row.source_label,
        source_short: row.source_short,
        source_color: row.source_color,
      },
      false,
      targetKey
    );
    return;
  }
  const sendBtn = e.target.closest("[data-em-send]");
  if (!sendBtn) return;
  const [sourceId, studentId] = sendBtn.dataset.emSend.split(":");
  sendBtn.disabled = true;
  sendBtn.textContent = "…";
  try {
    const res = await fetch("/api/admin/email-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source_id: sourceId, student_id: studentId, date: state.emDate }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const row = (state.emData?.rows || []).find((x) => x.id === studentId && x.source_id === sourceId);
    if (row) row.sent = true;
    renderEmailLog();
    showToast(`Sent ${data.type} email to ${data.to}`);
  } catch (err) {
    sendBtn.disabled = false;
    sendBtn.textContent = "✉️ Send";
    showToast(err.message, "err");
  }
});

$("sendAllUnsentBtn").addEventListener("click", async () => {
  const queue = getFilteredEmailRows().filter((r) => !r.sent && r.email && !r.is_off_day && !r.day_status);
  if (!queue.length) return;
  if (!confirm(`Send daily emails to ${queue.length} unsent students for ${state.emDate}?`)) return;
  state.batchRunning = true;
  $("sendAllUnsentBtn").disabled = true;
  $("batchProgressWrap").style.display = "block";
  let ok = 0, fail = 0;
  for (let i = 0; i < queue.length; i++) {
    const r = queue[i];
    $("batchProgressText").textContent = `Sending ${i + 1} / ${queue.length}: ${r.full_name}…`;
    $("batchProgressFill").style.width = `${Math.round(((i + 1) / queue.length) * 100)}%`;
    try {
      const res = await fetch("/api/admin/email-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_id: r.source_id, student_id: r.id, date: state.emDate }),
      });
      if (!res.ok) throw new Error("fail");
      r.sent = true;
      ok++;
    } catch { fail++; }
  }
  state.batchRunning = false;
  $("batchProgressText").textContent = `Done: ${ok} sent${fail ? `, ${fail} failed` : ""}.`;
  renderEmailLog();
  showToast(`Batch done: ${ok} sent`, fail ? "err" : "ok");
});

// Boot: Jadeed Pages default (single fast 4-school fetch — also populates USR directory!)
updatePrintVisibility();
loadJadeedPages(3, false);
