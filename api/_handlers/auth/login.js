import { getPrimarySource, getAppMeta } from "../../_lib/config.js";
import {
  authenticateTeacher,
  createSessionToken,
  setSessionCookie,
  readJsonBody,
} from "../../_lib/auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const body = await readJsonBody(req);
    const username = String(body.username || "").trim();
    const password = String(body.password || "").trim();
    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required." });
    }

    let source = null;
    try {
      source = getPrimarySource();
    } catch {
      source = null;
    }

    const user = await authenticateTeacher(source, username, password);
    if (!user) {
      return res.status(401).json({ error: "Invalid username or password." });
    }

    const token = createSessionToken(user);
    setSessionCookie(res, token);
    return res.status(200).json({ ok: true, user, meta: getAppMeta() });
  } catch (err) {
    return res.status(500).json({ error: err.message || "Login failed." });
  }
}

