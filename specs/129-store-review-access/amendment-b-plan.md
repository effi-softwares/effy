# Amendment B: two review sets that never meet (plan, 2026-12-12)

Status: **BUILT 2026-12-12; not migrated, deployed or walked.** The operator approved the plan and its proposed
decisions ("ok let's do this", 2026-12-12). What and why: `spec.md` § Amendment B. Constitution v4.6.0.

As built, three choices differ from the draft below: the code sign-ins and review orders lists stay one list for both sets
(each row names the person and the store) rather than `?set=`; a set's demo shop is made by `make review-ready`
(`ensureReviewShop`, from `REVIEW_SETS`), so `make review-seed` writes only the postcode and the shop names live in one file;
and review phones are named "Effy phone N", numbered across both sets (a reviewer only ever sees their own).

## Why

129 as built gives each store its own customer and driver, but everything around them is shared:

| Shared today | Where | What a reviewer can see because of it |
|---|---|---|
| One demo shop, "Effy Demo Pantry" | `shop_one_demo_uq`, `db/seeds/129_review_demo.sql` | The same shop in both stores' runs |
| One phone setup code, one pool of ten "Review phone N" | `review_phone_code` (`id = 1`), `roster.ts:46` | **Every review phone lists both stores' drivers** in "Who's driving?" |
| Vans | `review-ready.ts` → `ensureVan` takes **any free van** | In production a **real Effy van** would be issued to a reviewer |
| One switch, one end date | `review_access` (`id = 1`) | Google's code stays live for the whole of Apple's review window, and the other way round |
| Names | `REVIEW_ACCOUNTS`, `DEMO_RECIPIENTS`, `REVIEW_PHONE_NAME` | `hello+driver-apple@…`, "Demo recipient 1", "Review phone 2" |

The store rules allow all of the change (researched 2026-12-12): Apple 2.1 and Play's App access want working, reusable
demo sign-ins. Neither restricts how many there are, what they are called, or whether each store gets its own data.
Apple 2.3.1 is satisfied because the notes still describe everything, and the app's behaviour does not change.

## The new shape

Two **review sets**, `apple` and `google` (internal keys; a reviewer never sees either word). Each set has:

