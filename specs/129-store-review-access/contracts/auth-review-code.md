# Contract: the review driver code in the auth triggers

Driver pool only. Every other pool, and every driver without a grant, is untouched. Research R1, R2.

## CreateAuthChallenge (driver pool), in this order

1. 124's PIN ticket (unchanged).
2. `GetItem review#<pool>#<sub>`. Absent → step 4.
3. Present → this is a review driver; **never email**:
   - `expiresAt > now`, `digest` set, and `UpdateItem ADD count` on `review-tries#…` for this hour (≤ 6) and day (≤ 24)
     → `publicChallengeParameters = { maskedDestination }` (as for a code: the app shows its ordinary code screen),
     `privateChallengeParameters = { mode: "review", digest, expiresAt }`, `challengeMetadata = r1:<expiresAt>:<digest>`
     (later calls in the session reuse it, like the email envelope); metric `review_code_offered`;
   - otherwise → the closed envelope (`digest: ""`); metric `review_code_closed` or `review_code_limited`.
4. Today's emailed code (unchanged).

A store that does not answer in 1.5 s at step 2 is treated as **absent** (step 4): the email code goes to the approved
address, which only the operator reads. Metric `review_grant_unreadable`.

## VerifyAuthChallengeResponse

`mode === "review"`: correct iff the pool is the driver pool, the user exists, `now <= expiresAt`, and
`digestsMatch(digestCode("review:" + normalizeAnswer(answer), key), digest)`. On correct: `PutItem review-use#<pool>#<sub>`
(`windowStart = now`, `client = event.callerContext.clientId`, TTL 90 days); a failed write is metric
`review_use_unrecorded`, never a failed sign-in. On wrong: metric `review_code_failed`.

`DefineAuthChallenge`: unchanged (035's three attempts per session).

## The grant's one writer

`@effy/edge-shared/review` `grants.ts` - `writeGrant(driverId)` / `removeGrant(driverId)`, from Postgres: marked →
item with `digest` (or empty) and `expiresAt` (`epoch(ends_at)` while on and a code is set, else 0); unmarked → deleted.
`review.guard.test.ts` fails any other `review#` write, and any read of `review-use#` outside `fleet-review`.

## Alarms (Terraform, alerts topic)

`review_code_limited ≥ 1` in 5 min, `review_code_failed ≥ 10` in 1 h, `review_upkeep_failed ≥ 1` in 15 min.
