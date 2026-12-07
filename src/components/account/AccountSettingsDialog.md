## AccountSettingsDialog

**Purpose:** Account self-service dialog — pick the account's main character (with per-character role display), toggle preferences (travel animation, routing through Zarzakh, signature indicators, sound cues), see and revoke the account's API tokens, and reach account deletion.
**File:** `src/components/account/AccountSettingsDialog.tsx`

### Props

| Prop | Type | Required | Description |
|---|---|---|---|
| open | boolean | yes | Controlled open state |
| onOpenChange | (open: boolean) => void | yes | Open-state setter (owned by `CharacterPanel`) |
| characters | AccountCharacter[] | yes | The account roster (`id`, `name`, `status`, `authzLevel`) |
| mainCharacterId | string \| null | yes | Current main; `null` until bootstrapped on first login |
| activeCharacter | { id: string; name: string } | yes | The signed-in character; its name is the delete confirmation phrase |
| travelAnimation | boolean | yes | Initial state of the connection-travel-animation toggle |
| routeAllowZarzakh | boolean | yes | Initial state of the "Allow routing through Zarzakh" toggle (off by default) |
| signatureIndicators | SignatureIndicatorAccountSettings | yes | Global cap + the account's override (`null` = use default) + the two toggles |
| soundPrefs | SoundPrefs | yes | The account's saved sound preferences (master switch, volume, per-event enable + sound id); pushed into the engine whenever its content changes |

### Renders
A roster list — each row shows portrait, name, role label (Member / Manager / Admin), and either a "Main" marker (current main), the kicked/banned status, or a "Set as main" button. Below it, a "Show connection travel animation" checkbox row, an "Allow routing through Zarzakh" checkbox row (with a note that routes to or from Zarzakh work either way), a "Signature indicators" section (two toggles + a "Mark stale after" hours input), a "Sounds" section (master checkbox, volume slider, one row per `SoundEvent` with an enable checkbox and a `SoundPicker`, then a "Muted systems" block (a "Home system" row and one row per `systemMutes` entry, each with three toggle chips in `SOUND_MUTE_GROUPS` order labelled from `SOUND_MUTE_GROUP_LABELS`, the system rows adding a remove button, and a hint pointing at the map's right-click menu), then a "Your sounds" block with an "Add file" button and one row per imported sound carrying a preview and a remove button), then the `AccountApiTokens` section, then a destructive-bordered "Delete account" section embedding `DeleteAccountDialog`. Everything below the header sits in a scrolling body within a capped dialog height, so the title and close button stay pinned.

### Behaviour & Interactions
- `mainId` is local optimistic state seeded from `mainCharacterId`; clicking "Set as main" calls `setMainCharacterAction` in a transition and moves the marker on success, toasting on failure.
- Only `active` characters that aren't already main are selectable; the in-flight transition disables all set-main buttons.
- `travelOn` is local optimistic state seeded from `travelAnimation`; toggling the checkbox calls `setConnectionTravelAnimationAction` in a transition, reverting + toasting on failure. `zarzakhOn` works the same way through `setRouteAllowZarzakhAction`. All three transitions share the one `pending` flag.
- A successful Zarzakh save is announced to the device's other tabs (`announceRouteAllowZarzakh`). A tab that receives one sets `zarzakhOn` and calls `router.refresh()`, so its Routes panel gets the new `allowZarzakh` prop and re-plans — the `route-plan` endpoint reads the saved value on every request, so the checkbox and the plan never disagree.
- Sound prefs live in the engine, not in dialog state: the section renders `useSoundPrefs()` and every edit goes through `getSoundEngine().setPrefs`, so the engine, the map's cue surfaces and the dialog all read one copy. Every control persists the whole blob through `saveSoundPrefs` (`@/lib/sounds/savePrefs`), which rolls back and toasts on failure. This dialog and the map's `SystemSoundMuteItem` (both through `saveSoundPrefs`) are the engine's only `setPrefs` writers, and `CharacterPanel` mounts the dialog (closed) on every authenticated page, so the engine holds the account's prefs wherever a cue can fire. Volume commits on pointer release, key release and blur rather than per drag frame, so it is the one field that can sit ahead of the server; a rollback restores the last committed volume. Enabling an event, or picking a sound for it, previews that sound — `engine.preview` bypasses the master switch and mute, so the picker and its preview button stay live with sounds off. The volume slider, the per-event checkboxes and the mute chips are disabled while the master switch is off, and every control in the section is disabled while a commit is in flight, so two sound commits can never overlap and a rollback can only ever undo the newest one. Event labels and descriptions come from `SOUND_EVENT_LABELS`.
- The `soundPrefs` prop is pushed into the engine on mount and again whenever its content differs from the last copy pushed, so a save made on another device lands on the next server render. A re-render carrying the same saved content leaves an in-flight optimistic edit alone.
- A successful sound save is announced to the device's other tabs (`announceSoundPrefs`); a tab that receives one pushes the blob into its engine and takes its volume as committed, so its map's cue surfaces follow without a reload.
- "Your sounds" is device state, not account state, rendered by an inner section that exists only while the dialog is open, so the IndexedDB store is read when someone opens the settings rather than on every page load. It reads `useCustomSounds()` and writes through `getCustomSoundStore()`, outside the `SoundPrefs` blob and outside the `pending` transition. The "Add file" button opens a hidden `audio/*` file input, which is cleared after every pick so re-choosing the same file fires again; a rejected import toasts the store's reason and an accepted one previews itself straight away. Removing a sound an event still names leaves the pref alone — the engine falls back to that event's default chime.
- Signature-indicator prefs (`showStale`, `showUnscanned`, `thresholdHours`) are local optimistic state. `commitSigPrefs(next)` persists all three at once (the action takes the full set): the hours field is parsed, clamped client-side to `[1 min, globalThresholdMinutes]`, converted to minutes (blank ⇒ `null` = use default), then sent via `setSignatureIndicatorPrefsAction`; failure rolls all three back and toasts. The threshold input is disabled when `showStale` is off. Server re-validates the cap.

### Emits / Calls
- `setMainCharacterAction(id)`, `setConnectionTravelAnimationAction(enabled)`, `setRouteAllowZarzakhAction(enabled)`, `setSignatureIndicatorPrefsAction({ thresholdMinutes, showStale, showUnscanned })` — from `@/app/(app)/actions/account`
- `saveSoundPrefs(next, prev)` — from `@/lib/sounds/savePrefs`
- `announceRouteAllowZarzakh(enabled)`, `subscribeRouteAllowZarzakh(listener)` — from `@/lib/map/routeZarzakhSync`
- `useRouter().refresh()` — from `next/navigation`, on another tab's Zarzakh save
- `setSystemSoundMute(...)`, `removeSystemSoundMute(...)` — from `@/lib/sounds/prefs`
- `getSoundEngine().setPrefs(prefs)` / `.preview(soundId)`, `useSoundPrefs()` — from `@/lib/sounds/engine`
- `subscribeSoundPrefs(listener)` — from `@/lib/sounds/prefsSync`
- `getCustomSoundStore().add(file)` / `.remove(id)`, `useCustomSounds()` — from `@/lib/sounds/customStore`

### Depends On
- `AccountApiTokens` — the account's API tokens on every map, with revoke and the block banner
- `DeleteAccountDialog` — the type-to-confirm deletion flow
- `SoundPicker` — the per-event sound select + preview button
- `Dialog`, `Avatar`, `Button` UI primitives

### Exports
- `AccountCharacter` type — `{ id; name; status; authzLevel }`, the roster row shape.
