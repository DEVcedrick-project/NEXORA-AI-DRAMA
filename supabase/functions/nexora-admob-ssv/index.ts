import { createClient } from "npm:@supabase/supabase-js@2";
import { createPublicKey, createVerify } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";

const PROJECT_ID = "nexora-ai-drama";
const FIREBASE_JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
// Ad unit IDs are public identifiers, not secrets. Keep the app's production rewarded unit
// allowlisted by default so missing optional project secrets cannot disable all rewards.
const DEFAULT_REWARDED_AD_UNIT_ID = "ca-app-pub-4497851143738030/8164219916";
const ALLOWED_AD_UNIT_IDS = [DEFAULT_REWARDED_AD_UNIT_ID];
const EPISODE_UNLOCK_AD_UNIT_ID = "ca-app-pub-4497851143738030/9389671677";
const EPISODE_UNLOCK_REWARD_AMOUNT = 1;
const REWARD_AMOUNT = 5;
const REWARD_ITEM = "coins";
// AdMob reward labels are configured in the AdMob console. Accept its default
// label as well as the explicit coins label; the credited amount stays fixed at five.
const ALLOWED_REWARD_ITEMS = new Set(["5 coins"]);
// Production callbacks must be verified only with production keys. The AdMob
// Console synthetic verification probe is handled separately as a no-credit no-op.
const KEY_URLS = ["https://www.gstatic.com/admob/reward/verifier-keys.json"];
// Google says verifier public keys may be cached for no longer than 24 hours.
// Cache per warm Edge Function isolate and coalesce concurrent cold-start fetches.
const ADMOB_KEY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let admobKeyCache: { keys: any[]; expiresAt: number } | null = null;
let admobKeyFetch: Promise<any[]> | null = null;

async function getGoogleAdMobKeySet(forceRefresh = false): Promise<{ keys: any[]; fromCache: boolean }> {
  if (!forceRefresh && admobKeyCache && Date.now() < admobKeyCache.expiresAt) {
    return { keys: admobKeyCache.keys, fromCache: true };
  }
  if (!admobKeyFetch) {
    admobKeyFetch = (async () => {
      let lastError: unknown = null;
      for (const keyUrl of KEY_URLS) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        try {
          const keyResponse = await fetch(keyUrl, { signal: controller.signal });
          if (!keyResponse.ok) {
            lastError = new Error(`Google AdMob key endpoint returned HTTP ${keyResponse.status}`);
            continue;
          }
          const keySet = await keyResponse.json();
          if (!Array.isArray(keySet?.keys) || keySet.keys.length === 0) {
            lastError = new Error("Google AdMob key endpoint returned an invalid keyset");
            continue;
          }
          admobKeyCache = { keys: keySet.keys, expiresAt: Date.now() + ADMOB_KEY_CACHE_TTL_MS };
          return keySet.keys;
        } catch (error) {
          lastError = error;
        } finally {
          clearTimeout(timeout);
        }
      }
      throw lastError instanceof Error ? lastError : new Error("Google AdMob signing keys unavailable");
    })();
  }
  try {
    const keys = await admobKeyFetch;
    return { keys, fromCache: false };
  } finally {
    admobKeyFetch = null;
  }
}


const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const reply = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const db = () => createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

