# Store Submission Checklist - customer-mobile (iOS + Android)

The itemised legal/privacy/deletion gate for submitting customer-mobile. States for each row:
`satisfied` · `operator-action` (built; the operator must enter it in the console) ·
`blocked-dependency` (needs work outside this feature). Feature 045.

Supersedes `specs/034-customer-account-center/SUBMISSION-BLOCKERS.md` Blocker 2 (privacy/terms did not
exist - they now do) and keeps its other blockers honest.

**What is still open, in one list: [before-submitting.md](./before-submitting.md).**

Where each app is published (public vs unlisted), the developer accounts and their cost:
[distribution-plan.md](./distribution-plan.md).

| # | Requirement | Store | State | Evidence / note |
| --- | --- | --- | --- | --- |
| 1 | In-app privacy policy link, easily accessible | Both | satisfied | Account → Privacy & data (web built; **mobile screen wiring pending**, see row 12) |
| 2 | Public, non-geofenced privacy policy URL | Both | satisfied | `https://effyshopping.com/legal/privacy-policy` (static route, 045) |
| 3 | In-app account deletion, easy to find, not deactivation; says how long it takes; confirms when complete | Apple 5.1.1(v) | **built (122), not yet deployed** | Review → code → done; restore for 30 days; emails at closing, restoring and erasure |
| 4 | In-app **and** web deletion; URL matches policy; names Effy, lists what is deleted and kept with periods | Google | **built (122), not yet deployed** | `https://effyshopping.com/delete-account`, cited identically in the Privacy Policy v3. ⚠ It must be **live on production** before the Play form is filled in |
| 5 | App Privacy details questionnaire | Apple | operator-action | Mapping in [app-privacy-mapping.md](./app-privacy-mapping.md) |
| 6 | Data safety form | Google | operator-action | Mapping in [data-safety-mapping.md](./data-safety-mapping.md) |
| 7 | Privacy Manifest (`PrivacyInfo.xcprivacy`) + SDK manifests | Apple | operator-action | App-level manifest **written**: `apps/customer-mobile/iosApp/iosApp/PrivacyInfo.xcprivacy` (auto-included via Xcode synchronized group). Operator: build + confirm the aggregated report (SDK manifests from Stripe/Firebase/PostHog) matches [app-privacy-mapping.md](./app-privacy-mapping.md) |
| 8 | EULA posture configured | Both | operator-action | Apple **Standard EULA** (no custom); see [eula](../../packages/legal-content/src/documents/eula/v1.md) |
| 9 | Reviewer notes: demo account with a password; delete an account of your own | Both | operator-action | [review-notes.md](./review-notes.md); the operator makes the account and enters the password in the stores |
| 10 | Permanent erasure matches the deletion claim | Both | **satisfied in dev (113), extended by 122 (not yet deployed)** | Hourly `accountErasure`; 122 adds delivery photos at 180 days, analytics at the provider, every stored file version, and re-erasing after a restored backup. Every sentence comes from one statement, held by tests |
| 10a | The stores' deletion pages re-read on the day of submission (122 SC-006) | Both | operator-action | Apple: developer.apple.com/support/offering-account-deletion-in-your-app · Google: support.google.com/googleplay/android-developer/answer/13327111 |
| 11 | Real-world identifiers resolved | Both | **operator-action** | Entity name, ABN, registered address, governing-law state are fail-loud placeholders in `packages/legal-content/src/identifiers.json`; `legal:check --release` blocks a release until supplied and lawyer-reviewed |
| 12 | Documents rendered/linked inside the mobile app | Both | operator-action | **Built**: native render of all 11 (`LegalScreens.kt` + `LegalMarkdown.kt`), nav, Terms→Privacy fixed, consent links at sign-up + checkout. Machine-verified (mobile-guard); operator: Gradle/iOS compile + on-device walk |

## Summary

- **Web + document content + store mappings + reviewer notes**: done and machine-verified.
- **Operator actions** (rows 5, 6, 8, 11): enter mappings/EULA/URLs in the consoles; supply and
  lawyer-review the legal identifiers.
- **Blocked dependencies** (rows 7, 10, 12): the iOS Privacy Manifest, the background erasure worker,
  and the mobile in-app document screens. None require an inaccurate statement to proceed.
