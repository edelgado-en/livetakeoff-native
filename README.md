# ✈️ LiveTakeOff – Mobile App

LiveTakeOff is a professional aircraft cleaning and detailing workflow management application. This repository contains the mobile app built with **React Native** and **Expo**, featuring real-time job tracking, role-based access, and seamless integration with a Django REST API backend.

---

## 📱 Tech Stack

- **React Native** (with Expo)
- **Expo Router** for app navigation
- **TypeScript** for type safety
- **Babel** and **Metro** bundler
- **EAS Build** & **Submit** for deployment

---

## 🚀 Getting Started

### 🔧 Install dependencies
```bash
npm install
```

### ▶️ Start development server
```bash
npx expo start --clear
```

---

## Android release workflow

### Launcher icon

`expo.android.icon` selects `assets/app_icon_android.png` for the legacy icon.
The adaptive icon uses `assets/app_icon_android_adaptive.png` over `#E52529`.
The legacy icon is an opaque 1024 × 1024 PNG. The adaptive foreground is a
1024 × 1024 transparent PNG using the supplied white LiveTakeoff emblem, with
the same asset used as the monochrome layer for supported themed launchers.
The adaptive foreground includes extra transparent padding so the emblem fits within the
central 66 dp safe circle of Android's 108 dp layer. Android supplies the launcher
mask; the image does not bake in rounded corners or an outer shadow.

These assets require a new native build. Google Play's listing icon is separate,
and an over-the-air JavaScript update does not replace the installed launcher icon.
Before release, use the preview APK workflow below to verify circle, squircle,
and rounded-square launcher masks on Android phones and tablets. Check the Home
Screen, app drawer, Settings, and themed-icon behavior, then smoke-test cold
launch, session restore, and sign-out/sign-in. Themed-icon appearance depends
on the Android version and launcher.
This artwork change does not change app versions or trigger a build or release.

Expo Go is useful for day-to-day JavaScript work, but it is not the native app
that is uploaded to Google Play. Before every Android release, install and test
the `preview` APK on a physical Android phone, then promote a separately built
production AAB through Google Play Internal Testing.

### 1. Validate the project

Use Node.js 20.19 or newer, then run:

```bash
npm ci
npx expo-doctor@latest
npm run check:android-bundle
```

`npm run typecheck` is also available. It currently reports the project's
existing TypeScript typing backlog and is not yet a clean release gate.

### 2. Sign in to EAS

```bash
npx eas-cli@latest login
npx eas-cli@latest whoami
```

The project is already configured for EAS. Do not run `eas build:configure`
for every release; it is a one-time setup command.

### 3. Build and test an installable Android APK

```bash
npx eas-cli@latest build --platform android --profile preview
```

Open the resulting build URL on the Android phone and install the APK. Test at
least: cold launch after force-stop, launch while offline, login/session restore,
job list and job details, create/edit flows, image and document uploads, push
notification permission and delivery, deep links, and sign out/sign in.

### 4. Build the Google Play AAB

Only after the preview APK passes:

```bash
npx eas-cli@latest build --platform android --profile production
```

The production profile creates an Android App Bundle (`.aab`). This project uses
EAS remote app versions with auto-increment, so EAS owns the Play Store
`versionCode`; `expo.version` in `app.json` remains the user-visible version.

