import test from "node:test";
import assert from "node:assert/strict";
import { normalizeNexoraUpdateManifest, compareNexoraVersions } from "../www/update-manifest.mjs";

const hash = "a".repeat(64);
const valid = {
  version: "2.7.3",
  title: "NEXORA AI DRAMA v2.7.3",
  notes: "Update reliability fixes.",
  sha256: hash,
  downloadUrl: "https://github.com/DEVcedrick-project/NEXORA-AI-DRAMA/releases/download/v2.7.3/NEXORA-AI-DRAMA-release.apk"
};

test("accepts the exact official versioned NEXORA APK release", () => {
  const result = normalizeNexoraUpdateManifest(valid);
  assert.equal(result.version, "v2.7.3");
  assert.equal(result.packageName, "com.devcedrick.nexoraaidrama");
  assert.equal(result.sha256, hash);
});

test("normalizes a version with a leading v", () => {
  assert.equal(normalizeNexoraUpdateManifest({ ...valid, version: "v2.7.3" }).version, "v2.7.3");
});

test("rejects external hosts, wrong package paths, URL decorations and non-HTTPS links", () => {
  for (const downloadUrl of [
    "https://evil.example/NEXORA-AI-DRAMA-release.apk",
    valid.downloadUrl.replace("v2.7.3", "v2.7.2"),
    valid.downloadUrl.replace("NEXORA-AI-DRAMA-release.apk", "other.apk"),
    valid.downloadUrl + "?mirror=1",
    valid.downloadUrl.replace("https://", "http://"),
    valid.downloadUrl.replace("github.com", "github.com.evil.example")
  ]) assert.throws(() => normalizeNexoraUpdateManifest({ ...valid, downloadUrl }));
});

test("rejects malformed versions, checksums and manifest objects", () => {
  assert.throws(() => normalizeNexoraUpdateManifest({ ...valid, version: "latest" }));
  assert.throws(() => normalizeNexoraUpdateManifest({ ...valid, sha256: "bad" }));
  assert.throws(() => normalizeNexoraUpdateManifest(null));
});

test("compares semantic versions numerically", () => {
  assert.equal(compareNexoraVersions("v2.7.10", "2.7.9"), 1);
  assert.equal(compareNexoraVersions("2.8.0", "2.7.99"), 1);
  assert.equal(compareNexoraVersions("2.7.2", "v2.7.2"), 0);
  assert.throws(() => compareNexoraVersions("latest", "2.7.2"));
});
