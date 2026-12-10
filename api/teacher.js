import bootstrapHandler from "./_handlers/teacher/bootstrap.js";
import studentsHandler from "./_handlers/teacher/students.js";
import studentDayHandler from "./_handlers/teacher/student-day.js";
import sessionHandler from "./_handlers/teacher/session.js";
import jadeedHandler from "./_handlers/teacher/jadeed.js";
import homeworkHandler from "./_handlers/teacher/homework.js";
import plannerHandler from "./_handlers/teacher/planner.js";
import sendEmailHandler from "./_handlers/teacher/send-email.js";
import dayStatusHandler from "./_handlers/teacher/day-status.js";

const ROUTES = {
  bootstrap: bootstrapHandler,
  students: studentsHandler,
  "student-day": studentDayHandler,
  session: sessionHandler,
  jadeed: jadeedHandler,
  homework: homeworkHandler,
  planner: plannerHandler,
  "send-email": sendEmailHandler,
  "day-status": dayStatusHandler,
};

export default async function handler(req, res) {
  const action = String(req.query?.action || "").trim();
  const fn = ROUTES[action];
  if (!fn) return res.status(404).json({ error: `Unknown teacher route: ${action}` });
  return fn(req, res);
}

