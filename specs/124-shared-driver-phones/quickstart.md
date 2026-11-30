# Quickstart: Shared Driver Phones (124)

How to prove the feature works. The operator runs every step that touches AWS or the database (CLAUDE.md, "Mode of
work"); Claude writes the code and these steps.

## Before you start

- The constitution amendment (v4.1.0) is approved.
- Two Android phones (or one phone and the emulator) with a build of the driver app from this feature, and two active
  drivers in dev (call them Priya and Tom), each with work today.
- Back-office signed in as a manager.

## Deploy order (dev)

1. **Stage A - the catalogue gateway**: `make apply ENV=dev` (new API, domain, SSM values) → `make edge-deploy SERVICE=catalog ENV=dev`
   and `SERVICE=inventory-staff` (now attached to the catalogue gateway) → back-office deploy (routes catalogue calls
   to the new URL). Check: back-office › Catalogue and a shop's stock page load; `make gateway-usage ENV=dev` shows staff
   ≈ 213, catalogue ≈ 45.
   Deploy `SERVICE=admin` too: the hourly gateway-usage function reads the new gateway's id.
2. **Stage B**: `make apply ENV=dev` (PIN pepper secret SHELL, its SSM ARN, alarm) → seed the pepper, ONCE (changing it
   later makes every PIN wrong):

   ```bash
   aws secretsmanager put-secret-value --profile ef --region ap-southeast-2 \
     --secret-id effy-dev-driver-pin-pepper --secret-string "{\"key\":\"$(openssl rand -hex 32)\"}"
   ```

   → `make db-up ENV=dev` → `make edge-deploy SERVICE=auth ENV=dev` → `SERVICE=notifications` (the PIN emails) →
   `SERVICE=driver` → `SERVICE=fleet` (driver detail gains `pin`) → `SERVICE=fleet-phones` → back-office → driver app
   build (`make dm-apk`).

Order matters: `auth` before `driver`, or a ticket could be issued that the trigger does not understand (it would fall
back to an email code - safe, but the PIN would fail).

## Checks

| # | Do | Expect |
|---|---|---|
| 1 | Back-office › Fleet › Phones › Add a phone, name "Van 3 phone", Create code | QR + code, "Waiting for the phone…", 10-minute countdown |
| 2 | On phone A: sign-in screen › Set up as an Effy phone › scan | "This is now an Effy phone · Van 3 phone"; back-office dialog closes by itself and the list shows the phone (live update, no refresh) |
| 3 | Same code on phone B | "That code didn't work." |
| 4 | Phone A: "I'm not listed" › Priya's email code | Asked to choose a PIN (twice). `123456` and `111111` refused with the harder-to-guess message |
| 5 | Phone A: End shift | "Who's driving?" with Priya under Working today; back-office shows No one on the phone; Priya's shift has ended. With packages still in her van it says which first |
| 6 | Tap Priya › her PIN | Signed in under 10 s (SC-001); back-office list shows Priya · PIN; **no email arrives** |
| 7 | Leave the app 10+ minutes, airplane mode on, reopen | Locked; PIN unlocks offline to the same screen (SC-002) |
| 8 | Offline: deliver a drop; Lock › Switch driver | "1 step is waiting to be sent"; no switch. Back online › Try again → sent, credited to Priya in back-office |
| 9 | Tom signs in on phone A | Priya's inbox/history not visible; a test notification to Priya does not arrive on phone A; Tom's does |
| 10 | Wrong PIN for Tom 5× | "PIN locked" on every phone; back-office driver page shows PIN locked; Unlock PIN → Tom's PIN works again |
| 11 | 10 wrong PINs across drivers within 15 minutes on one phone | Phone paused with a countdown; email-code sign-in still works |
| 12 | Clear Tom's PIN in back-office | Tom gets the "PIN was cleared" email; next PIN sign-in impossible, email code → choose a new PIN |
| 13 | While Tom is signed in on phone A, Remove phone A (Lost or stolen) | Within a minute phone A shows "This phone is no longer set up as an Effy phone" (SC-005); any request with the old token gets `401 signed_out`; no PIN works on phone A |
| 14 | Leave a phone signed in past 03:00 (or set `ends_at` in the past in dev) and reopen | Steps sent, then "Who's driving?"; the record shows Overnight |
| 15 | Personal (unregistered) phone | Email-code sign-in exactly as before; no roster, no PIN |
| 16 | Shop and back-office sign-in | Unchanged; email code still arrives (the ticket path is driver pool only) |

## Automated

- `pnpm --filter @effy/edge-shared test` (phones: signature, PIN hash, limits, roster, writers; container tests on a
  local Postgres - see memory "container tests without Docker").
- `pnpm --filter auth test` (ticket mode, other pools untouched, store failure falls back).
- `pnpm --filter driver test`, `pnpm --filter fleet test`, back-office tests incl. `tours.test.ts` (64 tours),
  `list-screens.guard`, `activity-logs.guard`, `skeletons.guard`.
- `gateway-capacity.contract.test.ts` (staff ≤ 270, catalogue and shared well under).
- Driver app: `./gradlew :shared:testAndroidHostTest` (`SharedPhoneWordsTest`, `PhoneManagerTest`, `PhoneRefusalTest`,
  `HandOverTest`, `OwnedWorkTest`, `PhoneViewModelsTest`, `DriverStoresGuardTest`). The screens: `DesignGalleryActivity`,
  `--es screen roster|pin|pin-locked|choose|ready|removed|account-shared`.