Upload the AAB to [Google Play Console](https://play.google.com/console), create
an Internal Testing release, and install that Play-delivered build before rolling
out to production. The Internal Testing build is the closest validation of the
artifact, signing, and delivery path users will receive.

EAS can also submit the latest build after Play credentials are configured:

```bash
npx eas-cli@latest submit --platform android --latest
```

## Building for production (iOS)

### Home Screen icon

`expo.ios.icon` in `app.json` selects `assets/app_icon_ios.png` for iPhone and
iPad. It uses the enlarged white LiveTakeoff emblem on red, supplied as an opaque
1024 × 1024 PNG with square corners; iOS applies its own icon mask.

The shared fallback icon, splash screen, and in-app logos keep their existing assets.
Android uses the separate launcher assets documented above.
Expo generates the required iOS icon sizes during the native build.

An installed app's icon changes only after a new native build is installed; an
over-the-air JavaScript update does not apply it. For a future release, follow the
existing EAS remote-version workflow and check the current remote build number
before building. Do not withdraw or replace the pending 1.23.0 submission solely
for this artwork change.

Before release, verify the icon on iPhone and iPad using a TestFlight or internal
native build: Home Screen at normal and large sizes, Spotlight, Settings, and
light/dark/tinted appearances. Confirm the emblem remains legible and unclipped,
then smoke-test cold launch, session restore, and sign-out/sign-in. Expo Go alone
does not validate the installed icon. This configuration change does not itself
build, submit, or release an app.

See [Expo's app icon guidance](https://docs.expo.dev/develop/user-interface/splash-screen-and-app-icon/).

### 🛠️ Build iOS app with EAS
```bash
npx eas-cli@latest build --platform ios --profile production
```

### 📤 Submit to App Store
```bash
npx eas-cli@latest submit --platform ios
```

> Ensure that your Apple Developer credentials and provisioning profiles are properly configured before submission.

---

## 📁 Folder Structure (Highlights)

```
├── app/                   # Expo Router pages and navigation
├── components/            # Reusable UI components
├── hooks/                 # Custom React hooks (e.g., auth, push tokens)
├── services/              # API service wrappers
├── utils/                 # Text formatting and other utilities
├── assets/                # Icons, splash screens, images
├── app.json               # Expo configuration
```

---

## Status

- Android production configuration and release bundling are validated.
- The final APK/AAB must still pass physical-device and Play Internal Testing.
- iOS releases are tested through TestFlight.
- The app is integrated with the Django API and Expo push notifications.

## Existing-job photo uploads — implementation awaiting device acceptance

**Do not release this feature until the device checks below pass.** It needs a new
native build; an OTA update or Expo Go run does not validate background transfers.
Job-creation uploads, API behavior, and release configuration are unchanged.

Selected photos appear inside their job. Originals are copied to app storage before
the selection is cleared. Compression processes one photo at a time, using JPEG,
1600 pixels on the long edge, quality 0.70, and a separately retained capture time.
Compression failures retain the original upload. Prepared files and retry identifiers
are saved before any request. The same API accepts batches of up to five photos and
acknowledges each photo before local files are removed.

The queue lives above navigation and is partitioned by account. iOS uses a background
URLSession with file-backed multipart requests. Android uses a persisted, sequential
WorkManager chain and a data-sync foreground notification. Prepared native transfers
can continue after switching apps. Preparation still needs app execution; force-closing
the app or OS restrictions can interrupt work. Reopening restores pending work.
The UI distinguishes pending photos from confirmed uploads and offers retry, removal
of pending uploads, and an upload-with-app-open fallback. No server-side queue was added.

Acceptance evidence, December 9, 2026:

| Area | Status | Evidence / remaining requirement |
| --- | --- | --- |
| Compression settings, fallback, capture-time parsing | Passed unit checks | Device image APIs are mocked in these tests; actual JPEG/HEIC output and orientation still require device inspection. |
| Queue recovery and isolation | Passed unit checks | 23 tests cover batches, restart reconstruction, response loss, native-enqueue failure, account changes, storage failure, cancellation, invalid acknowledgements, and idle behavior. |
| Existing API contract | Passed local integration | Real HTTP and disposable PostgreSQL: 16 photos per permitted role, a deliberately lost response, no duplicate photos, one upload activity. Admin, PM, coordinator, mixed coordinator/PM, and customer accepted; unrelated user denied. Thirteen existing API regressions also passed. External provider calls were disabled or mocked. |
| Android build | Passed | Native module compiled; full temporary acceptance APK built. Both platform JavaScript exports passed. |
| TypeScript | No new errors | 232 existing project errors remain; the baseline had 235. This is not a clean project-wide typecheck. |
| iOS native build | Passed build; device acceptance pending | On December 11, the full signed EAS iOS build passed with Xcode 26.0, including JobPhotoTransfer. Expo Doctor passed 18/18 checks. Version 1.25.0, build 1.0.42. Device execution remains unverified. |
| Upload screen / background behavior | Blocked | Android emulator repeatedly reported “System UI isn't responding” before the acceptance app could be exercised. No physical devices were connected. |
| Release / provider verification | TestFlight submitted; production acceptance pending | On December 11, iOS 1.25.0 (1.0.42) was uploaded to Apple for TestFlight testing. No public release or live B2 upload verification was performed. Physical-device acceptance on both platforms remains required. |

The [iOS test build](https://expo.dev/accounts/edelgado/projects/livetakeoff/builds/d78fd1a5-c6fe-4f5f-bec7-3486904d5f43)
and [completed Apple submission](https://expo.dev/accounts/edelgado/projects/livetakeoff/submissions/1b5ee222-561f-4777-81e5-b552c6f56700)
use the existing production API configuration. Use designated test jobs for phone testing.
The 23 compression/queue tests were rerun and passed before this build. TestFlight
installation and successful physical-device checks are still required before recommending
a public release.

December 11 TestFlight failure and local correction:

- Build 1.0.42 produced uploads marked "Needs attention". At 10:48 AM New York
  time, production logs show four overlapping iOS upload requests, two Heroku
  H28/HTTP 499 responses, and two web-worker timeouts. The app incorrectly treated
  HTTP 499 as a permanent failure. The worker timeouts also require attention if
  they recur with sequential requests; no API/server settings were changed.
- The local iOS fix keeps later multipart requests on disk and starts one native
  request at a time. `httpMaximumConnectionsPerHost` alone does not serialize
  HTTP/2 uploads. Request headers are stored with iOS file protection while queued,
  withheld from bridge results, and discarded on completion, cancellation or
  account change. Account ownership and saved photo identifiers are preserved.
- Native iOS retries interrupted requests up to three times with increasing
  delays, using the same multipart file. HTTP 499 also retries through Android
  WorkManager and the foreground queue. After native retries are exhausted, the
  foreground queue can retry again when the app runs. Manual foreground recovery
  now clears cancellation receipts before replaying saved photos.
- Passed: 26 JavaScript checks; a compiled Swift/Foundation test over real localhost
  HTTP covering single-request concurrency, HTTP 499, dropped responses, bounded
  retries, process restart from disk, cancellation and account changes; 14 local
  API/DB tests including lost and 499 responses after commit with no duplicate
  photos or activities; both platform JS exports; Android native-module compilation;
  iOS transfer-engine typecheck against
  the installed iOS SDK. TypeScript remains at 232 pre-existing errors, with no
  new diagnostics. The Swift test substitutes an ordinary macOS URLSession and a
  test bridge; it does not prove iOS background scheduling.
- **Blocked/not yet tested:** real iPhone lock/switch-app recovery on the corrected
  build and the previously listed physical Android checks.
  The installed TestFlight build 1.0.42 does not contain this correction. Do not
  release it publicly. Keep existing pending photos; retry those saved selections
  after updating to a corrected build rather than selecting them again.

At the user's request, corrected iOS **1.25.0 (1.0.43)** was built and uploaded to
Apple on December 11. The [signed EAS build](https://expo.dev/accounts/edelgado/projects/livetakeoff/builds/52414d3e-25d0-4540-91ca-2ceb19d9a9ce)
and [binary submission](https://expo.dev/accounts/edelgado/projects/livetakeoff/submissions/e65bdb28-9e89-4765-8c59-1ad429520dde)
both succeeded. An App Store 1.25.0 draft was created with the existing listing,
screenshots and review account, and new photo-upload release notes. Uploading the
binary is separate from submitting this version for App Review.

Apple has validated build 1.0.43 and it is selected on the 1.25.0 App Store draft
(`c9637c66-02c9-4c3d-b527-11df2240112e`). The description, support URL, review
account and all 15 inherited screenshots were checked. TestFlight assignment to
the existing Team (Expo) group returned an Apple API 404 for the new build despite
its valid processing state. This did not block App Store submission.

After signing in and explicitly asking to proceed with release, the user authorized
submission of **1.25.0 (1.0.43)**. On December 11, 2026 at **12:14 PM EST**, App Store
Connect confirmed **Waiting for Review**, submission
[`748f8734-3051-4893-a823-c4b1ad487d15`](https://appstoreconnect.apple.com/apps/6748924512/distribution/reviewsubmissions/details/748f8734-3051-4893-a823-c4b1ad487d15).
The existing automatic-release-after-approval setting was retained. The release
is not yet publicly available. No additional physical-device acceptance was
performed during submission; the device-testing gaps recorded above remain.

Before release, use a production-like native build on a physical Android phone and
iPhone. Verify gallery selection, JPEG/HEIC and rotated photos, 20–25-photo batches,
visible in-job previews, navigation, weak/offline connections, app switching, screen
lock, restart recovery, sign-out/sign-in and account switching, photo-limit and
permission failures, and actual backend storage. Verify output dimensions, bytes,
orientation, stripped EXIF and retained capture time, plus peak memory on a lower-memory
phone. Confirm the unchanged job-creation upload and normal login flows still work.

Repeat the local checks with:

```bash
node --test tests/photo-upload.test.cjs tests/photo-queue.test.cjs
node --test tests/photo-native-ios.test.cjs # macOS; compiled Swift + localhost HTTP
npm run typecheck
npm run check:android-bundle
npx expo export --platform ios --output-dir /tmp/lto-photo-ios-export
```

For the API acceptance run, execute from the API checkout with the native `tests`
directory on `PYTHONPATH`. `photo_api_test_settings` asserts a localhost database
and names a disposable test database; never use production settings for this command:

```bash
PYTHONPATH="/path/to/livetakeoff-native/tests:." venv/bin/python manage.py test \
  photo_api_acceptance api.test_photo_upload_sessions \
  --settings=photo_api_test_settings --noinput
```

---

## 👤 Author

Developed by Enrique Delgado

## Native Scheduler (internal PMs)

Scheduler uses the existing responsive web screens inside a native WebView. Native navigation and the API's `/users/me` access policy determine the landing screen and available app sections. Internal PMs with Scheduler Only access cannot open jobs, job creation, documents, or airports through tabs, history, or deep links. PMs with operations access keep their existing app sections. Coordinator permissions, including mixed internal-coordinator/PM users, are taken from the existing Scheduler API context.

The web repository must deploy the `/native/scheduler` entry before a mobile build using this feature is distributed. It renders the same `Scheduler` component as the normal website, with no duplicate workflow implementation. The app transports only allowlisted Scheduler API requests. JWT access/refresh tokens stay in native SecureStore and are never put in the WebView URL, cookies, localStorage, or page scripts. The ordinary web Scheduler continues using its existing HTTP client.

The native dependency additions are Expo SDK 54-compatible `react-native-webview` and `expo-sharing`. A new native binary is required for installed production apps. No API migration or new Scheduler endpoint is required, and this change does not automatically enable user access flags or create Schedule Profiles.

History downloads use the OS share sheet. Temporary export files remain in the app cache so the receiving app can read them, and exports older than 24 hours are removed on a later export. Scheduler needs an internet connection; changes are not queued offline. After a connection interruption, refresh the schedule before retrying a write.

Local checks:

```sh
node --test tests/scheduler.test.cjs tests/scheduler-session.test.cjs tests/customer-reactivation.test.cjs
npm run typecheck
npm run check:android-bundle
```

For isolated acceptance testing, run `tests/scheduler_api_acceptance.py` with the API virtualenv's Python, setting `LTO_API_PROJECT` if the API checkout is not at the default sibling `test/api.livetakeoff.com`. It creates only `test_lto_native_scheduler_acceptance`, seeds fictional `qa-scheduler-*` users, disables external delivery, and serves port 9016. Run web on port 3016. Android emulator configuration:

```sh
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:9016/api \
EXPO_PUBLIC_SCHEDULER_WEB_URL=http://10.0.2.2:3016/native/scheduler \
npx expo start --go --port 8096
```

The two overrides are development-only; release JS always uses the production API and `https://www.livetakeoff.com/native/scheduler`. For a physical test phone, use reachable local server addresses. Do not use real customer accounts with the isolated acceptance server. See [Scheduler acceptance results](tests/native-scheduler-acceptance.md) for verified areas and outstanding device checks.

December 14 TestFlight delivery: iOS **1.26.0 (1.0.44)** was built and uploaded at the user's request. The [signed EAS build](https://expo.dev/accounts/edelgado/projects/livetakeoff/builds/85f0b43a-c385-46c2-83b6-69d04b125b66) and [Apple submission](https://expo.dev/accounts/edelgado/projects/livetakeoff/submissions/acea6dc9-b300-4311-a333-5e65983b73f1) finished successfully. Apple reports `VALID` / `IN_BETA_TESTING`; the build is assigned to the existing `Team (Expo)` internal group, which includes Enrique. The user deployed the web integration, and the live entry, bridge, and mobile stylesheet were verified.

December 14 production submission: the user confirmed TestFlight testing was complete and requested production release. The exact tested **1.26.0 (1.0.44)** binary was selected without rebuilding. At **12:29 PM EST**, Apple accepted [App Review submission 7de2a273-adca-47ae-9997-75825fad1825](https://appstoreconnect.apple.com/apps/6748924512/distribution/reviewsubmissions/details/7de2a273-adca-47ae-9997-75825fad1825). Both submission and version were verified as **Waiting for Review**, with automatic release after approval. The existing store listing, all 15 screenshots, and review account were retained; release notes describe the Scheduler feature. Public availability still depends on Apple approval. The user's device acceptance is recorded separately from the agent's automated/local verification; no Android release was performed.

## SMS MFA iOS release — December 17

The user requested an iOS release after releasing the web/API MFA support.
Mobile login with MFA on and off passed the real local API acceptance matrix
for both platform branches and affected roles. See
[MFA acceptance results](tests/mfa-acceptance.md) for the checks and device-testing
limits. No production MFA settings were changed during this release preparation.

iOS **1.27.0 (1.0.55)** was built successfully with the production profile:
[EAS build](https://expo.dev/accounts/edelgado/projects/livetakeoff/builds/4984d692-1294-403f-977f-4704e400942a).
[Apple upload](https://expo.dev/accounts/edelgado/projects/livetakeoff/submissions/25c70e24-64e5-40d1-8985-f3d1f62d16fa)
finished successfully at 9:39 AM EST for that exact build. Expo rejected the initial automatic upload request
because its changelog option requires Enterprise; upload was scheduled separately
without that option, using the same binary.

The 1.27.0 App Store draft (`df2f04f5-7256-4dc1-a0ec-19a6a24ca569`) is prepared
with MFA release notes, the existing listing and review details, and all 15
screenshots. Apple reports the binary as `VALID`, and build ID
`8970ed1d-8948-4da9-97ac-ede987c067d2` is selected on that draft. TestFlight test
notes were saved. The first group assignment request returned a build-resource
404; subsequent read-only verification confirmed assignment to the existing
`Team (Expo)` internal group, including Enrique. Apple's public API confirms
`IN_BETA_TESTING`. The installed SDK's filtered beta-details query returned an
empty list, so that query alone did not establish the build's availability.
After TestFlight delivery, the user explicitly requested production release.
At **10:01 AM EST on December 17, 2026**, Apple accepted
[App Review submission b9397c7a-011b-4581-af2c-319cf66277c8](https://appstoreconnect.apple.com/apps/6748924512/distribution/reviewsubmissions/details/b9397c7a-011b-4581-af2c-319cf66277c8).
Both the submission and version were verified as **Waiting for Review**, with
the exact existing **1.27.0 (1.0.55)** binary selected and automatic release after
approval retained. It is not yet publicly available. No additional physical-device
testing was performed during submission, and the user did not separately report
the results of the final device checklist. The automated/local acceptance evidence
and its limits remain recorded above. The older 1.26.1 staging builds were not
selected or changed. No source commits/pushes or Android release were performed.
