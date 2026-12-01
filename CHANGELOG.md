# Changelog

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
