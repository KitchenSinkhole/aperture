'use client';

import { useEffect, useState, useTransition } from 'react';
import { useParams } from 'next/navigation';
import { Ellipsis, LogOut, Plus, Settings } from 'lucide-react';
import { toast } from 'sonner';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
} from '@/components/ui/menu';
import { cn } from '@/lib/utils';
import {
  addCharacterAction,
  getAccountTrackingAction,
  getMapTrackingAction,
  setAutoTrackNewMapsAction,
  setCharacterTrackingAction,
  signOutAction,
} from '@/app/(app)/actions/character';
import { AccountSettingsDialog } from '@/components/account/AccountSettingsDialog';
import { StopTrackingDialog, type StopTrackingTarget } from '@/components/chrome/StopTrackingDialog';
import type {
  AccountCharacterTracking,
  SignatureIndicatorAccountSettings,
  SoundPrefs,
} from '@/types';

export type PanelCharacter = {
  id: string;
  name: string;
  status: 'active' | 'kicked' | 'banned';
  authzLevel: 'member' | 'admin';
};

function portraitUrl(characterId: string, size = 64): string {
  return `https://images.evetech.net/characters/${characterId}/portrait?size=${size}`;
}

function trackedMapCount(t: AccountCharacterTracking): number {
  return t.maps.length + t.otherMapCount;
}

function trackingSubLine(t: AccountCharacterTracking): string {
  const n = trackedMapCount(t);
  const where = n === 0 ? 'Not tracked' : `Tracked on ${n} ${n === 1 ? 'map' : 'maps'}`;
  return t.autoTrackNewMaps ? where : `${where} · off for new maps`;
}

/** The open map's id from the `/map/[[...slug]]` route, or null when not on a map. */
function currentMapIdFromParams(slug: unknown): string | null {
  if (!Array.isArray(slug)) return null;
  const first = slug[0];
  return typeof first === 'string' && /^\d+$/.test(first) ? first : null;
}

