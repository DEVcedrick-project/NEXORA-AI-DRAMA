import fs from "node:fs";

const source = fs.readFileSync("www/index.html", "utf8");

const viewerRuntimeFiles = [
  "www/index.html",
  "package.json",
  "capacitor.config.json",
  "scripts/firebase-runtime-entry.js",
  "scripts/supabase-runtime-entry.js",
  ".github/workflows/android-apk.yml",
];
for (const path of viewerRuntimeFiles) {
  const content = fs.readFileSync(path, "utf8");
  assert(!/(?:nexora[-_/ ]studio|studio-content-sync|studio-upload|vercel\.app)/i.test(content),
    `Viewer runtime must not depend on retired Studio or Vercel services: ${path}`);
}
assert(fs.existsSync("scripts/firebase-runtime-entry.js") &&
  fs.existsSync("scripts/supabase-runtime-entry.js") &&
  fs.existsSync("google-services.json"),
  "Studio isolation must preserve the viewer's Firebase and Supabase runtime integrations.");

function block(start, end) {
  const a = source.indexOf(start);
  if (a < 0) throw new Error(`Missing source function: ${start}`);
  const b = source.indexOf(end, a + start.length);
  if (b < 0) throw new Error(`Missing end marker: ${end}`);
  return source.slice(a, b);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const profileSync = block("async function pushLocalStateToFirebaseNow()", "function updateFirebaseSyncBadges()");
assert(profileSync.includes("profile:"), "Profile sync must remain available.");
for (const forbidden of ["wallet:", "vipStatus:", "unlockedEpisodes:"]) {
  assert(!profileSync.includes(forbidden), `Profile sync must not write protected ${forbidden} data.`);
}

const rewardCredit = block("function creditCoins(", "async function unlockEpisodeWithCoins(");
assert(!/update\(ref\([^)]*wallet/.test(rewardCredit), "Client coin rewards must not write Firebase wallet balances.");

const rewardedAdFlow = block("async function triggerRewardedAd(", "function cancelActiveRewardedAd(");
assert(!/update\(ref\(/.test(rewardedAdFlow), "Rewarded-ad callbacks must not write server entitlements directly.");

const coinUnlock = block("function unlockEpisodeWithCoins(", "function syncWalletUI(");
assert(!/update\(ref\(/.test(coinUnlock), "Coin unlocks must not write server wallet or entitlement records.");

const walletSync = block("async function syncStateToSupabaseNow(", "function getCapacitorAdMobPlugin()");
assert(!/\.from\(['"](?:user_wallets|unlocked_episodes)['"]\)/.test(walletSync),
  "The public Supabase client must not read or write protected wallet tables.");

const signOut = block("async function handleSignOutAccount()", "function cycleUserAvatar()");
assert(!/update\(ref\(/.test(signOut), "Account switching must not flush protected data from the client.");

const pushFunction = fs.readFileSync("supabase/functions/nexora-push-register/index.ts", "utf8");
assert(source.includes('"Authorization": "Bearer " + idToken'),
  "FCM registration must send a Firebase ID token.");
assert(pushFunction.includes("jwtVerify") && pushFunction.includes("securetoken.google.com/"),
  "Push registration must cryptographically verify Firebase ID tokens.");
assert(pushFunction.includes(String.raw`authorization.match(/^Bearer\s+(.+)$/i)`),
  "Push registration must parse the standard Bearer authorization header.");
assert(pushFunction.includes(String.raw`/\\s/.test(token)`) === false,
  "FCM token whitespace validation must use the whitespace character class, not a literal backslash.");
assert(pushFunction.includes("!/^[A-Za-z0-9:_-]+$/.test(token)"),
  "FCM registration must allow only valid token characters, rejecting whitespace and other invalid characters.");
assert(pushFunction.includes(String.raw`/^v?\d{1,6}\.\d{1,6}\.\d{1,6}$/`),
  "FCM registration must accept semantic app versions.");
assert(pushFunction.includes('audience: PROJECT_ID') && pushFunction.includes('issuer: `https://securetoken.google.com/${PROJECT_ID}`'),
  "Push registration must validate the Firebase token issuer and audience.");
assert(pushFunction.includes("MAX_DEVICES_PER_USER = 5"),
  "Push registration must keep the five-device account limit.");
assert(pushFunction.includes('admin.rpc("nexora_register_push_device"'),
  "Push registration must use the atomic database registration RPC.");
assert(pushFunction.includes("p_token: token") &&
  pushFunction.includes("p_user_id: userId") &&
  pushFunction.includes("p_app_version: version") &&
  pushFunction.includes("p_install_id: installId"),
  "The atomic registration RPC must receive the verified Firebase identity and validated device metadata.");
assert(pushFunction.includes('registration === "device_limit"') &&
  pushFunction.includes('registration === "token_conflict"'),
  "Push registration must handle atomic device-limit and token-conflict outcomes.");
assert(!pushFunction.includes(".upsert("),
  "Push registration must not bypass the atomic database registration RPC.");

const pushClient = block("// Keep the latest FCM token", "// Native Android push notifications (FCM).");
assert(pushClient.includes("for (let attempt = 0; attempt < 3; attempt++)"),
  "FCM registration must retry transient failures with a bounded attempt count.");
assert(pushClient.includes("firebaseUser.getIdToken(true)"),
  "FCM registration must refresh an expired Firebase ID token after an authentication failure.");
assert(pushClient.includes('window.addEventListener("online", recover)') &&
  pushClient.includes('document.addEventListener("visibilitychange", recover)'),
  "FCM registration must recover after network reconnection and app resume.");

const appCheckModule = fs.readFileSync("supabase/functions/nexora-push-register/app-check.ts", "utf8");
const appCheckTests = fs.readFileSync("supabase/functions/nexora-push-register/app-check_test.ts", "utf8");
const packageJson = JSON.parse(fs.readFileSync("package.json", "utf8"));
const nativePluginEntry = fs.readFileSync("scripts/native-plugins-entry.js", "utf8");
assert(packageJson.dependencies["@capacitor-firebase/app-check"] === "8.6.0" &&
  packageJson.dependencies.firebase === "12.6.0",
  "Capacitor 8 App Check must use its compatible plugin and Firebase JavaScript SDK versions.");
assert(nativePluginEntry.includes('export { FirebaseAppCheck } from "@capacitor-firebase/app-check";'),
  "The native App Check plugin must be included in the local Capacitor bundle.");
assert(source.includes("await FirebaseAppCheck.initialize()") &&
  source.includes("await FirebaseAppCheck.setTokenAutoRefreshEnabled({ enabled: true })"),
  "Native App Check must initialize and enable automatic token refresh.");
assert(source.includes('FirebaseAppCheck.getToken({ forceRefresh: false })') &&
  source.includes('"x-firebase-appcheck": appCheckToken'),
  "Push registration must retrieve a native App Check token and send it to the backend.");
assert(!source.includes('if (!appCheckToken) {') && source.includes("continuing to the server policy check"),
  "Missing App Check tokens must not block push registration when server enforcement is disabled.");
assert(pushFunction.includes('Deno.env.get("NEXORA_APP_CHECK_ENFORCE") === "true"') &&
  pushFunction.includes("isAppCheckAllowed(appCheckStatus, appCheckEnforcementEnabled)"),
  "Push registration must reject missing or invalid App Check tokens when enforcement is enabled.");
assert(appCheckModule.includes('return "missing"') &&
  appCheckModule.includes('? "valid"') &&
  appCheckModule.includes(': "invalid"') &&
  appCheckModule.includes('status === "valid"'),
  "App Check verification must distinguish missing, valid and invalid tokens.");
for (const expectedTest of [
  "valid NEXORA Android App Check token passes with enforcement enabled",
  "missing App Check token is rejected when enforcement is enabled",
  "invalid App Check signature is rejected when enforcement is enabled",
  "token for a different Firebase app is rejected",
]) {
  assert(appCheckTests.includes(expectedTest), `Missing App Check enforcement test: ${expectedTest}`);
}

const broadcastFunction = fs.readFileSync("supabase/functions/nexora-push-broadcast/index.ts", "utf8");
assert(broadcastFunction.includes('.eq("app_id", APP_ID)') &&
  broadcastFunction.includes('.eq("platform", "android")'),
  "Release broadcasts must target only NEXORA AI DRAMA Android devices.");
assert(broadcastFunction.includes("nexora_push_deliveries") &&
  broadcastFunction.includes('.eq("status", "pending")'),
  "Release broadcasts must track per-device delivery and skip completed devices.");
assert(broadcastFunction.includes('code === "UNREGISTERED"') &&
  !broadcastFunction.includes('code === "INVALID_ARGUMENT"'),
  "Only confirmed unregistered FCM tokens may be removed.");

const socialFunction = fs.readFileSync("supabase/functions/nexora-social/index.ts", "utf8");
assert(socialFunction.includes("A valid published drama ID is required"),
  "Social actions must reject malformed catalog IDs.");
assert(socialFunction.includes('.eq("id",seriesId).eq("status","published").maybeSingle()'),
  "Social actions must authorize the target against the published drama catalog.");
assert(socialFunction.includes('if(!publishedDrama) return reply(404,{error:"Published drama not found"})'),
  "Social actions must reject draft, hidden and nonexistent dramas.");


const googleServices = JSON.parse(fs.readFileSync("google-services.json", "utf8"));
const androidFirebaseClient = googleServices.client?.find(
  (client) => client.client_info?.android_client_info?.package_name === "com.devcedrick.nexoraaidrama",
);
assert(googleServices.project_info?.project_id === "nexora-ai-drama" &&
  googleServices.project_info?.project_number === "201389649043",
  "Google Services project identity must match the NEXORA AI DRAMA Firebase project.");
assert(androidFirebaseClient?.client_info?.mobilesdk_app_id === "1:201389649043:android:4dd0433ed5959b5e85f166",
  "Google Services Android App ID must match the App Check verifier identity.");
assert(pushFunction.includes('const PROJECT_NUMBER = "201389649043"') &&
  pushFunction.includes('const FIREBASE_APP_ID = "1:201389649043:android:4dd0433ed5959b5e85f166"'),
  "The App Check verifier project number and Android app ID must remain aligned with google-services.json.");
assert(appCheckTests.includes('const ANDROID_APP_ID = "1:201389649043:android:4dd0433ed5959b5e85f166"'),
  "App Check tests must use the registered NEXORA AI DRAMA Android Firebase App ID.");

console.log("PASS: Profile-only cloud sync, server-owned wallet boundaries authenticated FCM device registration, and published-only social access are enforced.");


// Second-pass regression coverage: account-scoped wallet refresh and bounded cloud requests.
const walletApi = block("async function callNexoraWalletApi(", "async function syncStateToSupabaseNow(");
assert(walletApi.includes("new AbortController()") && walletApi.includes("controller.abort(), 12000")
  && walletApi.includes("signal: controller.signal") && walletApi.includes("WALLET_API_TIMEOUT"),
  "Secure wallet requests must abort after 12 seconds and surface a stable timeout error.");
assert(walletApi.includes("userOverride = null") && walletApi.includes("callNexoraWalletApi('wallet', {}, user)")
  && walletApi.includes("const requestUid = user && !user.isAnonymous ? user.uid : null")
  && walletApi.includes("runtime.fbAuth?.currentUser?.uid !== requestUid"),
  "Wallet refresh must be bound to the initiating Firebase account and discard stale success/failure results.");

// Social API contract: pass native App Check when available, bound request time,
// and honor the displayName field sent by the viewer.
const socialClient = block("async function callNexoraSocial(", "function applyNexoraSocialSnapshot(");
assert(socialClient.includes("FirebaseAppCheck.getToken({ forceRefresh: false })")
  && socialClient.includes("'x-firebase-appcheck': appCheckToken")
  && socialClient.includes("new AbortController()")
  && socialClient.includes("controller.abort(), 12000")
  && socialClient.includes("signal: controller.signal"),
  "Social API calls must send native App Check when available and have a bounded timeout.");
assert(socialClient.includes("Your account changed before this action finished.")
  && socialClient.includes("The social service returned an invalid response."),
  "Social responses must not be applied after an account switch or when the server returns malformed JSON.");
const socialServer = fs.readFileSync("supabase/functions/nexora-social/index.ts", "utf8");
assert(socialServer.includes("const safeName=body.displayName || payload.name ||"),
  "Social comments must honor the client displayName field before token/email fallbacks.");


// My List restoration must use the server's single UID-scoped list_saves contract,
// not fan out one social read for every catalog item during login.
const savedRestore = block("async function loadNexoraSavedSeries(", "function applyNexoraSocialSnapshot(");
assert(savedRestore.includes("callNexoraSocial('list_saves', '')")
  && savedRestore.includes("Array.isArray(result.seriesIds)")
  && savedRestore.includes("runtime.fbAuth?.currentUser?.uid !== requestUid")
  && savedRestore.includes("new Set(ids.map(id => safeCatalogId(id))")
  && savedRestore.includes("runtime.savedSeriesLoadPromise")
  && savedRestore.includes("Date.now() - (runtime.savedSeriesLoadAt || 0) < 30000"),
  "My List must restore stable, unique server-saved drama IDs for the current Firebase account.");
assert(source.includes("void loadNexoraSavedSeries();")
  && !source.includes("state.seriesCatalog.forEach(series => loadNexoraSocial(series.id, true));"),
  "Login must restore saved dramas once rather than fan out one social request per catalog entry.");
assert(source.includes('content="width=device-width, initial-scale=1.0, viewport-fit=cover"')
  && !source.includes("user-scalable=no"),
  "The viewer must allow Android accessibility text zoom and pinch zoom.");


// Accessibility sanity: preserve zoom and give small icon-only controls readable names
// and minimum 44px touch targets where they are most frequently used.
assert(source.includes('id="header-notif-btn"') && source.includes('aria-label="Open notifications and updates"')
  && source.includes('id="hud-mute-btn"') && source.includes('aria-label="Toggle video sound"')
  && source.includes('min-w-[44px] min-h-[44px]'),
  "Primary icon-only navigation and playback controls must have accessible names and 44px touch targets.");
assert((source.match(/aria-label="Close dialog"/g) || []).length >= 3,
  "Sheet close controls must expose a screen-reader label and minimum touch target.");


// Clipboard actions must use native/browser/compatibility fallbacks and must not
// report success before the copy operation actually succeeds.
const clipboard = block("async function copyTextToClipboard(", "function claimDailyCheckIn(");
assert(clipboard.includes("Clipboard.write({ string: text })")
  && clipboard.includes("navigator.clipboard.writeText(text)")
  && clipboard.includes("document.execCommand('copy')")
  && clipboard.includes("if (!copied) throw"),
  "UID and config copy actions must provide native/browser fallbacks and fail visibly when copying is unavailable.");
const uidCopy = block("async function copyUserUid()", "function claimDailyCheckIn(");
assert(uidCopy.includes("await copyTextToClipboard(state.user.uid)")
  && !uidCopy.includes("Copied UID:"),
  "Copy UID must show success only after the clipboard write completes.");
const configCopy = block("async function copyCapacitorSplashConfig()", "function syncNotificationBadge()");
assert(configCopy.includes("await copyTextToClipboard(text)")
  && !configCopy.includes("Copied capacitor.config.json!"),
  "Copy splash configuration must not show false success when clipboard access fails.");


// VIP is an account entitlement, not a local episode-unlock record. Respect only
// a currently valid server-synced VIP entitlement; failed My List loads must retry.
const unlockLogic = block("function isEpisodeUnlocked(", "function creditCoins(");
assert(unlockLogic.includes("state.isVip && (!state.vipExpiresAt || state.vipExpiresAt > Date.now())"),
  "An active VIP entitlement must unlock paid episodes without requiring individual coin unlocks.");
const savedRetry = block("async function loadNexoraSavedSeries(", "function applyNexoraSocialSnapshot(");
assert(savedRetry.includes("let succeeded = false;")
  && savedRetry.includes("runtime.savedSeriesLoadAt = succeeded ? Date.now() : 0;"),
  "Failed My List restoration must not enter the successful-response cooldown.");



// Android lifecycle: backgrounding must persist the current episode and pause
// all media; foregrounding may resume only a video that was playing beforehand.
const lifecycle = block("function handleNexoraAppVisibilityChange(", "function openEpisodeDrawer(");
assert(lifecycle.includes("function handleNexoraAppVisibilityChange(forceHidden = false)")
  && lifecycle.includes("runtime.wasPlayingBeforeBackground = runtime.wasPlayingBeforeBackground || Boolean(")
  && lifecycle.includes("recordContinueWatchingProgress(activeId, epNum")
  && lifecycle.includes("document.querySelectorAll('video').forEach")
  && lifecycle.includes("if (!runtime.wasPlayingBeforeBackground) return")
  && lifecycle.includes("activeVideo.play().catch(error"),
  "Background/foreground handling must pause media, save progress, and resume only previously playing feed video.");


// Permanent NEXORA STUDIO and retired share-host isolation.
// Keep the public episode links on the canonical GitHub Pages homepage only.
const canonicalHomepage = fs.readFileSync("docs/index.html", "utf8");
const pagesWorkflow = fs.readFileSync(".github/workflows/github-pages.yml", "utf8");
const capacitorConfig = JSON.parse(fs.readFileSync("capacitor.config.json", "utf8"));
assert(source.includes("const NEXORA_EPISODE_SHARE_BASE_URL = 'https://devcedrick-project.github.io/episode/';")
  && source.includes("shareUrl.searchParams.set('story',")
  && source.includes("shareUrl.searchParams.set('drama', series.id)")
  && source.includes("shareUrl.searchParams.set('episode', String(epNum))"),
  "Episode sharing must use the official cinematic episode page and include drama, episode, and story metadata.");
assert(!source.includes("github.io/NEXORA-AI-DRAMA/share-site/")
  && !source.includes("vercel.app")
  && !source.includes("studio-content-sync"),
  "The Android viewer must not reference the retired share-site, Vercel, or Studio sync endpoint.");
assert(!fs.existsSync("share-site/index.html")
  && !pagesWorkflow.includes("share-site"),
  "The retired standalone share-site must not be deployed or restored.");
assert(!/nexora\s+studio|managed by nexora/i.test(source + canonicalHomepage + JSON.stringify(capacitorConfig)),
  "The viewer, homepage, and Capacitor app metadata must not contain NEXORA STUDIO ownership branding.");
assert(canonicalHomepage.includes("releases/download/v2.6.97/NEXORA-AI-DRAMA-release.apk")
  && canonicalHomepage.includes("ANDROID APK · VERSION 2.6.97"),
  "The canonical homepage must point to the currently published NEXORA APK version.");
const androidFirebasePackages = (googleServices.client || [])
  .map(client => client.client_info?.android_client_info?.package_name)
  .filter(Boolean);
assert(androidFirebasePackages.length === 1
  && androidFirebasePackages[0] === "com.devcedrick.nexoraaidrama",
  "The AI Drama APK Firebase config must contain only its official Android app registration.");
