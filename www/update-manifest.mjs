const APP_PACKAGE = "com.devcedrick.nexoraaidrama";
const RELEASE_REPOSITORY = "DEVcedrick-project/NEXORA-AI-DRAMA";

export function compareNexoraVersions(left, right) {
  const parse = (value) => {
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value ?? "").trim());
    return match ? match.slice(1).map(Number) : null;
  };
  const a = parse(left);
  const b = parse(right);
  if (!a || !b) throw new TypeError("NEXORA versions must use MAJOR.MINOR.PATCH.");
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

export function normalizeNexoraUpdateManifest(manifest) {
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new TypeError("The official update manifest is not a valid object.");
  }
  const rawVersion = String(manifest.version ?? "").trim();
  if (!/^v?\d+\.\d+\.\d+$/.test(rawVersion)) {
    throw new TypeError("The official update manifest has an invalid version.");
  }
  const version = rawVersion.startsWith("v") ? rawVersion : "v" + rawVersion;
  const downloadUrl = String(manifest.downloadUrl ?? "").trim();
  let parsedUrl;
  try { parsedUrl = new URL(downloadUrl); }
  catch { throw new TypeError("The official update manifest has an invalid download URL."); }

  const expectedPath = "/" + RELEASE_REPOSITORY + "/releases/download/" + version + "/NEXORA-AI-DRAMA-release.apk";
  if (parsedUrl.protocol !== "https:" ||
      parsedUrl.hostname !== "github.com" ||
      parsedUrl.username || parsedUrl.password || parsedUrl.port ||
      parsedUrl.pathname !== expectedPath || parsedUrl.search || parsedUrl.hash) {
    throw new TypeError("The update URL does not point to this exact official NEXORA release APK.");
  }

  const sha256 = String(manifest.sha256 ?? "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(sha256)) {
    throw new TypeError("The official update manifest has an invalid APK SHA-256 checksum.");
  }
  return {
    version,
    title: String(manifest.title || ("NEXORA AI DRAMA " + version)).slice(0, 120),
    notes: String(manifest.notes || "Performance improvements and fixes.").slice(0, 1000),
    downloadUrl,
    sha256,
    packageName: APP_PACKAGE
  };
}
