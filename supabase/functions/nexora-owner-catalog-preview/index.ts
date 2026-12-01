import { createClient } from "npm:@supabase/supabase-js@2";

const FIREBASE_API_KEY = "AIzaSyAwjPOpcrjzeJMhSczHcOmTBwMmXFRPKRk";
const OWNER_EMAIL = "cedrickdavebausin@gmail.com";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST required" }, 405);

  try {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token || token.length < 100 || token.length > 8192) {
      return reply({ error: "Owner Firebase session required." }, 401);
    }

    // Firebase Identity Toolkit validates the ID token cryptographically and
    // returns the account identity; never trust an email supplied by the client.
    const identityResponse = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
      },
    );
    if (!identityResponse.ok) return reply({ error: "Firebase owner session is invalid or expired." }, 401);
    const identity = await identityResponse.json();
    const user = Array.isArray(identity?.users) ? identity.users[0] : null;
    if (!user || String(user.email || "").toLowerCase() !== OWNER_EMAIL || user.disabled === true) {
      return reply({ error: "Owner-only draft preview." }, 403);
    }

    const url = Deno.env.get("SUPABASE_URL") || "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return reply({ error: "Catalog service is not configured." }, 503);
    const db = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: episodes, error: episodeError } = await db
      .from("ai_drama_episodes")
      .select("id, drama_id, episode_number, title, synopsis, video_url, video_owner, thumbnail_url, duration_seconds, status, sort_order")
      .eq("status", "draft")
      .not("video_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(250);
    if (episodeError) throw episodeError;
    const rows = Array.isArray(episodes) ? episodes : [];
    const ids = [...new Set(rows.map((row) => String(row.drama_id || "")).filter(Boolean))];
    if (!ids.length) return reply({ dramas: [], episodes: [], preview: true });

    const { data: dramas, error: dramaError } = await db
      .from("ai_dramas")
      .select("id, title, synopsis, genre, cover_url, status, created_at")
      .in("id", ids)
      .limit(250);
    if (dramaError) throw dramaError;

    return reply({
      preview: true,
      dramas: Array.isArray(dramas) ? dramas : [],
      episodes: rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Owner preview unavailable.";
    return reply({ error: message.slice(0, 500) }, 500);
  }
});