export function CharacterPanel({
  active,
  characters,
  mainCharacterId,
  travelAnimation,
  routeAllowZarzakh,
  signatureIndicators,
  soundPrefs,
}: {
  active: { id: string; name: string };
  characters: PanelCharacter[];
  mainCharacterId: string | null;
  travelAnimation: boolean;
  routeAllowZarzakh: boolean;
  signatureIndicators: SignatureIndicatorAccountSettings;
  soundPrefs: SoundPrefs;
}) {
  const params = useParams();
  const currentMapId = currentMapIdFromParams(params?.slug);
  const onMap = currentMapId !== null;
  const [open, setOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  // Per-map tracking selection, lazy-loaded when the Sheet opens on a map.
  // `loaded` (derived) gates the checkboxes until the server's selection for the
  // *current* map has arrived, so we never render a stale all-on/all-off guess —
  // including when the map changes while the Sheet stays open.
  const [tracking, setTracking] = useState<Record<string, boolean>>({});
  const [mapName, setMapName] = useState<string | null>(null);
  const [loadedMapId, setLoadedMapId] = useState<string | null>(null);
  const loaded = currentMapId !== null && loadedMapId === currentMapId;
  // Account-wide tracking per character (sub-lines, menus, stop dialog); null until fetched.
  const [account, setAccount] = useState<Record<string, AccountCharacterTracking> | null>(null);
  // Bumped to re-run the fetch effects after a change elsewhere invalidates them.
  const [accountVersion, setAccountVersion] = useState(0);
  const [mapVersion, setMapVersion] = useState(0);
  // Snapshotted when the dialog opens and kept after it closes, so the refetch that
  // follows a stop doesn't rewrite the dialog's content mid exit-transition.
  const [stopScope, setStopScope] = useState<{ targets: StopTrackingTarget[]; all: boolean }>({
    targets: [],
    all: false,
  });
  const [stopOpen, setStopOpen] = useState(false);

  // Re-gate on every open/close so a reopen always waits for a fresh fetch.
  function handleOpenChange(next: boolean) {
    setOpen(next);
    setLoadedMapId(null);
    setAccount(null);
    setStopOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void getAccountTrackingAction().then((rows) => {
      if (cancelled) return;
      setAccount(Object.fromEntries(rows.map((r) => [r.characterId, r])));
    });
    return () => {
      cancelled = true;
    };
  }, [open, accountVersion]);

  useEffect(() => {
    if (!open || currentMapId === null) return;
    let cancelled = false;
    void getMapTrackingAction(currentMapId).then((res) => {
      if (cancelled) return;
      const tracked = new Set(res.trackedIds);
      setTracking(Object.fromEntries(characters.map((c) => [c.id, tracked.has(c.id)])));
      setMapName(res.mapName);
      setLoadedMapId(currentMapId);
    });
    return () => {
      cancelled = true;
    };
  }, [open, currentMapId, characters, mapVersion]);

  function onToggle(id: string, next: boolean) {
    if (currentMapId === null) return;
    setTracking((t) => ({ ...t, [id]: next }));
    startTransition(async () => {
      const result = await setCharacterTrackingAction(id, currentMapId, next);
      if (!result.ok) {
        setTracking((t) => ({ ...t, [id]: !next }));
        toast.error(result.error);
        return;
      }
      setAccountVersion((v) => v + 1);
    });
  }

  function onToggleAutoTrack(id: string, next: boolean) {
    setAccount((a) => (a && a[id] ? { ...a, [id]: { ...a[id], autoTrackNewMaps: next } } : a));
    startTransition(async () => {
      const result = await setAutoTrackNewMapsAction(id, next);
      if (!result.ok) toast.error(result.error);
      // Re-read rather than invert: an account read that predates this write can
      // land over the optimistic value, and inverting is wrong after two quick toggles.
      setAccountVersion((v) => v + 1);
    });
  }

  function onStopped() {
    setAccountVersion((v) => v + 1);
    setMapVersion((v) => v + 1);
  }

  function openStopDialog(ids: string[], all: boolean) {
    if (!account) return;
    const targets = ids.flatMap((id) => {
      const t = account[id];
      if (!t) return [];
      const name = characters.find((c) => c.id === id)?.name ?? id;
      return [{ ...t, name }];
    });
    setStopScope({ targets, all });
    setStopOpen(true);
  }

  const anyTracked = account !== null && Object.values(account).some((t) => trackedMapCount(t) > 0);

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger
        render={
          <Button variant="ghost" size="default" className="gap-2">
            <Avatar size="sm">
              <AvatarImage src={portraitUrl(active.id, 32)} alt={active.name} />
              <AvatarFallback>{active.name.slice(0, 2).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="font-medium">{active.name}</span>
          </Button>
        }
      />
      <SheetContent side="right">
        <SheetHeader>
          <SheetTitle>Characters</SheetTitle>
          <SheetDescription>
            {onMap
              ? mapName
                ? `Choose which characters Aperture tracks on ${mapName}.`
                : 'Choose which characters Aperture tracks on this map.'
              : 'Choose per-map tracking from a map. The controls here apply to every map.'}
          </SheetDescription>
        </SheetHeader>

        <div className="px-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            disabled={!anyTracked}
            onClick={() => openStopDialog(account ? Object.keys(account) : [], true)}
          >
            Stop tracking all characters everywhere…
          </Button>
        </div>

        <div className="flex flex-col gap-1 px-4">
          {characters.map((c) => {
            const isMain = c.id === mainCharacterId;
            const inactive = c.status !== 'active';
            const acct = account?.[c.id];
            return (
              <div
                key={c.id}
                className={cn(
                  'flex items-center gap-1 rounded-lg pr-1 text-sm',
                  !inactive && 'hover:bg-muted',
                )}
              >
                <label
                  className={cn(
                    'flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5',
                    inactive && 'opacity-50',
                  )}
                >
                  <Avatar size="sm">
                    <AvatarImage src={portraitUrl(c.id, 32)} alt={c.name} />
                    <AvatarFallback>{c.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">
                      {c.name}
                      {isMain && <span className="ml-1.5 text-xs text-muted-foreground">main</span>}
                    </span>
                    {acct && (
                      <span className="truncate text-xs text-muted-foreground">
                        {trackingSubLine(acct)}
                      </span>
                    )}
                  </span>
                  {inactive ? (
                    <span className="text-xs text-muted-foreground capitalize">{c.status}</span>
                  ) : onMap ? (
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={tracking[c.id] ?? false}
                      disabled={pending || !loaded}
                      onChange={(e) => onToggle(c.id, e.target.checked)}
                      aria-label={`Track ${c.name} on this map`}
                    />
                  ) : null}
                </label>
                <Menu>
                  <MenuTrigger
                    disabled={!acct}
                    render={
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Tracking options for ${c.name}`}
                      >
                        <Ellipsis />
                      </Button>
                    }
                  />
                  <MenuContent>
                    <MenuCheckboxItem
                      checked={acct?.autoTrackNewMaps ?? false}
                      onCheckedChange={(next) => onToggleAutoTrack(c.id, next)}
                      disabled={!acct}
                    >
                      Track on new maps
                    </MenuCheckboxItem>
                    <MenuSeparator />
                    <MenuItem
                      disabled={!acct || trackedMapCount(acct) === 0}
                      onClick={() => openStopDialog([c.id], false)}
                    >
                      Stop tracking everywhere…
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </div>
            );
          })}
        </div>

        <StopTrackingDialog
          open={stopOpen}
          onOpenChange={setStopOpen}
          targets={stopScope.targets}
          allCharacters={stopScope.all}
          onStopped={onStopped}
        />

        <div className="mt-auto flex flex-col gap-2 p-4">
          <form action={addCharacterAction}>
            <Button type="submit" variant="outline" className="w-full gap-2" disabled={pending}>
              <Plus />
              Add character
            </Button>
          </form>
          <Button
            type="button"
            variant="ghost"
            className="w-full gap-2"
            disabled={pending}
            onClick={() => {
              setOpen(false);
              setSettingsOpen(true);
            }}
          >
            <Settings />
            Account settings
          </Button>
          <form action={signOutAction}>
            <Button type="submit" variant="ghost" className="w-full gap-2" disabled={pending}>
              <LogOut />
              Sign out
            </Button>
          </form>
        </div>
      </SheetContent>

      <AccountSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        characters={characters}
        mainCharacterId={mainCharacterId}
        activeCharacter={active}
        travelAnimation={travelAnimation}
        routeAllowZarzakh={routeAllowZarzakh}
        signatureIndicators={signatureIndicators}
        soundPrefs={soundPrefs}
      />
    </Sheet>
  );
}
