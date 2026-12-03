import fs from "node:fs";

const entry = fs.readFileSync("scripts/native-plugins-entry.js", "utf8");
const html = fs.readFileSync("www/index.html", "utf8");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
const capacitor = JSON.parse(fs.readFileSync("capacitor.config.json", "utf8"));
const workflow = fs.readFileSync(".github/workflows/android-apk.yml", "utf8");
const supabaseConfig = fs.readFileSync("supabase/config.toml", "utf8");
const ssv = fs.readFileSync("supabase/functions/nexora-admob-ssv/index.ts", "utf8");
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const rewardedCatchStart = html.indexOf("const isCurrentAttempt = runtime.adAttemptId === adAttemptId;");
const rewardedCatchEnd = html.indexOf("cleanupAdMobListeners();", rewardedCatchStart);
const rewardedCatch = html.slice(rewardedCatchStart, rewardedCatchEnd);
assert(rewardedCatchStart >= 0
  && rewardedCatchEnd > rewardedCatchStart
  && rewardedCatch.indexOf("const isCurrentAttempt") < rewardedCatch.indexOf("runtime.adAttemptId += 1")
  && rewardedCatch.includes("if (!isCurrentAttempt)"),
  "Rewarded foreground failures must be distinguished before invalidating the attempt ID; otherwise normal load errors are silently misclassified as stale background failures.");

assert(pkg.dependencies?.["@capacitor-community/admob"] === "8.2.0", "Pin the AdMob Capacitor 8 plugin release with Android initialization fixes.");
assert(supabaseConfig.includes("[functions.nexora-wallet]") && supabaseConfig.includes("[functions.nexora-admob-ssv]") && (supabaseConfig.match(/verify_jwt = false/g) || []).length === 2, "Firebase-token-verified wallet requests and Google-signed AdMob SSV callbacks must bypass Supabase JWT gateway verification and be authenticated inside their handlers.");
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
assert(html.includes("sdkInitialized: Boolean(state.admob.initialized)") && html.includes("interstitialReady: Boolean(runtime.interstitialReady)") && html.includes("feedTransitionPending: Boolean(runtime.feedTransitionPending)"), "Production AdMob diagnostics must include sanitized native readiness and feed transition state.");
assert(html.includes("consent_info_request_started") && html.includes("native_sdk_initialize_started") && html.includes("Google consent information request") && html.includes("Google Mobile Ads SDK initialization"), "Consent and SDK native stages must be independently bounded and reported so a stalled UMP/native call is diagnosable.");
assert(html.includes("withAdMobTimeout(admob.requestConsentInfo(), 15000") && html.includes("withAdMobTimeout(admob.initialize(), 10000")
  && !html.includes("admob.initialize({ initializeForTesting"),
  "Ad requests must wait for the consent flow and SDK initialization.");
assert(html.includes("privacyOptionsRequirementStatus") && html.includes("updateAdPrivacyOptionsEntryPoint")
  && html.includes('id="ad-privacy-options-button"') && html.includes("await admob.showPrivacyOptionsForm()"),
  "UMP privacy options must be shown in the profile only when Google requires an in-app entry point.");
assert(html.includes('androidRewardedId: "ca-app-pub-4497851143738030/8164219916"')
  && !html.includes("ca-app-pub-4497851143738030/9184937369"),
  "The fresh NEXORA_REWARDED_COINS unit must replace the retired Android rewarded unit.");
assert(html.includes('androidInterstitialId: "ca-app-pub-4497851143738030/6467994865"')
  && !html.includes("ca-app-pub-4497851143738030/8898282310"),
  "The fresh NEXORA_INTERSTITIAL_SWIPE unit must replace the retired Android interstitial unit.");
assert(html.includes('androidEpisodeEndInterstitialId: "ca-app-pub-4497851143738030/3933952987"')
  && html.includes("function getInterstitialAdUnitId(placement = 'swipe')")
  && html.includes("runtime.interstitialReadyAdIds:") === false
  && html.includes("interstitialReadyAdIds: new Set()")
  && html.includes("runtime.interstitialReadyAdIds.has(adId)")
  && html.includes("runtime.interstitialReadyAdIds.has(swipeAdId)")
  && html.includes("runtime.interstitialReadyAdIds.has(requestedAdId)")
  && html.includes("runtime.interstitialReadyAdIds.add(loadedAdId)")
  && html.includes("const loadedAdId = String(loadedInfo?.adUnitId || '')")
  && html.includes("if (loadedAdId !== adId)")
  && html.includes("runtime.interstitialReadyAdIds.delete(requestedAdId)")
  && html.includes("showInterstitialIfReady('episode-end', { adId: endAdId })"),
  "The episode-end and swipe interstitial placements must load/show only their own exact ad unit.");
assert(html.includes('androidEpisodeUnlockRewardedId: "ca-app-pub-4497851143738030/9389671677"')
  && html.includes("const rewardPurpose = rewardOptions.purpose === \"episode_unlock\" ? \"episode_unlock\" : \"coins\"")
  && html.includes("purpose: rewardPurpose")
  && html.includes("button.dataset.rewardPurpose === 'episode_unlock'")
  && html.includes("episodeTarget.episodeNumber")
  && html.includes("statusPayload.status === \"unlocked\"")
  && html.includes("expectedNativeRewardAmount = rewardPurpose === 'episode_unlock' ? 1 : 5"),
  "The locked-episode rewarded placement must use its own unit, target-bound SSV session, exact one-episode reward, and verified unlocked status.");
assert(ssv.includes('const DEFAULT_REWARDED_AD_UNIT_ID = "ca-app-pub-4497851143738030/8164219916"')
  && ssv.includes('const EPISODE_UNLOCK_AD_UNIT_ID = "ca-app-pub-4497851143738030/9389671677"')
  && ssv.includes("adUnit !== EPISODE_UNLOCK_AD_UNIT_ID")
  && !ssv.includes("ca-app-pub-4497851143738030/9184937369"),
  "Server-side coin rewards must use the Coins unit only; the exact Episode Unlock unit must be independently configured and rejected by the coin callback.");
