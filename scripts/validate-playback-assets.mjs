import fs from "node:fs";

const html = fs.readFileSync("www/index.html", "utf8");
const bundlePath = "www/vendor/hls.min.js";

// Accept both root-relative and project-relative local asset paths. GitHub
// Pages project sites require the latter, while a root-hosted APK/web build may
// use the former. Both must resolve to the same bundled vendor asset.
if (!/<script\\b[^>]*\\bsrc=["']\\/?vendor\\/hls\\.min\\.js["'][^>]*>\\s*<\\/script>/i.test(html)) {
  throw new Error("The app must load HLS.js from its bundled local asset (vendor/hls.min.js).");
}
if (/https:\/\/cdn\.jsdelivr\.net\/npm\/hls\.js/i.test(html)) {
  throw new Error("An external HLS.js CDN dependency remains in the app shell.");
}
if (!fs.existsSync(bundlePath)) {
  throw new Error("The local HLS.js bundle was not generated before Android sync.");
}
const bundle = fs.statSync(bundlePath);
if (!bundle.isFile() || bundle.size < 100_000) {
  throw new Error(`The local HLS.js bundle is missing or incomplete (${bundle.size} bytes).`);
}
if (!html.includes("window.Hls") || !html.includes("Hls.Events.MANIFEST_PARSED")) {
  throw new Error("The player no longer exposes the HLS.js playback integration expected by the app.");
}
console.log(`PASS: local HLS.js bundle exists (${bundle.size} bytes); player no longer requires the HLS CDN.`);
