import { getSourceById } from "../../_lib/config.js";
import { supabaseSelectAll, nowPKT } from "../../_lib/supabase.js";

const BACKUP_TABLES = [
  "surahs",
  "students",
  "teachers",
  "teacher_attendance_logs",
  "listening_sessions",
  "mistake_counts",
  "mistake_events",
  "jadeed_entries",
  "jadeed_daily",
  "takhteet_daily",
  "email_logs",
  "parent_report_views",
];

export default async function handler(req, res) {
  const sourceId = String(req.query?.source_id || "").trim();
  if (!sourceId) return res.status(400).json({ error: "source_id is required." });

  let source;
  try {
    source = getSourceById(sourceId);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
  if (!source) return res.status(404).json({ error: `Unknown source_id: ${sourceId}` });

  const today = nowPKT();
  const tables = {};
  const counts = {};
  const errors = {};

  await Promise.all(
    BACKUP_TABLES.map(async (tbl) => {
      try {
        const rows = await supabaseSelectAll(source, tbl, { select: "*" }, { maxRows: 100000, timeoutMs: 25000 });
        tables[tbl] = rows;
        counts[tbl] = rows.length;
      } catch (err) {
        tables[tbl] = [];
        counts[tbl] = 0;
        errors[tbl] = err.message;
      }
    })
  );

  const payload = {
    backup_version: 1,
    program_id: source.id,
    program_label: source.label,
    exported_at_pkt: today.pktIsoTimestamp,
    counts,
    errors,
    tables,
  };

  const filename = `amsb-backup-${source.id}-${today.iso}.json`;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  return res.status(200).send(JSON.stringify(payload, null, 2));
}