assert(!html.includes("nexora_admob_config_v1") &&
  html.includes("state.admob.androidRewardedId = NEXORA_DEFAULT_CONFIG.admob.androidRewardedId;") &&
  html.includes("state.admob.androidInterstitialId = NEXORA_DEFAULT_CONFIG.admob.androidInterstitialId;") &&
  html.includes("state.admob.isTesting = false;"),
  "Stale local settings must not override the reviewed production ad placements or enable test mode in release.");
assert(html.includes("prepareRewardVideoAd") && html.includes("showRewardVideoAd"),
  "Rewarded ad prepare/show flow must remain connected.");
assert(html.includes("setupRewardedAdListeners") && html.includes("onRewardedVideoAdFailedToLoad") && html.includes("onRewardedVideoAdFailedToShow") && html.includes("onRewardedVideoAdReward") && html.includes("onRewardedVideoAdDismissed"),
  "Rewarded ad load/show failures must be captured from native AdMob events.");
assert(html.includes("Math.min(5000, 2000 + attempt * 250)") && html.includes("attempt < 24") && html.includes("for (let attempt = 0; attempt < 24; attempt++)"),
  "Reward verification must tolerate delayed Google SSV callbacks for up to 24 bounded polling attempts.");
assert(html.includes("getAdMobErrorText(nativeError)") && html.includes("nativeError.code"),
  "Rewarded ad failures must surface actionable native SDK diagnostics.");
assert(html.includes("interstitial_load_requested") && html.includes("interstitial_load_request_resolved") && html.includes("interstitial_load_request_failed"), "Interstitial native load request, resolution, and failure must be distinguishable in production diagnostics.");
assert(html.includes("interstitialAdImpression") && html.includes("interstitial_paid_event")
  && html.includes("onRewardedVideoAdImpression") && html.includes("rewarded_paid_event"),
  "Both interstitial and rewarded placements must report SDK paid-event callbacks separately from loaded/shown events.");

assert(html.includes("rewarded_load_requested") && html.includes("rewarded_load_request_resolved"), "Rewarded native load request and promise resolution must be distinguishable from SDK load events.");
assert(html.includes("rewarded_tap_preload_fallback") && html.includes("runtime.rewardedNativeLoadPromise"),
  "A failed background preload must fall back to a fresh session on explicit Watch taps without overlapping native loads.");
assert(html.includes("rewarded_session_requested") && html.includes("rewarded_session_ready")
  && html.includes("rewarded_listener_setup_started") && html.includes("rewarded_native_load_invocation_started"),
  "Rewarded preparation stages must be independently traceable when a Watch tap stops before native loading.");
assert(html.includes("await withAdMobTimeout(user.getIdToken(), 10000, 'Firebase account token')")
  && html.includes("await withAdMobTimeout(Promise.all([")
  && html.includes("25000, 'Rewarded preparation gate'"),
  "A stalled Firebase token or SDK/session preparation must release the Watch button within a bounded time instead of leaving the rewarded flow stuck.");
assert(html.includes("prepareInterstitial") && html.includes("showInterstitial"), "Interstitial ad prepare/show flow must remain connected.");
assert(!html.includes("|| !runtime.interstitialListenerEvents?.has('interstitialAdDismissed')") && !html.includes("|| !runtime.interstitialListenerEvents?.has('interstitialAdFailedToShow')"), "Optional interstitial listener registration must never gate a valid loaded ad from being shown.");
assert(html.includes("bounded presentation timeout below") && html.includes("runtime.interstitialTimeout"), "If Android drops an interstitial terminal callback, the bounded fallback must release the feed transition.");
const interstitialShowStart = html.indexOf("async function showInterstitialIfReady(");
const interstitialShowEnd = html.indexOf("function updateAdMobStatusBadges", interstitialShowStart);
const interstitialShowBlock = html.slice(interstitialShowStart, interstitialShowEnd);
assert(interstitialShowStart >= 0 && interstitialShowEnd > interstitialShowStart
  && interstitialShowBlock.includes("Promise.resolve(admob.showInterstitial()).catch")
  && interstitialShowBlock.includes("const shown = await result;")
  && !interstitialShowBlock.includes("await admob.showInterstitial()")
  && interstitialShowBlock.includes("finishInterstitialAd(false);")
  && interstitialShowBlock.includes("admob.showInterstitial({ adId: options.adId || runtime.interstitialReadyAdId })")
  && interstitialShowBlock.includes("}, 120000);"),
  "A hung or rejected native interstitial show promise must not block the terminal-event watchdog or feed recovery.");
assert(html.includes("void setupInterstitialAdListeners(admob).catch") && html.includes("void prepareInterstitialAd();") && html.includes("runtime.interstitialListenerSetupPromise") && html.includes("const results = await Promise.all(["), "Interstitial listener setup must be bounded and best-effort; it must never block the native interstitial load request.");
assert(html.includes("INTERSTITIAL_MIN_INTERVAL_MS = 0") && html.includes("INTERSTITIAL_MAX_PER_LOCAL_DAY = 8") && html.includes("recordFeedInterstitialShown()"), "Feed interstitials must honor every second completed swipe without a hidden two-minute cooldown, while retaining the daily cap.");
assert(html.includes("function canShowFeedInterstitial()") && html.includes("!canShowFeedInterstitial()"), "Feed interstitial presentation must respect frequency caps before opening.");
assert(html.includes("withAdMobTimeout(nativeLoad, 15000, 'Google feed interstitial load')") && html.includes("runtime.interstitialNativeLoadPromise"), "Interstitial native loading must time out visibly and prevent overlapping native SDK loads.");
assert(html.includes("SDK READY · AD NOT LOADED") && html.includes("REWARDED AD READY") && html.includes("Rewarded Ready"), "The profile must distinguish SDK initialization from an actually preloaded rewarded video.");
assert(html.includes("function scheduleRewardedPreloadRetry(user)") && html.includes("rewardedPreloadRetryAttempt") && html.includes("scheduleRewardedPreloadRetry(user);"), "Rewarded preload failures must recover automatically with bounded backoff instead of requiring another manual tap.");
assert(html.includes("await prepareRewardedAdWithRetry(admob, {")
  && html.includes("}, 15000);")
  && !html.includes("rewardedPreparationDeadline")
  && !html.includes("remainingPreparationMs"),
  "Consent/session latency must not consume the native Google rewarded-load timeout; the native load must retain its full bounded 15-second window.");

