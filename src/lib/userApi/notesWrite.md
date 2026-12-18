## notesWrite.ts

**Purpose:** Serve handlers for map note create, update and delete on `/api/v1/notes*`.
**File:** `src/lib/userApi/notesWrite.ts`

`import 'server-only'`. Requires scope `notes_write`. The account main acts as `characterId`; optional `via.client` from `userApiVia(record)`.

---

### serveUserApiNoteCreate(request, record): Promise<UserApiMutationOutcome>
`POST /api/v1/notes`. Body: `title`, `positionX`, `positionY`, optional `content`, `severity` (`map_note_severity`). Delegates to `createNote`. Invalidates the cached `notes` projection on success.

### serveUserApiNoteUpdate(request, record, ctx?): Promise<UserApiMutationOutcome>
`PATCH /api/v1/notes/[noteId]`. Partial patch of title, content, severity, `locked`, position. Delegates to `updateNote`.

### serveUserApiNoteDelete(request, record, ctx?): Promise<UserApiMutationOutcome>
`DELETE /api/v1/notes/[noteId]`. Hard-deletes the note. Delegates to `deleteNote`.

### Depends On
- `src/lib/map/mutations/notes.ts`, `aperture.config` (note length limits), `./mutationHelpers`, `./cache`.