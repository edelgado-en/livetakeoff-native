# Native Scheduler acceptance — December 14, 2026

Source changes remain local and uncommitted by the agent. At the user's request, iOS 1.26.0 (1.0.44) was built and uploaded to TestFlight on December 14; Apple validated it and made it available to the existing internal tester group. The user deployed the web integration. The API repository has no source changes or new migrations for this feature.

## Approved scope

- Internal PMs: Scheduler Only or Scheduler plus their existing app sections.
- Include coordinator tools, preserving API coordinator precedence for mixed roles.
- Reuse the existing responsive web Scheduler inside the app with native navigation and automatic session use.
- Preserve existing job creation, photo compression/upload queue, and customer recovery behavior.

## Passed

| Area | Evidence |
| --- | --- |
| Native audience and access policy | `scheduler.test.cjs`: server policy controls access, PM audience restriction, existing operations access, restricted/review-required landing. |
| Native route restrictions | Rendered actual root and tab navigators: Scheduler Only omits job screens, documents, airports, and create tab; allows account/profile routes. Normal PMs retain operations. |
| Session lifecycle | `scheduler-session.test.cjs`: cold restore with expired access token, refresh-token recovery, access policy refresh, late response after logout, sign-out/login to another account. |
| Transport boundary | Allowlisted endpoints, exact page origin/path, traversal/external URL rejection, structured API errors, signed review tokens and unchanged local date/time strings, no automatic network write retry, safe response script serialization. |
| Normal website isolation | `nativeBridge.test.jsx`: ordinary `/scheduler` continues using Axios; only `/native/scheduler` uses the native bridge. |
| Actual PM workflow | At 390 × 844, shared screens against the real isolated API: viewed published shift; acknowledged it; requested coverage from an eligible OFF colleague. |
| Availability | Submitted a weekly change and future date exception; observed pending/approved distinction; coordinator approved; reload confirmed approved weekday and date exception persisted. Past/today dates were disabled by the API calendar. |
| Coverage | Colleague accepted, coordinator reviewed and approved; requester subsequently saw released responsibility and replacement saw the transferred working shift. |
| Coordinator workflow | Mixed IC/PM used coordinator navigation, drafted an assignment, reviewed and published it, then the PM saw the published result. Scheduler Only PM with explicit coordinator flag also saw coordinator tools and Schedule Profiles. |
| Persisted API and role checks | `scheduler-api.integration.cjs`: six roles, Scheduler Only operations denial, published assignment, approved availability, transferred coverage, and scoped history verified against the running isolated API. |
| Error recovery/access denial | Missing profile displayed “Contact your coordinator” and Retry; external PM received API access denial. |
| Responsive UI | Inspected shared employee and coordinator screens at 390 × 844; profile settings also inspected at 1280 × 900. Dialogs and bottom Scheduler navigation remained usable. |
| Build checks | Web production build completed outside the repository's generated `build/`; Android and iOS JS exports completed. |
| Existing regression coverage | Customer reactivation/login and photo upload/queue regression tests passed. |
| Final regression round | All 86 web Scheduler tests (19 suites) and 60 native tests passed; final Android JS export completed after the last change. |
| TypeScript delta | Before: 232 existing diagnostics. After: 230. No new diagnostics; full typecheck still fails on the pre-existing backlog. |

Browser acceptance used `/private/tmp/lto-native-scheduler-qa/server.cjs`, which serves the actual web bundle and invokes the actual native transport/parser against the isolated API. It emulates the WebView message delivery, **not** an iOS/Android WebView engine. No production data was modified and no real email/SMS was sent.

## Mobile layout follow-up — December 14

Passed a dedicated review at 320px and 390px phone viewports, with a 1280px desktop check. Reviewed the PM schedule, full-time and part-time availability, date exceptions/calendar, coverage history, coordinator overview, both weekly plan views, Teams, By employee, history/details, and all six Settings sections. Also opened assignment, roster, profile, team, scheduled-shift, skill, and approval dialogs. Used populated fictional shifts, employees, history, and notification records; external delivery remained disabled.

Three in-scope presentation issues were corrected in the embedded Scheduler stylesheet:

- Summary metrics now use one full-width card per row on phones, with readable labels.
- Full-time availability uses two columns; all seven days fit without clipping at 320px.
- Scheduled-shift cards reserve enough width for the time range, avoiding overlap with the people count at 320px.

