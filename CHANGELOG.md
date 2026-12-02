# Changelog

## v2.7.0 — 2 December 2026

### Fixed
- The in-app updater now removes its private source APK immediately after Android PackageInstaller has safely accepted the staged install session.
- The install-status receiver cleans up any retained fallback APK and partial download after Android reports a final install result, whether successful or failed.
- Clears the stored APK path after the PackageInstaller handoff so the app does not retain stale package references.

### Changed
- Updates continue through the in-app native updater and Android's system package installer, replacing the existing app in place without uninstalling it or sending users to a browser/Download Manager.
- Reduced persistent storage use by deleting update payloads when they are no longer required. Android still needs temporary free space to stage and install an APK.

## v2.6.94

### Fixed
- Rewarded-ad progress now appears only on the entry point the viewer tapped. Other Watch buttons remain visually idle while duplicate reward attempts are safely disabled, preventing a reward attempt from making the Profile Earn Coins button look like it was independently loading.
- Profile and locked-episode rewarded-ad entry points now pass their originating button into the shared handler so loading and recovery are scoped correctly.

### Notes
- This UI-state correction does not make Google AdMob fill an ad or resolve a native UMP/SDK initialization timeout. Real-device ad delivery still requires successful Google consent/SDK initialization and a live ad response.


## v2.6.93 — 1 December 2026

### Fixed
- Kept the two-swipe interstitial slot pending when Google has no ad ready, then retried only at a later settled feed boundary without interrupting active playback.
- Preserved rewarded-ad preload listeners until the user taps Watch; closing unrelated sheets no longer tears down an idle prepared ad.
- Added a bounded wait and one safe retry for an unfinished sign-in preload so a failed or slow Google load cannot leave the Profile or locked-episode buttons stuck in Loading.
- Added shared progress and guaranteed cleanup for both rewarded-ad entry points, including a distinct server-verification state after the ad is completed.

### Notes
- Google AdMob can still return no-fill when inventory is unavailable. In that case the app now releases the button promptly and retains the interstitial slot for a later eligible boundary; ad delivery cannot be forced by the app.


## v2.6.91 — 1 December 2026

### Added
- Added regression coverage for VIP entitlement access and saved-list restoration.
- Added retry handling for failed My List restoration and account-scoped restore behavior.
- Expanded recent regression coverage for accessibility, clipboard actions, playback safeguards, AdMob initialization, and Firebase App Check enforcement.

### Changed
- Updated the viewer to honor an active VIP entitlement when evaluating episode access.
- Improved the reliability of restoring saved dramas after transient cloud failures.
- Kept Android release identity and version stamping tied to `package.json`.

### Fixed
- Fixed a case where VIP access could be evaluated inconsistently.
- Fixed failed My List restoration requests not being retried reliably.
- Recent preceding fixes also addressed clipboard action reporting, social display names, and Android hardware-back handling.

### Security
- Retained default-deny access for wallet and episode-unlock tables; direct client writes are not an approved source of entitlement truth.
- Retained authenticated push-registration checks and server-side AdMob reward verification safeguards.
- The current CI checks validate Firebase rules, client cloud boundaries, push-registration authentication, and AdMob integration.

> Release verification is still pending for this commit. This entry describes source changes; it does not certify a completed signed release or real-device acceptance.
