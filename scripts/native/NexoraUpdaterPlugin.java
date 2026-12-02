package com.devcedrick.nexoraaidrama;

import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "NexoraUpdater")
public class NexoraUpdaterPlugin extends Plugin {
    private static final long DOWNLOAD_ID = 1L;
    private static final long MAX_APK_BYTES = 350L * 1024L * 1024L;
    private static final String PREFS = "nexora_native_updater_v1";
    private static final String PREF_SESSION = "session_id";
    private static final String PREF_SHA = "sha256";
    private static final String PREF_STATUS = "status";
    private static final String PREF_BYTES = "downloaded_bytes";
    private static final String PREF_TOTAL = "total_bytes";
    private static final String PREF_REASON = "failure_reason";
    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    private volatile boolean downloading = false;
    private volatile String status = "idle";
    private volatile String failureReason = "";
    private volatile long downloadedBytes = 0L;
    private volatile long totalBytes = 0L;
    private volatile int activeSessionId = -1;
    private volatile String activeSha256 = "";
    private volatile boolean installerLaunchRequested = false;

    @Override
    public void load() {
        super.load();
        SharedPreferences preferences = getPreferences();
        String savedStatus = preferences.getString(PREF_STATUS, "idle");
        int savedSession = preferences.getInt(PREF_SESSION, -1);
        if ("completed".equals(savedStatus) && savedSession > 0) {
            activeSessionId = savedSession;
            activeSha256 = preferences.getString(PREF_SHA, "");
            downloadedBytes = preferences.getLong(PREF_BYTES, 0L);
            totalBytes = preferences.getLong(PREF_TOTAL, 0L);
            status = "completed";
            failureReason = "";
        } else if ("downloading".equals(savedStatus)) {
            if (savedSession > 0) {
                try { getContext().getPackageManager().getPackageInstaller().abandonSession(savedSession); } catch (Exception ignored) {}
            }
            status = "failed";
            failureReason = "The previous update download was interrupted. Tap Update Now to safely retry.";
            activeSessionId = -1;
            downloading = false;
            preferences.edit().remove(PREF_SESSION).remove(PREF_SHA)
                .putString(PREF_STATUS, "failed").putString(PREF_REASON, failureReason).apply();
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String expectedSha = call.getString("sha256", "").toLowerCase(Locale.ROOT).trim();
        if (!isOfficialReleaseUrl(rawUrl) || !expectedSha.matches("^[a-f0-9]{64}$")) {
            call.reject("The update URL or SHA-256 checksum is not a valid official NEXORA release.");
            return;
        }
        if (!canInstallPackages()) {
            openInstallPermissionSettings();
            JSObject result = new JSObject();
            result.put("status", "permission_required");
            result.put("downloadId", DOWNLOAD_ID);
            call.resolve(result);
            return;
        }

        synchronized (this) {
            if (downloading) {
                call.resolve(statusPayload());
                return;
            }
            if ("completed".equals(status) && expectedSha.equals(activeSha256) && activeSessionId > 0) {
                call.resolve(statusPayload());
                return;
            }
            downloading = true;
            status = "downloading";
            failureReason = "";
            downloadedBytes = 0L;
            totalBytes = 0L;
            activeSha256 = expectedSha;
            activeSessionId = -1;
            getPreferences().edit().remove(PREF_SESSION).putString(PREF_SHA, expectedSha)
                .putString(PREF_STATUS, "downloading").putLong(PREF_BYTES, 0L).putLong(PREF_TOTAL, 0L)
                .remove(PREF_REASON).apply();
        }
        call.resolve(statusPayload());
        EXECUTOR.execute(() -> downloadIntoInstallSession(rawUrl, expectedSha));
    }

    @PluginMethod
    public void getDownloadStatus(PluginCall call) {
        long requestedId = call.getLong("downloadId", DOWNLOAD_ID);
        if (requestedId != DOWNLOAD_ID) {
            call.reject("Unknown NEXORA update download.");
            return;
        }
        call.resolve(statusPayload());
    }

    @PluginMethod
    public void installDownloadedApk(PluginCall call) {
        if (!canInstallPackages()) {
            openInstallPermissionSettings();
            call.reject("Allow NEXORA to install updates, then return to the app.");
            return;
        }
        int sessionId = activeSessionId > 0 ? activeSessionId : getPreferences().getInt(PREF_SESSION, -1);
        if (sessionId <= 0 || !"completed".equals(status)) {
            call.reject("The verified NEXORA update package is not ready to install.");
            return;
        }
        try {
            PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
            PackageInstaller.Session session = installer.openSession(sessionId);
            Intent statusIntent = new Intent(getContext(), NexoraInstallStatusReceiver.class);
            statusIntent.setAction(getContext().getPackageName() + ".NEXORA_INSTALL_STATUS");
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pending = PendingIntent.getBroadcast(getContext(), 41027, statusIntent, flags);
            session.commit(pending.getIntentSender());
            session.close();
            installerLaunchRequested = true;
            JSObject result = new JSObject();
            result.put("status", "installer_opened");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Android could not open the verified package installer: " + safeMessage(error), error);
        }
    }

    @PluginMethod
    public void checkInstallPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", canInstallPackages());
        call.resolve(result);
    }

