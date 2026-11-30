import fs from "node:fs";

const entry = fs.readFileSync("scripts/native-plugins-entry.js", "utf8");
const html = fs.readFileSync("www/index.html", "utf8");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(pkg.dependencies?.["@capacitor-community/admob"] === "8.2.0", "Capacitor AdMob must use the maintained v8.2.0 release.");
assert(/export\s*\{\s*AdMob\s*\}\s*from\s*["']@capacitor-community\/admob["']/.test(entry),
  "AdMob must be explicitly included in the bundled native plugin entry.");
assert(html.includes('import { AdMob } from "/vendor/nexora-native-plugins.js";'),
  "Viewer must import the bundled AdMob plugin so Capacitor registers it.");
assert(/function getCapacitorAdMobPlugin\s*\(\)[\s\S]{0,700}AdMob\.initialize/.test(html),
  "AdMob bridge must prefer the explicitly imported plugin, not rely only on global plugin discovery.");
assert(html.includes("await admob.requestConsentInfo()") && html.includes("await admob.initialize("),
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
assert(html.includes("function isNexoraAdUnitId") && html.includes("isNexoraAdUnitId(adId)")
  && html.includes("function isNexoraAdAppId"),
  "Android rewarded ad requests and the AdMob app identity must be validated against the NEXORA publisher.");
assert(html.includes("async function prepareRewardedAdWithRetry") && html.includes("attempt < 3"),
  "Transient rewarded-ad load failures must use bounded retry handling.");
assert(html.includes("no ad formats configured") && html.includes("AdMob ad-unit setup error")
  && html.includes("enable at least one allowed ad type"),
  "Publisher-side rewarded unit configuration errors must show an actionable diagnosis.");
assert(html.includes("function isAdMobConsentConfigurationError")
  && html.includes("no form(s) configured") && html.includes("Privacy & Messaging")
  && html.includes("Consent Setup Needed"),
  "Missing UMP consent messages must be diagnosed separately with the correct AdMob dashboard instructions.");
assert(html.includes("if (isAdMobConsentConfigurationError(error))")
  && html.includes("automatic retries are disabled for this dashboard error"),
  "Deterministic missing-consent-form errors must not waste time in automatic SDK retries.");
assert(html.includes("state.admob.lastConsentStatus") && html.includes("await admob.requestConsentInfo()"),
  "UMP consent state must be refreshed and retained for diagnostics.");
assert(html.includes("setStartupProgress") && html.includes("Promise.allSettled(startupTasks)")
  && html.includes("minimumVisibleMs = 1800") && html.includes("12000"),
  "Startup overlay must show real task progress, wait for readiness, and enforce a bounded maximum wait.");
assert(html.includes("Getting your dramas ready") && !html.includes('alt="NEXORA logo" class="relative w-full h-full rounded-full object-contain"'),
  "Startup overlay must be a progress-first loading screen, not a large logo intro.");
assert(html.includes("const [walletReady, readyAdmob, session] = await Promise.all([")
  && html.includes("ensureAdMobReady()")
  && html.includes("Could not prepare a secure reward session."),
  "Wallet sync, consent/SDK readiness, and authenticated SSV session preparation must run concurrently.");
assert(html.includes("// Acquire the lock before any network request")
  && html.includes("runtime.adInFlight = true;")
  && html.includes("if (runtime.adInFlight)"),
  "Rewarded-ad requests must be locked before asynchronous work to prevent duplicate taps and duplicate reward sessions.");
assert(html.includes("String(session.userId) !== String(user.uid)")
  && html.includes("ssv: { userId: session.userId, customData: session.customData }"),
  "The pre-show reward session must remain bound to the authenticated user and Google SSV custom data.");
assert(html.includes("prepareInterstitial") && html.includes("showInterstitial"),
  "Interstitial ad prepare/show flow must remain connected.");

console.log("PASS: AdMob plugin registration, UMP consent, production publisher identity, rewarded retry/diagnostics, and progress-first startup.");
