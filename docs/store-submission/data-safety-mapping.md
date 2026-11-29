# Google Play Data Safety - Mapping (customer-mobile, Android)

**Purpose**: fill the Play Console *Data safety* form so answers match the
[Privacy Policy](../../packages/legal-content/src/documents/privacy-policy/v3.md) and the
[Apple App Privacy mapping](./app-privacy-mapping.md) (SC-004). Derived from
`packages/legal-content/src/inventory.ts`. Inconsistent answers trigger review flags - keep all three
in sync.

## Data collected & shared

| Play data type | Collected | Shared | Purpose | Processor |
| --- | --- | --- | --- | --- |
| Name | Yes | Yes (service providers) | Account management, App functionality | Cognito |
| Email address | Yes | Yes | Account management, App functionality | Cognito, Google sign-in |
| Address | Yes | Yes | App functionality (delivery) | AWS |
| Purchase history | Yes | Yes | App functionality, Legal | AWS |
| Payment info | Yes | Yes | App functionality (payment) | Stripe |
| App interactions / usage | Yes | Yes | Analytics, App functionality | PostHog |
| Crash logs / diagnostics | Yes | Yes | Analytics (stability) | Firebase Crashlytics |
| Device or other IDs (push token) | Yes | Yes | App functionality (notifications) | FCM |
| Support messages | Yes | Yes | Customer support | AWS |
| Location | **No** | - | - | - |

- **Shared for advertising / cross-app tracking**: **No** for every row.
- **Data sold**: **No**.

## Security practices (Data safety form)

- **Encrypted in transit**: Yes.
- **Users can request data deletion**: Yes - see below.
- **Committed to Play Families policy / follows Play policy**: confirm at submission.

## Account & data deletion (User Data policy)

- **Does the app let people create an account?** Yes (email and password, or email and one-time code).
- **In-app**: Account → Privacy & data → Delete account (034, 113, 122). Closes straight away; erased after 30 days.
- **Web (required by Google, reachable without the app)**:
  **`https://effyshopping.com/delete-account`**
- ⚠ The deletion URL entered in the Data safety **deletion section MUST equal** the URL cited in the
  Privacy Policy (SC-008). Both are `https://effyshopping.com/delete-account`. The
  [Privacy Policy](../../packages/legal-content/src/documents/privacy-policy/v3.md) links to exactly
  this URL.
- **What is deleted** (after 30 days, within 24 hours of the date): Profile and sign-in · Addresses · Saved cards · Saved
  items and lists · Cart and points · Messages and feedback; also notification and marketing choices, device
  registrations, and the product analytics linked to the account.
- **What is kept, and why** - word for word `KEPT_ITEMS` in `packages/shared-types/src/account-deletion.ts`, which the app, the
  website, the public page and the Privacy Policy all say:
  - **Orders, receipts and refunds** - Tax rules require it. Your name and street address are removed, except on tax
    invoices you asked for.
  - **Delivery photos** - Up to 6 months, in case a payment is disputed.
  - **Misuse records** - Only if an account was barred: a scrambled copy of its email and phone.
- **Can people ask for some data to be deleted without deleting the account?** Yes for what they can remove themselves
  (addresses, saved cards, saved items and lists); otherwise no separate request form.

## The driver app

- **Does the app let people create an account?** **No.** Drivers are Effy employees whose accounts are made and removed by
  Effy; there is no sign-up in the app or anywhere it links to. Account deletion (Apple 5.1.1(v), Google's account deletion
  policy) applies to apps that let people create accounts, so neither form needs a deletion address for it.

## Play Console fields

- **Privacy Policy URL**: `https://effyshopping.com/legal/privacy-policy`.
- **Account deletion URL**: `https://effyshopping.com/delete-account`.