async function authenticate(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token || token === req.headers.get("apikey")) throw new Error("AUTH_REQUIRED");
  const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
    issuer: `https://securetoken.google.com/${PROJECT_ID}`, audience: PROJECT_ID,
  });
  const userId = String(payload.sub || "");
  const firebase = (payload.firebase || {}) as Record<string, unknown>;
  if (!userId || userId.length > 128 || firebase.sign_in_provider === "anonymous") throw new Error("PERMANENT_ACCOUNT_REQUIRED");
  return userId;
}
function decodeBase64(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
async function verifyCallback(rawQuery: string) {
  const query = rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery;
  // Google signs the exact raw query bytes preceding the final signature and key_id
  // parameters. Do not rebuild this string from URLSearchParams: doing so can
  // change escaping or parameter ordering and invalidate a genuine signature.
  const sigIndex = query.lastIndexOf("&signature=");
  const keyIndex = query.lastIndexOf("&key_id=");
  if (sigIndex < 0 || keyIndex <= sigIndex || keyIndex <= 0) {
    throw new Error("Missing or incorrectly ordered AdMob signature fields");
  }
  const signedContent = query.slice(0, sigIndex);
  const params = new URLSearchParams(query);
  const signatureText = params.get("signature") || "";
  const keyIdText = params.get("key_id") || "";
  const keyId = Number(keyIdText);
  if (!/^\d+$/.test(keyIdText) || !Number.isSafeInteger(keyId) || !signatureText
      || params.getAll("signature").length !== 1 || params.getAll("key_id").length !== 1) {
    throw new Error("Malformed AdMob signature fields");
  }
  const signature = decodeBase64(signatureText);
  if (signature.length < 64 || signature.length > 80) {
    throw new Error("Malformed ECDSA signature length");
  }

  let keySet = await getGoogleAdMobKeySet();
  let matchingKeys = keySet.keys.filter((entry: any) => Number(entry.keyId) === keyId);
  // A warm isolate may hold a keyset for up to 24 hours. If Google rotates
  // keys during that window, refresh once when the callback references an
  // unknown key ID rather than rejecting a legitimate reward.
  if (!matchingKeys.length && keySet.fromCache) {
    keySet = await getGoogleAdMobKeySet(true);
    matchingKeys = keySet.keys.filter((entry: any) => Number(entry.keyId) === keyId);
  }
  if (!matchingKeys.length) throw new Error("Unknown production AdMob signing key");

  let valid = false;
  for (const key of matchingKeys) {
    let publicKey: ReturnType<typeof createPublicKey> | null = null;
    // Google's documented base64 field is the DER SubjectPublicKeyInfo form.
    // Prefer it; some edge-runtime OpenSSL/WebCrypto bridges reject PEM parsing
    // even though the same key's SPKI bytes are valid.
    if (typeof key.base64 === "string" && key.base64.length > 20) {
      try {
        publicKey = createPublicKey({
          key: decodeBase64(key.base64),
          format: "der",
          type: "spki",
        });
      } catch (base64Error) {
        console.warn("[nexora-admob-ssv] SPKI key import failed; trying Google's PEM field", {
          keyId,
          message: base64Error instanceof Error ? base64Error.message : String(base64Error),
        });
      }
    }
    if (!publicKey && typeof key.pem === "string" && key.pem.includes("BEGIN PUBLIC KEY")) {
      try {
        publicKey = createPublicKey(key.pem.replace(/\\\\n/g, "\\n"));
      } catch (pemError) {
        console.warn("[nexora-admob-ssv] PEM key import failed", {
          keyId,
          message: pemError instanceof Error ? pemError.message : String(pemError),
        });
      }
    }
    if (!publicKey) continue;
    try {
      const verifier = createVerify("SHA256");
      verifier.update(signedContent, "utf8");
      verifier.end();
      // AdMob's ECDSA SSV signatures use ASN.1 DER encoding.
      if (verifier.verify(publicKey, signature)) {
        valid = true;
        break;
      }
    } catch (verifyError) {
      console.warn("[nexora-admob-ssv] ECDSA verification candidate failed", {
        keyId,
        message: verifyError instanceof Error ? verifyError.message : String(verifyError),
      });
    }
  }
  if (!valid) {
    console.warn("[nexora-admob-ssv] signature did not match Google's production key", {
      keyId,
      signedBytes: new TextEncoder().encode(signedContent).length,
      signatureBytes: signature.length,
      candidateCount: matchingKeys.length,
    });
    throw new Error("Invalid AdMob signature");
  }
  return params;
}
async function issueSession(userId: string, purposeValue: unknown = "coins", seriesIdValue?: unknown, episodeValue?: unknown) {
  const purpose = String(purposeValue || "coins");
  if (purpose !== "coins" && purpose !== "episode_unlock") return reply(400, { error: "Unsupported reward purpose." });
  if (purpose === "episode_unlock" && !EPISODE_UNLOCK_AD_UNIT_ID) {
    return reply(503, { error: "Episode Unlock rewarded ad unit is not configured." });
  }
  const seriesId = purpose === "episode_unlock" ? String(seriesIdValue || "").trim() : null;
  const episodeNumber = purpose === "episode_unlock" ? Number(episodeValue) : null;
  if (purpose === "episode_unlock" && (!seriesId || seriesId.length > 200 || !Number.isInteger(episodeNumber) || episodeNumber! < 4 || episodeNumber! > 10000)) {
    return reply(400, { error: "A valid locked episode is required." });
  }
  const client = db();
  let progress: Record<string, unknown> = {};
  if (purpose === "coins") {
    const { data, error } = await client.rpc("nexora_get_ad_reward_progress", { p_user_id: userId });
    if (error) throw error;
    progress = data || {};
    const dailyAdCount = Math.max(0, Number(progress.dailyAdCount) || 0);
    if (dailyAdCount >= 5) {
      console.info("[nexora-admob-ssv] daily coin reward limit reached", { dailyAdCount });
      return reply(429, { error: "DAILY_AD_LIMIT_REACHED", dailyAdCount, maxAdsPerDay: 5 });
    }
  }
  const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = Array.from(nonceBytes, b => b.toString(16).padStart(2, "0")).join("");
  const { error } = await client.from("nexora_ad_reward_sessions").insert({
    nonce, user_id: userId, purpose, series_id: seriesId, episode_number: episodeNumber,
    ad_unit_id: purpose === "coins" ? DEFAULT_REWARDED_AD_UNIT_ID : EPISODE_UNLOCK_AD_UNIT_ID,
    reward_amount: purpose === "coins" ? REWARD_AMOUNT : EPISODE_UNLOCK_REWARD_AMOUNT,
    expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  });
  if (error) throw error;
  return reply(200, {
    ok: true, userId, customData: nonce, purpose,
    rewardAmount: purpose === "coins" ? REWARD_AMOUNT : EPISODE_UNLOCK_REWARD_AMOUNT,
    rewardItem: purpose === "coins" ? REWARD_ITEM : "episode_unlock",
    seriesId, episodeNumber,
    verifiedAdCount: Math.max(0, Number(progress.verifiedAdCount) || 0),
    dailyAdCount: Math.max(0, Number(progress.dailyAdCount) || 0),
  });
}
async function startWatchEarn(userId: string) {
  const { data, error } = await db().rpc("nexora_start_watch_earn", { p_user_id: userId });
  if (error) throw error;
  return reply(200, data || { ok: false, code: "WATCH_REWARD_UNAVAILABLE" });
}
async function claimWatchEarn(userId: string, sessionId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
    return reply(400, { ok: false, code: "INVALID_SESSION" });
  }
  const { data, error } = await db().rpc("nexora_claim_watch_earn", {
    p_user_id: userId, p_session_id: sessionId,
  });
  if (error) throw error;
  return reply(200, data || { ok: false, code: "WATCH_REWARD_UNAVAILABLE" });
}
const CLIENT_DIAGNOSTIC_EVENTS = new Set([
  "sdk_ready", "sdk_init_failed",
  "native_plugin_detected", "native_plugin_unavailable",
  "consent_info_request_started", "consent_info_request_completed",
  "consent_form_started", "consent_form_completed",
  "native_sdk_initialize_started", "native_sdk_initialize_completed",
  "interstitial_loaded", "interstitial_load_failed", "interstitial_shown",
  "interstitial_paid_event",
  "interstitial_show_requested", "interstitial_show_failed", "interstitial_dismissed",
  "interstitial_load_requested", "interstitial_load_request_resolved", "interstitial_load_request_failed",
  "interstitial_listener_registration_failed",
  "feed_interstitial_slot",
  "rewarded_loaded", "rewarded_shown", "rewarded_load_failed",
  "rewarded_paid_event",
  "rewarded_show_failed", "rewarded_tap", "rewarded_show_requested",
  "rewarded_earned", "rewarded_flow_failed", "rewarded_dismissed",
  "rewarded_load_requested", "rewarded_load_request_resolved",
  "rewarded_listener_registration_failed",
  "rewarded_preload_failed", "rewarded_tap_waiting_for_preload",
  "rewarded_tap_preload_wait_failed", "rewarded_tap_preload_fallback",
  "rewarded_session_requested", "rewarded_session_ready",
  "rewarded_parallel_gate_started", "rewarded_sdk_ready_wait_started",
  "rewarded_sdk_ready_wait_completed", "rewarded_sdk_ready_wait_failed",
  "rewarded_parallel_gate_completed", "rewarded_attempt_invalidated_after_parallel_gate",
  "rewarded_attempt_invalidated_before_native_load",
  "rewarded_listener_setup_started", "rewarded_listener_setup_completed",
  "rewarded_native_load_invocation_started",
  "rewarded_preload_started", "rewarded_preload_sdk_ready",
  "rewarded_preload_id_token_started",
  "rewarded_preload_id_token_completed",
  "rewarded_preload_id_token_failed",
  "rewarded_preload_session_request_started",
  "rewarded_preload_session_request_completed",
  "rewarded_preload_session_request_failed",
  "rewarded_tap_id_token_started",
  "rewarded_tap_id_token_completed",
  "rewarded_tap_id_token_failed",
  "rewarded_tap_session_request_started",
  "rewarded_tap_session_request_completed",
  "rewarded_tap_session_request_failed",
  "rewarded_preload_aborted_account_changed", "rewarded_preload_session_ready",
  "rewarded_preload_listener_setup_started", "rewarded_preload_listener_setup_completed",
  "rewarded_preload_native_load_started", "rewarded_preload_native_load_resolved",
  "rewarded_attempt_watchdog_timeout",
]);

