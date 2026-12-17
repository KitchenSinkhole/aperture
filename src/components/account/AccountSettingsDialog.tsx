'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Star, Trash2, Volume2, X } from 'lucide-react';
import { toast } from 'sonner';
import type {
  SignatureIndicatorAccountSettings,
  SoundEvent,
  SoundId,
  SoundMuteGroup,
  SoundMutes,
  SoundPrefs,
} from '@/types';
import {
  SOUND_EVENTS,
  SOUND_MUTE_GROUPS,
  removeSystemSoundMute,
  setSystemSoundMute,
} from '@/lib/sounds/prefs';
import { SOUND_EVENT_LABELS, SOUND_MUTE_GROUP_LABELS } from '@/lib/sounds/catalog';
import { getCustomSoundStore, useCustomSounds } from '@/lib/sounds/customStore';
import { getSoundEngine, useSoundPrefs } from '@/lib/sounds/engine';
import { subscribeSoundPrefs } from '@/lib/sounds/prefsSync';
import { saveSoundPrefs } from '@/lib/sounds/savePrefs';
import { announceRouteAllowZarzakh, subscribeRouteAllowZarzakh } from '@/lib/map/routeZarzakhSync';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  setConnectionTravelAnimationAction,
  setMainCharacterAction,
  setRouteAllowZarzakhAction,
  setSignatureIndicatorPrefsAction,
} from '@/app/(app)/actions/account';
import { AccountApiTokens } from './AccountApiTokens';
import { DeleteAccountDialog } from './DeleteAccountDialog';
import { SoundPicker } from './SoundPicker';

/** Trim a minutes value to a compact hours string for an input ("" when null). */
function minutesToHoursInput(minutes: number | null): string {
  if (minutes == null) return '';
  return String(Number((minutes / 60).toFixed(2)));
}

export type AccountCharacter = {
  id: string;
  name: string;
  status: 'active' | 'kicked' | 'banned';
  authzLevel: 'member' | 'admin';
};

function portraitUrl(characterId: string, size = 64): string {
  return `https://images.evetech.net/characters/${characterId}/portrait?size=${size}`;
}

const ROLE_LABEL: Record<AccountCharacter['authzLevel'], string> = {
  member: 'Member',
  admin: 'Admin',
};

