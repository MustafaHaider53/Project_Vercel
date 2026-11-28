import loginHandler from "./_handlers/auth/login.js";
import logoutHandler from "./_handlers/auth/logout.js";
import meHandler from "./_handlers/auth/me.js";

const ROUTES = {
  login: loginHandler,
  logout: logoutHandler,
  me: meHandler,
};

export default async function handler(req, res) {
  const action = String(req.query?.action || "").trim();
  const fn = ROUTES[action];
  if (!fn) return res.status(404).json({ error: `Unknown auth route: ${action}` });
  return fn(req, res);
}

