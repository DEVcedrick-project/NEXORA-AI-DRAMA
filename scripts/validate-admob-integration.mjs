import fs from "node:fs";

const entry = fs.readFileSync("scripts/native-plugins-entry.js", "utf8");
const html = fs.readFileSync("www/index.html", "utf8");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const capacitor = JSON.parse(fs.readFileSync("capacitor.config.json", "utf8"));
const workflow = fs.readFileSync(".github/workflows/android-apk.yml", "utf8");
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(pkg.dependencies?.["@capacitor-community/admob"] === "8.2.0", "Pin the AdMob Capacitor 8 plugin release with Android initialization fixes.");
assert(workflow.includes('name: Configure AdMob application ID') &&
  workflow.includes('com.google.android.gms.ads.APPLICATION_ID') &&
  workflow.includes('ADMOB_APP_ID') &&
  workflow.includes('ca-app-pub-4497851143738030~6143841058') &&
  workflow.includes('grep -F "$NEXORA_ADMOB_APP_ID" /tmp/nexora-manifest-tree.txt'),
  "Android CI must inject the NEXORA publisher App ID into the native manifest and verify it in the compiled APK.");
assert(workflow.includes('r"~[0-9]{10}"') && workflow.includes('App ID format uses ~, not /'),
  "Android App ID must be validated using the App ID tilde format, distinct from ad-unit IDs.");