The desktop summary remains a horizontal row. Bottom navigation, scrollable dialog content, and footer actions were visually checked. Ordinary website styles and business rules were not changed. Screenshots are available locally at `/private/tmp/lto-scheduler-stacked-cards.jpg`, `/private/tmp/lto-scheduler-availability-mobile.jpg`, and `/private/tmp/lto-scheduler-shift-settings-mobile.jpg`.

## Login and access follow-up — December 14

Passed the existing 34 login/recovery, session, navigation, and Scheduler transport checks, plus 8 new tests in `scheduler-login.test.cjs`. The new tests render the actual login screen with the actual AuthProvider and services; native controls and secure storage are mocked. The real-API case signs in and out using six isolated fictional accounts:

| Account | Verified landing |
| --- | --- |
| Scheduler Only PM | Scheduler |
| Full-access PM | Jobs, with Scheduler available |
| Internal coordinator + PM | Jobs, with coordinator Scheduler available |
| Scheduler Only PM with coordinator flag | Scheduler, including coordinator tools |
| External PM or Scheduler-disabled PM | Jobs, without Scheduler access |

Failed credentials remain on the sign-in form without storing tokens. Customer recovery keeps the user signed out and displays the recovery notice. Existing checks cover expired-token restoration, policy refresh, late responses after sign-out, account switching, protected routes, and API denial of operations for Scheduler Only accounts. The three real-API integration tests also passed.

Commands: `node --test tests/scheduler-session.test.cjs tests/scheduler.test.cjs tests/customer-reactivation.test.cjs`; `SCHEDULER_QA_API=http://127.0.0.1:9016 node --test tests/scheduler-login.test.cjs`; `SCHEDULER_QA_API=http://127.0.0.1:9016 node --test tests/scheduler-api.integration.cjs`.

All 86 web Scheduler tests passed again. The standard web production build passed with the existing warnings. A strict `CI=true` build treats the existing repository-wide ESLint/autoprefixer warnings as errors and fails; those unrelated warnings were not changed. Native device checks below remain required; React rendering tests and the browser harness do not establish TestFlight readiness.

## Blocked / not yet verified

- iOS and Android native device UI, including real WebView startup/handshake, keyboard/date/time inputs, safe areas, Android Back, app background/resume, cold relaunch, native share sheet, and permission changes while the app is open. The Android emulator started, but this session's UI controller could not select its window; iOS simulator tooling reported that additional packages require installation. JS export and browser checks do not replace these checks.
- Exact working-time entry in the mobile browser automation: the automation did not commit the browser's segmented `input[type=time]`. The draft/publish UI round used Start pending; time values and API transport were tested separately. Real phone time entry remains required.
- Complete physical regression of photo uploads alongside navigation, including stored interrupted photos. Automated queue/compression tests passed, but physical device testing is still required.
- Staging/provider integration remains unverified. The signed production-profile iOS build passed and is available in TestFlight; physical-device acceptance remains outstanding.
- Six pre-existing Scheduler workflow tests use fixed November dates and fail against the current December clock. Access tests passed. The new acceptance fixtures use future dates; those existing test fixtures were not changed.

## Release requirements

1. Complete: the user deployed the web integration. The production `/native/scheduler` entry and updated bridge/mobile stylesheet were verified on December 14.
2. iOS build complete: TestFlight 1.26.0 (1.0.44) includes the new native dependencies. Complete the native checks above with fictional/staging users. Android preview and device acceptance remain outstanding.
3. Confirm required PMs already have the appropriate Scheduler access flag and a Schedule Profile; this change performs no bulk account changes.

Do not label this production-ready until the native-device checks are complete. No known in-scope defect is intentionally left unresolved, but untested native paths remain material release requirements.

## TestFlight delivery — December 14

- [EAS build](https://expo.dev/accounts/edelgado/projects/livetakeoff/builds/85f0b43a-c385-46c2-83b6-69d04b125b66): finished, iOS 1.26.0 (1.0.44).
- [Apple submission](https://expo.dev/accounts/edelgado/projects/livetakeoff/submissions/acea6dc9-b300-4311-a333-5e65983b73f1): finished at 10:52:53 AM ET.
- App Store Connect: processing `VALID`, internal state `IN_BETA_TESTING`, not expired. Existing `Team (Expo)` internal group has the build assigned and includes Enrique's tester account.
- Production web integration: user-deployed commit `3de82820422045db02b62220fbadcebbb12470cf`; the live bundle includes `/native/scheduler`, `lto.scheduler.v1`, and the verified mobile layout changes.
- No public App Store release was submitted for 1.26.0. TestFlight availability establishes delivery, not completion of the device acceptance checks above.
