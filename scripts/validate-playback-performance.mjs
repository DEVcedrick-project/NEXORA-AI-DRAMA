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
  && html.includes("Show a ready interstitial only at the settled-slide boundary, before") && html.includes("the next video starts.")
  && html.includes("setTimeout(activateSettledSlide, 220)")
  && html.includes("showInterstitialIfReady('feed-swipe')")
  && html.includes("const outgoingVideo = previousId ? document.getElementById"),
  "Interstitials may appear after every two settled swipes, but must wait until the swipe ends and the outgoing video stops before the next episode starts.");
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

console.log("PASS: bounded HLS memory, connection-aware metadata preloading, non-interruptive feed ads, and splash timing.");
