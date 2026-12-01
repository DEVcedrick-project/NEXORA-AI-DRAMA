# NEXORA AI DRAMA — Engineering handoff

## What it is
Public-facing vertical micro-drama viewer for Android. The web app lives in `www/` and is packaged with Capacitor 8. Catalog data is read from the dedicated NEXORA AI DRAMA Supabase project; Firebase provides account services; AdMob provides advertising. NEXORA STUDIO is a separate owner/admin publishing tool.

## Identity and source
- Display name: **NEXORA AI DRAMA**
- Application ID: `com.devcedrick.nexoraaidrama`
- Current source version: `2.6.91`
- Repository/branch: `DEVcedrick-project/NEXORA-AI-DRAMA` / `main`
- Main viewer: `www/index.html`
- Package/dependencies/scripts: `package.json`
- Capacitor identity: `capacitor.config.json`
- Android CI/release pipeline: `.github/workflows/android-apk.yml`
- Firebase Android registration: `google-services.json`
- Firebase rules template: `firebase/database.rules.production.template.json`
- Supabase functions/migrations: `supabase/`
- Update metadata: `update.json`
- Store readiness: `docs/PLAY_STORE_READINESS.md`

## Build and release
Use Node.js 22 and Java 21. Run `npm install`, then the validation commands in RELEASE.md. Android is generated with `npx cap add android` and synchronized with `npx cap sync android`. Official signed APK/AAB production is handled by the GitHub Actions workflow after the four permanent Android signing secrets are configured. Release only from `main`; preserve the same keystore for all updates.

## First checks when something breaks
1. Open the latest [Android Actions run](https://github.com/DEVcedrick-project/NEXORA-AI-DRAMA/actions/workflows/android-apk.yml) and inspect the first failed step.
2. Check Firebase project/package registration and Realtime Database rules.
3. Check Supabase function logs, RLS policies, and the server-side wallet/AdMob SSV ledger.
4. Check AdMob consent state, native load/show callbacks, and test on a physical device.
5. For update failures, compare package/version, signing certificate, `update.json` URL, and APK SHA-256.

## Release contact / ownership
Repository owner: `DEVcedrick-project`. No verified monitored support/privacy contact is configured in the store listing yet; the owner must add one before submission.

## Release status
The v2.6.91 source validators have passed in the observed GitHub Actions run, but the signed APK build and subsequent release checks were still running at the time of this handoff. Real-device acceptance and the release blockers in KNOWN_ISSUES.md remain outstanding. This handoff is not a production-readiness approval.
