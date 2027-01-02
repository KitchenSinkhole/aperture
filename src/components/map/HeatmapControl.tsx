'use client';

import { useId, type Key, type ReactNode } from 'react';
import { Flame, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@/components/ui/menu';
import { pickCamps } from '@/lib/map/dangerHeat';
import { DEFAULT_HEAT_STRENGTH, HEATMAPS, heatColor } from '@/lib/map/heatmap';
import { pickHuntingTargets } from '@/lib/map/huntingHeat';
import type {
  HeatmapKind,
  MapDanger,
  MapHeatmap,
  MapHunting,
  MapSystemActivity,
  MapSystemNode,
  PrimeTimeChoice,
} from '@/types';
import { PrimeTimePicker } from './PrimeTimePicker';
import { useHeatmapStrength } from './useMapHeatmap';

const GROUPS: { label: string; kinds: HeatmapKind[] }[] = [
  { label: 'Scanning', kinds: ['scanNeed'] },
  { label: 'Sites', kinds: ['gas', 'ore'] },
  { label: 'Activity', kinds: ['kills', 'latestKills', 'iskDestroyed'] },
  { label: 'PvP', kinds: ['danger', 'hunting', 'primeTime'] },
];

const STRENGTH_STEP = 0.05;

/** A menu row holding the opacity slider; the arrow keys adjust it while the row is highlighted. */
function OpacityItem({
  strength,
  onChange,
}: {
  strength: number;
  onChange: (strength: number) => void;
}) {
  const percent = Math.round(strength * 100);
  return (
    <MenuItem
      closeOnClick={false}
      aria-label={`Opacity ${percent}%, adjust with left and right arrows`}
      className="flex-col items-stretch gap-1 py-2"
      onKeyDown={(event) => {
        const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!direction) return;
        event.preventDefault();
        event.stopPropagation();
        const next = Math.round((strength + direction * STRENGTH_STEP) * 100) / 100;
        onChange(Math.min(1, Math.max(0, next)));
      }}
    >
      <span className="flex justify-between text-xs">
        <span>Opacity</span>
        <span aria-live="polite" className="text-muted-foreground">
          {percent}%
        </span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={percent}
        tabIndex={-1}
        // The row is the keyboard and screen reader control; this is for the pointer.
        aria-hidden
        aria-label="Heatmap opacity"
        className="accent-foreground w-full"
        onChange={(event) => onChange(Number(event.target.value) / 100)}
      />
      <span className="text-muted-foreground flex justify-between text-[10px]">
        <span>Invisible</span>
        <span>Opaque</span>
      </span>
    </MenuItem>
  );
}

const jumpsFrom = (jumps: number, exitName: string) =>
  jumps === 0 ? 'On this map' : `${jumps} ${jumps === 1 ? 'jump' : 'jumps'} from ${exitName}`;

