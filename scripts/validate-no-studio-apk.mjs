import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";

// Keep the public viewer free of Studio product branding and modules. Avoid
// treating generic "studio" words inside bundled third-party SDKs as app code.
const forbiddenText = /nexora[\s._/-]*studio|studio[\s._/-]*(?:v\d+|admin|management|html|js|css)|com\.example\.studio/i;
const forbiddenPath = /(?:^|[\\/])studio(?:[\\/._-]|$)|nexora[\s._/-]*studio|com\.example\.studio/i;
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
    const normalized = relative(process.cwd(), path).replaceAll("\\", "/");
    // Third-party SDK bundles are not app-owned UI/modules; still scan their
    // archive paths, but do not match generic SDK documentation strings.
    if (!normalized.split("/").includes("vendor")) {
      assertClean(normalized, readFileSync(path, "utf8"));
    }
    sourceFiles++;
  }
}

const apk = process.argv[2];
assert(apk && existsSync(apk), "Pass the built APK path as the first argument.");
const entries = execFileSync("unzip", ["-Z1", apk], { encoding: "utf8" })
  .split(/\r?\n/).filter(Boolean);
assert(entries.length > 0, "APK archive is empty.");
let apkFiles = 0;
for (const entry of entries) {
  assertClean("APK entry " + entry, entry, forbiddenPath);
  const ext = entry.slice(entry.lastIndexOf(".")).toLowerCase();
  if (!scannedExtensions.has(ext)) continue;
  // DEX/native binaries and vendor bundles can contain arbitrary SDK text.
  // Inspect app-readable text assets; archive paths are checked for every entry.
  if (entry.includes("/vendor/") || /^classes(?:\d+)?\.dex$/.test(entry)) continue;
  const bytes = execFileSync("unzip", ["-p", apk, entry], { maxBuffer: 64 * 1024 * 1024 });
  assertClean("APK content " + entry, bytes.toString("latin1"));
  apkFiles++;
}

assert(entries.includes("AndroidManifest.xml"), "APK is missing AndroidManifest.xml.");
assert(entries.some((entry) => /^classes(?:\d+)?\.dex$/.test(entry)), "APK is missing DEX bytecode.");
console.log("PASS: no Studio paths or branded content found in " + sourceFiles + " source/generated files and " + apkFiles + " APK text entries (" + entries.length + " total archive entries).");
