import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { execFileSync } from "node:child_process";

// Studio is not part of the public viewer. Keep these markers broad enough to
const forbidden = /nexora[\s._/-]*studio|studio[\s._/-]*(?:v\d+|admin|management|html|js|css)|(?:^|[\\/])studio(?:[\\/._-]|$)|com\.example\.studio/i;
const forbidden = /nexora[\\s._/-]*studio|studio[\\s._/-]*(?:v\\d+|admin|management|html|js|css)|(?:^|[\\\\/])studio(?:[\\\\/._-]|$)|com\\.example\\.studio/i;
const scannedExtensions = new Set([
  ".html", ".htm", ".js", ".mjs", ".css", ".json", ".xml", ".txt",
  ".properties", ".gradle", ".java", ".kt", ".pro", ".md", ".dex"
]);

function assertClean(label, value) {
  assert(!forbidden.test(value), `Studio reference found in ${label}`);
}

function walk(root) {
  if (!existsSync(root)) return [];
  const files = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    assertClean(`packaged path ${path}`, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

// Prove the detector rejects common UI, route, module and native-resource forms.
for (const marker of [
  "NEXORA STUDIO", "Studio V3", "studio-admin", "studio.html",
  "studio-management.js", "com.example.studio"
]) {
  assert(forbidden.test(marker), `Regression detector missed marker: ${marker}`);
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
    assertClean(relative(process.cwd(), path), readFileSync(path, "utf8"));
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
  assertClean(`APK entry ${entry}`, entry);
  const ext = entry.slice(entry.lastIndexOf(".")).toLowerCase();
  if (!scannedExtensions.has(ext)) continue;
  const bytes = execFileSync("unzip", ["-p", apk, entry], { maxBuffer: 64 * 1024 * 1024 });
  assertClean(`APK content ${entry}`, bytes.toString("latin1"));
  apkFiles++;
}

assert(entries.includes("AndroidManifest.xml"), "APK is missing AndroidManifest.xml.");
assert(entries.some((entry) => /^classes(?:\\d+)?\\.dex$/.test(entry)), "APK is missing DEX bytecode.");
console.log(`PASS: no Studio paths or content found in ${sourceFiles} source/generated files and ${apkFiles} APK entries (${entries.length} total archive entries).`);
