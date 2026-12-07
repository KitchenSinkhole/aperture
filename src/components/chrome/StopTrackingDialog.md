## StopTrackingDialog

**Purpose:** Confirmation dialog for "Stop tracking everywhere", shared by the Characters panel's per-character menu item and its "Stop tracking all characters everywhere" button.
**File:** `src/components/chrome/StopTrackingDialog.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| open | boolean | yes | Controlled visibility |
| onOpenChange | (open: boolean) => void | yes | Visibility change; ignored while the stop is in flight |
| targets | `StopTrackingTarget[]` | yes | Characters to stop: an `AccountCharacterTracking` plus `name` |
| allCharacters | boolean | yes | Whether this is the all-characters action; picks the title and copy |
| onStopped | () => void | yes | Called after the stop action returns, so the caller can re-fetch |

### Renders
A small modal: a title naming the character (or "all characters"), a description saying tracking stops on every map and "Track on new maps" turns off (per-map tracking is restored from each map, the setting from the panel), a list of every target tracked somewhere with the names of its viewable maps plus a count of other maps, and Cancel / destructive "Stop tracking" buttons.

### Behaviour & Interactions
- Targets with no tracked maps are not listed, but every target's id is sent to the action, so their "Track on new maps" turns off too.
- Confirm calls `stopTrackingEverywhereAction(ids)`. On success it toasts the `removed` count, closes, and calls `onStopped`; on failure it toasts the error, calls `onStopped` (a partial stop may have landed), and stays open.

### Emits / Calls
- `stopTrackingEverywhereAction(characterIds)` from `src/app/(app)/actions/character.ts`.

### Depends On
- `Dialog` primitives, `Button`, `sonner` toast.

### Exports
- `StopTrackingTarget` (type) — `AccountCharacterTracking` (from `@/types`) `& { name: string }`.