assert(html.includes("window.addEventListener('online'") && html.includes("document.addEventListener('visibilitychange'") && html.includes("preloadRewardedAdForUser(signedInUser)"), "Rewarded preload must be retried when connectivity returns or the app resumes.");
assert(html.includes("REWARDED AD LOADING") && html.includes("Rewarded Loading") && html.includes("Ad Not Loaded"), "The UI must distinguish a loaded rewarded video, an active preload, and an SDK-only state.");


assert(html.includes("function scheduleAdMobInitializationRetry()") && html.includes("admobRetryAttempt"),
  "AdMob startup must retry initialization failures without requiring a network or foreground event.");
const consentClassifierStart = html.indexOf("function isAdMobConsentConfigurationError(error)");
const consentClassifierEnd = html.indexOf("function isAdMobPublisherConfigurationError(error)", consentClassifierStart);
const consentClassifier = html.slice(consentClassifierStart, consentClassifierEnd);
assert(consentClassifierStart >= 0 && consentClassifierEnd > consentClassifierStart
  && !consentClassifier.includes("ump has not granted permission")
  && !consentClassifier.includes("consent form is unavailable")
  && !consentClassifier.includes("consent form not available"),
  "A generic UMP canRequestAds=false result or temporarily unavailable form must not be mislabeled as a permanent dashboard error.");
const initRetryStart = html.indexOf("function scheduleAdMobInitializationRetry()");
const initRetryEnd = html.indexOf("function ", initRetryStart + 10);
const initRetryBlock = html.slice(initRetryStart, initRetryEnd);
assert(initRetryBlock.includes("const delays = [1500, 3500, 8000, 16000, 30000, 60000]")
  && initRetryBlock.includes("Math.min(runtime.admobRetryAttempt + 1, delays.length - 1)")
  && !initRetryBlock.includes("runtime.admobRetryAttempt >= 5"),
  "Transient AdMob startup failures must keep retrying with a capped one-minute backoff rather than permanently stopping after five attempts.");

assert(html.includes("scheduleAdMobInitializationRetry();") && html.includes("void initCapacitorAdMobBridge();"),
  "AdMob startup retry must re-enter the full consent and initialization flow.");
assert(html.includes("native_plugin_unavailable") && html.includes("scheduleAdMobInitializationRetry();")
  && html.includes("Attach resume/network recovery before any early exit")
  && html.includes("runtime.admobLifecycleListenersAttached = true")
  && html.includes("document.addEventListener('visibilitychange'"),
  "A late Android Capacitor bridge/plugin registration must trigger bounded startup retry and recover on app resume/network return, even when the first startup probe cannot find the plugin.");
assert(capacitor.plugins?.SplashScreen?.launchShowDuration === 450,
  "Native logo splash must be brief before the animated in-app splash.");
assert(html.includes("minimumVisibleMs = 2500") && html.includes("setStartupProgress") && html.includes("Getting your dramas ready"), "Animated in-app progress splash must run for approximately 2.5 seconds.");
assert(html.includes("splashLogoBrief") && html.includes("splashGlowPulse") && html.includes("splash-orbit-reverse"),
  "In-app splash must have a quick logo entrance and continuous live glow/orbit motion.");


const consentFlowStart = html.indexOf("async function ensureAdMobReady()");
const consentFlowEnd = html.indexOf("function updateAdPrivacyOptionsEntryPoint", consentFlowStart);
const consentFlow = html.slice(consentFlowStart, consentFlowEnd);
assert(consentFlowStart >= 0 && consentFlowEnd > consentFlowStart
  && consentFlow.includes("admob.requestConsentInfo()")
  && consentFlow.includes("admob.showConsentForm()")
  && consentFlow.includes("state.admob.canRequestAds = Boolean(consent?.canRequestAds)")
  && consentFlow.indexOf("admob.requestConsentInfo()") < consentFlow.indexOf("admob.showConsentForm()")
  && consentFlow.indexOf("state.admob.canRequestAds = Boolean(consent?.canRequestAds)") < consentFlow.indexOf("admob.initialize()"),
  "UMP consent info and any required consent form must complete and canRequestAds must be true before SDK initialization.");
assert(html.includes("runtime.adInFlightStartedAt = Date.now()")
  && html.includes("runtime.adInFlightTimeout = window.setTimeout")
  && html.includes("function recoverStaleRewardedAdAttempt()")
  && html.includes("recoverStaleRewardedAdAttempt();")
  && html.includes("clearRewardedAdWatchdog();")
  && html.includes("Date.now() - startedAt < 210000"),
  "A rewarded attempt must release its UI lock after a bounded timeout and recheck the timeout after Android resumes.");
assert(html.includes("state.admob.lastInitError ? new Error(state.admob.lastInitError)")
  && html.includes("state.admob.lastAdError ? new Error(state.admob.lastAdError)")
  && html.includes("showToast('Rewarded ad failed'"),
  "The Watch failure toast must prefer the actual saved UMP/SDK initialization or ad-load error over a generic readiness message.");

console.log("PASS: AdMob dependency, explicit Capacitor plugin registration, consent gate, and production ad placements.");

