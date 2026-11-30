import nodemailer from "nodemailer";
import { getEmailConfig } from "./config.js";
import {
  AHKAM_MAP,
  MAKHRAJ_MAP,
  MUSAID_MAP,
  JADEED_REASON_LABELS,
  calcMarks,
  formatMurajatLabel,
  formatJuzulhaliLabel,
} from "./quran.js";

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatLongDate(iso) {
  try {
    const [y, m, d] = String(iso).split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    });
  } catch {
    return iso;
  }
}

function formatBadges(counts) {
  const pills = [];
  for (const [col, label] of Object.entries(AHKAM_MAP)) {
    const v = Number(counts?.[col]) || 0;
    if (v > 0) {
      pills.push(
        `<span style="display:inline-block;padding:2px 6px;font-size:10px;font-weight:bold;border-radius:12px;margin:2px;background:#fff5f5;color:#9b2c2c;border:1px solid #fed7d7;">${esc(v === 1 ? label : `${label} (${v})`)}</span>`
      );
    }
  }
  for (const [col, ch] of Object.entries(MAKHRAJ_MAP)) {
    const v = Number(counts?.[col]) || 0;
    if (v > 0) {
      pills.push(
        `<span style="display:inline-block;padding:2px 7px;font-size:12px;font-weight:bold;border-radius:12px;margin:2px;background:#ebf8ff;color:#2b6cb0;border:1px solid #bee3f8;font-family:'Amiri','Traditional Arabic',serif;">${esc(v === 1 ? ch : `${ch} (${v})`)}</span>`
      );
    }
  }
  for (const [col, label] of Object.entries(MUSAID_MAP)) {
    const v = Number(counts?.[col]) || 0;
    if (v > 0) {
      pills.push(
        `<span style="display:inline-block;padding:2px 6px;font-size:10px;font-weight:bold;border-radius:12px;margin:2px;background:#fefaf0;color:#8c6b2d;border:1px solid #fbd38d;">${esc(label)}</span>`
      );
    }
  }
  if (!pills.length) return "";
  return `<div style="margin-top:5px;padding-top:4px;border-top:1px dotted #e0dcd5;text-align:left;">${pills.join("")}</div>`;
}

function formatJadeedReasons(obj) {
  const reasons = [];
  for (const [key, label] of Object.entries(JADEED_REASON_LABELS)) {
    if (obj?.[key]) reasons.push(label);
  }
  if (!reasons.length) return "";
  return reasons
    .map(
      (r) =>
        `<span style="display:inline-block;padding:2px 7px;font-size:11px;font-weight:bold;border-radius:12px;margin:2px;background:#fff7ed;color:#c2410c;border:1px solid #ffedd5;">${esc(r)}</span>`
    )
    .join("");
}

