# Mobile SMS MFA acceptance — December 17, 2026

Scope: verify mobile login with MFA enabled and disabled before the iOS release.
The application code tested is commit `37d9820`, with additional local test coverage.
Release metadata is being advanced to 1.27.0; no login behavior was changed during
this verification round.

| Area | Result | Evidence |
| --- | --- | --- |
| MFA disabled | Passed | Direct password login, no MFA request, credentials saved and correct landing screen. |
| MFA enabled | Passed | Password alone stores no credentials; incorrect SMS code is rejected; valid SMS code immediately signs in, including enrollment, with no recovery-code screen. |
| Roles and access | Passed | iOS and Android platform branches, each with admin, account manager, coordinator, mixed coordinator/PM, and Scheduler-only mixed-role fixtures, with MFA on and off. |
| Session lifecycle | Passed | Cold restore, invalid access token followed by a real API refresh, logout, and photo queue ownership cleared at logout. |
| MFA rollout transitions | Passed | Admin enabling or disabling MFA invalidates existing sessions; next login follows the updated API policy. Tested with mixed-role users on both platforms. |
| Management and failure recovery | Passed | Existing tests cover admin management, SMS failure, cancellation, no authentication bypass, and phone-number format guidance. |
| Local API integration | Passed | 29/29 tests over real localhost HTTP and isolated PostgreSQL `test_lto_mfa`; Twilio delivery/check adapters simulated. Fictional fixtures were removed afterward. |
| Other authentication regressions | Passed | 34 tests for MFA, Scheduler login/session and customer recovery; 24 opt-in HTTP tests skipped in this offline run. MFA HTTP tests ran separately above. |
| Apple distribution | Passed | iOS 1.27.0 (1.0.55) built and uploaded successfully. Apple reports VALID / IN_BETA_TESTING, assigned to the existing Team (Expo) group including Enrique. The exact binary is selected on the App Store draft. |
| Physical iPhone workflow | Not yet tested | Requires testing the new 1.27.0 TestFlight binary. Native controls/SecureStore were adapters in automated tests. |
| Real SMS on final mobile binary | Not yet tested | No external messages were sent during this acceptance run. |

Logs for this run:

- `/private/tmp/lto-mobile-mfa-http-matrix.log`
- `/private/tmp/lto-mobile-mfa-regressions.log`

The opt-in HTTP matrix in `mfa.test.cjs` requires fictional `mfa-login-*` fixtures
from the isolated acceptance server, and refuses non-localhost API URLs. It runs
the actual login component, authentication provider and services, with native UI
and storage adapters; it is not physical-device testing.

## Final TestFlight check

On the exact release binary, check login with MFA off, then login with MFA on,
including SMS receipt, incorrect code rejection and immediate login after a valid
code. Check numeric keyboard/input, resend, cancel/retry, cold launch, sign-out and
sign-in, and the account's normal Jobs or Scheduler landing screen. TestFlight
uses the production API; MFA settings must be changed intentionally on a test
account. Do not enable MFA for users still relying on older mobile versions.

After TestFlight delivery, the user explicitly requested production release.
The exact 1.27.0 (1.0.55) binary was submitted on December 17 at 10:01 AM EST,
and Apple confirmed Waiting for Review with automatic release after approval.
No additional physical-device testing was performed during submission; the user
did not separately report final device-check results. Existing December 14
Scheduler acceptance applies to 1.26.0, not this MFA update. This release record
does not change the testing limits above.
