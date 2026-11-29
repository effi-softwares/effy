# Research: 123

- **R1 Thread is derived, never stored.** Customer: `category = 'orders'` → `order:<destination.orderId>`. Driver: a run type →
  `run:<entity_id>` (also for "taken off you", whose destination is Today). Everything else, every important item and every
  message: none. One SQL expression `THREAD_SQL` used by the list, the read and the archive. *Rejected*: a column (backfill,
  a second source for one fact); grouping on the server per page (cursor paging would split a thread and hide items).
- **R2 Clients fold what they have loaded** (`foldInbox`): items are newest first, so the first of a thread leads and later
  pages join it. The same small rule in TS and in each app, with the same cases in each test.
- **R3 Read and archive act on the thread up to the item named.** The row's leading item is sent; everything in the thread at
  or before it changes, so an update that arrives meanwhile stays. Archive writes one `now()`; undo restores the items of the
  thread with the same `archived_at`, which is exactly that action. No contract change: an item with no thread is itself alone.
- **R4 Order number**: joined at read by the order id; null when the order is not found.
- **R5 Driver tabs**: `category` accepts a comma list (`important,announcements`); `work`, `announcements`, `important` become
  filterable by drivers.
- **R6 Days**: Today, Yesterday, Last 7 days (2–6 days ago), Earlier; labels clock, weekday, "13 Nov". "This week" in the
  design was dropped: on a Monday it would be wrong.
- **R7 Answers** map to the existing route: Order updates/Points → the channels that differ. Offers/News → consent yes + the
  channels that differ; Off → consent no. Email on → the email words first (115). One PATCH, all or nothing (already so).
- **R8 Consent words**: the footnote changes, so the version is `marketing-2026-12`. Stored yeses are not tied to a version
  (`marketing_consent_current` reads the latest answer), so they stand.
- **R9 Driver words** come from a `run` in the notify subject (kind, when, stops), read in the same transaction by
  `driver-push.ts` (the one place fleet notifies drivers). Times through `formatDeliveryWindow` / `formatMoment`.
  Identity is in the words, so the inbox needs no extra line for a run.
- **R10 "Running late" = the platform's overdue rule** (093's `DUE` in `sequence/sql.ts`), first crossing within 15 minutes,
  once per run. "Packages to return" = `TO_RETURN_SQL` on a delivery run with no drop left, 30 minutes after the last was
  settled, within a day, once per run.
- **R11 "Run is open"**: opened in the last 15 minutes, still not finished, and assigned before it opened.
- **R12 The test** is an ordinary notification (`driver_test`, category `work`, push) with a fifteen-minute expiry; refused with
  409 `no_phone` when no device is registered and 429 `test_too_soon` within a minute. It proves the real path.
- **R13 Vehicle, duty, hold, report, waiver, clearance** are told inside the writers that already run once per real change.