function formatHwBlock(label, text) {
  const lines = String(text || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return "";
  if (lines.length === 1) {
    return `<div style="margin:6px 0;font-size:13px;"><b style="color:#0E6B50;">${esc(label)}:</b> <span style="color:#2c3e50;">${esc(lines[0])}</span></div>`;
  }
  return `<div style="margin:8px 0;font-size:13px;"><div style="font-weight:bold;color:#0E6B50;margin-bottom:3px;">${esc(label)}:</div><div style="padding-left:10px;color:#2c3e50;">${lines.map((l) => `• ${esc(l)}`).join("<br>")}</div></div>`;
}

export function buildDailyProgressHtml(summary) {
  const studentName = esc(summary.student_name || "Student");
  const dateStr = esc(formatLongDate(summary.activity_date));

  let murajatHtml = "";
  if (summary.murajat?.length) {
    const rows = summary.murajat
      .map((m) => {
        const counts = Array.isArray(m.mistake_counts) ? m.mistake_counts[0] || {} : m.mistake_counts || {};
        const marks = calcMarks(counts);
        const badges = formatBadges(counts);
        return `<tr>
          <td style="border:1px solid #e0dcd5;padding:8px;font-weight:bold;color:#0E6B50;">${esc(formatMurajatLabel(m))}${badges}</td>
          <td style="border:1px solid #e0dcd5;padding:8px;text-align:center;">${Number(counts.irab) > 0 ? "Yes" : "-"}</td>
          <td style="border:1px solid #e0dcd5;padding:8px;text-align:center;font-weight:bold;color:#0E6B50;">${marks !== null ? `${marks.toFixed(1)}/10` : "-"}</td>
        </tr>`;
      })
      .join("");
    murajatHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin-top:22px;">1. Murajat</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px;">
        <thead><tr style="background:#f7f5f0;color:#0E6B50;">
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:left;">Sipara / Surah</th>
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:center;width:54px;">I'rab</th>
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:center;width:68px;">Marks</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  let juzulhaliHtml = "";
  if (summary.juzulhali?.length) {
    const rows = summary.juzulhali
      .map((j) => {
        const counts = Array.isArray(j.mistake_counts) ? j.mistake_counts[0] || {} : j.mistake_counts || {};
        const marks = calcMarks(counts);
        const badges = formatBadges(counts);
        return `<tr>
          <td style="border:1px solid #e0dcd5;padding:8px;font-weight:bold;color:#0E6B50;">${esc(formatJuzulhaliLabel(j))}${badges}</td>
          <td style="border:1px solid #e0dcd5;padding:8px;text-align:center;">${Number(counts.irab) > 0 ? "Yes" : "-"}</td>
          <td style="border:1px solid #e0dcd5;padding:8px;text-align:center;font-weight:bold;color:#0E6B50;">${marks !== null ? `${marks.toFixed(1)}/10` : "-"}</td>
        </tr>`;
      })
      .join("");
    juzulhaliHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin-top:22px;">2. Juz'ul Hali</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px;">
        <thead><tr style="background:#f7f5f0;color:#0E6B50;">
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:left;">Pages Recited</th>
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:center;width:54px;">I'rab</th>
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:center;width:68px;">Marks</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  let jadeedHtml = "";
  if (summary.no_jadeed) {
    const reasons = formatJadeedReasons(summary.no_jadeed_details || {});
    jadeedHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin-top:22px;">3. Jadeed</h3>
      <p style="font-size:13px;color:#666;font-style:italic;margin:6px 0;">No Jadeed lesson recorded for today.</p>
      ${reasons ? `<div style="margin-top:6px;"><strong style="color:#c2410c;font-size:12px;">Reason:</strong> ${reasons}</div>` : ""}`;
  } else if (summary.jadeed?.length) {
    const rows = summary.jadeed
      .map((jd) => {
        const s = Array.isArray(jd.surahs) ? jd.surahs[0] || {} : jd.surahs || {};
        const flags = formatJadeedReasons(jd);
        return `<tr>
          <td style="border:1px solid #e0dcd5;padding:8px;font-weight:bold;color:#0E6B50;">
            ${esc(s.name_en || "Surah")} ${s.name_ar ? `<span style="font-size:11px;color:#777;">(${esc(s.name_ar)})</span>` : ""}
            ${flags ? `<div style="margin-top:4px;">${flags}</div>` : ""}
          </td>
          <td style="border:1px solid #e0dcd5;padding:8px;text-align:center;">Page ${esc(jd.page_number || "-")}</td>
          <td style="border:1px solid #e0dcd5;padding:8px;text-align:center;">Ayah ${esc(jd.ayah_number || "-")}</td>
        </tr>`;
      })
      .join("");
    jadeedHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin-top:22px;">3. Jadeed (New Lesson)</h3>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:8px;">
        <thead><tr style="background:#f7f5f0;color:#0E6B50;">
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:left;">Surah</th>
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:center;width:80px;">Page</th>
          <th style="border:1px solid #e0dcd5;padding:8px;text-align:center;width:80px;">Ayah</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  let hwHtml = "";
  const t = summary.takhteet || {};
  const hwM = (t.murajat_text_raw || t.murajat_text_clean || "").trim();
  const hwJ = (t.juzulhali_text_raw || t.juzulhali_text_clean || "").trim();
  const hwJd = (t.jadeed_text_raw || t.jadeed_text_clean || "").trim();
  if (hwM || hwJ || hwJd) {
    hwHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin-top:22px;">4. Homework Assigned</h3>
      <div style="background:#fcfbfa;border:1px solid #e8e4db;border-radius:6px;padding:12px 14px;margin-top:8px;">
        ${formatHwBlock("Murajat Homework", hwM)}
        ${formatHwBlock("Juz'ul Hali Homework", hwJ)}
        ${formatHwBlock("Jadeed Homework", hwJd)}
      </div>`;
  }

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
  <body style="font-family:Georgia,'Times New Roman',serif;background:#f7f6f2;color:#333;margin:0;padding:12px;">
    <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e8e4db;border-radius:8px;overflow:hidden;">
      <div style="background:#0E6B50;border-bottom:4px solid #D4AF37;padding:22px;text-align:center;">
        <h1 style="color:#fff;margin:0;font-size:19px;font-weight:normal;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah</h1>
        <p style="color:#D4AF37;margin:5px 0 0;font-size:12px;text-transform:uppercase;letter-spacing:1px;">Daily Tasmee Report</p>
      </div>
      <div style="padding:22px;line-height:1.55;">
        <p>Salaam Jameel <br><b>${studentName}</b>,</p>
        <p>Below is the summary of your Quran recitation progress for <b>${dateStr}</b>:</p>
        ${murajatHtml}${juzulhaliHtml}${jadeedHtml}${hwHtml}
        <p style="margin-top:24px;font-size:13px;font-style:italic;color:#555;text-align:center;">"أَوْ زِدْ عَلَيْهِ وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا"</p>
      </div>
      <div style="background:#f7f5f0;border-top:1px solid #e8e4db;padding:12px;text-align:center;font-size:11px;color:#777;">
        Automated progress report — Al Madrasa-tus-Saifiyah-tul-Burhaniyah
      </div>
    </div>
  </body></html>`;
}

export function buildAbsenceHtml(summary) {
  const studentName = esc(summary.student_name || "Student");
  const dateStr = esc(formatLongDate(summary.activity_date));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
  <body style="font-family:Georgia,'Times New Roman',serif;background:#f7f6f2;color:#333;margin:0;padding:12px;">
    <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e8e4db;border-radius:8px;overflow:hidden;">
      <div style="background:#721c24;border-bottom:4px solid #D4AF37;padding:22px;text-align:center;">
        <h1 style="color:#fff;margin:0;font-size:19px;font-weight:normal;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah</h1>
        <p style="color:#f8d7da;margin:5px 0 0;font-size:12px;text-transform:uppercase;font-weight:bold;">URGENT: Absence Warning Notice</p>
      </div>
      <div style="padding:22px;line-height:1.6;">
        <p>Salaam Jameel <br><b>${studentName}</b>,</p>
        <div style="background:#f8d7da;border:1px solid #f5c6cb;color:#721c24;padding:14px;border-radius:6px;margin:14px 0;font-size:14px;">
          We noticed that you did not attend your Tasmee session today, <b>${dateStr}</b>.
        </div>
        <p>Consistency and daily presence are fundamental pillars of memorizing and retaining the Holy Quran. Kindly contact your teacher immediately to explain your absence.</p>
        <p style="margin-top:20px;font-weight:bold;color:#721c24;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah Administration</p>
      </div>
      <div style="background:#f7f5f0;border-top:1px solid #e8e4db;padding:12px;text-align:center;font-size:11px;color:#777;">
        Official administrative notice — Al Madrasa-tus-Saifiyah-tul-Burhaniyah
      </div>
    </div>
  </body></html>`;
}

export function buildTakhteetPlanHtml({ studentName, monthLabel, days, tracks = null }) {
  const dayList = Array.isArray(days) ? days : [];
  const hasMr = tracks ? Boolean(tracks.murajat) : dayList.some((d) => d.include && d.murajat_label);
  const hasJh = tracks ? Boolean(tracks.juzulhali) : dayList.some((d) => d.include && d.juzulhali_label);
  const hasJd = tracks
    ? Boolean(tracks.jadeed)
    : dayList.some((d) => d.include && (d.surah_name || d.Surah)) || (!hasMr && !hasJh);

  const trackNames = [];
  if (hasMr) trackNames.push("Murajat");
  if (hasJh) trackNames.push("Juz'ul Hali");
  if (hasJd) trackNames.push("Jadeed");
  const subtitleTracks = trackNames.length ? trackNames.join(" · ") : "Takhteet";

  const colCount = 1 + (hasMr ? 1 : 0) + (hasJh ? 1 : 0) + (hasJd ? 1 : 0);

  const headerCols = [
    `<th style="border:1px solid #e0dcd5;padding:7px;text-align:left;background:#f7f5f0;color:#0E6B50;">Date</th>`,
    hasMr
      ? `<th style="border:1px solid #e0dcd5;padding:7px;text-align:left;background:#eef6ff;color:#1d4ed8;">Murajat</th>`
      : "",
    hasJh
      ? `<th style="border:1px solid #e0dcd5;padding:7px;text-align:left;background:#fffbeb;color:#b45309;">Juz'ul Hali</th>`
      : "",
    hasJd
      ? `<th style="border:1px solid #e0dcd5;padding:7px;text-align:left;background:#ecfdf5;color:#0E6B50;">Jadeed</th>`
      : "",
  ].join("");

  const rows = dayList
    .map((d) => {
      if (!d.include) {
        return `<tr style="background:#faf9f6;color:#999;">
          <td style="border:1px solid #e0dcd5;padding:6px 8px;">${esc(d.date)} (${esc(d.day)})</td>
          <td colspan="${Math.max(1, colCount - 1)}" style="border:1px solid #e0dcd5;padding:6px 8px;text-align:center;font-style:italic;">Off / Holiday</td>
        </tr>`;
      }
      const jdText = d.surah_name
        ? `<b>${esc(d.surah_name)}</b> · P:${esc(d.page)} · A:${esc(d.from_ayah)}–${esc(d.to_ayah)}`
        : "—";
      return `<tr>
        <td style="border:1px solid #e0dcd5;padding:6px 8px;font-weight:600;white-space:nowrap;">${esc(d.date)} (${esc(d.day)})</td>
        ${hasMr ? `<td style="border:1px solid #e0dcd5;padding:6px 8px;color:#1e40af;font-weight:600;">${esc(d.murajat_label || "—")}</td>` : ""}
        ${hasJh ? `<td style="border:1px solid #e0dcd5;padding:6px 8px;color:#92400e;font-weight:600;">${esc(d.juzulhali_label || "—")}</td>` : ""}
        ${hasJd ? `<td style="border:1px solid #e0dcd5;padding:6px 8px;color:#0E6B50;">${jdText}</td>` : ""}
      </tr>`;
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
  <body style="font-family:Georgia,'Times New Roman',serif;background:#f7f6f2;color:#333;margin:0;padding:12px;">
    <div style="max-width:680px;margin:0 auto;background:#fff;border:1px solid #e8e4db;border-radius:8px;overflow:hidden;">
      <div style="background:#0E6B50;border-bottom:4px solid #D4AF37;padding:20px;text-align:center;">
        <h1 style="color:#fff;margin:0;font-size:18px;font-weight:normal;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah</h1>
        <p style="color:#D4AF37;margin:4px 0 0;font-size:12px;text-transform:uppercase;">Monthly Takhteet (${esc(subtitleTracks)}) — ${esc(monthLabel)}</p>
      </div>
      <div style="padding:18px;">
        <p style="margin-top:0;">Salaam Jameel <b>${esc(studentName)}</b>,<br>Here is your Monthly Takhteet schedule for <b>${esc(monthLabel)}</b>:</p>
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead><tr>${headerCols}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div style="background:#f7f5f0;border-top:1px solid #e8e4db;padding:10px;text-align:center;font-size:11px;color:#777;">
        Al Madrasa-tus-Saifiyah-tul-Burhaniyah
      </div>
    </div>
  </body></html>`;
}

export async function sendHtmlEmail({ to, subject, html }) {
  const cfg = getEmailConfig();
  if (!cfg.user || !cfg.pass) {
    throw new Error("SMTP email credentials (SENDER_EMAIL, SENDER_PASSWORD) are not configured in Vercel.");
  }
  const recipient = String(to || "").trim();
  if (!recipient || !recipient.includes("@")) {
    throw new Error("Student does not have a valid email address.");
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });

  await transporter.sendMail({
    from: cfg.user,
    to: recipient,
    subject,
    html,
  });

  return { ok: true, to: recipient };
}

