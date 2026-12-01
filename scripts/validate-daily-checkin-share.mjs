import fs from "node:fs";
import assert from "node:assert/strict";

const html = fs.readFileSync("www/index.html", "utf8");
const wallet = fs.readFileSync("supabase/functions/nexora-wallet/index.ts", "utf8");
const retiredOwnerPreview = fs.readFileSync("supabase/functions/nexora-owner-catalog-preview/index.ts", "utf8");
const migration = fs.readFileSync("supabase/migrations/20261202060000_secure_daily_checkin_rewards.sql", "utf8");
const timezoneMigration = fs.readFileSync("supabase/migrations/20261202070000_lock_daily_checkin_timezone.sql", "utf8");
const pages = fs.readFileSync(".github/workflows/github-pages.yml", "utf8");
const share = fs.readFileSync("share-site/index.html", "utf8");

assert.match(html, /NEXORA_EPISODE_SHARE_BASE_URL = 'https:\/\/devcedrick-project\.github\.io\/NEXORA-AI-DRAMA\/share-site\/'/, "Episode links must target the deployed episode landing page.");
assert.match(html, /await copyTextToClipboard\(payload\.url\)/, "Episode copy must use the shared native/browser clipboard fallback.");
assert.match(html, /async function shareSeriesLink\(seriesId\)/, "The exported Share action must have a working native-share/copy fallback.");
assert.match(html, /dailyCheckInStatusRequestId/, "Daily status refreshes must isolate account switches and stale responses.");
assert.match(html, /runtime\.dailyCheckInStatusRequestId === requestId && runtime\.fbAuth\?\.currentUser\?\.uid === user\.uid/, "A stale account request must not overwrite the active account status UI.");
assert.match(html, /async function refreshDailyCheckInStatus\(\)/, "Daily check-in state must be read from the authenticated server.");
assert.match(html, /callNexoraWalletApi\('daily_status'/, "Daily check-in status must come from the server.");
assert.match(html, /callNexoraWalletApi\('claim_daily_checkin'/, "Daily rewards must be claimed through the authenticated wallet API.");
assert.doesNotMatch(html, /Daily Check-In Temporarily Paused|Daily check-in rewards are temporarily paused/, "The UI must not keep the daily check-in hard-disabled.");
assert.match(wallet, /action === "daily_status"/, "Wallet Edge Function must expose daily status.");
assert.match(wallet, /action === "claim_daily_checkin"/, "Wallet Edge Function must expose secure claim.");
assert.match(migration, /primary key \(user_id, local_date\)/, "Daily claims must be unique per user and local date.");
assert.match(migration, /for update/, "Wallet row must be locked to serialize concurrent claims.");
assert.match(migration, /nexora_wallet_ledger/, "Every daily coin award must be recorded in the server wallet ledger.");
assert.match(timezoneMigration, /nexora_daily_checkin_settings/ , "Daily claims must persist one timezone per account.");
assert.match(timezoneMigration, /on conflict \(user_id\) do nothing/, "Clients must not change the account timezone after its first claim.");
assert.match(timezoneMigration, /select timezone into p_timezone from public\.nexora_daily_checkin_settings/, "Claim boundaries must use the stored timezone, not a mutable client value.");
assert.match(migration, /revoke all on function public\.nexora_claim_daily_checkin\(text, text\) from public, anon, authenticated/, "Only the trusted server role may call the claim RPC.");
assert.match(pages, /cp -R share-site\/. docs\/share-site\//, "GitHub Pages artifact must include the episode share page.");
assert.match(share, /com\.devcedrick\.nexoraaidrama/, "Shared links must target the official Android package.");
assert.doesNotMatch(html, /NEXORA STUDIO|gbpjixlubrmgzqflbkwz|ai-drama-report|studio-content-sync|studio-admob-read|nexora-owner-catalog-preview|studio_role|sendOwnerReport|owner-report-card/i, "The viewer must not retain retired owner-tool endpoints, credentials, role checks, handlers, or UI.");
assert.doesNotMatch(html, /cedrickdavebausin@gmail\\.com|ownerDraftPreview|_ownerDraftPreview|isDraftPreview|OWNER PREVIEW|nexora-owner-catalog-preview/i, "The public viewer must never request or render owner-only draft catalog content.");
assert.match(retiredOwnerPreview, /code:\s*"ENDPOINT_RETIRED"/, "The last owner preview Edge Function must be an explicit retired endpoint.");
assert.match(retiredOwnerPreview, /status:\s*410/, "The retired owner preview endpoint must reject every non-OPTIONS request with HTTP 410.");
assert.doesNotMatch(retiredOwnerPreview, /createClient|FIREBASE_API_KEY|OWNER_EMAIL|ai_drama_episodes|ai_dramas/, "The retired owner preview must contain no Firebase identity lookup, service-role client, or draft catalog access.");

console.log("PASS: secure daily check-in and deployed, copyable episode-share links.");
