# Known issues and release blockers

Status checked against repository source and GitHub Actions on 1 December 2026. Items below are not claimed fixed.

| Severity | Issue / impact | Suggested next step |
|---|---|---|
| **Critical** | Server-authoritative coin balance, episode unlocks, and VIP entitlement persistence are not fully demonstrated. Existing readiness documentation says wallet/unlock sync is disabled and local state is not authoritative. Users may see device-local state that does not safely follow an account across devices. | Finish and deploy the Firebase-token-verifying wallet/entitlement API; verify ledger idempotency and account scoping; test two devices and direct-client tampering. |
| **High** | Rewarded-ad delivery and exactly +5 coin credit have not been verified end-to-end on a physical device. Automated source checks do not prove Google serves an ad or the SSV callback credits the account. | Complete a real ad, close-before-reward, timeout, duplicate callback, and daily-limit test; verify server ledger entries. |
| **High** | A complete in-app account deletion flow and public deletion-request page are not present in the readiness audit. | Implement both, test deletion across Firebase/Supabase/FCM records, and publish retention exceptions. |
| **High** | Firebase App Check attestation is not configured for production, according to the README. | Configure supported Android attestation providers and enforce/monitor them in production before relying on App Check as an abuse control. |
| **High** | Push delivery to real devices, including background/system-tray delivery, remains unverified; existing device records may require re-registration. | Install the current release, re-register devices, verify secrets, then test foreground/background delivery and token cleanup. |
| **High** | Privacy policy and Play listing are drafts with publisher/contact placeholders; screenshots and the feature graphic are missing. | Confirm actual SDK data practices, publish policy/deletion URLs, supply monitored contact details, and capture final-build assets. |
| **Medium** | Dedicated lint, type-check, dependency vulnerability, and secret-history scans are not defined in the current package scripts/workflow. | Add appropriate automated scanners and review Git history plus GitHub secret-scanning alerts. |
| **Medium** | Offline playback/catalog behavior and full lifecycle flows have not been accepted on a clean physical device. | Run the device acceptance matrix in RELEASE.md and record device/OS/build evidence. |
| **Medium** | The published update manifest currently identifies v2.6.90 while source package.json is v2.6.91. This is the expected pre-publication state while the v2.6.91 release workflow is running; until the workflow publishes the new manifest, installed apps will not be offered v2.6.91. | Confirm the successful v2.6.91 release workflow publishes update.json and that its download URL and SHA-256 match the signed APK. |

Do not describe the app as production-ready until all Critical/High issues and the pre-launch checklist are closed.
