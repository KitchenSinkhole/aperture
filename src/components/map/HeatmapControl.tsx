'use client';

import type { ReactNode } from 'react';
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
import { DEFAULT_HEAT_STRENGTH, HEATMAPS, heatColor } from '@/lib/map/heatmap';
import { pickHuntingTargets } from '@/lib/map/huntingHeat';
import type { HeatmapKind, MapHeatmap, MapHunting, MapSystemNode } from '@/types';
import { useHeatmapStrength } from './useMapHeatmap';

const GROUPS: { label: string; kinds: HeatmapKind[] }[] = [
  { label: 'Scanning', kinds: ['scanNeed'] },
  { label: 'Sites', kinds: ['gas', 'ore'] },
  { label: 'Activity', kinds: ['kills', 'latestKills', 'iskDestroyed'] },
  { label: 'PvP', kinds: ['danger', 'hunting'] },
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

/** What the hunting key says under its scale: the map's best targets, or why there are none. */
function HuntingTargets({
  systems,
  hunting,
}: {
  systems: MapSystemNode[];
  hunting: MapHunting | null;
}) {
  const note = (text: string) => (
    <p className="text-muted-foreground mt-2 text-right text-[11px]">{text}</p>
  );
  if (!hunting) return note('Loading NPC kills…');
  if (!hunting.hour) return note('No recent NPC kill data');
  // The answer can still hold a system that was just removed from the map.
  const onMap = new Set(systems.map((s) => s.systemId));
  const exits = hunting.systems.filter((h) => onMap.has(h.systemId));
  if (exits.length === 0) return note('No k-space systems on this map');
  const picks = pickHuntingTargets(systems, exits);
  return (
    <>
      {picks.length === 0 ? (
        note('No NPC kills in lowsec or nullsec nearby')
      ) : (
        <ul aria-label="Best targets" className="mt-2 flex flex-col gap-1.5 text-xs">
          {picks.map((pick) => (
            <li key={pick.systemId}>
              <div className="flex justify-between gap-2">
                <span className="truncate font-medium">{pick.systemName}</span>{' '}
                <span className="shrink-0 tabular-nums">
                  {pick.npcKills.toLocaleString('en-US')} NPC{' '}
                  {pick.npcKills === 1 ? 'kill' : 'kills'}
                </span>
              </div>{' '}
              <div className="text-muted-foreground truncate text-[11px]">
                {jumpsFrom(pick.jumps, pick.exitName)}
              </div>
            </li>
          ))}
        </ul>
      )}
      {note(`Hourly data from ${hunting.hour.slice(11, 16)} EVE`)}
    </>
  );
}

// Sits straight on the map with no panel, so the text carries its own shadow.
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
    <div data-slot="heatmap-legend" className="text-foreground w-52 [text-shadow:0_1px_3px_black]">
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
  hunting,
}: {
  value: MapHeatmap;
  onChange: (value: MapHeatmap) => void;
  systems: MapSystemNode[];
  hunting: MapHunting | null;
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
          {value === 'hunting' && <HuntingTargets systems={systems} hunting={hunting} />}
        </HeatmapKey>
      )}
    </div>
  );
}