// Regression coverage for the deep rewarded-ad lifecycle fix.
assert(html.includes("function isNexoraAdUnitId") && html.includes("function isNexoraAdAppId"), "Production ad unit and app publisher IDs must be validated.");
assert(html.includes("async function prepareRewardedAdWithRetry") && html.includes("attempt < 3"), "Transient rewarded-ad load failures must use bounded retries.");
assert(html.includes("function isAdMobConsentConfigurationError") && html.includes("Privacy & Messaging"), "Missing UMP consent messages must be diagnosed separately.");
assert(html.includes("void pullWalletAndUnlocksFromSupabase().catch") && html.includes("const [readyAdmob, session] = await withAdMobTimeout(Promise.all([") && !html.includes("const [walletReady, readyAdmob, session]"), "Wallet refresh must run in the background and must not block rewarded-ad presentation.");
assert(html.includes("await Promise.race([") && html.includes("controller.abort(), 12000") && html.includes("withAdMobTimeout(nativeLoad, timeoutMs, 'Google rewarded ad load')") && html.includes("}, 15000);") && !html.includes("rewardedPreparationDeadline") && !html.includes("remainingPreparationMs"), "Rewarded-ad initialization and secure-session creation must remain bounded, while the native Google load receives its own full 15-second timeout.");
assert(html.includes("async function preloadRewardedAdForUser(userOverride = null)") && html.includes("runtime.rewardedPreloadPromise") && html.includes("Secure rewarded ad preloaded for the signed-in account") && html.includes("ssv: { userId: session.userId, customData: session.customData }") && !html.includes("Google is still preparing your rewarded ad"), "Rewarded ads must preload after sign-in with a fresh account-bound SSV session and coalesce concurrent preload requests.");
assert(html.includes("Start account-bound rewarded preload as soon as Firebase restores") && html.includes("Do not wait for Firebase Realtime Database catalog synchronization") && html.includes("void preloadRewardedAdForUser(signedInUser);"), "Rewarded-ad warmup must start independently from catalog database synchronization, both after auth restoration and after AdMob SDK readiness.");
assert(html.includes("const REWARDED_AD_PRELOAD_ENABLED = false;")
  && html.includes("if (REWARDED_AD_PRELOAD_ENABLED && !runtime.rewardedPreload && !runtime.rewardedPreloadPromise)")
  && html.includes("if (REWARDED_AD_PRELOAD_ENABLED && signedInUser && !signedInUser.isAnonymous")
  && html.includes("if (REWARDED_AD_PRELOAD_ENABLED && !document.hidden && runtime.fbAuth?.currentUser")
  && html.includes("if (REWARDED_AD_PRELOAD_ENABLED) void preloadRewardedAdForUser(user);"),
  "Background rewarded preloads must remain disabled after live telemetry showed they time out and block explicit coin/unlock taps; user-initiated taps must start their own load.");
