#!/usr/bin/env python3
from pathlib import Path
import json
import re
import xml.etree.ElementTree as ET

package_name = json.loads(Path("capacitor.config.json").read_text())["appId"]
java_dir = Path("android/app/src/main/java") / Path(*package_name.split("."))
plugin = (java_dir / "NexoraUpdaterPlugin.java").read_text()
receiver = (java_dir / "NexoraInstallStatusReceiver.java").read_text()
activity = (java_dir / "MainActivity.java").read_text()
manifest = Path("android/app/src/main/AndroidManifest.xml").read_text()
ET.parse("android/app/src/main/AndroidManifest.xml")

required = [
    "@CapacitorPlugin(name = \"NexoraUpdater\")",
    "void downloadAndInstall(PluginCall call)",
    "void getDownloadStatus(PluginCall call)",
    "void installDownloadedApk(PluginCall call)",
    "void checkInstallPermission(PluginCall call)",
    "void resetInstallLaunchState(PluginCall call)",
    "void minimizeApp(PluginCall call)",
    "void exitApp(PluginCall call)",
    "MessageDigest.getInstance(\"SHA-256\")",
    "PackageInstaller.SessionParams.MODE_FULL_INSTALL",
    "session.commit(pending.getIntentSender())",
    "public void load()",
    "PREF_STATUS",
    "PREF_BYTES",
    "previous update download was interrupted",
    "release-assets.githubusercontent.com",
]
for item in required:
    if item not in plugin:
        raise SystemExit(f"Native updater validation failed: missing {item}")
if "registerPlugin(NexoraUpdaterPlugin.class)" not in activity:
    raise SystemExit("Native updater is not registered by MainActivity.")
if "android.permission.REQUEST_INSTALL_PACKAGES" not in manifest or "NexoraInstallStatusReceiver" not in manifest:
    raise SystemExit("Native updater manifest permission/receiver registration is missing.")
if "STATUS_PENDING_USER_ACTION" not in receiver or "startActivity(confirmation)" not in receiver:
    raise SystemExit("PackageInstaller user-confirmation receiver is incomplete.")
if not re.search(r"android:exported=\"false\"", manifest):
    raise SystemExit("Installer status receiver must not be exported.")
print("PASS: Native updater registration, HTTPS release validation, SHA-256 verification, PackageInstaller handoff, and manifest security.")
