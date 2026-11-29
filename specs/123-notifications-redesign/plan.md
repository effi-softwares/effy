# Implementation Plan: Notifications Redesign and Complete Driver Notifications

**Branch**: `123-notifications-redesign` | **Date**: 2026-11-29 | **Spec**: [spec.md](spec.md)

## Summary

The inbox read gains two facts worked out when it is read: the thread an item belongs to (one order, one run) and the order
number. Archiving and reading act on a thread. The three clients fold their loaded items by thread. Customer settings become
rows with one of four answers, sent through the existing preferences route in one change. Drivers get nine new notification
types and real words, written by `notify()` in the transactions that already exist, plus one new route that sends a test.

## Technical Context

**Language/Version**: TypeScript 5.9 (Node Lambdas, React 19 / Next 16), Kotlin 2.4 + Compose Multiplatform 1.11, SQL (PG 16)
**Primary Dependencies**: none new
**Storage**: one migration - `notification_type_check` gains ten types; no new table or column
**Testing**: Vitest (unit + container), Kotlin host tests, existing guards
**Target Platform**: shared gateway services `driver`, `fleet` (staff gateway), `customer`, `shop`; customer-web; both KMP apps
**Constraints**: shared gateway +1 route (within capacity test); storefront first load unchanged (account pages only);
no notification stores anything new; lock-screen rule of FR-017
**Scale/Scope**: 2 web routes, 4 app screens, 14 driver events

## Constitution Check

| Principle | Check | Result |
|---|---|---|
| I. Spec-driven | spec, plan, tasks | Pass |
| II. Shared contracts | DTO fields in shared-types, generated Kotlin; folding and answers in shared-types with Kotlin twins and the same test cases | Pass |
| III. One backend | existing services; one route on the shared gateway | Pass |
| IV. Auth isolation | audience fixed per service as 110; test goes to the caller's own sub only | Pass |
| V. Design | existing tokens and kits; no card layouts (the one boxed element is the pinned notice, a state that must stand apart); sheets not dialogs in the app; no red | Pass |
| VI. Architecture | ViewModel → UseCase → Repository kept; raw SQL; one writer per table kept (`notify`, `read`, `inbox`, preferences) | Pass |
| VII. Telemetry | `notification_setting_changed` keeps its shape (channel = answer); new `driver_test_notification_sent` | Pass |

Re-checked after design: passes.

## Project Structure

```text
db/migrations/20261201090000_driver_notifications.sql
packages/shared-types/src/{notification-inbox,notification-preferences,driver,driver-run-words}.ts
packages/legal-content/src/consent/marketing.json
apis/edge-api/shared/src/notifications/{catalogue,inbox,inbox-handlers,read}.ts
apis/edge-api/fleet/src/shared/driver-push.ts  + callers in sequence, holdings, duty, exceptions, planner, dispatch, assignments
apis/edge-api/driver/src/{devices/test-notification.ts,functions/driver-notifications-v1-test-post.ts}
apps/customer-web/components/notifications/*, app/(account)/account/notifications/**
apps/customer-mobile/…/features/notifications/**, core/presentation/EffyFrame.kt
apps/driver-mobile/…/features/inbox/**, features/account, app/DriverShell.kt
```

## Deploy order

`make db-up` → `fleet`, `driver`, `customer`, `shop` → customer-web → the two app builds. The old apps and site ignore the new
fields; the new ones need them, so services first. The consent wording version changes with `customer` + customer-web together.