function handleClientDiagnostic(body: Record<string, unknown>) {
  const event = String(body.event || "");
  if (!CLIENT_DIAGNOSTIC_EVENTS.has(event)) {
    return reply(400, { error: "Unsupported AdMob diagnostic event." });
  }
  const platformValue = String(body.platform || "unknown");
  const platform = ["android", "ios", "web"].includes(platformValue) ? platformValue : "unknown";
  const appVersion = String(body.appVersion || "").slice(0, 32);
  const consentValue = String(body.consentStatus || "unknown").trim().toLowerCase().replace(/[^a-z_]/g, "");
  const consentStatus = ["unknown", "required", "not_required", "obtained", "available"].includes(consentValue)
    ? consentValue : "other";
  const errorCode = String(body.errorCode || "").slice(0, 60);
  const errorDomain = String(body.errorDomain || "").slice(0, 80);
  const errorName = String(body.errorName || "").slice(0, 60);
  const errorMessage = String(body.errorMessage || "").replace(/[\r\n]+/g, " ")
    .replace(/(authorization|token|apikey|customData|userId)\s*[:=]\s*[^,\s]+/gi, "$1=[redacted]")
    .slice(0, 220);
  const sdkInitialized = body.sdkInitialized === true;
  const canRequestAds = body.canRequestAds === true;
  const nativeAvailable = body.nativeAvailable === true;
  const interstitialReady = body.interstitialReady === true;
  const rewardedPreloadReady = body.rewardedPreloadReady === true;
  const feedAdPending = body.feedAdPending === true;
  const feedTransitionPending = body.feedTransitionPending === true;
  // Never log Firebase UIDs, names, emails, tokens, or ad payloads.
  console.info("[nexora-admob-ssv] client AdMob diagnostic", {
    event, platform, appVersion, consentStatus,
    sdkInitialized, canRequestAds, nativeAvailable,
    interstitialReady, rewardedPreloadReady, feedAdPending, feedTransitionPending,
    errorCode: errorCode || null,
    errorDomain: errorDomain || null,
    errorName: errorName || null,
    errorMessage: errorMessage || null,
  });
  return reply(200, { ok: true });
}

