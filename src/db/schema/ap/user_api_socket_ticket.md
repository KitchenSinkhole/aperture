## user_api_socket_ticket.ts

**Purpose:** Single-use, short-lived tickets binding a `/ws/app` upgrade to one user API token.
**File:** `src/db/schema/ap/user_api_socket_ticket.ts`

### Table `ap_user_api_socket_ticket`

| Column | Notes |
|---|---|
| `ticket_hash` | PK; sha256 hex of the raw ticket |
| `token_id` | FK `ap_map_api_token`, CASCADE |
| `map_id` | FK `ap_map`, CASCADE |
| `expires_at` | ~30s TTL |
| `consumed_at` | set on first successful upgrade |
| `created_at` | default now |

Indexes on `token_id` and `expires_at`. Expired rows are reaped by `user-api-device-cleanup`.