#!/usr/bin/env python3
from pathlib import Path
import json
import re
import xml.etree.ElementTree as ET

root = Path("android")
config = json.loads(Path("capacitor.config.json").read_text(encoding="utf-8"))
package_name = config.get("appId", "")
if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+", package_name):
    raise SystemExit("Invalid Capacitor appId; cannot install the native updater safely.")

java_dir = root / "app" / "src" / "main" / "java" / Path(*package_name.split("."))
java_dir.mkdir(parents=True, exist_ok=True)
for filename in ("NexoraUpdaterPlugin.java", "NexoraInstallStatusReceiver.java"):
    source = Path("scripts/native") / filename
    if not source.is_file():
        raise SystemExit(f"Native updater source is missing: {source}")
    content = source.read_text(encoding="utf-8")
    if f"package {package_name};" not in content:
        raise SystemExit(f"{filename} package does not match {package_name}.")
    (java_dir / filename).write_text(content, encoding="utf-8")

activity = java_dir / "MainActivity.java"
if not activity.is_file():
    raise SystemExit(f"Capacitor MainActivity not found: {activity}")
source = activity.read_text(encoding="utf-8")
if "extends BridgeActivity" not in source:
    raise SystemExit("MainActivity is not a Capacitor BridgeActivity.")
if "registerPlugin(NexoraUpdaterPlugin.class)" not in source:
    if "import android.os.Bundle;" not in source:
        source = source.replace("import com.getcapacitor.BridgeActivity;", "import android.os.Bundle;\nimport com.getcapacitor.BridgeActivity;")
    if re.search(r"public\s+void\s+onCreate\s*\(", source):
        source, count = re.subn(
            r"(public\s+void\s+onCreate\s*\([^)]*\)\s*\{)",
            r"\1\n        registerPlugin(NexoraUpdaterPlugin.class);",
            source,
            count=1,
        )
        if count != 1:
            raise SystemExit("Could not register NexoraUpdaterPlugin in MainActivity.onCreate.")
    else:
        class_close = source.rfind("}")
        if class_close < 0:
            raise SystemExit("Could not locate MainActivity class closing brace.")
        method = """
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NexoraUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }
"""
        source = source[:class_close] + method + source[class_close:]
    activity.write_text(source, encoding="utf-8")

manifest = root / "app" / "src" / "main" / "AndroidManifest.xml"
if not manifest.is_file():
    raise SystemExit("AndroidManifest.xml not found after Capacitor project generation.")
xml = manifest.read_text(encoding="utf-8")
permission = '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'
if "android.permission.REQUEST_INSTALL_PACKAGES" not in xml:
    match = re.search(r"<application\b", xml)
    if not match:
        raise SystemExit("Could not locate Android application element.")
    xml = xml[:match.start()] + "    " + permission + "\n    " + xml[match.start():]

receiver = f'<receiver android:name="{package_name}.NexoraInstallStatusReceiver" android:enabled="true" android:exported="false" />'
if "NexoraInstallStatusReceiver" not in xml:
    closing = xml.rfind("</application>")
    if closing < 0:
        raise SystemExit("Could not locate application closing tag.")
    xml = xml[:closing] + "        " + receiver + "\n    " + xml[closing:]
manifest.write_text(xml, encoding="utf-8")

ET.parse(manifest)
assert "android.permission.REQUEST_INSTALL_PACKAGES" in manifest.read_text(encoding="utf-8")
assert "NexoraInstallStatusReceiver" in manifest.read_text(encoding="utf-8")
assert "registerPlugin(NexoraUpdaterPlugin.class)" in activity.read_text(encoding="utf-8")
print("Installed and registered the native NEXORA updater, verified-install receiver, and package-install permission.")