assert(html.includes('const pendingPreload = REWARDED_AD_PRELOAD_ENABLED && rewardPurpose === "coins" ? runtime.rewardedPreloadPromise : null;') && html.includes("withAdMobTimeout(\n                pendingPreload,\n                18000,\n                'Google rewarded ad preparation'") && html.includes("rewarded_tap_preload_fallback") && html.includes("runtime.rewardedNativeLoadPromise") && html.includes("Reusing the account-bound preloaded rewarded ad"), "A Watch tap must reuse a ready ad, join only the same account's preload, and safely start a fresh session after a failed preload without overlapping native loads.");
const preloadBlock = html.slice(html.indexOf("async function preloadRewardedAdForUser"), html.indexOf("function setRewardedAdButtonsBusy"));
assert(preloadBlock.includes("runtime.rewardedPreloadInFlight = true") && preloadBlock.includes("await setupRewardedAdListeners(admob)") && preloadBlock.includes("runtime.rewardedPreloadInFlight = false"), "Preload lifecycle listeners must remain attached through the native preload and be cleaned on account changes.");
assert(html.includes("(!runtime.adInFlight && !runtime.rewardedPreloadInFlight)") && html.includes("if (runtime.adInFlight) cancelActiveRewardedAd();"), "Closing an unrelated sheet must not tear down a valid idle rewarded-ad preload.");
assert(html.includes("querySelectorAll('.rewarded-ad-trigger')") && html.includes("runtime.rewardedTriggerElement") && html.includes("only show a loading label on the button the viewer actually tapped") && html.includes("setRewardedAdButtonsBusy(true, rewardPurpose === 'coins' ? 'Verifying +5…' : 'Verifying unlock…')") && html.includes("Every completed or failed attempt must release the visible button state"), "Rewarded-ad attempts must lock duplicate entry points but only show loading on the button actually tapped, and release all controls on completion/failure.");
assert(html.includes("runtime.rewardedPreloadUid") && html.includes("const activeUid = runtime.rewardedPreloadUid || null") && html.includes("return activePreload.then(() =>") && html.includes("return preloadRewardedAdForUser(user);"), "Account switches must queue the new account's rewarded preload behind the previous native load without reusing the previous account's SSV session.");
assert(html.includes("runtime.rewardedPreloadUid !== user.uid") && html.includes("A previous account’s Google ad request is still finishing") && !html.includes("Google rewarded ad retry"), "A Watch tap must not wait behind another account's preload or start a duplicate native request.");
assert(html.includes("const timedOut = /timed out after/i.test") && html.includes("if (timedOut || !isRetryableAdMobLoadError(lastError)"), "A timed-out native load must not start overlapping retries while its original Android request may still be pending.");
assert(html.includes("runtime.rewardedNativeLoadPromise") && html.includes("const nativeLoad = Promise.resolve().then(() => admob.prepareRewardVideoAd(options))") && html.includes("runtime.rewardedNativeLoadPromise === nativeLoad"), "A native rewarded load that outlives the JS timeout must remain locked across later taps and account changes until the Android SDK request itself settles.");
assert(html.includes("runtime.admobListenerGeneration") && html.includes("generation !== runtime.admobListenerGeneration") && html.includes("await handle.remove()") && html.includes("lateHandle.remove()"), "Late asynchronous Capacitor listener registrations must be detached after cancellation or timeout, preventing stale callbacks and listener leaks.");
assert(html.includes("attempt < 24") && html.includes("user.getIdToken(true)") && html.includes("statusResponse.status >= 500") && html.includes("statusResponse.status === 429"), "Reward status polling must tolerate delayed SSV callbacks, refresh an expired Firebase token once, and retry transient server/network failures.");
assert(html.includes("runtime.fbAuth?.currentUser?.uid !== user.uid") && html.includes("AbortSignal.timeout(10000)"), "Reward polling must stop on account changes and bound each status request so it cannot hang the wallet UI.");
assert(html.includes("let rewardRejected = false") && html.includes("Google did not verify this rewarded ad. No coins were added."), "Expired or uncredited server sessions must be reported as rejected, never displayed as pending or credited.");
assert(html.includes("function setRewardedAdButtonsBusy(busy, busyLabel = '')") && html.includes('id="rewarded-ad-button"') && html.includes("setRewardedAdButtonsBusy(true)") && html.includes("setRewardedAdButtonsBusy(false)") && html.includes("runtime.rewardedTriggerElement = null"), "The Earn Coins rewarded-ad button must show source-scoped loading state and recover after success, failure, or cancellation.");
assert(html.includes('id="rewarded-ad-button"') && !html.includes('id="watch-mission-ad-button"') && !html.includes("Watch Mission") && !html.includes("Watch a verified Google ad to earn"), "Earn Coins must expose only one Watch button; the separate Watch Mission UI must be fully removed.");
assert(html.includes("document.addEventListener('click'") && html.includes("event.target?.closest?.('.rewarded-ad-trigger')") && html.includes("void triggerRewardedAd(event, rewardOptions).catch") && html.includes("event.stopImmediatePropagation()") && html.includes("data-idle-label=") && !html.includes('onclick="event.stopPropagation(); triggerRewardedAd(event)"'), "Profile and locked-episode Watch buttons must route through the shared delegated handler, stop gesture bubbling, and surface rejected ad-start errors.");
assert(html.includes("body: JSON.stringify({ action: 'status', customData: session.customData })") && html.includes('statusPayload.status === "credited"') && html.includes('statusPayload.status === "unlocked"'), "Reward completion must be confirmed against the exact server-side AdMob session, not a local balance guess.");
assert(html.includes("wallet.dailyAdCount") && html.includes("state.verifiedAdCount"), "Daily and lifetime verified-ad progress must hydrate from the account wallet.");
assert(html.includes("shouldShowFeedAd") && html.includes("runtime.feedSwipeCount % 2 === 0") && html.includes("runtime.feedAdPending = true") && html.includes("function maybeShowPendingFeedInterstitial") && html.includes("feed-ad-loaded") && html.includes("feed-ad-prepared") && html.includes("if (shown) runtime.feedAdPending = false"), "Feed interstitials must trigger on every second completed swipe and retry the retained slot when Google finishes loading an ad.");
assert(html.includes("runtime.feedTransitionPending !== true") && html.includes("runtime.feedTransitionPending = false") && html.includes("Only present at the settled-slide boundary") && !html.includes("const activeVideo = document.getElementById('video-' + activeId);\n      if (activeVideo && !activeVideo.paused) activeVideo.pause();"), "A delayed interstitial must never interrupt an episode after playback has started; only show at a settled-slide transition.");
assert(html.includes("function resumeFeedAfterInterstitial(seriesId)") && html.includes("finishInterstitialAd(true)") && html.includes("runtime.interstitialWentBackground") && html.includes("}, 30000);"), "Returning from a full-screen ad must release the pending feed and resume the active video even if Android omits the dismissal callback.");
assert(html.includes("state.admob.initialized && state.admob.canRequestAds") && html.includes("? admob") && html.includes("Google SDK readiness") && html.includes("rewarded_sdk_ready_wait_completed") && html.includes("return true;"), "A tap must bypass redundant SDK/UMP initialization when Google is already initialized and permitted, return a primitive readiness result to Promise.all, and retain a bounded cold-start path.");
assert(html.includes("Episodes 1–3 are free. Unlock later episodes for 30 Coins, or watch a rewarded ad to earn 5 Coins.") && !html.includes("earn 10 Coins"), "Episode unlock copy must match the 30-coin price and five-coin reward.");
assert(html.includes("runtime.adInFlight = true;") && html.includes("if (runtime.adInFlight)"), "Rewarded-ad requests must lock before network work to prevent duplicate taps.");
assert(html.includes("String(session.userId) !== String(user.uid)") && html.includes("ssv: { userId: session.userId, customData: session.customData }"), "SSV reward sessions must remain bound to the authenticated user.");
assert(html.includes("+5 Bonus Coins") && html.includes("5 bonus coins were added"), "Rewarded ads must award exactly five coins in the viewer.");
assert(html.includes("Never expire • Earned via Watch &amp; Ads"), "Earned bonus coins must be labelled as permanent and earned through Watch & Ads.");
assert(html.includes("async function requestWatchEarn") && html.includes("function advanceWatchToEarnTimer(dt)") && html.includes("async function claimWteReward"), "Episode Watch-to-Earn must only advance during real active playback and claim through the server.");
assert(html.includes("const requestTimer = window.setTimeout(() => controller.abort(), 12000)") && html.includes("Watch-to-Earn service timed out. Please try again."), "Watch-to-Earn network calls must time out and release their in-flight UI state instead of spinning forever.");
assert(html.includes("const startingUid = runtime.fbAuth?.currentUser?.uid || ''") && html.includes("runtime.fbAuth?.currentUser?.uid !== startingUid"), "A late Watch-to-Earn start response must not attach an old account's session to a newly signed-in account.");
assert(html.includes("const session = runtime.wteSession") && html.includes("runtime.wteSession?.id !== session.id"), "A late Watch-to-Earn claim response must not overwrite another account's wallet state or clear its active session.");
assert(html.includes("const startingUid = runtime.fbAuth?.currentUser?.uid || ''") && html.includes("session.uid !== currentUid") && html.includes("runtime.fbAuth?.currentUser?.uid !== startingUid") && html.includes("result.earnedToday"), "Watch-to-Earn sessions and daily progress must stay bound to the active account.");
assert(!html.includes("Watch-to-Earn rewards are temporarily paused") && !html.includes("ringText.textContent = 'PAUSED'"), "The episode Watch-to-Earn timer and claim controls must not remain hard-disabled.");
const watchEarnMigration = fs.readFileSync("supabase/migrations/20261201052000_enable_server_watch_to_earn.sql", "utf8");
assert(watchEarnMigration.includes("nexora_start_watch_earn") && watchEarnMigration.includes("nexora_claim_watch_earn") && watchEarnMigration.includes("Asia/Manila") && watchEarnMigration.includes("interval '15 seconds'"), "Watch-to-Earn must be server-timed, account-bound, and daily-limited.");
assert(ssv.includes("ADMOB_KEY_CACHE_TTL_MS = 24 * 60 * 60 * 1000")
  && ssv.includes("getGoogleAdMobKeySet(true)")
  && ssv.includes("if (!matchingKeys.length && keySet.fromCache)"),
  "AdMob verifier keys must be cached for no more than 24 hours, concurrent fetches coalesced, and unknown cached key IDs refreshed once.");
