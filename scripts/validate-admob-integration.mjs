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
assert(html.includes("androidRewardedId: \"ca-app-pub-4497851143738030/9184937369\""),
  "Production Android rewarded ad unit must be configured.");
assert(html.includes("androidInterstitialId: \"ca-app-pub-4497851143738030/8898282310\""),
  "Production Android interstitial ad unit must be configured.");
assert(html.includes("prepareRewardVideoAd") && html.includes("showRewardVideoAd"),
  "Rewarded ad prepare/show flow must remain connected.");
assert(html.includes("setupRewardedAdListeners") && html.includes("onRewardedVideoAdFailedToLoad") && html.includes("onRewardedVideoAdFailedToShow"),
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
assert(html.includes("const [walletReady, readyAdmob, session] = await Promise.all([") && html.includes("allowing the ad to run while secure reward confirmation retries") && !html.includes("if (!walletReady) throw new Error"), "Wallet sync must not block rewarded-ad loading; server-side reward verification remains authoritative.");
assert(html.includes("body: JSON.stringify({ action: 'status', customData: session.customData })") && html.includes("statusPayload.status === 'credited'"), "Reward completion must be confirmed against the exact server-side AdMob session, not a local balance guess.");
assert(html.includes("wallet.dailyAdCount") && html.includes("state.verifiedAdCount"), "Daily and lifetime verified-ad progress must hydrate from the account wallet.");
assert(html.includes("shouldShowFeedAd") && html.includes("runtime.feedSwipeCount % 2 === 0") && html.includes("showInterstitialIfReady('feed-swipe')"), "A ready interstitial must be shown at the settled transition after every two feed swipes.");
assert(html.includes("Episodes 1–3 are free. Unlock later episodes for 30 Coins, or watch a rewarded ad to earn 5 Coins.") && !html.includes("earn 10 Coins"), "Episode unlock copy must match the 30-coin price and five-coin reward.");
assert(html.includes("runtime.adInFlight = true;") && html.includes("if (runtime.adInFlight)"), "Rewarded-ad requests must lock before network work to prevent duplicate taps.");
assert(html.includes("String(session.userId) !== String(user.uid)") && html.includes("ssv: { userId: session.userId, customData: session.customData }"), "SSV reward sessions must remain bound to the authenticated user.");
assert(html.includes("+5 Bonus Coins") && html.includes("5 bonus coins were added"), "Rewarded ads must award exactly five coins in the viewer.");
assert(fs.readFileSync("supabase/functions/nexora-admob-ssv/index.ts", "utf8").includes("const REWARD_AMOUNT = 5;"), "AdMob SSV must issue five-coin rewards.");
assert(!html.includes("Watch an ad or top up") && !html.includes("openCheckoutModal"), "Ads-only wallet UI must not retain payment/top-up navigation.");