export function AccountSettingsDialog({
  open,
  onOpenChange,
  characters,
  mainCharacterId,
  activeCharacter,
  travelAnimation,
  routeAllowZarzakh,
  signatureIndicators,
  soundPrefs,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  characters: AccountCharacter[];
  mainCharacterId: string | null;
  activeCharacter: { id: string; name: string };
  travelAnimation: boolean;
  routeAllowZarzakh: boolean;
  signatureIndicators: SignatureIndicatorAccountSettings;
  soundPrefs: SoundPrefs;
}) {
  // Optimistic local copy so the "Main" marker moves immediately on success.
  const [mainId, setMainId] = useState(mainCharacterId);
  const [travelOn, setTravelOn] = useState(travelAnimation);
  const [zarzakhOn, setZarzakhOn] = useState(routeAllowZarzakh);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  // Signature-indicator prefs. The threshold is edited in hours; blank ⇒ use the
  // corp default. The override can never exceed the global cap (server-enforced).
  const globalHours = Number((signatureIndicators.globalThresholdMinutes / 60).toFixed(2));
  const [showStale, setShowStale] = useState(signatureIndicators.showStale);
  const [showUnscanned, setShowUnscanned] = useState(signatureIndicators.showUnscanned);
  const [thresholdHours, setThresholdHours] = useState(
    minutesToHoursInput(signatureIndicators.userThresholdMinutes),
  );

  // Persist all three sig-indicator fields at once (the action takes the full
  // set). `next` overrides the current state for whichever field just changed;
  // on failure we roll back to `prev`.
  function commitSigPrefs(next: {
    showStale: boolean;
    showUnscanned: boolean;
    thresholdHours: string;
  }) {
    const prev = { showStale, showUnscanned, thresholdHours };
    setShowStale(next.showStale);
    setShowUnscanned(next.showUnscanned);
    setThresholdHours(next.thresholdHours);

    const trimmed = next.thresholdHours.trim();
    let thresholdMinutes: number | null = null;
    if (trimmed !== '') {
      const hours = Number(trimmed);
      if (!Number.isFinite(hours) || hours <= 0) {
        setThresholdHours(prev.thresholdHours);
        toast.error('Threshold must be a positive number of hours.');
        return;
      }
      thresholdMinutes = Math.min(
        Math.max(1, Math.round(hours * 60)),
        signatureIndicators.globalThresholdMinutes,
      );
      // Reflect any clamp back into the field.
      setThresholdHours(minutesToHoursInput(thresholdMinutes));
    }

    startTransition(async () => {
      const result = await setSignatureIndicatorPrefsAction({
        thresholdMinutes,
        showStale: next.showStale,
        showUnscanned: next.showUnscanned,
      });
      if (!result.ok) {
        setShowStale(prev.showStale);
        setShowUnscanned(prev.showUnscanned);
        setThresholdHours(prev.thresholdHours);
        toast.error(result.error);
      }
    });
  }

  // Sound prefs are edited as one blob and persisted whole on every change. The
  // engine holds the live copy every sound surface reads; only `volume` can run
  // ahead of the server (it commits on release, not on every drag frame), so
  // `committedVolume` is what a rollback restores.
  const engine = getSoundEngine();
  const sounds = useSoundPrefs();
  const committedVolume = useRef(soundPrefs.volume);

  // Adopt the server's copy whenever its content changes (first mount, a save
  // on another device picked up by any refresh). Comparing content, not
  // identity, keeps a re-render with the same saved value from clobbering an
  // optimistic edit that is still in flight.
  const seededPrefs = useRef<string | null>(null);
  useEffect(() => {
    const key = JSON.stringify(soundPrefs);
    if (key === seededPrefs.current) return;
    seededPrefs.current = key;
    engine.setPrefs(soundPrefs);
    committedVolume.current = soundPrefs.volume;
  }, [engine, soundPrefs]);

  // A save in another tab on this device reaches this one without a reload.
  useEffect(
    () =>
      subscribeSoundPrefs((next) => {
        engine.setPrefs(next);
        committedVolume.current = next.volume;
      }),
    [engine],
  );

  function commitSounds(next: SoundPrefs) {
    const prev = { ...sounds, volume: committedVolume.current };
    committedVolume.current = next.volume;
    startTransition(async () => {
      if (!(await saveSoundPrefs(next, prev))) committedVolume.current = prev.volume;
    });
  }

  // The slider drags (and arrows) ahead of the server; every gesture that can
  // end a volume change funnels through here so a keyboard-only adjustment is
  // saved even if the dialog closes without the slider ever blurring.
  function commitVolume() {
    if (sounds.volume !== committedVolume.current) commitSounds(sounds);
  }

  function commitEvent(event: SoundEvent, patch: { enabled?: boolean; sound?: SoundId }) {
    commitSounds({
      ...sounds,
      events: { ...sounds.events, [event]: { ...sounds.events[event], ...patch } },
    });
  }

  function onSetMain(id: string) {
    if (id === mainId) return;
    startTransition(async () => {
      const result = await setMainCharacterAction(id);
      if (result.ok) {
        setMainId(id);
      } else {
        toast.error(result.error);
      }
    });
  }

  function onToggleTravel(next: boolean) {
    setTravelOn(next);
    startTransition(async () => {
      const result = await setConnectionTravelAnimationAction(next);
      if (!result.ok) {
        setTravelOn(!next);
        toast.error(result.error);
      }
    });
  }

  function onToggleZarzakh(next: boolean) {
    setZarzakhOn(next);
    startTransition(async () => {
      const result = await setRouteAllowZarzakhAction(next);
      if (result.ok) {
        announceRouteAllowZarzakh(next);
      } else {
        setZarzakhOn(!next);
        toast.error(result.error);
      }
    });
  }

  // The route-plan endpoint reads the saved value on every request, so a save in
  // another tab must reach this one's checkbox and Routes panel together, or the
  // next re-plan here would silently follow a setting the UI doesn't show. The
  // refresh re-reads the server props the Routes panel keys its re-plan on.
  useEffect(
    () =>
      subscribeRouteAllowZarzakh((enabled) => {
        setZarzakhOn(enabled);
        router.refresh();
      }),
    [router],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-md flex-col">
        <DialogHeader>
          <DialogTitle>Account settings</DialogTitle>
          <DialogDescription>
            Your main is the identity the map landing, statistics, and activity log attribute to —
            whichever character you sign in with, you act as your main.
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1">
          <div className="flex flex-col gap-1">
            {characters.map((c) => {
              const isMain = c.id === mainId;
              const selectable = c.status === 'active' && !isMain && !pending;
              return (
                <div
                  key={c.id}
                  className={cn(
                    'flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm',
                    isMain && 'bg-muted',
                  )}
                >
                  <Avatar size="sm">
                    <AvatarImage src={portraitUrl(c.id, 32)} alt={c.name} />
                    <AvatarFallback>{c.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <span className="flex-1 truncate">{c.name}</span>
                  <span className="text-xs text-muted-foreground">{ROLE_LABEL[c.authzLevel]}</span>
                  {c.status !== 'active' ? (
                    <span className="text-xs text-muted-foreground capitalize">{c.status}</span>
                  ) : isMain ? (
                    <span className="flex items-center gap-1 text-xs font-medium text-primary">
                      <Star className="size-3.5 fill-current" />
                      Main
                    </span>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={!selectable}
                      onClick={() => onSetMain(c.id)}
                    >
                      Set as main
                    </Button>
                  )}
                </div>
              );
            })}
          </div>

          <label className="mt-2 flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
            <div className="flex flex-1 flex-col gap-0.5">
              <span className="font-medium text-foreground">Show connection travel animation</span>
              <span className="text-xs text-muted-foreground">
                Subtle directional pulse when a tracked pilot jumps between connected systems.
              </span>
            </div>
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={travelOn}
              disabled={pending}
              onChange={(e) => onToggleTravel(e.target.checked)}
              aria-label="Show connection travel animation"
            />
          </label>

          <label className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
            <div className="flex flex-1 flex-col gap-0.5">
              <span className="font-medium text-foreground">Allow routing through Zarzakh</span>
              <span className="text-xs text-muted-foreground">
                Entering Zarzakh locks you to the gate you came in by. Routes to or from Zarzakh work regardless of this setting.
              </span>
            </div>
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={zarzakhOn}
              disabled={pending}
              onChange={(e) => onToggleZarzakh(e.target.checked)}
              aria-label="Allow routing through Zarzakh"
            />
          </label>

          <div className="mt-2 flex flex-col gap-1 rounded-lg border border-border p-3">
            <span className="text-sm font-medium text-foreground">Signature indicators</span>
            <span className="text-xs text-muted-foreground">
              Small icons off the top-right of a system mark when its signatures are stale (or a
              wormhole has none) and when sigs aren&apos;t fully scanned.
            </span>

            <label className="mt-2 flex items-center gap-3 rounded-lg px-1 py-1 text-sm hover:bg-muted">
              <span className="flex-1">Show stale-signature indicator</span>
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={showStale}
                disabled={pending}
                onChange={(e) =>
                  commitSigPrefs({ showStale: e.target.checked, showUnscanned, thresholdHours })
                }
                aria-label="Show stale-signature indicator"
              />
            </label>

            <label className="flex items-center gap-3 rounded-lg px-1 py-1 text-sm hover:bg-muted">
              <span className="flex-1">Show unscanned-signature indicator</span>
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={showUnscanned}
                disabled={pending}
                onChange={(e) =>
                  commitSigPrefs({ showStale, showUnscanned: e.target.checked, thresholdHours })
                }
                aria-label="Show unscanned-signature indicator"
              />
            </label>

            <div className="flex items-center gap-3 px-1 py-1 text-sm">
              <div className="flex flex-1 flex-col gap-0.5">
                <span>Mark stale after</span>
                <span className="text-xs text-muted-foreground">
                  Blank uses the corp default ({globalHours}h). You can only set a smaller value.
                </span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0.5}
                  max={globalHours}
                  step={0.5}
                  className="h-8 w-20 rounded-md border border-input bg-transparent px-2 text-right text-sm disabled:opacity-50"
                  value={thresholdHours}
                  placeholder={String(globalHours)}
                  disabled={pending || !showStale}
                  onChange={(e) => setThresholdHours(e.target.value)}
                  onBlur={() => commitSigPrefs({ showStale, showUnscanned, thresholdHours })}
                  aria-label="Mark stale after (hours)"
                />
                <span className="text-xs text-muted-foreground">h</span>
              </div>
            </div>
          </div>

          <div className="mt-2 flex flex-col gap-1 rounded-lg border border-border p-3">
            <label className="flex items-center gap-3 text-sm">
              <span className="flex-1 font-medium text-foreground">Sounds</span>
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={sounds.enabled}
                disabled={pending}
                onChange={(e) => commitSounds({ ...sounds, enabled: e.target.checked })}
                aria-label="Play sounds"
              />
            </label>
            <span className="text-xs text-muted-foreground">
              Audio cues for things happening off-screen. Preview works even with sounds off.
            </span>

            <div className="mt-2 flex items-center gap-3 px-1 text-sm">
              <span className="w-16 shrink-0">Volume</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                className="h-4 flex-1 accent-primary disabled:opacity-50"
                value={Math.round(sounds.volume * 100)}
                disabled={pending || !sounds.enabled}
                onChange={(e) =>
                  engine.setPrefs({ ...sounds, volume: Number(e.target.value) / 100 })
                }
                onPointerUp={commitVolume}
                onKeyUp={commitVolume}
                onBlur={commitVolume}
                aria-label="Sound volume"
              />
              <span className="w-8 shrink-0 text-right text-xs text-muted-foreground">
                {Math.round(sounds.volume * 100)}%
              </span>
            </div>

            <div className="mt-1 flex flex-col gap-1">
              {SOUND_EVENTS.map((event) => {
                const { label, description } = SOUND_EVENT_LABELS[event];
                const eventPrefs = sounds.events[event];
                return (
                  <div key={event} className="flex items-center gap-3 rounded-lg px-1 py-1 text-sm">
                    <label className="flex flex-1 cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-primary"
                        checked={eventPrefs.enabled}
                        disabled={pending || !sounds.enabled}
                        onChange={(e) => {
                          commitEvent(event, { enabled: e.target.checked });
                          if (e.target.checked) engine.preview(eventPrefs.sound);
                        }}
                        aria-label={label}
                      />
                      <span className="flex flex-col gap-0.5">
                        <span>{label}</span>
                        <span className="text-xs text-muted-foreground">{description}</span>
                      </span>
                    </label>
                    <SoundPicker
                      event={event}
                      value={eventPrefs.sound}
                      ariaLabel={`${label} sound`}
                      disabled={pending}
                      onValueChange={(sound) => {
                        commitEvent(event, { sound });
                        engine.preview(sound);
                      }}
                      onPreview={() => engine.preview(eventPrefs.sound)}
                    />
                  </div>
                );
              })}
            </div>

            <div className="mt-2 flex flex-col gap-1 border-t border-border pt-2">
              <div className="flex flex-col gap-0.5 px-1">
                <span className="text-sm">Muted systems</span>
                <span className="text-xs text-muted-foreground">
                  Highlighted cues stay silent in that system. Watched wormholes always play.
                </span>
              </div>
              <MuteRow
                label="Home system"
                mutes={sounds.homeMutes}
                disabled={pending || !sounds.enabled}
                onToggle={(group, muted) =>
                  commitSounds({ ...sounds, homeMutes: { ...sounds.homeMutes, [group]: muted } })
                }
              />
              {sounds.systemMutes.map((entry) => (
                <MuteRow
                  key={entry.systemId}
                  label={entry.name}
                  mutes={entry}
                  disabled={pending || !sounds.enabled}
                  onToggle={(group, muted) =>
                    commitSounds(
                      setSystemSoundMute(
                        sounds,
                        { systemId: entry.systemId, name: entry.name, isHome: false },
                        group,
                        muted,
                      ),
                    )
                  }
                  onRemove={() => commitSounds(removeSystemSoundMute(sounds, entry.systemId))}
                />
              ))}
              <span className="px-1 text-xs text-muted-foreground">
                Right-click a system on the map to mute it.
              </span>
            </div>

            <CustomSoundsSection />
          </div>

          <AccountApiTokens />

          <div className="mt-2 flex flex-col gap-2 rounded-lg border border-destructive/40 p-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">Delete account</span>
              <span className="text-xs text-muted-foreground">
                Permanently removes your account and every character on it. This cannot be undone.
              </span>
            </div>
            <DeleteAccountDialog confirmName={activeCharacter.name} />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * One system's mute chips: a pressed chip silences that group's cues there.
 * `onRemove`, when given, adds a button that clears the whole row.
 */
function MuteRow({
  label,
  mutes,
  disabled,
  onToggle,
  onRemove,
}: {
  label: string;
  mutes: SoundMutes;
  disabled: boolean;
  onToggle: (group: SoundMuteGroup, muted: boolean) => void;
  onRemove?: () => void;
}) {
  return (
    <div className="flex items-center gap-1 px-1 py-0.5 text-sm">
      <span className="flex-1 truncate">{label}</span>
      {SOUND_MUTE_GROUPS.map((group) => {
        const { label: groupLabel, description } = SOUND_MUTE_GROUP_LABELS[group];
        return (
          <button
            key={group}
            type="button"
            aria-pressed={mutes[group]}
            aria-label={`Mute ${groupLabel} in ${label}`}
            title={`Mute ${description}`}
            disabled={disabled}
            onClick={() => onToggle(group, !mutes[group])}
            className={cn(
              'rounded-full border px-2 py-0.5 text-xs whitespace-nowrap transition-colors disabled:opacity-50',
              mutes[group]
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border text-muted-foreground hover:bg-muted',
            )}
          >
            {groupLabel}
          </button>
        );
      })}
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          onClick={onRemove}
          aria-label={`Stop muting ${label}`}
          title="Remove"
        >
          <X />
        </Button>
      ) : (
        <span className="w-7 shrink-0" aria-hidden />
      )}
    </div>
  );
}