const wallet = fs.readFileSync("supabase/functions/nexora-wallet/index.ts", "utf8");
const dailyLimitMigration = fs.readFileSync("supabase/migrations/20261130155647_enforce_admob_daily_reward_limit.sql", "utf8");
const idempotencyMigration = fs.readFileSync("supabase/migrations/20261130160011_fix_admob_daily_limit_callback_idempotency.sql", "utf8");
const accountScopeMigration = fs.readFileSync("supabase/migrations/20261130160145_scope_admob_duplicate_transaction_to_account.sql", "utf8");
const payments = fs.readFileSync("supabase/functions/nexora-payments/index.ts", "utf8");
assert(ssv.includes("const REWARD_AMOUNT = 5;") && ssv.includes("const EPISODE_UNLOCK_REWARD_AMOUNT = 1;") && ssv.includes('"5 coins"') && ssv.includes("async function getRewardStatus") && ssv.includes("dailyAdCount >= 5") && ssv.includes('body.action === "status"'), "AdMob SSV must verify the exact reward session and enforce five rewards per day.");
assert(ssv.includes('const ALLOWED_REWARD_ITEMS = new Set(["5 coins"])') && ssv.includes("rewardItemAllowed") && ssv.includes("rewardAmount === REWARD_AMOUNT"), "AdMob SSV must accept only the confirmed 5 Coins reward label and exact five-coin amount.");
assert(ssv.includes("AdMob callback received") && ssv.includes("hasCustomData") && ssv.includes("hasTransactionId"), "AdMob SSV must log safe callback-arrival diagnostics without exposing user IDs, nonces, or signatures.");
assert(ssv.includes("sameTransactionReplay") && ssv.includes("rewardSession.transaction_id === transactionId")
  && ssv.includes("consumed_at, transaction_id"),
  "A signed Google SSV callback retry must be idempotently accepted only when it matches the already-consumed session transaction.");
assert(ssv.includes('body.action === "watch_start"') && ssv.includes('body.action === "watch_claim"') && ssv.includes('nexora_start_watch_earn') && ssv.includes('nexora_claim_watch_earn'), "The authenticated AdMob endpoint must expose the secure episode Watch-to-Earn RPC actions.");
const watchHandlerStart = ssv.indexOf("const userId = await authenticate(req);");
const watchHandlerEnd = ssv.indexOf('return reply(400, { error: "Unsupported action." });', watchHandlerStart);
const watchHandler = ssv.slice(watchHandlerStart, watchHandlerEnd);
assert(watchHandler.indexOf('body.action === "watch_start"') >= 0 && watchHandler.indexOf('body.action === "watch_claim"') >= 0
  && watchHandler.indexOf('body.action === "prepare"') > watchHandler.indexOf('body.action === "watch_claim"'),
  "Episode Watch-to-Earn actions must be routed independently before the rewarded-ad prepare branch.");
assert(ssv.includes("const ALLOWED_AD_UNIT_IDS = [DEFAULT_REWARDED_AD_UNIT_ID]") && !ssv.includes("configuredAdUnitIds") && !ssv.includes("ADMOB_REWARDED_AD_UNIT_IDS"), "Only the confirmed live Coins rewarded unit may be allowlisted; stale environment entries must not re-enable retired ad units.");
assert(wallet.includes('client.rpc("nexora_get_ad_reward_progress"') && wallet.includes("...(progress || {})"), "Account wallet responses must include server-authoritative ad progress.");
assert(dailyLimitMigration.includes("Asia/Manila") && dailyLimitMigration.includes("coalesce(v_daily_count, 0) >= 5"), "Daily reward caps must reset on Philippines local midnight and be enforced in SQL.");
assert(idempotencyMigration.includes("v_session.transaction_id = p_transaction_id"), "Repeated callbacks rejected by the daily cap must remain idempotent.");
assert(accountScopeMigration.includes("where user_id = p_user_id and transaction_key"), "AdMob duplicate transaction checks must be scoped to the owning account.");
assert(payments.includes("PAYMENTS_DISABLED"), "Legacy payment endpoint must remain disabled for the ads-only wallet.");
assert(html.includes("function cancelActiveRewardedAd()") && html.includes("runtime.isSheetOpen = false;\n      syncWalletUI();"), "Canceling a rewarded ad must restore the Watch Ad button state.");
assert(!html.includes("Watch an ad or top up") && !html.includes("openCheckoutModal"), "Ads-only wallet UI must not retain payment/top-up navigation.");

