import { createClient } from "npm:@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";

const PROJECT_ID = "nexora-ai-drama";
const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
async function firebaseUid(req: Request): Promise<string> {
  const auth = req.headers.get("authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  if (!token || token === req.headers.get("apikey")) throw new Error("AUTH_REQUIRED");
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${PROJECT_ID}`,
    audience: PROJECT_ID,
  });
  const uid = String(payload.sub || "");
  const firebase = (payload.firebase || {}) as Record<string, unknown>;
  if (!uid || uid.length > 128 || firebase.sign_in_provider === "anonymous") throw new Error("PERMANENT_ACCOUNT_REQUIRED");
  return uid;
}
function db() {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) throw new Error("BACKEND_NOT_CONFIGURED");
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply(405, { error: "POST required" });
  try {
    const uid = await firebaseUid(req);
    const body = await req.json() as Record<string, unknown>;
    const client = db();
    const action = String(body.action || "");
    if (action === "wallet") {
      const { data, error } = await client.rpc("nexora_get_wallet", { p_user_id: uid });
      if (error) throw error;
      return reply(200, { ok: true, wallet: data });
    }
    if (action === "unlock") {
      const seriesId = String(body.seriesId || "").trim();
      const episodeNumber = Number(body.episodeNumber);
      if (!seriesId || seriesId.length > 200 || !Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 10000) {
        return reply(400, { error: "Invalid episode unlock request." });
      }
      const { data, error } = await client.rpc("nexora_unlock_episode_with_coins", {
        p_user_id: uid, p_series_id: seriesId, p_episode_number: episodeNumber,
      });
      if (error) {
        if (error.code === "22023") return reply(404, { error: error.message });
        throw error;
      }
      if (data?.reason === "INSUFFICIENT_COINS") return reply(409, { ok: false, ...data });
      return reply(200, data);
    }
    return reply(400, { error: "Unsupported wallet action." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "AUTH_REQUIRED") return reply(401, { error: "Sign in to your NEXORA account first." });
    if (message === "PERMANENT_ACCOUNT_REQUIRED") return reply(403, { error: "A permanent NEXORA account is required." });
    if (message === "BACKEND_NOT_CONFIGURED") return reply(503, { error: "Wallet backend is not configured." });
    console.error("[nexora-wallet] request failed", error);
    return reply(500, { error: "Wallet request could not be completed." });
  }
});
