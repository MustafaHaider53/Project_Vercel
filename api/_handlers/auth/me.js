import { getSession } from "../../_lib/auth.js";
import { getAppMeta } from "../../_lib/config.js";
import { nowPKT } from "../../_lib/supabase.js";

export default async function handler(req, res) {
  const session = getSession(req);
  return res.status(200).json({
    authenticated: Boolean(session),
    user: session || null,
    meta: getAppMeta(),
    today: nowPKT().iso,
  });
}