    @PluginMethod
    public void resetInstallLaunchState(PluginCall call) {
        installerLaunchRequested = false;
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    @PluginMethod
    public void minimizeApp(PluginCall call) {
        boolean moved = getActivity() != null && getActivity().moveTaskToBack(true);
        JSObject result = new JSObject();
        result.put("ok", moved);
        call.resolve(result);
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
        if (getActivity() != null) getActivity().runOnUiThread(() -> getActivity().finishAffinity());
    }

    private void downloadIntoInstallSession(String releaseUrl, String expectedSha) {
        int sessionId = -1;
        PackageInstaller.Session session = null;
        HttpURLConnection connection = null;
        try {
            URL current = new URL(releaseUrl);
            for (int redirects = 0; redirects <= 5; redirects++) {
                if (!"https".equalsIgnoreCase(current.getProtocol()) || !isAllowedReleaseHost(current.getHost())) {
                    throw new IllegalStateException("The release server redirected to an untrusted host.");
                }
                connection = (HttpURLConnection) current.openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(30000);
                connection.setInstanceFollowRedirects(false);
                connection.setRequestProperty("User-Agent", "NEXORA-AI-DRAMA-Updater/1");
                connection.setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream");
                int response = connection.getResponseCode();
                if (response >= 300 && response < 400) {
                    String location = connection.getHeaderField("Location");
                    connection.disconnect();
                    connection = null;
                    if (location == null || redirects == 5) throw new IllegalStateException("The official release redirect could not be followed.");
                    current = new URL(current, location);
                    continue;
                }
                if (response != HttpURLConnection.HTTP_OK) {
                    throw new IllegalStateException("The official APK server returned HTTP " + response + ".");
                }
                long length = connection.getContentLengthLong();
                if (length > MAX_APK_BYTES) throw new IllegalStateException("The update package exceeds the safe download size.");
                totalBytes = Math.max(0L, length);
                PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                params.setAppPackageName(getContext().getPackageName());
                if (length > 0L) params.setSize(length);
                sessionId = installer.createSession(params);
                activeSessionId = sessionId;
                getPreferences().edit().putInt(PREF_SESSION, sessionId).putString(PREF_SHA, expectedSha).putLong(PREF_TOTAL, totalBytes).apply();
                session = installer.openSession(sessionId);

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                try (InputStream input = connection.getInputStream();
                     OutputStream output = session.openWrite("base.apk", 0L, length > 0L ? length : -1L)) {
                    byte[] buffer = new byte[64 * 1024];
                    int read;
                    while ((read = input.read(buffer)) != -1) {
                        if (read == 0) continue;
                        downloadedBytes += read;
                        if (downloadedBytes % (512L * 1024L) < read) {
                            getPreferences().edit().putLong(PREF_BYTES, downloadedBytes).putLong(PREF_TOTAL, totalBytes).apply();
                        }
                        if (downloadedBytes > MAX_APK_BYTES) throw new IllegalStateException("The update package exceeds the safe download size.");
                        digest.update(buffer, 0, read);
                        output.write(buffer, 0, read);
                    }
                    session.fsync(output);
                }
                String actualSha = toHex(digest.digest());
                if (!expectedSha.equalsIgnoreCase(actualSha)) {
                    throw new SecurityException("The downloaded APK checksum does not match the official release manifest.");
                }
                session.close();
                session = null;
                synchronized (this) {
                    status = "completed";
                    downloading = false;
                    failureReason = "";
                    downloadedBytes = Math.max(downloadedBytes, totalBytes);
                    getPreferences().edit().putString(PREF_STATUS, "completed").putLong(PREF_BYTES, downloadedBytes)
                        .putLong(PREF_TOTAL, totalBytes).putInt(PREF_SESSION, sessionId).putString(PREF_SHA, expectedSha)
                        .remove(PREF_REASON).apply();
                }
                return;
            }
            throw new IllegalStateException("The official release redirect limit was exceeded.");
        } catch (Exception error) {
            if (session != null) {
                try { session.abandon(); } catch (Exception ignored) {}
                try { session.close(); } catch (Exception ignored) {}
            } else if (sessionId > 0 && !"completed".equals(status)) {
                try { getContext().getPackageManager().getPackageInstaller().abandonSession(sessionId); } catch (Exception ignored) {}
            }
            if (sessionId > 0) getPreferences().edit().remove(PREF_SESSION).remove(PREF_SHA).apply();
            synchronized (this) {
                status = "failed";
                downloading = false;
                activeSessionId = -1;
                failureReason = safeMessage(error);
                getPreferences().edit().putString(PREF_STATUS, "failed").putString(PREF_REASON, failureReason)
                    .putLong(PREF_BYTES, downloadedBytes).putLong(PREF_TOTAL, totalBytes).apply();
            }
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private JSObject statusPayload() {
        JSObject result = new JSObject();
        result.put("downloadId", DOWNLOAD_ID);
        result.put("status", status);
        result.put("downloadedBytes", downloadedBytes);
        result.put("totalBytes", totalBytes);
        int progress = totalBytes > 0L ? (int) Math.min(100L, (downloadedBytes * 100L) / totalBytes) : 0;
        if ("completed".equals(status)) progress = 100;
        result.put("progress", progress);
        if (!failureReason.isEmpty()) result.put("reason", failureReason);
        return result;
    }

    private SharedPreferences getPreferences() {
        return getContext().getSharedPreferences(PREFS, 0);
    }

    private boolean canInstallPackages() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void openInstallPermissionSettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getActivity() == null) return;
        try {
            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(intent);
        } catch (Exception error) {
            android.util.Log.w("NexoraUpdater", "Could not open install permission settings", error);
        }
    }

    private static boolean isOfficialReleaseUrl(String raw) {
        try {
            URL url = new URL(raw);
            return "https".equalsIgnoreCase(url.getProtocol())
                && "github.com".equalsIgnoreCase(url.getHost())
                && url.getUserInfo() == null
                && url.getPort() == -1
                && url.getPath().matches("^/DEVcedrick-project/NEXORA-AI-DRAMA/releases/download/v[0-9]+\\.[0-9]+\\.[0-9]+/NEXORA-AI-DRAMA-release\\.apk$")
                && url.getQuery() == null && url.getRef() == null;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean isAllowedReleaseHost(String host) {
        return "github.com".equalsIgnoreCase(host)
            || "release-assets.githubusercontent.com".equalsIgnoreCase(host)
            || "objects.githubusercontent.com".equalsIgnoreCase(host);
    }

    private static String toHex(byte[] bytes) {
        StringBuilder value = new StringBuilder(bytes.length * 2);
        for (byte item : bytes) value.append(String.format(Locale.ROOT, "%02x", item & 0xff));
        return value.toString();
    }

    private static String safeMessage(Throwable error) {
        String message = error == null ? "" : error.getMessage();
        if (message == null || message.trim().isEmpty()) return "Unknown Android updater error.";
        return message.length() > 240 ? message.substring(0, 240) : message;
    }
}
