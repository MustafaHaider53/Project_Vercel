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
          <td style="border:1px solid #e0dcd5;padding:7px 6px;font-weight:bold;color:#0E6B50;word-wrap:break-word;overflow-wrap:anywhere;">${esc(formatMurajatLabel(m))}${badges}</td>
          <td style="border:1px solid #e0dcd5;padding:7px 4px;text-align:center;">${Number(counts.irab) > 0 ? "Yes" : "-"}</td>
          <td style="border:1px solid #e0dcd5;padding:7px 4px;text-align:center;font-weight:bold;color:#0E6B50;white-space:nowrap;">${marks !== null ? `${marks.toFixed(1)}/10` : "-"}</td>
        </tr>`;
      })
      .join("");
    murajatHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin:18px 0 6px;font-size:15px;">1. Murajat</h3>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:12.5px;">
        <thead><tr style="background:#f7f5f0;color:#0E6B50;">
          <th style="border:1px solid #e0dcd5;padding:6px;text-align:left;">Sipara / Surah</th>
          <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:44px;">I'rab</th>
          <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:58px;">Marks</th>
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
          <td style="border:1px solid #e0dcd5;padding:7px 6px;font-weight:bold;color:#0E6B50;word-wrap:break-word;overflow-wrap:anywhere;">${esc(formatJuzulhaliLabel(j))}${badges}</td>
          <td style="border:1px solid #e0dcd5;padding:7px 4px;text-align:center;">${Number(counts.irab) > 0 ? "Yes" : "-"}</td>
          <td style="border:1px solid #e0dcd5;padding:7px 4px;text-align:center;font-weight:bold;color:#0E6B50;white-space:nowrap;">${marks !== null ? `${marks.toFixed(1)}/10` : "-"}</td>
        </tr>`;
      })
      .join("");
    juzulhaliHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin:18px 0 6px;font-size:15px;">2. Juz'ul Hali</h3>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:12.5px;">
        <thead><tr style="background:#f7f5f0;color:#0E6B50;">
          <th style="border:1px solid #e0dcd5;padding:6px;text-align:left;">Pages Recited</th>
          <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:44px;">I'rab</th>
          <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:58px;">Marks</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>`;
  }

  let jadeedHtml = "";
  if (summary.no_jadeed) {
    const reasons = formatJadeedReasons(summary.no_jadeed_details || {});
    jadeedHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin:18px 0 6px;font-size:15px;">3. Jadeed</h3>
      <p style="font-size:13px;color:#666;font-style:italic;margin:6px 0;">No Jadeed lesson recorded for today.</p>
      ${reasons ? `<div style="margin-top:6px;"><strong style="color:#c2410c;font-size:12px;">Reason:</strong> ${reasons}</div>` : ""}`;
  } else if (summary.jadeed?.length) {
    const rows = summary.jadeed
      .map((jd) => {
        const s = Array.isArray(jd.surahs) ? jd.surahs[0] || {} : jd.surahs || {};
        const flags = formatJadeedReasons(jd);
        return `<tr>
          <td style="border:1px solid #e0dcd5;padding:7px 6px;font-weight:bold;color:#0E6B50;word-wrap:break-word;overflow-wrap:anywhere;">
            ${esc(s.name_en || "Surah")}${s.name_ar ? ` <span style="font-size:11px;color:#777;font-weight:normal;">(${esc(s.name_ar)})</span>` : ""}
            ${flags ? `<div style="margin-top:4px;">${flags}</div>` : ""}
          </td>
          <td style="border:1px solid #e0dcd5;padding:7px 4px;text-align:center;white-space:nowrap;">${esc(jd.page_number || "-")}</td>
          <td style="border:1px solid #e0dcd5;padding:7px 4px;text-align:center;white-space:nowrap;">${esc(jd.ayah_number || "-")}</td>
        </tr>`;
      })
      .join("");
    jadeedHtml = `
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin:18px 0 6px;font-size:15px;">3. Jadeed (New Lesson)</h3>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;table-layout:fixed;font-size:12.5px;">
        <thead><tr style="background:#f7f5f0;color:#0E6B50;">
          <th style="border:1px solid #e0dcd5;padding:6px;text-align:left;">Surah</th>
          <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:50px;">Page</th>
          <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:50px;">Ayah</th>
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
      <h3 style="color:#0E6B50;border-bottom:2px solid #D4AF37;padding-bottom:4px;margin:18px 0 6px;font-size:15px;">4. Homework Assigned</h3>
      <div style="background:#fcfbfa;border:1px solid #e8e4db;border-radius:6px;padding:10px 12px;margin-top:6px;word-wrap:break-word;overflow-wrap:anywhere;">
        ${formatHwBlock("Murajat Homework", hwM)}
        ${formatHwBlock("Juz'ul Hali Homework", hwJ)}
        ${formatHwBlock("Jadeed Homework", hwJd)}
      </div>`;
  }

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
  <body style="font-family:Georgia,'Times New Roman',serif;background:#f7f6f2;color:#333;margin:0;padding:6px;-webkit-text-size-adjust:100%;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e8e4db;border-radius:8px;">
      <tr>
        <td style="background:#0E6B50;border-bottom:4px solid #D4AF37;padding:16px 12px;text-align:center;border-radius:7px 7px 0 0;">
          <h1 style="color:#fff;margin:0;font-size:17px;font-weight:normal;line-height:1.3;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah</h1>
          <p style="color:#D4AF37;margin:4px 0 0;font-size:11.5px;text-transform:uppercase;letter-spacing:0.8px;">Daily Tasmee Report</p>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 12px;line-height:1.5;font-size:13.5px;">
          <p style="margin:0 0 10px;">Salaam Jameel <br><b>${studentName}</b>,</p>
          <p style="margin:0 0 8px;">Below is the summary of your Quran recitation progress for <b>${dateStr}</b>:</p>
          ${murajatHtml}${juzulhaliHtml}${jadeedHtml}${hwHtml}
          <p style="margin:20px 0 4px;font-size:13px;font-style:italic;color:#555;text-align:center;">"أَوْ زِدْ عَلَيْهِ وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا"</p>
        </td>
      </tr>
      <tr>
        <td style="background:#f7f5f0;border-top:1px solid #e8e4db;padding:10px;text-align:center;font-size:11px;color:#777;border-radius:0 0 7px 7px;">
          Automated progress report — Al Madrasa-tus-Saifiyah-tul-Burhaniyah
        </td>
      </tr>
    </table>
  </body></html>`;
}

