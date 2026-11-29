# Data model: 123

**Migration** `20261201090000_driver_notifications.sql`: `notification_type_check` adds `run_open`, `run_overdue`,
`run_go_ahead`, `delivery_report_closed`, `package_hold_settled`, `vehicle_cleared`, `vehicle_changed`, `duty_ended`,
`returns_due`, `driver_test`. Down removes rows of those types, then the old check. No column, no table.

| Type | Category | Dedupe scope | Destination | Thread |
|---|---|---|---|---|
| run_open | work | round | run | run |
| run_overdue | work | round | run | run |
| run_go_ahead | work | round | run | run |
| delivery_report_closed | work | exception | today | - |
| package_hold_settled | work | hold | today | - |
| vehicle_cleared | work | check | today | - |
| vehicle_changed | work | holding + issued/returned | account | - |
| duty_ended | work | session | today | - |
| returns_due | work | round | today | run |
| driver_test | work | minute | account | - |

`InboxItemDTO` + `thread: string | null`, `orderNumber: string | null`.
`Answer = "both" | "push" | "email" | "off"` (shared-types; not on the wire).
