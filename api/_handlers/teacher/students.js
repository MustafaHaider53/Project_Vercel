import { getPrimarySource } from "../../_lib/config.js";
import { requireAuth, readJsonBody } from "../../_lib/auth.js";
import { supabaseInsert, supabaseSelectSingle } from "../../_lib/supabase.js";

export default async function handler(req, res) {
  const session = requireAuth(req, res);
  if (!session) return;
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  try {
    const source = getPrimarySource();
    const body = await readJsonBody(req);
    const full_name = String(body.full_name || "").trim();
    if (!full_name) return res.status(400).json({ error: "Student full name is required." });

    const payload = { full_name };
    if (body.its && String(body.its).trim()) payload.its = String(body.its).trim();
    if (body.email && String(body.email).trim()) payload.email = String(body.email).trim().toLowerCase();
    if (body.class_name && String(body.class_name).trim()) payload.class_name = String(body.class_name).trim();

    let created = null;
    try {
      const rows = await supabaseInsert(source, "students", [payload]);
      created = rows[0] || null;
    } catch (err) {
      // Retry without optional class_name if migration not run yet
      if (payload.class_name && String(err.message).toLowerCase().includes("class_name")) {
        delete payload.class_name;
        const rows = await supabaseInsert(source, "students", [payload]);
        created = rows[0] || null;
      } else {
        // Check if student already exists
        const existing = await supabaseSelectSingle(source, "students", {
          select: "id,full_name,its,email",
          full_name: `eq.${full_name}`,
        });
        if (existing) {
          return res.status(200).json({ student: existing, existed: true });
        }
        throw err;
      }
    }

    return res.status(201).json({ student: created, existed: false });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}