/**
 * Imported sound files, held per device in IndexedDB rather than on the
 * account. Rendered only inside the open dialog, so the store is read when
 * someone looks at it rather than on every page load.
 */
function CustomSoundsSection() {
  const customSounds = useCustomSounds();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  async function onImportFile(file: File) {
    setImporting(true);
    const result = await getCustomSoundStore().add(file);
    setImporting(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    getSoundEngine().preview(result.sound.id);
  }

  return (
    <div className="mt-2 flex flex-col gap-1 border-t border-border pt-2">
      <div className="flex items-center gap-3 px-1">
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-sm">Your sounds</span>
          <span className="text-xs text-muted-foreground">
            Short audio files kept on this device only, never uploaded.
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={importing}
          onClick={() => fileInputRef.current?.click()}
        >
          Add file
        </Button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        aria-label="Add sound file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Clear the input so re-picking the same file fires again.
          e.target.value = '';
          if (file) void onImportFile(file);
        }}
      />
      {customSounds.map((sound) => (
        <div key={sound.id} className="flex items-center gap-1 px-1 text-sm">
          <span className="flex-1 truncate">{sound.label}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => getSoundEngine().preview(sound.id)}
            aria-label={`Preview ${sound.label}`}
            title="Preview"
          >
            <Volume2 />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => void getCustomSoundStore().remove(sound.id)}
            aria-label={`Remove ${sound.label}`}
            title="Remove"
          >
            <Trash2 />
          </Button>
        </div>
      ))}
    </div>
  );
}