assert(/export\s*\{\s*AdMob\s*\}\s*from\s*["']@capacitor-community\/admob["']/.test(entry),
  "AdMob must be explicitly included in the bundled native plugin entry.");
assert(html.includes('import { AdMob } from "/vendor/nexora-native-plugins.js";'),
  "Viewer must import the bundled AdMob plugin so Capacitor registers it.");
assert(/function getCapacitorAdMobPlugin\s*\(\)[\s\S]{0,700}AdMob\.initialize/.test(html),
  "AdMob bridge must prefer the explicitly imported plugin, not rely only on global plugin discovery.");
assert(html.includes("await admob.requestConsentInfo()") && html.includes("await admob.initialize();")
  && !html.includes("admob.initialize({ initializeForTesting"),
  "Ad requests must wait for the consent flow and SDK initialization.");
assert(html.includes("privacyOptionsRequirementStatus") && html.includes("updateAdPrivacyOptionsEntryPoint")
  && html.includes('id="ad-privacy-options-button"') && html.includes("await admob.showPrivacyOptionsForm()"),
  "UMP privacy options must be shown in the profile only when Google requires an in-app entry point.");
assert(html.includes("androidRewardedId: \"ca-app-pub-4497851143738030/9184937369\""),
  "Production Android rewarded ad unit must be configured.");
assert(html.includes("androidInterstitialId: \"ca-app-pub-4497851143738030/8898282310\""),
  "Production Android interstitial ad unit must be configured.");
assert(html.includes("prepareRewardVideoAd") && html.includes("showRewardVideoAd"),
  "Rewarded ad prepare/show flow must remain connected.");
assert(html.includes("setupRewardedAdListeners") && html.includes("onRewardedVideoAdFailedToLoad") && html.includes("onRewardedVideoAdFailedToShow") && html.includes("onRewardedVideoAdReward") && html.includes("onRewardedVideoAdDismissed"),
  "Rewarded ad load/show failures must be captured from native AdMob events.");
assert(html.includes("Math.min(5000, 2000 + attempt * 500)") && html.includes("attempt < 12"),
  "Reward verification must tolerate delayed Google SSV callbacks with bounded backoff.");
assert(html.includes("getAdMobErrorText(nativeError)") && html.includes("nativeError.code"),
  "Rewarded ad failures must surface actionable native SDK diagnostics.");
assert(html.includes("prepareInterstitial") && html.includes("showInterstitial"),
  "Interstitial ad prepare/show flow must remain connected.");

assert(html.includes("function scheduleAdMobInitializationRetry()") && html.includes("admobRetryAttempt"),
  "AdMob startup must retry initialization failures without requiring a network or foreground event.");
assert(html.includes("scheduleAdMobInitializationRetry();") && html.includes("void initCapacitorAdMobBridge();"),
  "AdMob startup retry must re-enter the full consent and initialization flow.");
assert(capacitor.plugins?.SplashScreen?.launchShowDuration === 450,
  "Native logo splash must be brief before the animated in-app splash.");
assert(html.includes("minimumVisibleMs = 2500") && html.includes("setStartupProgress") && html.includes("Getting your dramas ready"), "Animated in-app progress splash must run for approximately 2.5 seconds.");
assert(html.includes("splashLogoBrief") && html.includes("splashGlowPulse") && html.includes("splash-orbit-reverse"),
  "In-app splash must have a quick logo entrance and continuous live glow/orbit motion.");

console.log("PASS: AdMob dependency, explicit Capacitor plugin registration, consent gate, and production ad placements.");

// Regression coverage for the deep rewarded-ad lifecycle fix.
assert(html.includes("function isNexoraAdUnitId") && html.includes("function isNexoraAdAppId"), "Production ad unit and app publisher IDs must be validated.");
assert(html.includes("async function prepareRewardedAdWithRetry") && html.includes("attempt < 3"), "Transient rewarded-ad load failures must use bounded retries.");
assert(html.includes("function isAdMobConsentConfigurationError") && html.includes("Privacy & Messaging"), "Missing UMP consent messages must be diagnosed separately.");
assert(html.includes("void pullWalletAndUnlocksFromSupabase().catch") && html.includes("const [readyAdmob, session] = await Promise.all([") && !html.includes("const [walletReady, readyAdmob, session]"), "Wallet refresh must run in the background and must not block rewarded-ad presentation.");
assert(html.includes("await Promise.race([") && html.includes("controller.abort(), 12000"), "Rewarded-ad preload waits and secure-session requests must be bounded so the Watch tap cannot spin indefinitely.");
assert(html.includes("Do not start a background native prepare operation") && html.includes("Background native preloading is disabled") && !html.includes("Google is still preparing your rewarded ad"), "A stuck background native preload must never block or reject a user-initiated Watch tap.");
assert(html.includes("function setRewardedAdButtonsBusy(busy)") && html.includes('id="watch-mission-ad-button"') && html.includes("setRewardedAdButtonsBusy(true)") && html.includes("setRewardedAdButtonsBusy(false)"), "Both Earn Coins and Watch Mission buttons must show loading state and recover after success, failure, or cancellation.");
assert(html.includes("Watch a verified Google ad to earn") && html.includes('onclick="triggerRewardedAd()"') && !html.includes("Temporarily paused while secure rewards are finalized"), "Watch Mission must be enabled and use the same server-verified rewarded-ad flow.");
assert(html.includes("body: JSON.stringify({ action: 'status', customData: session.customData })") && html.includes("statusPayload.status === 'credited'"), "Reward completion must be confirmed against the exact server-side AdMob session, not a local balance guess.");
assert(html.includes("wallet.dailyAdCount") && html.includes("state.verifiedAdCount"), "Daily and lifetime verified-ad progress must hydrate from the account wallet.");
assert(html.includes("shouldShowFeedAd") && html.includes("runtime.feedSwipeCount % 2 === 0") && html.includes("showInterstitialIfReady('feed-swipe')"), "A ready interstitial must be shown at the settled transition after every two feed swipes.");
assert(html.includes("Episodes 1–3 are free. Unlock later episodes for 30 Coins, or watch a rewarded ad to earn 5 Coins.") && !html.includes("earn 10 Coins"), "Episode unlock copy must match the 30-coin price and five-coin reward.");
assert(html.includes("runtime.adInFlight = true;") && html.includes("if (runtime.adInFlight)"), "Rewarded-ad requests must lock before network work to prevent duplicate taps.");
assert(html.includes("String(session.userId) !== String(user.uid)") && html.includes("ssv: { userId: session.userId, customData: session.customData }"), "SSV reward sessions must remain bound to the authenticated user.");
assert(html.includes("+5 Bonus Coins") && html.includes("5 bonus coins were added"), "Rewarded ads must award exactly five coins in the viewer.");
assert(html.includes("Never expire • Earned via Watch &amp; Ads"), "Earned bonus coins must be labelled as permanent and earned through Watch & Ads.");
assert(html.includes("async function requestWatchEarn") && html.includes("function advanceWatchToEarnTimer(dt)") && html.includes("async function claimWteReward"), "Episode Watch-to-Earn must only advance during real active playback and claim through the server.");
assert(html.includes("uid: runtime.fbAuth?.currentUser?.uid") && html.includes("runtime.wteSession.uid !== currentUid") && html.includes("result.earnedToday"), "Watch-to-Earn sessions and daily progress must stay bound to the active account.");
assert(!html.includes("Watch-to-Earn rewards are temporarily paused") && !html.includes("ringText.textContent = 'PAUSED'"), "The episode Watch-to-Earn timer and claim controls must not remain hard-disabled.");
const watchEarnMigration = fs.readFileSync("supabase/migrations/20261201052000_enable_server_watch_to_earn.sql", "utf8");
assert(watchEarnMigration.includes("nexora_start_watch_earn") && watchEarnMigration.includes("nexora_claim_watch_earn") && watchEarnMigration.includes("Asia/Manila") && watchEarnMigration.includes("interval '15 seconds'"), "Watch-to-Earn must be server-timed, account-bound, and daily-limited.");
const ssv = fs.readFileSync("supabase/functions/nexora-admob-ssv/index.ts", "utf8");
const wallet = fs.readFileSync("supabase/functions/nexora-wallet/index.ts", "utf8");
const dailyLimitMigration = fs.readFileSync("supabase/migrations/20261130155647_enforce_admob_daily_reward_limit.sql", "utf8");
const idempotencyMigration = fs.readFileSync("supabase/migrations/20261130160011_fix_admob_daily_limit_callback_idempotency.sql", "utf8");
const accountScopeMigration = fs.readFileSync("supabase/migrations/20261130160145_scope_admob_duplicate_transaction_to_account.sql", "utf8");
const payments = fs.readFileSync("supabase/functions/nexora-payments/index.ts", "utf8");
assert(ssv.includes("const REWARD_AMOUNT = 5;") && ssv.includes("async function getRewardStatus") && ssv.includes("dailyAdCount >= 5") && ssv.includes('body.action === "status"'), "AdMob SSV must verify the exact reward session and enforce five rewards per day.");
assert(ssv.includes('verifier-keys.json"]') && !ssv.includes('verifier-keys-test.json'), "Production SSV must trust only Google's production signing keys.");
assert(ssv.includes('format: "der"') && ssv.includes('type: "spki"') && ssv.includes("key.base64"), "AdMob SSV must import Google's documented base64 SPKI key before falling back to PEM.");
assert(ssv.includes('query.slice(0, sigIndex)') && ssv.includes('lastIndexOf("&signature=")') && ssv.includes('lastIndexOf("&key_id=")'), "SSV signature verification must preserve Google's exact raw query string and final parameter ordering.");
assert(ssv.includes('ECDSA SSV signatures use ASN.1 DER encoding') && ssv.includes('Number.isSafeInteger(keyId)'), "SSV verifier must enforce DER ECDSA and numeric key ID validation.");
assert(html.includes("dismissedBeforeReward") && html.includes("adRewardDismissResolve"), "Dismissed rewarded ads must release the waiting UI without crediting coins.");
assert(html.includes("getToken({ forceRefresh: true })") && html.includes("refreshedAfter401"), "Push registration must refresh Firebase App Check as well as Firebase Auth after a 401.");
assert(html.includes("async function callNexoraSocial") && html.includes("x-firebase-appcheck") && html.includes("readAppCheckToken(true)"), "Likes, comments and saved-list requests must send and refresh Firebase App Check attestation.");
assert(html.includes("loadNexoraSavedSeries") && html.includes('callNexoraSocial("list_saves", "")'), "My List must restore the signed-in account's saved dramas from the server.");
const social = fs.readFileSync("supabase/functions/nexora-social/index.ts", "utf8");
assert(social.includes('action==="list_saves"') && social.includes('from("nexora_social_saves")') && social.includes('eq("user_id",userId)'), "Saved-list retrieval must be server-side and strictly scoped to the authenticated Firebase UID.");
const watchEarnConcurrencyMigration = fs.readFileSync("supabase/migrations/20261201060329_serialize_watch_earn_daily_quota.sql", "utf8");
assert(watchEarnConcurrencyMigration.includes("pg_advisory_xact_lock(hashtextextended(p_user_id, 0))") && watchEarnConcurrencyMigration.includes("nexora_claim_watch_earn"), "Watch-to-Earn start and claim quota checks must serialize per user.");

assert(ssv.includes('body.action === "watch_start"') && ssv.includes('body.action === "watch_claim"') && ssv.includes('nexora_start_watch_earn') && ssv.includes('nexora_claim_watch_earn'), "The authenticated AdMob endpoint must expose the secure episode Watch-to-Earn RPC actions.");
const watchHandlerStart = ssv.indexOf("const userId = await authenticate(req);");
const watchHandlerEnd = ssv.indexOf('return reply(400, { error: "Unsupported action." });', watchHandlerStart);
const watchHandler = ssv.slice(watchHandlerStart, watchHandlerEnd);
assert(watchHandler.indexOf('body.action === "watch_start"') < watchHandler.indexOf('if (!ALLOWED_AD_UNIT_IDS.length)'), "Episode Watch-to-Earn must not depend on AdMob rewarded-ad unit configuration.");
assert(ssv.includes("new Set([DEFAULT_REWARDED_AD_UNIT_ID, ...configuredAdUnitIds])"), "The live rewarded unit must remain allowlisted even if an optional environment list is stale.");
assert(wallet.includes('client.rpc("nexora_get_ad_reward_progress"') && wallet.includes("...(progress || {})"), "Account wallet responses must include server-authoritative ad progress.");
assert(dailyLimitMigration.includes("Asia/Manila") && dailyLimitMigration.includes("coalesce(v_daily_count, 0) >= 5"), "Daily reward caps must reset on Philippines local midnight and be enforced in SQL.");
assert(idempotencyMigration.includes("v_session.transaction_id = p_transaction_id"), "Repeated callbacks rejected by the daily cap must remain idempotent.");
assert(accountScopeMigration.includes("where user_id = p_user_id and transaction_key"), "AdMob duplicate transaction checks must be scoped to the owning account.");
assert(payments.includes("PAYMENTS_DISABLED"), "Legacy payment endpoint must remain disabled for the ads-only wallet.");
assert(html.includes("function cancelActiveRewardedAd()") && html.includes("runtime.isSheetOpen = false;\n      syncWalletUI();"), "Canceling a rewarded ad must restore the Watch Ad button state.");
assert(!html.includes("Watch an ad or top up") && !html.includes("openCheckoutModal"), "Ads-only wallet UI must not retain payment/top-up navigation.");