- 1 customer, 2 drivers (driver 1 is the one in the store's credentials field; driver 2 is in the notes)
- its own demo shop
- its own vans (made for it, flagged, never a real van)
- its own phone setup code and its own review phones
- its own switch and end date
- its own demo work, history orders and points top-up (already per account today)

**Shared (invisible to reviewers):** the demo postcode, the hub, the upkeep job, the page's activity log (filtered by set).
The postcode is coverage, not data. No reviewer sees another's anything through it, and because no real address uses it,
any street written at it is fictional by construction.

**Isolation rule, the one sentence:** nothing marked for one set is ever offered to, shown to, issued to or used by an
account of the other set, or by a real account; and nothing real is ever offered to a review account.

## Operator decisions (needed before building)

| # | Decision | Proposed |
|---|---|---|
| D1 (approved) | The six people's names and addresses | Apple set: customer **Olivia Hart**, drivers **Liam Brooks**, **Noah Reid**. Google set: customer **Emma Lane**, drivers **Jack Turner**, **Ava Collins**. Shops: **Corner Larder** (Apple), **Laneway Pantry** (Google). Fictional; to be checked against real Melbourne grocers before use |
| D2 | How the addresses work | **Six Google Workspace aliases** on `workspace-admin@effyshopping.com` (e.g. `olivia.hart@effyshopping.com`). The operator creates them. Alternative: `hello+olivia.hart@…` (no setup, still shows "hello+") |
| D3 | One switch or one per set | **One per set** (the review windows differ; a leaked code lives only while its store reviews) |
| D4 | Driver codes | **One code per set**, shared by its two drivers (Apple's form holds one credential pair) |

D1 and D2 replace constitution v4.4.0's four approved addresses: **constitution v4.6.0** is required, drafted with the
spec and approved by the operator before any code.

## Data (one new migration; committed migrations are never edited)

`db/migrations/202612xx090000_review_sets.sql`:

- **`review_access`**: one row per set (`set_key text PRIMARY KEY CHECK (set_key IN ('apple','google'))`) replaces
  `id = 1`. It carries the switch (`ends_at`, `turned_on_*`), the set's **driver code digest** (D4) and the set's
  **phone setup code digest**. `review_driver_code` and `review_phone_code` are dropped into it.
  `public.review_access_on(set text)` replaces the no-argument function. The no-argument one is kept as "any set on" only
  until the deploy is done, then dropped in the same feature's stage 2.
- **`review_account`**: six slots: `apple-customer`, `apple-driver-1`, `apple-driver-2`, `google-customer`,
  `google-driver-1`, `google-driver-2`, plus `set_key` generated from the slot. Existing rows: `apple-driver` →
  `apple-driver-1`, `google-driver` → `google-driver-1`. Routes keep `{slot}`.
- **`review_access_change`**: a `set_key` column; the slot check widened to six.
- **`shop.review_set`** (`apple` | `google` | NULL), unique per set. `is_demo` becomes a **generated column**
  (`review_set IS NOT NULL`), so every one of the 32 readers of `realShopSql` / `realPackageSql` keeps working without a
  redeploy. The existing demo shop becomes the Apple set's, renamed.
- **`vehicle.review_set`**: a review van belongs to a set. Issuing refuses a review van to a real driver, a real van to a
  review driver, and a van of the other set.
- **`shared_phone.review_set`**: `review` becomes generated from it, for the same reason as `is_demo`.
- Down migration restores the 129 A shape.

## Code

**`@effy/shared-types/review-access.ts`**, still the one file:
- `REVIEW_SETS`: per set, the store's label for back-office ("App Store", "Google Play"), the shop's code and name, the
  three recipients' names and street lines, and the van plates.
- `REVIEW_ACCOUNTS`: six entries (slot, set, role, address, person's name).
- `REVIEW_PHONE_NAME` becomes "Effy phone", numbered per set.
- A unit test fails any reviewer-visible string (person, shop, recipient, phone name) containing "review", "demo",
  "apple", "google", "test".

**`@effy/edge-shared/review`**, the one writer:
- `access.ts`: `setAccessOn(set, …)` / `setAccessOff(set, …)`, `setCode(set)` (one per set), `setPhoneCode(set)`.
  `mark` checks that the address and audience match the slot, as now, for six slots.
- `grants.ts`: each driver's grant takes its own set's digest and end. The grant's shape is unchanged, so **the auth
  triggers need no change and no deploy**.
- `demo-work.ts`: `demoPlace(set)` gives that set's shop and the shared postcode. `ownerFor(driver)` gives the same set's
  customer. Recipients come from `REVIEW_SETS[set]`.
- `sql.ts`: `isReviewDriverOfSetSql(driver, set)` beside the existing predicates (they stay as they are).

**Phones** (`shared/src/phones/`):
- `registry.ts`: the setup code is looked up by digest across sets. A match registers a phone **for that set** while that
  set is on, up to ten per set.
- `roster.ts`: a set's phone offers only that set's drivers.
- `startSession`: refuses a review driver on another set's phone (409 `driver_unavailable`, as today for real drivers).
- When a set's access ends, only that set's phones are removed (marked removed, never deleted).

**Driver service:** `driver/repository.ts` `review_closed` asks the driver's own set.

**Fleet:**
- `issueVehicle` enforces the van rule above.
- Back-office's fleet lists label review vans "Review van", like review accounts.

**`fleet-review` stack.** Same number of routes, so the staff gateway stays at its count:
- `PUT /fleet/v1/review-access` → `PUT /fleet/v1/review-access/sets/{set}` (switch and end date)
- `POST …/accounts/{slot}/code` → `POST …/sets/{set}/driver-code`
- `POST …/phone-code` → `POST …/sets/{set}/phone-code`
- mark, unmark, reset keep `{slot}`
- sign-ins, orders and activity take `?set=`
- `GET /fleet/v1/review-access` returns `sets: [{ key, on, endsAt, endsSoon, driverCode, phoneCode, shop, vans,
  accounts[3] }]` and the shared postcode and upkeep.
- Upkeep runs per set: ending one set's access ends only its demo work and phones.

**Back-office › Settings › Review access:**
- Two sections, **App Store** and **Google Play**. Each has its switch and end date, readiness for its three accounts,
  shop and vans, one driver code, the phone setup code and the phone count.
- Below them: the shared demo postcode, the last upkeep, and the activity log with a set filter.
- The tour (107) is rewritten and its `version` raised.

## Operator tools

| Tool | Change |
|---|---|
| `make review-seed POSTCODE=` | Makes **both** sets' shops (names from `REVIEW_SETS`) and the postcode. Renames the existing demo shop into the Apple set's. Idempotent |
| `make review-ready SET=apple\|google\|both UNTIL=` | Per set: 1 customer + 2 drivers (the person's name on each), marks, the set's driver code and phone code (kept unless `NEW_CODES=1`), switch on, **the set's own vans created and issued** (`REVIEW_SETS[set].vans`, never a free real van), one upkeep pass, readiness, secrets printed once grouped by store |
| `make review-check SET=…` | Signs in as all three accounts of the set. Checks **the phone lists exactly this set's two drivers**, and that driver 1 cannot start a session on the other set's phone |
| `make review-retire` (new) | Unmarks and deletes every marked review account whose address is not in `REVIEW_ACCOUNTS` (logins, records, grants; customers through 122's erasure), and their vans and phones. Reads the old addresses from the database, so they are written nowhere. Used once in dev for the four `hello+` accounts; prints what it would do first (`DRY_RUN=1`) |
| `make reset-shops` | Keeps both demo shops (`review_set IS NOT NULL`) |
| `make reset-drivers` | Unchanged: removes review drivers and vans too; `review-ready` makes them again |
| `make seed-fleet` | Unchanged (real dev vans only) |
| `db/seeds/061_fleet_dev.sql` | **Delete.** It predates `seed-fleet`, writes vehicles directly with SQL, and its first statement deletes **every** vehicle, review vans included. Nothing references it |

## Store texts

The four texts in `docs/store-submission/review/` are rewritten for their set: the person's address, "a second driver
account, `<driver 2>`, uses the same code", the set's phone setup code placeholder, no other set's anything.
`check-review-texts.mjs` also fails a text that names the other set's address or shop.

## Guards and tests

- `review-addresses.guard.test.ts`: the six addresses appear only in `review-access.ts`; it fails the retired pattern
  `hello+(review|driver)-(apple|google)` anywhere.
- New `review-sets.container.test.ts` (the isolation rule as a test): for each pair of set A and set B, and real, check:
  - the roster
  - startSession
  - demo work offered and assigned
  - van issue
  - order lists
  - sign-in lists
  - phone setup
  - access ending
  Nothing crosses.
- The existing review, phones and fleet container tests updated to six slots and per-set access.
- The words test on `REVIEW_SETS` (above).

## Docs

- Constitution v4.6.0: Principle IV's review-driver and review-phone exceptions per set, at most four review drivers, the
  six addresses replacing the four.
- CLAUDE.md: the 129 lines and "Four review addresses".
- FEATURE-HISTORY entry; `docs/store-submission/review-access.md`; the 129 quickstart.

## Rollout (the operator runs each step)

1. Create the six Workspace aliases (D2).
2. Approve constitution v4.6.0.
3. `make db-up ENV=dev`.
4. Deploy in this order: `SERVICE=driver` → `SERVICE=fleet` → `SERVICE=fleet-review` → back-office. Auth is unchanged.
   Other services are unaffected, because `is_demo` and `shared_phone.review` stay readable.
5. `make review-retire ENV=dev DRY_RUN=1`, then without `DRY_RUN`.
6. `make review-seed ENV=dev POSTCODE=<same postcode>` → `make review-ready ENV=dev SET=both UNTIL=<date>` →
   `make review-check ENV=dev SET=both` → `make store-texts`.
7. Stage 2 (after step 4 is live): a migration dropping the no-argument `review_access_on()`.

Production has no review data yet, so it gets steps 3–6 fresh (without retire) at its first submission.

## Build order (becomes tasks.md)

1. Decisions, then the spec section and constitution v4.6.0 draft.
2. `review-access.ts` sets and words test.
3. Migration + container test of the shape.
4. Shared writer: access, codes, grants, demo work, upkeep per set.
5. Phones: registry, roster, session.
6. Fleet: van rule; driver `review_closed`.
7. `fleet-review` routes, contract, view; back-office page and tour.
8. Tools: seed, ready, check, retire; reset-shops; delete 061.
9. Store texts and their check.
10. Isolation container test; all suites green.
11. Docs.
