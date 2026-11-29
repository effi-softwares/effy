# Contracts: 123

- `GET /{aud}/v1/notifications`: each item adds `thread` and `orderNumber` (both nullable). `category` may be a comma list.
- `PATCH /{aud}/v1/notifications/{id}` and `POST /{aud}/v1/notifications/{id}/read`: unchanged shapes; they act on the item's
  thread up to the item (R3).
- `POST /driver/v1/notifications/test` (driver authorizer) → 202 `{ "sent": true }`; 409 `no_phone`; 429 `test_too_soon`.
- `PATCH /customer/v1/notification-preferences`: unchanged.