// Rewarded lifecycle regressions: native terminal events must release show attempts; reward-earned event is mandatory; feed controls must not be interpreted as video gestures.
assert(html.includes("The rewarded ad was closed before the reward was earned.") && html.includes("onRewardedVideoAdFailedToShow"), "Pre-reward dismissal and failed-to-show events must reject the pending rewarded attempt.");
assert(html.includes("withAdMobTimeout(Promise.race([nativeShow, terminalEvent]), 120000") && html.includes("runtime.adTerminalResolve = null") && !html.includes("runtime.adTerminalResolve({ dismissed: true })"), "Rewarded show must wait for the native earned-reward result after successful completion, with a bounded presentation timeout.");
assert(html.includes("Optional rewarded listener unavailable") && html.includes("continuing with the plugin promise contract"), "Rewarded event listeners must be best-effort; plugin v8.2.0's show promise remains authoritative when a listener cannot register.");
assert(html.includes("const registrations = await Promise.all([") && html.includes("withAdMobTimeout(registration, 3000") && html.includes("runtime.admobListenerRegistrationCount"), "Rewarded listeners must register concurrently with bounded timeouts but remain optional to the native load/show promise flow.");
assert(html.includes("SDK READY · AD NOT LOADED") && html.includes("REWARDED AD READY") && html.includes("Rewarded Ready") && html.includes("Rewarded Loading") && html.includes("Ad Not Loaded"), "The status badge must distinguish SDK initialization, an active preload, and an actually loaded rewarded ad.");
assert(html.includes("Earned reward confirmed by native show promise") && html.includes("if (!earnedReward || !Number.isFinite(Number(earnedReward.amount))"), "A positive native showRewardVideoAd promise result must authorize SSV verification even if the optional earned event is missed.");
assert(html.includes("function isAdOrInteractiveGestureTarget(event)") && html.includes('[data-no-swipe="true"]') && html.includes("isAdOrInteractiveGestureTarget(event) || event.pointerType"), "Interactive controls and lock overlay must be excluded from video gesture handling.");
assert(html.includes('data-no-swipe="true"') && html.includes('data-reward-purpose="episode_unlock"') && html.includes('class="rewarded-ad-trigger w-full') && !html.includes('onclick="event.stopPropagation(); triggerRewardedAd(event)"'), "Lock overlay must route a non-gesture episode-unlock button through the shared delegated rewarded-ad listener.");


 // Regression coverage: native completion releases the foreground UI while
 // account-bound SSV verification continues independently.
const earnedBlockStart = html.indexOf("runtime.adRewardClaimed = true;");
const earnedBlockEnd = html.indexOf("let credited = false;", earnedBlockStart);
const earnedBlock = html.slice(earnedBlockStart, earnedBlockEnd);
assert(earnedBlock.includes("cleanupAdMobListeners()")
  && earnedBlock.includes("runtime.adInFlight = false")
  && earnedBlock.includes("setRewardedAdButtonsBusy(false)")
  && earnedBlock.includes("void preloadRewardedAdForUser(user)"),
  "After native reward completion, release the UI immediately and warm the next ad while SSV verification continues.");
const pollStart = html.indexOf("// SSV callbacks can arrive late.");
const pollEnd = html.indexOf("if (!credited && !dailyLimitReached && lastStatusError)", pollStart);
const pollBlock = html.slice(pollStart, pollEnd);
assert(pollBlock.includes("runtime.fbAuth?.currentUser?.uid !== user.uid")
  && pollBlock.includes("Never apply an old account's result to the newly active wallet")
  && !pollBlock.includes("runtime.adAttemptId !== adAttemptId")
  && !pollBlock.includes("cancelActiveRewardedAd()"),
  "Background SSV polling must remain bound to its original account, re-check identity after each network response, and never cancel or block a newer ad attempt.");
assert(html.includes("Background reward verification failed")
  && html.includes("runtime.adAttemptId !== adAttemptId"),
  "Late verification errors must not overwrite a newer ad attempt's UI or native listeners.");


assert(html.includes("withAdMobTimeout(\n                pendingPreload,\n                18000,\n                'Google rewarded ad preparation'") && html.includes("Google rewarded ad load") && html.includes("}, 15000);"),
  "Pending same-account preload waits must be bounded, and a cold native load must keep its independent 15-second timeout.");

assert(html.includes("function maybeShowPendingFeedInterstitial")
  && html.includes("void maybeShowPendingFeedInterstitial('feed-ad-loaded')")
  && html.includes("void maybeShowPendingFeedInterstitial('feed-ad-prepared')")
  && html.includes("feedAdRetryTimer")
  && html.includes("runtime.feedAdPending"),
  "A feed ad slot missed during a slow/no-fill load must retry when an interstitial becomes ready and after the cooldown expires.");
assert(html.includes("event.target?.closest?.('.rewarded-ad-trigger')")
  && !html.includes("onclick=" + String.raw`"event.stopPropagation(); triggerRewardedAd(event)"`)
  && html.includes("Route every rewarded-ad entry point through one module-safe delegated handler"),
  "Profile and episode Watch buttons must share the delegated ES-module-safe rewarded-ad handler without inline calls to module-scoped functions.");


assert(html.includes("function reportAdMobDiagnostic(event, error = null)")
  && html.includes("reportAdMobDiagnostic('sdk_init_failed', error)")
  && html.includes("reportAdMobDiagnostic('rewarded_load_failed', error)")
  && html.includes("reportAdMobDiagnostic('rewarded_shown')")
  && html.includes("reportAdMobDiagnostic('interstitial_shown')")
  && html.includes("reportAdMobDiagnostic('feed_interstitial_slot')"),
  "Viewer must report native Google AdMob initialization, load, show, and feed-trigger outcomes.");
assert(ssv.includes('"interstitial_paid_event"') && ssv.includes('"rewarded_paid_event"'),
  "The authenticated diagnostics endpoint must accept paid-event telemetry for both production ad placements.");
assert(ssv.includes("CLIENT_DIAGNOSTIC_EVENTS")
  && ssv.includes('body.action === "client_diagnostic"')
  && ssv.includes("Never log Firebase UIDs, names, emails, tokens, or ad payloads."),
  "The SSV endpoint must accept only allowlisted, authenticated AdMob diagnostics without recording personal identifiers.");

