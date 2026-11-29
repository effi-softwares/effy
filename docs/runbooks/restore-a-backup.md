# Restoring a database backup

People who deleted their account after the backup was taken come back with it. They must be erased again **before anyone
can use the system** (spec 122 FR-021). The list of erased accounts is kept outside the database, in the private bucket
`effy-<env>-erasure-ledger`, for 400 days; it holds internal ids only.

1. Keep the system closed: no console, app or website traffic to the restored database yet.
2. Restore the backup (RDS console or CLI) and point the environment at it (`make apply`).
3. See who came back. Use a date **a day before** the backup was taken:

   ```
   make reapply-erasures ENV=dev SINCE=2026-11-01
   ```

4. Erase them again:

   ```
   make reapply-erasures ENV=dev SINCE=2026-11-01 APPLY=1
   ```

   This marks them due. The hourly `accountErasure` run does the rest; to run it now:

   ```
   aws lambda invoke --profile ef --region ap-southeast-2 --function-name effy-edge-customer-dev-accountErasure /dev/null
   ```

   Nobody gets a second "your account has been erased" email.
5. Run step 3 again. It must say **0 are back**. Then open the system.

If it stops with "is not an erasure record", look at that object before going on: do not skip it.

Orders, refunds and points come back as they were in the backup. That is a separate question from erasure.
