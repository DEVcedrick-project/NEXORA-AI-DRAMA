#!/usr/bin/env python3
from pathlib import Path
import re

manifest = Path("android/app/src/main/AndroidManifest.xml")
if not manifest.is_file():
    raise SystemExit("Android manifest not found; Capacitor project generation must run first.")

xml = manifest.read_text(encoding="utf-8")
activity = re.search(r'<activity\\b[^>]*android:name="[^"]*MainActivity"[^>]*>', xml)
if not activity:
    raise SystemExit("Could not locate the Capacitor MainActivity declaration.")
closing = xml.find("</activity>", activity.end())
if closing < 0:
    raise SystemExit("Could not locate the MainActivity closing tag.")

filters = {
    "episode": """
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="nexora" android:host="episode" />
            </intent-filter>
""",
    "update": """
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="nexora" android:host="update" />
            </intent-filter>
"""
}
for host, intent_filter in filters.items():
    if f'android:scheme="nexora" android:host="{host}"' not in xml:
        closing = xml.find("</activity>", activity.end())
        xml = xml[:closing] + intent_filter + xml[closing:]
manifest.write_text(xml, encoding="utf-8")
for host in filters:
    assert f'android:scheme="nexora" android:host="{host}"' in xml
print("Installed nexora://episode and nexora://update Android intent filters.")
