import fs from "node:fs";

const html = fs.readFileSync("www/index.html", "utf8");
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(html.includes("const APP_CURRENT_VERSION = 'v2.6.62';"), "Viewer version must match package version 2.6.62.");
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
assert(!html.includes("showInterstitialIfReady('feed-swipe'"),
  "Interstitial ads must not interrupt feed swipes.");
assert(html.includes("function scheduleInterstitialRetry") && html.includes("scheduleInterstitialRetry();"),
  "Interstitial preparation must retry after load failures and resume on connectivity/foreground changes.");
assert(html.includes("}, 2500);"), "The existing 2.5-second splash display must be preserved.");

console.log("PASS: bounded HLS memory, connection-aware metadata preloading, non-interruptive feed ads, and splash timing.");
