## route.ts (signatures/[signatureId])

**Purpose:** `PATCH` and `DELETE /api/v1/signatures/[signatureId]` — bearer-authenticated single-signature edits on the token's map.
**File:** `src/app/api/v1/signatures/[signatureId]/route.ts`

`[signatureId]` is `ap_map_signature.id` (the id from `GET /api/v1/signatures`).

**Depends on:** `userApiMutationRoute`, `signaturesWrite.ts`.