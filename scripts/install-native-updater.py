from pathlib import Path
import re, shutil

package_dir = Path("android/app/src/main/java/com/devcedrick/nexoraaidrama")
package_dir.mkdir(parents=True, exist_ok=True)
shutil.copy2(Path("scripts/android") / "NexoraUpdaterPlugin.java", package_dir / "NexoraUpdaterPlugin.java")

manifest = Path("android/app/src/main/AndroidManifest.xml")
xml = manifest.read_text()
for permission in (
    "android.permission.REQUEST_INSTALL_PACKAGES",
    "android.permission.POST_NOTIFICATIONS",
):
    if permission not in xml:
        xml = xml.replace("<application", f'    <uses-permission android:name="{permission}" />\n    <application', 1)

provider_name = "androidx.core.content.FileProvider"
provider_authority = "nexora-updater.fileprovider"
if provider_authority not in xml:
    provider = """
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${applicationId}.nexora-updater.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/nexora_updater_file_paths" />
        </provider>
"""
    if "</application>" not in xml:
        raise SystemExit("Android manifest has no application closing tag")
    xml = xml.replace("</application>", provider + "    </application>", 1)
if provider_name not in xml or provider_authority not in xml:
    raise SystemExit("Could not register the private APK FileProvider")

receiver_decl = """
        <receiver
            android:name=".NexoraInstallStatusReceiver"
            android:exported="false" />
"""
if "NexoraInstallStatusReceiver" not in xml:
    xml = xml.replace("</application>", receiver_decl + "    </application>", 1)
manifest.write_text(xml)

receiver = package_dir / "NexoraInstallStatusReceiver.java"
receiver.write_text("""package com.devcedrick.nexoraaidrama;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

public class NexoraInstallStatusReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmation = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmation != null) {
                confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(confirmation);
            } else {
                Toast.makeText(context, "Android could not show the update confirmation.", Toast.LENGTH_LONG).show();
            }
            return;
        }
        SharedPreferences prefs = context.getSharedPreferences("nexora_native_updater", Context.MODE_PRIVATE);
        // The system installer has finished (success or failure). Remove any
        // retained fallback/partial APKs and reset the single update slot.
        String apkPath = prefs.getString("apk_path", "");
        if (apkPath != null && !apkPath.isEmpty()) {
            java.io.File apk = new java.io.File(apkPath);
            if (apk.isFile()) apk.delete();
        }
        java.io.File updateDir = context.getExternalFilesDir(null);
        if (updateDir != null && updateDir.isDirectory()) {
            java.io.File partial = new java.io.File(updateDir, "NEXORA-AI-DRAMA-update.apk.part");
            if (partial.isFile()) partial.delete();
        }
        prefs.edit().putString("apk_path", "").putBoolean("install_launched", false)
                .putString("status", status == PackageInstaller.STATUS_SUCCESS ? "installed" : "failed")
                .apply();
        if (status == PackageInstaller.STATUS_SUCCESS) {
            Toast.makeText(context, "NEXORA AI DRAMA update installed. Reopen the app.", Toast.LENGTH_LONG).show();
        } else {
            String detail = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
            String message = "Android could not install this update";
            if (detail != null && !detail.trim().isEmpty()) message += ": " + detail;
            Toast.makeText(context, message, Toast.LENGTH_LONG).show();
        }
    }
}
""")

paths = Path("android/app/src/main/res/xml")
paths.mkdir(parents=True, exist_ok=True)
(paths / "nexora_updater_file_paths.xml").write_text(
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<paths xmlns:android="http://schemas.android.com/apk/res/android">\n'
    '    <external-files-path name="nexora_updates" path="." />\n'
    '</paths>\n'
)

main = Path("android/app/src/main/java/com/devcedrick/nexoraaidrama/MainActivity.java")
if not main.exists():
    candidates = list(Path("android/app/src/main/java").rglob("MainActivity.java"))
    if len(candidates) != 1:
        raise SystemExit(f"Expected one generated MainActivity.java; found {len(candidates)}")
    main = candidates[0]
text = main.read_text()
if "NexoraUpdaterPlugin" not in text:
    if "import com.getcapacitor.BridgeActivity;" not in text:
        raise SystemExit("Unexpected Capacitor MainActivity template: BridgeActivity import not found")
    text = text.replace("import com.getcapacitor.BridgeActivity;",
                        "import com.getcapacitor.BridgeActivity;\nimport com.devcedrick.nexoraaidrama.NexoraUpdaterPlugin;")
    text = re.sub(r"extends BridgeActivity\s*\{",
                  "extends BridgeActivity {\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(NexoraUpdaterPlugin.class);\n        super.onCreate(savedInstanceState);\n    }",
                  text, count=1)
    if "registerPlugin(NexoraUpdaterPlugin.class)" not in text:
        raise SystemExit("Could not register native NEXORA updater plugin")
    main.write_text(text)

# Configure Android WebView to allow launch-time media playback with sound.
# Capacitor's default gesture gate can block autoplay even when HTML calls play().
activity_text = main.read_text()
gesture_setting = "getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);"
if gesture_setting not in activity_text:
    activity_text = activity_text.replace(
        "super.onCreate(savedInstanceState);",
        "super.onCreate(savedInstanceState);\n        // Permit automatic drama audio playback on app launch.\n        if (getBridge() != null && getBridge().getWebView() != null) {\n            " + gesture_setting + "\n        }",
        1
    )
    if gesture_setting not in activity_text:
        raise SystemExit("Could not configure Android WebView audio autoplay")
    main.write_text(activity_text)

print("Installed NEXORA's private in-app updater with verified PackageInstaller handoff and automatic temporary APK cleanup.")
