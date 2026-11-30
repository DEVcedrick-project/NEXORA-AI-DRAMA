import fs from "node:fs";

const entry = fs.readFileSync("scripts/native-plugins-entry.js", "utf8");
const html = fs.readFileSync("www/index.html", "utf8");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(pkg.dependencies?.["@capacitor-community/admob"], "Capacitor AdMob dependency must be installed.");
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
assert(html.includes("NEXORA_ADMOB_PUBLISHER_ID = '4497851143738030'")
  && html.includes("function isValidNexoraAdUnitId")
  && html.includes("parsed.androidRewardedId && isValidNexoraAdUnitId(parsed.androidRewardedId)"),
  "Stale local Android ad-unit overrides must be rejected unless they match the NEXORA publisher.");
assert(html.includes("if (androidId && !isValidNexoraAdUnitId(androidId))"),
  "Admin-saved Android rewarded units must be validated against the NEXORA publisher.");
assert(html.includes("androidInterstitialId: \"ca-app-pub-4497851143738030/8898282310\""),
  "Production Android interstitial ad unit must be configured.");
assert(html.includes("prepareRewardVideoAd") && html.includes("showRewardVideoAd"),
  "Rewarded ad prepare/show flow must remain connected.");
assert(html.includes("setupRewardedAdListeners") && html.includes("onRewardedVideoAdFailedToLoad") && html.includes("onRewardedVideoAdFailedToShow"),
  "Rewarded ad load/show failures must be captured from native AdMob events.");
assert(html.includes("Math.min(5000, 2000 + attempt * 500)") && html.includes("attempt < 12"),
  "Reward verification must tolerate delayed Google SSV callbacks with bounded backoff.");
assert(html.includes("nativeError?.message") && html.includes("nativeError.code"),
  "Rewarded ad failures must surface actionable native SDK diagnostics.");
const workflow = fs.readFileSync(".github/workflows/android-apk.yml", "utf8");
assert(workflow.includes("ca-app-pub-4497851143738030~[0-9]{10}")
  && workflow.includes('grep -F "ca-app-pub-4497851143738030~" /tmp/nexora-manifest-tree.txt'),
  "The production build must validate and verify the AdMob application ID inside the compiled APK.");
assert(html.includes("prepareInterstitial") && html.includes("showInterstitial"),
  "Interstitial ad prepare/show flow must remain connected.");

console.log("PASS: AdMob dependency, explicit Capacitor plugin registration, consent gate, and production ad placements.");