export function buildAbsenceHtml(summary) {
  const studentName = esc(summary.student_name || "Student");
  const dateStr = esc(formatLongDate(summary.activity_date));
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
  <body style="font-family:Georgia,'Times New Roman',serif;background:#f7f6f2;color:#333;margin:0;padding:6px;-webkit-text-size-adjust:100%;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e8e4db;border-radius:8px;">
      <tr>
        <td style="background:#721c24;border-bottom:4px solid #D4AF37;padding:16px 12px;text-align:center;border-radius:7px 7px 0 0;">
          <h1 style="color:#fff;margin:0;font-size:17px;font-weight:normal;line-height:1.3;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah</h1>
          <p style="color:#f8d7da;margin:4px 0 0;font-size:11.5px;text-transform:uppercase;font-weight:bold;">URGENT: Absence Warning Notice</p>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 12px;line-height:1.55;font-size:13.5px;">
          <p style="margin:0 0 10px;">Salaam Jameel <br><b>${studentName}</b>,</p>
          <div style="background:#f8d7da;border:1px solid #f5c6cb;color:#721c24;padding:12px;border-radius:6px;margin:12px 0;font-size:13.5px;">
            We noticed that you did not attend your Tasmee session today, <b>${dateStr}</b>.
          </div>
          <p style="margin:0 0 12px;">Consistency and daily presence are fundamental pillars of memorizing and retaining the Holy Quran. Kindly contact your teacher immediately to explain your absence.</p>
          <p style="margin:14px 0 0;font-weight:bold;color:#721c24;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah Administration</p>
        </td>
      </tr>
      <tr>
        <td style="background:#f7f5f0;border-top:1px solid #e8e4db;padding:10px;text-align:center;font-size:11px;color:#777;border-radius:0 0 7px 7px;">
          Official administrative notice — Al Madrasa-tus-Saifiyah-tul-Burhaniyah
        </td>
      </tr>
    </table>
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

  // Mobile-first 2-column layout (Date 52px | Stacked Daily Targets) fits 320px Gmail mobile with ZERO horizontal clipping!
  const rows = dayList
    .map((d) => {
      const dd = String(d.date || "").slice(8, 10) || String(d.date || "");
      const dayLbl = esc(d.day || "");
      if (!d.include) {
        return `<tr style="background:#faf9f6;color:#888;">
          <td style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;font-size:11.5px;width:50px;"><b>${esc(dd)}</b> ${dayLbl}</td>
          <td style="border:1px solid #e0dcd5;padding:6px 8px;font-style:italic;font-size:12px;">Off / Holiday</td>
        </tr>`;
      }
      const lines = [];
      if (hasMr && d.murajat_label) {
        lines.push(`<div style="color:#1d4ed8;font-weight:bold;margin:1px 0;">Murajat: <span style="font-weight:normal;color:#1e3a8a;">${esc(d.murajat_label)}</span></div>`);
      }
      if (hasJh && d.juzulhali_label) {
        lines.push(`<div style="color:#b45309;font-weight:bold;margin:1px 0;">Juz'Hali: <span style="font-weight:normal;color:#78350f;">${esc(d.juzulhali_label)}</span></div>`);
      }
      if (hasJd && d.surah_name) {
        lines.push(
          `<div style="color:#0E6B50;font-weight:bold;margin:1px 0;">Jadeed: <span style="font-weight:normal;color:#064e3b;"><b>${esc(d.surah_name)}</b> · P:${esc(d.page)} · A:${esc(d.from_ayah)}–${esc(d.to_ayah)}</span></div>`
        );
      }
      return `<tr>
        <td style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;vertical-align:top;background:#fcfbf8;width:50px;">
          <div style="font-weight:bold;font-size:13px;color:#0E6B50;line-height:1.1;">${esc(dd)}</div>
          <div style="font-size:10.5px;color:#666;">${dayLbl}</div>
        </td>
        <td style="border:1px solid #e0dcd5;padding:6px 8px;font-size:12px;line-height:1.4;word-wrap:break-word;overflow-wrap:anywhere;">
          ${lines.length ? lines.join("") : "—"}
        </td>
      </tr>`;
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
  <body style="font-family:Georgia,'Times New Roman',serif;background:#f7f6f2;color:#333;margin:0;padding:6px;-webkit-text-size-adjust:100%;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;margin:0 auto;background:#fff;border:1px solid #e8e4db;border-radius:8px;">
      <tr>
        <td style="background:#0E6B50;border-bottom:4px solid #D4AF37;padding:16px 12px;text-align:center;border-radius:7px 7px 0 0;">
          <h1 style="color:#fff;margin:0;font-size:17px;font-weight:normal;line-height:1.3;">Al Madrasa-tus-Saifiyah-tul-Burhaniyah</h1>
          <p style="color:#D4AF37;margin:4px 0 0;font-size:11.5px;text-transform:uppercase;">Monthly Takhteet (${esc(subtitleTracks)}) — ${esc(monthLabel)}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:12px 10px;">
          <p style="margin:0 0 10px;font-size:13px;line-height:1.45;">Salaam Jameel <b>${esc(studentName)}</b>,<br>Here is your Monthly Takhteet schedule for <b>${esc(monthLabel)}</b>:</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;table-layout:fixed;">
            <thead>
              <tr style="background:#f7f5f0;color:#0E6B50;font-size:11.5px;">
                <th style="border:1px solid #e0dcd5;padding:6px 4px;text-align:center;width:50px;">Date</th>
                <th style="border:1px solid #e0dcd5;padding:6px 8px;text-align:left;">Daily Target (${esc(subtitleTracks)})</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </td>
      </tr>
      <tr>
        <td style="background:#f7f5f0;border-top:1px solid #e8e4db;padding:10px;text-align:center;font-size:11px;color:#777;border-radius:0 0 7px 7px;">
          Al Madrasa-tus-Saifiyah-tul-Burhaniyah
        </td>
      </tr>
    </table>
  </body></html>`;
}

// Module-level pooled SMTP transporter cache (reuses authenticated TLS socket across warm requests)
let _cachedTransport = null;
let _cachedTransportKey = "";

function getPooledTransporter(cfg, forceNew = false) {
  const key = `${cfg.host}|${cfg.port}|${cfg.user}|${cfg.pass}`;
  if (!forceNew && _cachedTransport && _cachedTransportKey === key) {
    return _cachedTransport;
  }
  if (_cachedTransport) {
    try {
      _cachedTransport.close();
    } catch {
      // Ignore close error on stale socket
    }
  }
  _cachedTransport = nodemailer.createTransport({
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 15000,
  });
  _cachedTransportKey = key;
  return _cachedTransport;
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

  const mailOptions = {
    from: cfg.user,
    to: recipient,
    subject,
    html,
  };

  try {
    const transporter = getPooledTransporter(cfg, false);
    await transporter.sendMail(mailOptions);
  } catch (err) {
    // If a warm pooled socket was closed by Gmail/SMTP, transparently retry once with a fresh connection
    const isAuthErr = Number(err?.responseCode) === 535 || /auth|invalid login|username and password/i.test(String(err?.message || ""));
    if (isAuthErr) throw err;
    const fresh = getPooledTransporter(cfg, true);
    await fresh.sendMail(mailOptions);
  }

  return { ok: true, to: recipient };
}

