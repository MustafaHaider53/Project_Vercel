/**
 * Automated Paginated Full-DB Backup & Keep-Alive Script for All 4 Supabase Projects.
 * Fixes legacy export_data.py's 1,000-row truncation bug and covers all 12 tables!
 *
 * Usage:
 *   SUPABASE_SOURCES_JSON="..." node scripts/backup_all_supabase.mjs
 *   SUPABASE_SOURCES_JSON="..." node scripts/backup_all_supabase.mjs --keepalive-only
 */
import fs from "fs";
import path from "path";
import { getAllSources } from "../api/_lib/config.js";
import { supabaseSelect, supabaseSelectAll, nowPKT } from "../api/_lib/supabase.js";

const TABLES = [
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

const keepAliveOnly = process.argv.includes("--keepalive-only");

async function main() {
  const sources = getAllSources();
  const today = nowPKT();
  console.log(`[${today.pktIsoTimestamp}] Running for ${sources.length} Supabase projects (keepAliveOnly=${keepAliveOnly})`);

  if (keepAliveOnly) {
    for (const src of sources) {
      const rows = await supabaseSelect(src, "students", { select: "id", limit: "1" });
      console.log(`  ✓ Keep-alive OK: ${src.label} (${rows.length ? "active" : "empty"})`);
    }
    return;
  }

  const outDir = path.resolve(process.cwd(), "backups", today.iso);
  fs.mkdirSync(outDir, { recursive: true });

  for (const src of sources) {
    console.log(`\n[*] Backing up ${src.label} (${src.id})...`);
    const tables = {};
    const counts = {};
    for (const tbl of TABLES) {
      try {
        const rows = await supabaseSelectAll(src, tbl, { select: "*" }, { maxRows: 200000, timeoutMs: 30000 });
        tables[tbl] = rows;
        counts[tbl] = rows.length;
        console.log(`    - ${tbl}: ${rows.length} rows`);
      } catch (err) {
        tables[tbl] = [];
        counts[tbl] = 0;
        console.warn(`    ! ${tbl} skipped: ${err.message}`);
      }
    }
    const outPath = path.join(outDir, `${src.id}.json`);
    fs.writeFileSync(
      outPath,
      JSON.stringify(
        {
          backup_version: 1,
          program_id: src.id,
          program_label: src.label,
          exported_at_pkt: today.pktIsoTimestamp,
          counts,
          tables,
        },
        null,
        2
      ),
      "utf8"
    );
    console.log(`  ✓ Wrote ${outPath}`);
  }
}

main().catch((err) => {
  console.error("Backup failed:", err);
  process.exit(1);
});

