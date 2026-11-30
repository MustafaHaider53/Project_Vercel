import { getPrimarySource, getCrossProgramSources } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import {
  supabaseSelect,
  supabaseSelectAll,
  supabaseSelectSingle,
  supabaseInsert,
  supabaseUpdate,
  nowPKT,
} from "../../_lib/supabase.js";

const IGNORED_NAMES = new Set(["test_student"]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanName(raw) {
  return String(raw || "")
    .trim()
    .replace(/\s+/g, " ");
}

function normName(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanIts(raw) {
  return String(raw || "").replace(/\D+/g, "").trim();
}

function cleanEmail(raw) {
  return String(raw || "").trim().toLowerCase();
}

async function fetchStudentsSafe(source) {
  try {
    return await supabaseSelectAll(source, "students", {
      select: "id,full_name,its,email,class_name,scheduled_days",
      order: "full_name.asc",
    });
  } catch {
    try {
      return await supabaseSelectAll(source, "students", {
        select: "id,full_name,its,email,class_name",
        order: "full_name.asc",
      });
    } catch {
      try {
        return await supabaseSelectAll(source, "students", {
          select: "id,full_name,its,email",
          order: "full_name.asc",
        });
      } catch {
        return await supabaseSelectAll(source, "students", {
          select: "id,full_name,email",
          order: "full_name.asc",
        });
      }
    }
  }
}

async function fetchStudentByIdSafe(source, id) {
  try {
    return await supabaseSelectSingle(source, "students", {
      select: "id,full_name,its,email,class_name,scheduled_days",
      id: `eq.${id}`,
    });
  } catch {
    try {
      return await supabaseSelectSingle(source, "students", {
        select: "id,full_name,its,email,class_name",
        id: `eq.${id}`,
      });
    } catch {
      return await supabaseSelectSingle(source, "students", {
        select: "id,full_name,its,email",
        id: `eq.${id}`,
      });
    }
  }
}

async function findStudentByItsSafe(source, its, timeoutMs = 6000) {
  try {
    const rows = await supabaseSelect(
      source,
      "students",
      {
        select: "id,full_name,its,email,class_name",
        its: `eq.${its}`,
        limit: "1",
      },
      timeoutMs
    );
    return rows[0] || null;
  } catch {
    try {
      const rows = await supabaseSelect(
        source,
        "students",
        {
          select: "id,full_name,its,email",
          its: `eq.${its}`,
          limit: "1",
        },
        timeoutMs
      );
      return rows[0] || null;
    } catch {
      return null;
    }
  }
}

async function findCrossProgramMatches(primary, its) {
  const others = getCrossProgramSources(primary);
  if (!others.length) return [];
  const settled = await Promise.allSettled(
    others.map(async (src) => {
      const hit = await findStudentByItsSafe(src, its, 6000);
      if (!hit) return null;
      return {
        program_id: src.id,
        program_label: src.label,
        program_short: src.short,
        student_id: hit.id,
        full_name: String(hit.full_name || "").trim(),
        its: String(hit.its || its).trim(),
        class_name: String(hit.class_name || "").trim(),
        email: String(hit.email || "").trim(),
      };
    })
  );
  return settled
    .filter((o) => o.status === "fulfilled" && o.value)
    .map((o) => o.value);
}

function serializeStudent(s) {
  return {
    id: s.id,
    full_name: String(s.full_name || "").trim(),
    its: String(s.its || "").trim(),
    email: String(s.email || "").trim(),
    class_name: String(s.class_name || "").trim(),
    scheduled_days: String(s.scheduled_days || "").trim(),
  };
}

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;

  const source = getPrimarySource();
  const isAdmin = session.role === "admin";
  res.setHeader("Cache-Control", "no-store, max-age=0");

  // --------------------------------------------------------------------------
  // GET: Live student list refresh (eliminates stale rosters across teachers!)
  // --------------------------------------------------------------------------
  if (req.method === "GET") {
    try {
      const rows = await fetchStudentsSafe(source);
      const students = rows
        .filter((s) => isAdmin || !IGNORED_NAMES.has(String(s.full_name || "").trim().toLowerCase()))
        .map(serializeStudent);
      const otherSources = getCrossProgramSources(source);
      return res.status(200).json({
        students,
        today: nowPKT().iso,
        cross_program_enabled: otherSources.length > 0,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // POST: Add Student with strict 8-digit ITS + Same-Program & 4-Program Guard
  // --------------------------------------------------------------------------
  if (req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const full_name = cleanName(body.full_name);
      const its = cleanIts(body.its);
      const email = cleanEmail(body.email);
      const class_name = String(body.class_name || "").trim();
      const adminOverride = Boolean(body.admin_override);

      if (!full_name) {
        return res.status(400).json({ error: "Student full name is required." });
      }
      if (!its || its.length !== 8) {
        return res.status(400).json({ error: "A valid 8-digit ITS number is required." });
      }
      if (email && !EMAIL_RE.test(email)) {
        return res.status(400).json({ error: "Please enter a valid parent email address." });
      }

      // 1. Check THIS program first (exact ITS AND normalized full name)
      const existingAll = await fetchStudentsSafe(source);
      const existingByIts = existingAll.find((s) => cleanIts(s.its) === its);
      if (existingByIts) {
        return res.status(409).json({
          code: "DUPLICATE_IN_PROGRAM",
          error: `Already in ${source.label}: ${existingByIts.full_name} (ITS ${its}${existingByIts.class_name ? `, ${existingByIts.class_name}` : ""}).`,
          existing_student: serializeStudent(existingByIts),
        });
      }

      const targetNorm = normName(full_name);
      const existingByName = existingAll.find((s) => normName(s.full_name) === targetNorm);
      if (existingByName && !(isAdmin && adminOverride)) {
        return res.status(409).json({
          code: "DUPLICATE_NAME_IN_PROGRAM",
          error: `A student named "${existingByName.full_name}" already exists in ${source.label}${existingByName.its ? ` (ITS ${existingByName.its})` : ""}.`,
          existing_student: serializeStudent(existingByName),
          can_override: isAdmin,
        });
      }

      // 2. Check OTHER programs (all 4 DBs) in parallel for ITS enrollment
      const crossMatches = await findCrossProgramMatches(source, its);
      if (crossMatches.length > 0 && !(isAdmin && adminOverride)) {
        const first = crossMatches[0];
        const progList = crossMatches.map((m) => m.program_label).join(", ");
        return res.status(409).json({
          code: "ENROLLED_OTHER_PROGRAM",
          error: `This student (${first.full_name}, ITS ${its}) is already enrolled in ${progList}${first.class_name ? ` (${first.class_name})` : ""}.`,
          matches: crossMatches,
          can_override: isAdmin,
        });
      }

      // 3. Insert cleanly
      const payload = { full_name, its };
      if (email) payload.email = email;
      if (class_name) payload.class_name = class_name;

      let created = null;
      try {
        const rows = await supabaseInsert(source, "students", [payload]);
        created = rows[0] || null;
      } catch (err) {
        if (payload.class_name && String(err.message).toLowerCase().includes("class_name")) {
          delete payload.class_name;
          const rows = await supabaseInsert(source, "students", [payload]);
          created = rows[0] || null;
        } else {
          // Race-condition safety: re-check if concurrent request just inserted same ITS
          const raceHit = await findStudentByItsSafe(source, its);
          if (raceHit) {
            return res.status(409).json({
              code: "DUPLICATE_IN_PROGRAM",
              error: `Already in ${source.label}: ${raceHit.full_name} (ITS ${its}).`,
              existing_student: serializeStudent(raceHit),
            });
          }
          throw err;
        }
      }

      return res.status(201).json({
        student: serializeStudent(created || payload),
        existed: false,
        overridden: Boolean(isAdmin && adminOverride && crossMatches.length > 0),
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  // --------------------------------------------------------------------------
  // PATCH: Add / Edit Student Email, Class, and (missing or Admin) ITS
  // --------------------------------------------------------------------------
  if (req.method === "PATCH") {
    try {
      const body = await readJsonBody(req);
      const studentId = String(body.student_id || "").trim();
      if (!studentId) return res.status(400).json({ error: "student_id is required." });

      const current = await fetchStudentByIdSafe(source, studentId);
      if (!current) return res.status(404).json({ error: "Student not found." });

      const patch = {};
      const adminOverride = Boolean(body.admin_override);

      if (body.email !== undefined) {
        const email = cleanEmail(body.email);
        if (email && !EMAIL_RE.test(email)) {
          return res.status(400).json({ error: "Please enter a valid email address." });
        }
        patch.email = email || null;
      }

      if (body.class_name !== undefined) {
        const cls = String(body.class_name || "").trim();
        patch.class_name = cls || null;
      }

      if (body.its !== undefined) {
        const newIts = cleanIts(body.its);
        const curIts = cleanIts(current.its);
        if (newIts !== curIts) {
          // Protect existing valid ITS from accidental teacher edits (Admin Burooj can edit)
          if (curIts && curIts.length === 8 && !isAdmin) {
            return res.status(403).json({
              error: "ITS is already set and can only be modified by Admin (Burooj).",
            });
          }
          if (newIts && newIts.length !== 8) {
            return res.status(400).json({ error: "ITS must be exactly 8 digits." });
          }
          if (newIts) {
            const existingSame = await findStudentByItsSafe(source, newIts);
            if (existingSame && existingSame.id !== studentId) {
              return res.status(409).json({
                code: "DUPLICATE_IN_PROGRAM",
                error: `ITS ${newIts} already belongs to ${existingSame.full_name} in ${source.label}.`,
              });
            }
            const crossMatches = await findCrossProgramMatches(source, newIts);
            if (crossMatches.length > 0 && !(isAdmin && adminOverride)) {
              const first = crossMatches[0];
              const progList = crossMatches.map((m) => m.program_label).join(", ");
              return res.status(409).json({
                code: "ENROLLED_OTHER_PROGRAM",
                error: `ITS ${newIts} (${first.full_name}) is already enrolled in ${progList}.`,
                can_override: isAdmin,
              });
            }
          }
          patch.its = newIts || null;
        }
      }

      if (Object.keys(patch).length === 0) {
        return res.status(200).json({ ok: true, student: serializeStudent(current) });
      }

      let updatedRows = [];
      try {
        updatedRows = await supabaseUpdate(source, "students", { id: studentId }, patch, {
          returning: "representation",
        });
      } catch (err) {
        if ("class_name" in patch && String(err.message).toLowerCase().includes("class_name")) {
          delete patch.class_name;
          if (Object.keys(patch).length > 0) {
            updatedRows = await supabaseUpdate(source, "students", { id: studentId }, patch, {
              returning: "representation",
            });
          }
        } else {
          throw err;
        }
      }

      const updated = updatedRows[0] || { ...current, ...patch };
      return res.status(200).json({ ok: true, student: serializeStudent(updated) });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
