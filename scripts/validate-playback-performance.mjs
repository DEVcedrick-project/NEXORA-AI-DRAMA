import fs from "node:fs";

const html = fs.readFileSync("www/index.html", "utf8");
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const packageVersion = JSON.parse(fs.readFileSync("package.json", "utf8")).version;
assert(html.includes(`const APP_CURRENT_VERSION = 'v${packageVersion}';`), `Viewer version must match package.json version v${packageVersion}.`);
assert(html.includes('id="next-ep-preloader-video" class="hidden" playsinline muted preload="metadata"'),
  "Hidden next-episode video must use metadata-only preload by default.");
assert(html.includes("if (pct >= 70)"), "Next-episode preloading must wait until most of the current episode has played.");
assert(html.includes("connection?.saveData") && html.includes("effectiveType === '2g'"),
  "Preloading must respect Data Saver and constrained mobile networks.");
assert(html.includes("maxBufferLength: 8") && html.includes("maxMaxBufferLength: 12")
  && html.includes("maxBufferSize: 24 * 1024 * 1024") && html.includes("backBufferLength: 8"),
  "Active HLS playback must use bounded forward and back buffers.");
assert(html.includes("maxBufferLength: 3") && html.includes("maxBufferSize: 5 * 1024 * 1024"),
  "The hidden preloader must use a small bounded HLS buffer.");
assert(html.includes("runtime.preloaderHls?.stopLoad()"),
  "The hidden HLS preloader must stop fetching after its first warm fragment.");
assert(html.includes("const shouldShowFeedAd = runtime.feedSwipeCount > 0 && runtime.feedSwipeCount % 2 === 0")
  && html.includes("runtime.feedAdPending = true")
  && html.includes("runtime.feedAdPending && runtime.interstitialReady")
  && html.includes("if (shown) runtime.feedAdPending = false")
  && html.includes("A no-fill or late preload must not silently consume the two-swipe")
  && html.includes("setTimeout(activateSettledSlide, 220)")
  && html.includes("showInterstitialIfReady('feed-swipe')")
  && html.includes("const outgoingVideo = previousId ? document.getElementById")
  && html.includes("if (outgoingVideo && !outgoingVideo.paused) outgoingVideo.pause();"),
  "Interstitials must retain each second-swipe ad slot across no-fill periods and show only at a settled boundary after pausing the outgoing video.");
assert(html.includes("function scheduleInterstitialRetry") && html.includes("scheduleInterstitialRetry();"),
  "Interstitial preparation must retry after load failures and resume on connectivity/foreground changes.");
assert(html.includes("minimumVisibleMs = 2500") && html.includes("setStartupProgress") && html.includes("Getting your dramas ready") && html.includes("splashLogoBrief"), "The brief logo handoff and animated progress splash must run for about 2.5 seconds.");
assert(html.includes("NEXORA PREMIERE") && html.includes("discover-featured-preview"),
  "Discover must render a premium featured drama banner with an actual published episode preview.");
assert(html.includes("new IntersectionObserver") && html.includes("connection?.saveData")
  && html.includes("video.currentTime >= 12"),
  "Featured video previews must be visibility-triggered, Data Saver-aware and capped at twelve seconds.");
assert(html.includes("function stopDiscoverFeaturedPreview") && html.includes("runtime.discoverPreviewHls.destroy()"),
  "Featured preview media and HLS resources must be cleaned up.");

assert(entryIncludesAppPlugin(), "Native back handling must use the registered Capacitor App plugin.");
function entryIncludesAppPlugin() {
  const entry = fs.readFileSync("scripts/native-plugins-entry.js", "utf8");
  return entry.includes('export { App } from "@capacitor/app";');
}
assert(html.includes("async function initNativeBackButton()") && html.includes("App.addListener('backButton'"), "Android hardware back must have an explicit Capacitor listener.");
assert(html.includes("if (runtime.isSheetOpen) {") && html.includes("closeAllSheets();") && html.includes("runtime.isSheetOpen)"), "Android back must close active sheets and safely cancel modal/rewarded-ad UI before navigation.");
assert(html.includes("if (state.activeMainTab !== 'foryou')") && html.includes("switchMainTab('foryou')"), "Android back from secondary tabs must return to the main feed.");
assert(html.includes("if (canGoBack)") && html.includes("window.history.back()") && html.includes("App.exitApp()"), "Android back must respect WebView history and exit cleanly from the root feed.");
assert(html.includes("void initNativeBackButton().catch(error => recordRuntimeError('native-back-button', error))"), "Native back listener initialization must be non-blocking and report failures without trapping app startup.");

console.log("PASS: bounded HLS memory, connection-aware metadata preloading, non-interruptive feed ads, and splash timing.");

const lockedEpisodeStart = html.indexOf("if (!unlocked) {", html.indexOf("function mountActiveEpisodeMedia"));
const lockedEpisodeEnd = html.indexOf("if (!streamUrl) {", lockedEpisodeStart);
const lockedEpisodeBlock = html.slice(lockedEpisodeStart, lockedEpisodeEnd);
assert(lockedEpisodeStart >= 0 && lockedEpisodeEnd > lockedEpisodeStart
  && lockedEpisodeBlock.includes("mode: 'EPISODE LOCKED'")
  && lockedEpisodeBlock.includes("updateStreamHudBadges('EPISODE LOCKED')")
  && !lockedEpisodeBlock.includes("fallbackToCanvasStage")
  && lockedEpisodeBlock.includes("void preloadRewardedAdForUser"),
  "Locked episodes must remain in a locked catalog state, never display STREAM ERROR, and preload a rewarded ad for the active signed-in viewer.");