function KeyNote({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground mt-2 text-right text-[11px]">{children}</p>;
}

/** A short titled list under a key's scale: a name and a number each, over a smaller line. */
function KeyList({
  title,
  rows,
}: {
  title: string;
  rows: { key: Key; name: string; value: string; note: string }[];
}) {
  const titleId = useId();
  return (
    <>
      {/* Hidden from screen readers, which read it as the list's name instead. */}
      <p id={titleId} aria-hidden className="mt-2 text-xs font-semibold">
        {title}
      </p>
      <ul aria-labelledby={titleId} className="mt-1 flex flex-col gap-1.5 text-xs">
        {rows.map(({ key, name, value, note }) => (
          <li key={key}>
            <div className="flex justify-between gap-2">
              <span className="truncate font-medium">{name}</span>{' '}
              <span className="shrink-0 tabular-nums">{value}</span>
            </div>{' '}
            <div className="text-muted-foreground truncate text-[11px]">{note}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** What the danger key says under its scale: the map's possible camps, if any. */
function PossibleCamps({ systems, danger }: { systems: MapSystemNode[]; danger: MapDanger }) {
  const camps = pickCamps(systems, danger.gangs, danger.nowMs);
  if (camps.length === 0) return null;
  return (
    <KeyList
      title="Possible camps"
      rows={camps.map((camp, i) => ({
        key: i,
        name: camp.systemName,
        value: `${camp.pilots} ${camp.pilots === 1 ? 'pilot' : 'pilots'}`,
        note: `${camp.gate} gate`,
      }))}
    />
  );
}

/** What the hunting key says under its scale: the map's best targets, or why there are none. */
function HuntingTargets({
  systems,
  hunting,
}: {
  systems: MapSystemNode[];
  hunting: MapHunting | null;
}) {
  if (!hunting) return <KeyNote>Loading NPC kills…</KeyNote>;
  if (!hunting.hour) return <KeyNote>No recent NPC kill data</KeyNote>;
  // The answer can still hold a system that was just removed from the map.
  const onMap = new Set(systems.map((s) => s.systemId));
  const exits = hunting.systems.filter((h) => onMap.has(h.systemId));
  if (exits.length === 0) return <KeyNote>No k-space systems on this map</KeyNote>;
  const picks = pickHuntingTargets(systems, exits);
  return (
    <>
      {picks.length === 0 ? (
        <KeyNote>No NPC kills in lowsec or nullsec nearby</KeyNote>
      ) : (
        <KeyList
          title="Best targets"
          rows={picks.map((pick) => ({
            key: pick.systemId,
            name: pick.systemName,
            value: `${pick.npcKills.toLocaleString('en-US')} NPC ${pick.npcKills === 1 ? 'kill' : 'kills'}`,
            note: jumpsFrom(pick.jumps, pick.exitName),
          }))}
        />
      )}
      <KeyNote>Hourly data from {hunting.hour.slice(11, 16)} EVE</KeyNote>
    </>
  );
}

/** What the prime time key says under its scale: the hour it shows, and how far to trust it. */
function PrimeTimeDetails({
  systems,
  activity,
  choice,
}: {
  systems: MapSystemNode[];
  activity: MapSystemActivity[] | null;
  choice: PrimeTimeChoice;
}) {
  // The answer can still hold a system that was just removed from the map.
  const onMap = new Set(systems.map((s) => s.systemId));
  const rows = activity?.filter((row) => onMap.has(row.systemId)) ?? [];
  const lacking = rows.filter((row) => row.status !== 'ready').length;
  return (
    <>
      <PrimeTimePicker {...choice} />
      {!activity && <KeyNote>Loading weekly activity…</KeyNote>}
      {lacking > 0 && (
        <p className="mt-2 text-right text-[11px]">
          Not enough data for {lacking} of {rows.length} {rows.length === 1 ? 'system' : 'systems'}.
          Unshaded can mean unknown, not quiet.
        </p>
      )}
      <KeyNote>Quiet does not mean safe</KeyNote>
    </>
  );
}

// Floats over the map on a soft backing, which cards still show through faintly.
function HeatmapKey({
  kind,
  onClose,
  children,
}: {
  kind: HeatmapKind;
  onClose: () => void;
  children?: ReactNode;
}) {
  const { label, lowLabel, highLabel } = HEATMAPS[kind];
  return (
    <div data-slot="heatmap-legend" className="text-foreground bg-background/75 mt-2 w-52 rounded-lg shadow-[0_0_8px_8px_color-mix(in_oklab,var(--background)_75%,transparent)] [text-shadow:0_1px_3px_var(--background)]">
      <div className="flex items-center justify-end gap-1">
        <span className="truncate text-sm font-semibold">{label}</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Turn heatmap off"
          className="nodrag nopan pointer-events-auto -mr-1.5"
          onClick={onClose}
        >
          <X />
        </Button>
      </div>
      <div
        aria-hidden
        data-slot="heatmap-scale"
        className="mt-2 h-[3px] rounded-full"
        style={{
          background: `linear-gradient(90deg, ${[0, 0.5, 1].map((t) => heatColor(kind, t)).join(', ')})`,
        }}
      />
      <div className="text-muted-foreground mt-[5px] flex justify-between text-[11px]">
        <span>{lowLabel}</span>
        <span>{highLabel}</span>
      </div>
      {children}
    </div>
  );
}

/** The canvas's heatmap picker, with a key for whichever heatmap is showing. */
export function HeatmapControl({
  value,
  onChange,
  systems,
  danger,
  hunting,
  primeTime,
  primeTimeChoice,
}: {
  value: MapHeatmap;
  onChange: (value: MapHeatmap) => void;
  systems: MapSystemNode[];
  danger: MapDanger;
  hunting: MapHunting | null;
  primeTime: MapSystemActivity[] | null;
  primeTimeChoice: PrimeTimeChoice;
}) {
  const [strength, setStrength] = useHeatmapStrength();
  return (
    <div className="flex flex-col items-end gap-1">
      <Menu>
        <MenuTrigger
          render={
            <Button
              variant="secondary"
              size="sm"
              aria-label="Heatmap"
              className="nodrag nopan pointer-events-auto"
            >
              <Flame />
              Heatmap
            </Button>
          }
        />
        <MenuContent className="min-w-60">
          <MenuRadioGroup value={value} onValueChange={(v) => onChange(v as MapHeatmap)}>
            {GROUPS.map((group) => (
              <MenuGroup key={group.label}>
                <MenuGroupLabel className="pt-2 font-semibold tracking-wider uppercase">
                  {group.label}
                </MenuGroupLabel>
                {group.kinds.map((kind) => (
                  <MenuRadioItem key={kind} value={kind} indicatorSide="end" closeOnClick>
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ background: heatColor(kind, 0.5) }}
                    />
                    {HEATMAPS[kind].label}
                  </MenuRadioItem>
                ))}
              </MenuGroup>
            ))}
            <MenuSeparator />
            <MenuRadioItem value="off" indicatorSide="end" closeOnClick>
              Off
            </MenuRadioItem>
          </MenuRadioGroup>
          <MenuSeparator />
          <OpacityItem strength={strength} onChange={setStrength} />
          {strength !== DEFAULT_HEAT_STRENGTH && (
            <MenuItem closeOnClick={false} onClick={() => setStrength(DEFAULT_HEAT_STRENGTH)}>
              Reset opacity
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
      {value !== 'off' && (
        <HeatmapKey kind={value} onClose={() => onChange('off')}>
          {value === 'danger' && <PossibleCamps systems={systems} danger={danger} />}
          {value === 'hunting' && <HuntingTargets systems={systems} hunting={hunting} />}
          {value === 'primeTime' && (
            <PrimeTimeDetails systems={systems} activity={primeTime} choice={primeTimeChoice} />
          )}
        </HeatmapKey>
      )}
    </div>
  );
}