const emittedAdMobEvents = new Set([...html.matchAll(/reportAdMobDiagnostic\(\s*['"]([^'"]+)['"]/g)].map(match => match[1]));
const diagnosticAllowlistBlock = ssv.slice(ssv.indexOf("const CLIENT_DIAGNOSTIC_EVENTS"), ssv.indexOf("function handleClientDiagnostic"));
const acceptedAdMobEvents = new Set([...diagnosticAllowlistBlock.matchAll(/"([a-z0-9_]+)"/g)].map(match => match[1]));
const missingDiagnosticEvents = [...emittedAdMobEvents].filter(event => !acceptedAdMobEvents.has(event));
assert(missingDiagnosticEvents.length === 0,
  "Every client AdMob diagnostic event must be accepted by the authenticated SSV endpoint. Missing: " + missingDiagnosticEvents.join(", "));

const diagnosticSample = "Google rewarded ad preparation timed out after 18 seconds. Please try again.";
const diagnosticSanitized = diagnosticSample.replace(/[\r\n]+/g, " ").replace(/(authorization|token|apikey|customData|userId)\s*[:=]\s*[^,\s]+/gi, "$1=[redacted]");
assert(diagnosticSanitized === diagnosticSample, "Diagnostic sanitization must preserve ordinary r/n characters in native error messages.");
const diagnosticSecretSample = "token: abc123";
assert(diagnosticSecretSample.replace(/(authorization|token|apikey|customData|userId)\s*[:=]\s*[^,\s]+/gi, "$1=[redacted]") === "token=[redacted]", "Diagnostic sanitization must redact sensitive key/value fields.");
assert(html.includes(".replace(/[\\r\\n]+/g, ' ')") && !html.includes(".replace(/[\\\\r\\\\n]+/g, ' ')"), "Client diagnostics must normalize actual line breaks without stripping letters.");
assert(ssv.includes(".replace(/[\\r\\n]+/g, \" \")") && !ssv.includes(".replace(/[\\\\r\\\\n]+/g, \" \")"), "Server diagnostics must normalize actual line breaks without stripping letters.");


// Episode-unlock rewards are a separate SSV purpose and must never credit coins.
const episodeRewardMigration = fs.readFileSync("supabase/migrations/20261203100858_separate_admob_episode_unlock_rewards.sql", "utf8");
assert(episodeRewardMigration.includes("purpose in ('coins', 'episode_unlock')")
  && episodeRewardMigration.includes("series_id text")
  && episodeRewardMigration.includes("episode_number integer"),
  "Reward sessions must persist a distinct purpose and the exact target episode.");
assert(episodeRewardMigration.includes("drop constraint if exists nexora_ad_reward_sessions_unit_reward_check")
  && episodeRewardMigration.includes("ad_unit_id set default 'ca-app-pub-4497851143738030/8164219916'")
  && episodeRewardMigration.includes("ad_unit_id = 'ca-app-pub-4497851143738030/9389671677' and reward_amount = 1")
  && episodeRewardMigration.includes("revoke all on function public.nexora_credit_verified_ad_reward(text, text, text, integer, text)")
  && episodeRewardMigration.includes("from public, anon, authenticated, service_role"),
  "The migration must replace the legacy 5/20-only unit constraint, allow the exact one-unit Episode Unlock, switch the default to the new Coins unit, and revoke the retired five-argument RPC.");
assert(episodeRewardMigration.includes("v_session.purpose <> 'coins'")
  && episodeRewardMigration.includes("p_reward_amount <> 5")
  && episodeRewardMigration.includes("Asia/Manila")
  && episodeRewardMigration.includes("Verified AdMob rewarded ad"),
  "The profile reward must remain exactly +5 coins and retain its Philippines-local daily cap.");
assert(episodeRewardMigration.includes("nexora_unlock_episode_with_verified_ad")
  && episodeRewardMigration.includes("v_session.purpose <> 'episode_unlock'")
  && episodeRewardMigration.includes("v_session.ad_unit_id <> 'ca-app-pub-4497851143738030/9389671677'")
  && episodeRewardMigration.includes("v_session.reward_amount <> 1")
  && episodeRewardMigration.includes("p_reward_amount <> 1")
  && episodeRewardMigration.includes("insert into public.unlocked_episodes")
  && episodeRewardMigration.includes("'Verified AdMob episode unlock'"),
  "A verified episode reward must unlock only the episode bound to its one-time session and must not credit coins.");
assert(ssv.includes("const ALLOWED_AD_UNIT_IDS = [DEFAULT_REWARDED_AD_UNIT_ID]")
  && ssv.includes('const ALLOWED_REWARD_ITEMS = new Set(["5 coins"])')
  && ssv.includes('rewardItem.trim().toLowerCase() === "episode unlock"')
  && ssv.includes("purpose === \"episode_unlock\"")
  && ssv.includes("ad_unit_id: purpose === \"coins\" ? DEFAULT_REWARDED_AD_UNIT_ID : EPISODE_UNLOCK_AD_UNIT_ID")
  && ssv.includes("reward_amount: purpose === \"coins\" ? REWARD_AMOUNT : EPISODE_UNLOCK_REWARD_AMOUNT")
  && ssv.includes("rewardSession?.ad_unit_id === adUnit")
  && ssv.includes("Number(rewardSession?.reward_amount) === EPISODE_UNLOCK_REWARD_AMOUNT")
  && ssv.includes("adUnit === EPISODE_UNLOCK_AD_UNIT_ID")
  && ssv.includes("nexora_unlock_episode_with_verified_ad")
  && ssv.includes("nexora_credit_verified_ad_reward"),
  "SSV must route the exact episode-unlock ad unit to the episode entitlement RPC and the profile unit to the five-coin RPC.");
assert(ssv.includes("body.purpose || \"coins\"")
  && ssv.includes("body.seriesId")
  && ssv.includes("body.episodeNumber")
  && ssv.includes('status: entitlement ? "unlocked" : "not_credited"'),
  "The authenticated API must issue target-bound episode sessions and report the resulting account entitlement.");
