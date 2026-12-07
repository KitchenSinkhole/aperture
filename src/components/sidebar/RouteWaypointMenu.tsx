'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';

import { applyWaypointFanOutResult } from '@/components/map/SetDestinationItem';
import { useMapActiveChar } from '@/components/map/MapActiveCharContext';
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuContent,
  MenuSubmenuTrigger,
  MenuTrigger,
} from '@/components/ui/menu';
import { setWaypointsOnServer } from '@/lib/character/client';
import { cn } from '@/lib/utils';

type LocatedCharacter = ReturnType<typeof useMapActiveChar>['locatedChars'][number];

/** Sends each character its list of systems as their in-game route, one send at a time. */
function useRouteSend(label: string) {
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);

  const send = async (
    characters: LocatedCharacter[],
    waypointsFor: (pilot: LocatedCharacter) => number[],
    subject?: string,
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    const lists = characters.map(waypointsFor);
    const results = await Promise.allSettled(
      characters.map((c, i) =>
        setWaypointsOnServer({ characterId: c.id, destinationIds: lists[i]! }),
      ),
    );
    inFlight.current = false;
    setSending(false);

    const successes = results.filter((r) => r.status === 'fulfilled' && r.value.ok).length;
    if (characters.length > 1) {
      applyWaypointFanOutResult(successes, characters.length, subject);
    } else if (successes === 1) {
      const count = lists[0]!.length;
      toast.success(
        count === 1 ? `Waypoint set to ${label}` : `${count} waypoints set to ${label}`,
      );
    }
  };

  return { sending, send };
}

/** "All characters" (when there is a choice), then one entry per located character. */
function CharacterEntries({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (characters: LocatedCharacter[]) => void;
}) {
  const { activeCharId, locatedChars } = useMapActiveChar();
  return (
    <>
      {locatedChars.length > 1 && (
        <>
          <MenuItem disabled={disabled} onClick={() => onPick(locatedChars)}>
            All characters
          </MenuItem>
          <MenuSeparator />
        </>
      )}
      {locatedChars.map((char) => (
        <MenuItem
          key={char.id}
          disabled={disabled}
          className={cn(char.id === activeCharId && 'font-bold')}
          onClick={() => onPick([char])}
        >
          {char.name}
        </MenuItem>
      ))}
    </>
  );
}

/**
 * A route-menu action. With several located characters it opens onto them;
 * otherwise it applies to the only one.
 */
function RouteAction({
  disabled,
  onPick,
  children,
}: {
  disabled: boolean;
  onPick: (characters: LocatedCharacter[]) => void;
  children: React.ReactNode;
}) {
  const { locatedChars } = useMapActiveChar();

  if (locatedChars.length > 1) {
    return (
      <MenuSubmenu>
        <MenuSubmenuTrigger disabled={disabled}>{children}</MenuSubmenuTrigger>
        <MenuSubmenuContent>
          <CharacterEntries disabled={disabled} onPick={onPick} />
        </MenuSubmenuContent>
      </MenuSubmenu>
    );
  }

  const only = locatedChars[0];
  return (
    <MenuItem disabled={disabled || !only} onClick={() => only && onPick([only])}>
      {children}
    </MenuItem>
  );
}

/**
 * The menu behind a route's destination name: fly the route's chain waypoints,
 * or just set the destination.
 */
export function RouteDestinationMenu({
  destinationId,
  pathWaypointsFor,
  pathDisabled,
  label,
  trigger,
  children,
}: {
  destinationId: number;
  pathWaypointsFor: (pilotSystemId: number) => number[];
  pathDisabled: boolean;
  label: string;
  trigger: React.ReactElement;
  children: React.ReactNode;
}) {
  const { locatedChars } = useMapActiveChar();
  const { sending, send } = useRouteSend(label);

  return (
    <Menu>
      <MenuTrigger render={trigger}>{children}</MenuTrigger>
      <MenuContent>
        <RouteAction
          disabled={sending || pathDisabled}
          onPick={(picked) =>
            void send(picked, (c) => pathWaypointsFor(c.systemId), 'path waypoints')
          }
        >
          Set path waypoints
        </RouteAction>
        <RouteAction
          disabled={sending}
          onPick={(picked) => void send(picked, () => [destinationId])}
        >
          Set destination
        </RouteAction>
        {locatedChars.length === 0 && <MenuItem disabled>No located characters</MenuItem>}
      </MenuContent>
    </Menu>
  );
}

/** Wraps a route marker so that clicking it offers to set the system as a destination. */
export function RouteWaypointMenu({
  destinationId,
  label,
  trigger,
}: {
  destinationId: number;
  label: string;
  trigger: React.ReactElement;
}) {
  const { locatedChars } = useMapActiveChar();
  const { sending, send } = useRouteSend(label);

  return (
    <Menu>
      <MenuTrigger render={trigger} />
      <MenuContent>
        <RouteAction
          disabled={sending}
          onPick={(picked) => void send(picked, () => [destinationId])}
        >
          Set destination
        </RouteAction>
        {locatedChars.length === 0 && <MenuItem disabled>No located characters</MenuItem>}
      </MenuContent>
    </Menu>
  );
}