async function getRewardStatus(userId: string, nonce: string) {
  if (!nonce || nonce.length < 20 || nonce.length > 128) return reply(400, { error: "Invalid reward session." });
  const client = db();
  const { data: session, error } = await client.from("nexora_ad_reward_sessions")
    .select("expires_at, consumed_at, transaction_id, purpose, series_id, episode_number")
    .eq("nonce", nonce).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!session) return reply(404, { error: "Reward session not found." });
  if (!session.consumed_at) {
    const expired = new Date(session.expires_at).getTime() < Date.now();
    return reply(200, { ok: true, status: expired ? "expired" : "pending" });
  }
  if (session.purpose === "episode_unlock") {
    const { data: entitlement, error: entitlementError } = await client.from("unlocked_episodes")
      .select("episode_key").eq("user_id", userId)
      .eq("episode_key", String(session.series_id) + "_ep" + String(session.episode_number)).maybeSingle();
    if (entitlementError) throw entitlementError;
    return reply(200, { ok: true, status: entitlement ? "unlocked" : "not_credited",
      seriesId: session.series_id, episodeNumber: session.episode_number });
  }
  if (!session.transaction_id) return reply(200, { ok: true, status: "not_credited" });
  const { data: ledger, error: ledgerError } = await client.from("nexora_wallet_ledger")
    .select("bonus_delta")
    .eq("user_id", userId)
    .eq("transaction_key", "admob:" + session.transaction_id)
    .maybeSingle();
  if (ledgerError) throw ledgerError;
  if (!ledger) return reply(200, { ok: true, status: "daily_limit_reached" });
  return reply(200, { ok: true, status: "credited", creditedCoins: Number(ledger.bonus_delta) || 5 });
}
async function handleSsv(rawQuery: string) {
  if (!ALLOWED_AD_UNIT_IDS.length) return reply(503, { error: "AdMob rewarded ad unit allowlist is not configured." });

  // AdMob Console's "Verify URL" sends a fixed synthetic probe, not a real
  // rewarded impression. Its sample signature may not validate against the
  // live keyset in all console environments. Accept ONLY this exact no-user,
  // no-custom-data probe as an HTTP 200 no-op; it can never reach wallet credit.
  const probe = new URLSearchParams(rawQuery.startsWith("?") ? rawQuery.slice(1) : rawQuery);
  const isConsoleProbe = probe.get("ad_network") === "5450213213286189855"
    && probe.get("ad_unit") === "1234567890"
    && probe.get("transaction_id") === "123456789"
    && probe.get("reward_amount") === "5"
    && probe.get("reward_item") === "In-app currency"
    && !probe.get("user_id")
    && !probe.get("custom_data")
    && probe.getAll("signature").length === 1
    && probe.getAll("key_id").length === 1;
  if (isConsoleProbe) {
    console.info("[nexora-admob-ssv] AdMob Console verification probe accepted as no-op; no reward credited");
    return reply(200, { received: true, credited: false, verificationOnly: true });
  }

  const params = await verifyCallback(rawQuery);
  const userId = params.get("user_id") || "";
  const nonce = params.get("custom_data") || "";
  const transactionId = params.get("transaction_id") || "";
  const adUnit = params.get("ad_unit") || "";
  const rewardAmount = Number(params.get("reward_amount"));
  const rewardItem = params.get("reward_item") || "";
  // AdMob's console "Verify URL" probe is a signed test callback with no user_id/custom_data.
  // A valid probe must receive HTTP 200, but it must never create a wallet credit.
  if (!userId || !nonce) {
    console.info("[nexora-admob-ssv] signed verification probe accepted without reward", {
      hasUserId: Boolean(userId), hasNonce: Boolean(nonce), adUnit,
    });
    return reply(200, { received: true, credited: false, verificationOnly: true });
  }
  const rawTimestamp = Number(params.get("timestamp"));
  // AdMob examples have used microsecond-scale values; normalize them to milliseconds.
  const timestamp = rawTimestamp > 1e14 ? rawTimestamp / 1000 : rawTimestamp;
  const callbackAgeMs = Math.abs(Date.now() - timestamp);
  const client = db();
  const { data: rewardSession, error: sessionError } = await client.from("nexora_ad_reward_sessions")
    .select("purpose, series_id, episode_number, ad_unit_id, reward_amount, expires_at, consumed_at, transaction_id")
    .eq("nonce", nonce).eq("user_id", userId).maybeSingle();
  if (sessionError) throw sessionError;
  const purpose = String(rewardSession?.purpose || "");
  const coinUnitValid = purpose === "coins" && ALLOWED_AD_UNIT_IDS.includes(adUnit)
    && adUnit !== EPISODE_UNLOCK_AD_UNIT_ID && rewardSession?.ad_unit_id === adUnit
    && Number(rewardSession?.reward_amount) === REWARD_AMOUNT
    && rewardAmount === REWARD_AMOUNT && ALLOWED_REWARD_ITEMS.has(rewardItem.trim().toLowerCase());
  const episodeUnitValid = purpose === "episode_unlock" && Boolean(EPISODE_UNLOCK_AD_UNIT_ID)
    && adUnit === EPISODE_UNLOCK_AD_UNIT_ID && rewardSession?.ad_unit_id === adUnit
    && Number(rewardSession?.reward_amount) === EPISODE_UNLOCK_REWARD_AMOUNT
    && rewardAmount === EPISODE_UNLOCK_REWARD_AMOUNT
    && rewardItem.trim().toLowerCase() === "episode unlock"
    && Boolean(rewardSession?.series_id) && Number(rewardSession?.episode_number) >= 4;
  // Google may retry a callback after the database committed but before the
  // HTTP 200 reached Google. Accept only an exact same-transaction replay for
  // an already-consumed session; the SQL RPC returns an idempotent duplicate.
  const sameTransactionReplay = Boolean(rewardSession?.consumed_at
    && rewardSession.transaction_id === transactionId);
  const sessionTimeValid = sameTransactionReplay
    || new Date(rewardSession?.expires_at || 0).getTime() >= Date.now();
  const callbackValid = Boolean(rewardSession
    && (!rewardSession.consumed_at || sameTransactionReplay)
    && sessionTimeValid
    && userId && nonce && transactionId && (coinUnitValid || episodeUnitValid)
    && Number.isFinite(timestamp) && callbackAgeMs <= 24 * 60 * 60 * 1000);
  if (!callbackValid) {
    console.warn("[nexora-admob-ssv] signed callback rejected by reward rules", {
      hasUserId: Boolean(userId), hasNonce: Boolean(nonce), hasTransactionId: Boolean(transactionId),
      adUnitAllowed: ALLOWED_AD_UNIT_IDS.includes(adUnit), rewardAmount, rewardItem,
      rewardItemAllowed: ALLOWED_REWARD_ITEMS.has(rewardItem.trim().toLowerCase()),
      callbackAgeMs: Number.isFinite(callbackAgeMs) ? callbackAgeMs : null,
    });
    return reply(400, { error: "Reward callback does not match configured reward rules." });
  }
  const { data, error } = purpose === "episode_unlock"
    ? await db().rpc("nexora_unlock_episode_with_verified_ad", {
        p_user_id: userId, p_nonce: nonce, p_transaction_id: transactionId, p_reward_amount: rewardAmount,
      })
    : await db().rpc("nexora_credit_verified_ad_reward", {
        p_user_id: userId, p_nonce: nonce, p_transaction_id: transactionId, p_reward_amount: rewardAmount,
      });
  if (error || !data?.ok) {
    console.error("[nexora-admob-ssv] credit failed", error?.message || data);
    return reply(500, { error: "Reward credit failed; callback retry is safe." });
  }
  console.info("[nexora-admob-ssv] reward callback processed", { credited: Boolean(data.credited), duplicate: Boolean(data.duplicate), dailyLimitReached: Boolean(data.dailyLimitReached) });
  return reply(200, { received: true, credited: Boolean(data.credited), duplicate: Boolean(data.duplicate), dailyLimitReached: Boolean(data.dailyLimitReached) });
}
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const queryStart = req.url.indexOf("?");
  const rawQuery = queryStart >= 0 ? req.url.slice(queryStart + 1) : "";
  const url = new URL(req.url);
  if (req.method === "GET" && (url.searchParams.has("signature") || url.searchParams.has("key_id"))) {
    const callbackParams = new URLSearchParams(rawQuery);
    // Safe operational telemetry: never log user IDs, custom-data nonces, or signatures.
    console.info("[nexora-admob-ssv] AdMob callback received", {
      hasSignature: callbackParams.has("signature"),
      hasKeyId: callbackParams.has("key_id"),
      hasUserId: callbackParams.has("user_id"),
      hasCustomData: callbackParams.has("custom_data"),
      hasTransactionId: callbackParams.has("transaction_id"),
      adUnit: callbackParams.get("ad_unit") || null,
      rewardAmount: callbackParams.get("reward_amount") || null,
      rewardItem: callbackParams.get("reward_item") || null,
    });
    try { return await handleSsv(rawQuery); }
    catch (error) { console.error("[nexora-admob-ssv] verification failed", error); return reply(401, { error: "AdMob callback verification failed." }); }
  }
  if (req.method !== "POST") return reply(405, { error: "POST or signed GET callback required." });
  try {
    const userId = await authenticate(req);
    const body = await req.json().catch(() => ({}));
    // Episode-watch missions are independent of AdMob configuration. Only
    // rewarded-ad session preparation/status requires an allowed ad unit.
    if (body.action === "client_diagnostic") return handleClientDiagnostic(body);
    if (body.action === "watch_start") return await startWatchEarn(userId);
    if (body.action === "watch_claim") return await claimWatchEarn(userId, String(body.sessionId || ""));
    if (body.action === "prepare" || body.action === "status") {
      if (body.action === "prepare") {
        const purpose = String(body.purpose || "coins");
        if (purpose === "coins" && !ALLOWED_AD_UNIT_IDS.length) return reply(503, { error: "Coins rewarded ad unit is not configured." });
        return await issueSession(userId, purpose, body.seriesId, body.episodeNumber);
      }
      return await getRewardStatus(userId, String(body.customData || ""));
    }
    return reply(400, { error: "Unsupported action." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "AUTH_REQUIRED") return reply(401, { error: "Sign in required." });
    if (message === "PERMANENT_ACCOUNT_REQUIRED") return reply(403, { error: "A permanent account is required." });
    console.error("[nexora-admob-ssv] request failed", error);
    return reply(500, { error: "Could not prepare reward session." });
  }
});
