## userApiDeviceCleanup.ts

**Purpose:** Cron task that deletes expired and aged terminal device-authorization rows from `ap_user_api_device`.
**File:** `src/lib/jobs/tasks/userApiDeviceCleanup.ts`

### reap()
Expires approved sessions past `expires_at` via `expireApprovedDeviceSession` (revoking minted tokens), then deletes pending expired rows and aged terminal rows older than `USER_API_DEVICE_RETENTION_DAYS`, plus expired socket tickets, in `JOB_DELETE_BATCH_SIZE` chunks.