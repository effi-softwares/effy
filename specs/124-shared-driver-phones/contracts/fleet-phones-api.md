# Contract: back-office ↔ `fleet-phones` (staff gateway)

New stack `fleet-phones` from the `fleet` source (`apis/edge-api/fleet/serverless.phones.yml`). Eleven routes. Roles:
**admin, manager** write; **csa** reads lists and records only. Every write is audited (`admin.audit_log`) and
announces the live kind `phones`. Writes take the `revision` in the body where a record has one (`409 stale`).

| Route | Purpose | Answer |
|---|---|---|
| `GET /fleet/v1/phones` | the list (`parseListQuery`: `q`, `status=registered\|removed`, `signedIn=anyone\|someone\|no_one`, sort `name`\|`last_seen`\|`registered`, then id) | `{ items: PhoneRow[], total, next }` |
| `POST /fleet/v1/phones/codes` | `{ name }` → make a registration code | `201 { codeId, code, qr, expiresAt }`; `409 phone_name_taken` |
| `GET /fleet/v1/phones/codes/{codeId}` | the waiting dialog re-reads on the `phones` update | `{ state: "waiting"\|"used"\|"cancelled"\|"expired", phoneId? }` |
| `POST /fleet/v1/phones/codes/{codeId}/cancel` | Cancel this code | `204` |
| `GET /fleet/v1/phones/{phoneId}` | the record | `PhoneRecord` |
| `PATCH /fleet/v1/phones/{phoneId}` | rename `{ name }` | `200 PhoneRecord`; `409 phone_name_taken` |
| `POST /fleet/v1/phones/{phoneId}/remove` | `{ reason: "lost"\|"retired"\|"other" }` | `200 PhoneRecord`; signs out the drivers on it (research R5) |
| `GET /fleet/v1/phones/{phoneId}/sessions` | sign-ins on this phone (`parseListQuery`, newest first) | `{ items: SessionRow[], total, next }` |
| `GET /fleet/v1/phones/{phoneId}/activity` | the activity drawer (`activityResponse`) | 104's shape |
| `POST /fleet/v1/drivers/{driverId}/pin/unlock` | Unlock PIN | `204`; `409 pin_not_locked` |
| `POST /fleet/v1/drivers/{driverId}/pin/clear` | Clear PIN | `204`; emails the driver |

`PhoneRow = { id, name, model, appVersion, signedIn: { driverId, name, initials, since, method }|null,
lastSeenAt, registeredAt, registeredBy, removedAt?, stale: boolean }` - `stale` when not seen for 7 days (the warning
icon in the list). *App locked is not knowable on the server (the lock is on the phone); the design's "App locked" tag
is dropped and the design updated.*

`PhoneRecord = PhoneRow + { osVersion, platform, removedBy?, removedReason?, revision, wrongPinsToday }`

`SessionRow = { id, driver: { id, name, initials }, startedAt, endedAt|null, method, endReason|null }`

The driver detail (`GET /fleet/v1/drivers/{id}`, existing) gains `pin: { state: "none"|"set"|"locked", changedAt,
lockedAt, lockedPhone: { id, name }|null }` and `phoneSession: { phoneId, phoneName, since }|null` - no new route.

Staff gateway: 213 (after Stage A) + 11 = **224/300**.
