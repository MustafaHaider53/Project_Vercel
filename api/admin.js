import studentsHandler from "./_handlers/admin/students.js";
import jadeedPagesHandler from "./_handlers/admin/jadeed-pages.js";
import usrHandler from "./_handlers/admin/usr.js";
import emailLogHandler from "./_handlers/admin/email-log.js";
import backupHandler from "./_handlers/admin/backup.js";

const ROUTES = {
  students: studentsHandler,
  "jadeed-pages": jadeedPagesHandler,
  usr: usrHandler,
  "email-log": emailLogHandler,
  backup: backupHandler,
};

export default async function handler(req, res) {
  const action = String(req.query?.action || "").trim();
  const fn = ROUTES[action];
  if (!fn) return res.status(404).json({ error: `Unknown admin route: ${action}` });
  return fn(req, res);
}

