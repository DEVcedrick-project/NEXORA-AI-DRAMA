import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";

// Match product-specific names and module identifiers, not generic uses of
// the word "studio" in third-party SDK documentation.
const forbiddenText = /nexora[\\s._/-]*studio|studio[\\s._/-]*(?:v\\d+|admin|management|html|js|css)|com\\.example\\.studio/i;
const forbiddenPath = /(?:^|[\\\\/])studio(?:[\\\\/._-]|$)|nexora[\\s._/-]*studio|com\\.example\\.studio/i;
const scannedExtensions = new Set([
  ".html", ".htm", ".js", ".mjs", ".css", ".json", ".xml", ".txt",
  ".properties", ".gradle", ".java", ".kt", ".pro", ".md", ".dex"
]);

function assertClean(label, value, pattern = forbiddenText) {
  assert(!pattern.test(value), "Studio reference found in " + label);
}

function walk(root) {
  if (!existsSync(root)) return [];
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    assertClean("packaged path " + path, entry.name, forbiddenPath);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

// Prove that app-specific Studio labels, routes and module names are rejected.
for (const marker of [
  "NEXORA STUDIO", "Studio V3", "studio-admin", "studio.html",
  "studio-management.js", "com.example.studio"
]) {
  assert(forbiddenText.test(marker), "Regression detector missed marker: " + marker);
}

const sourceRoots = [
  "www",
  "android/app/src/main/assets/public",
  "android/app/src/main/java",
  "android/app/src/main/res"
];
let sourceFiles = 0;
for (const root of sourceRoots) {
  for (const path of walk(root)) {
    const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
    if (!scannedExtensions.has(ext)) continue;
    const normalized = relative(process.cwd(), path).replaceAll("\\\\", "/");
    // Apply the product-specific detector to vendor bundles too. The matcher
    // deliberately avoids generic "studio" terms that caused the old false positive.
    assertClean(normalized, readFileSync(path, "utf8"));
    sourceFiles++;
  }
}

const apk = process.argv[2];
assert(apk && existsSync(apk), "Pass the built APK path as the first argument.");
const entries = execFileSync("unzip", ["-Z1", apk], { encoding: "utf8" })
  .split(/\\r?\\n/).filter(Boolean);
assert(entries.length > 0, "APK archive is empty.");
let apkFiles = 0;
let dexFiles = 0;
for (const entry of entries) {
  assertClean("APK entry " + entry, entry, forbiddenPath);
  const ext = entry.slice(entry.lastIndexOf(".")).toLowerCase();
  if (!scannedExtensions.has(ext)) continue;
  // Scan DEX bytecode as raw Latin-1 so embedded class/string constants are
  // checked, not just readable assets. Also inspect bundled vendor JS.
  const bytes = execFileSync("unzip", ["-p", apk, entry], { maxBuffer: 64 * 1024 * 1024 });
  assertClean("APK content " + entry, bytes.toString("latin1"));
  if (/^classes(?:\\d+)?\\.dex$/.test(entry)) dexFiles++;
  apkFiles++;
}

assert(entries.includes("AndroidManifest.xml"), "APK is missing AndroidManifest.xml.");
assert(dexFiles > 0, "APK is missing DEX bytecode.");
console.log("PASS: no Studio paths or branded content found in " + sourceFiles + " source/generated files and " + apkFiles + " APK text/DEX entries (" + entries.length + " total archive entries).");
