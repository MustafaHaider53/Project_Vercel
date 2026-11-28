import { clearSessionCookie } from "../../_lib/auth.js";

export default async function handler(req, res) {
  clearSessionCookie(res);
  return res.status(200).json({ ok: true });
}

