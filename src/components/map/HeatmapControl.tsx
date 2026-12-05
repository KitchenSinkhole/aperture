'use client';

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
import { HEAT_LEVELS, zoneColor, zoneOpacity } from '@/lib/map/heatField';
import { DEFAULT_HEAT_STRENGTH, HEATMAPS, heatColor } from '@/lib/map/heatmap';
import type { HeatmapKind, MapHeatmap } from '@/types';
import { useHeatmapStrength } from './useMapHeatmap';

const GROUPS: { label: string; kinds: HeatmapKind[] }[] = [
  { label: 'Scanning', kinds: ['scanNeed'] },
  { label: 'Sites', kinds: ['gas', 'ore'] },
  { label: 'Activity', kinds: ['kills', 'latestKills'] },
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

// Sits straight on the map with no panel, so the text carries its own shadow.
function HeatmapKey({
  kind,
  strength,
  onClose,
}: {
  kind: HeatmapKind;
  strength: number;
  onClose: () => void;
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
      {/* Painted like the map's bands, over the same backing, so the two match. */}
      <div
        aria-hidden
        data-slot="heatmap-scale"
        className="bg-card mt-0.5 flex h-2 overflow-hidden rounded-full border"
      >
        {HEAT_LEVELS.map((level) => (
          <span
            key={level}
            className="flex-1"
            style={{
              background: zoneColor(kind, level),
              opacity: zoneOpacity(kind, level, strength),
            }}
          />
        ))}
      </div>
      <div className="text-muted-foreground mt-0.5 flex justify-between text-[11px]">
        <span>{lowLabel}</span>
        <span>{highLabel}</span>
      </div>
    </div>
  );
}

/** The canvas's heatmap picker, with a key for whichever heatmap is showing. */
export function HeatmapControl({
  value,
  onChange,
}: {
  value: MapHeatmap;
  onChange: (value: MapHeatmap) => void;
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
        <HeatmapKey kind={value} strength={strength} onClose={() => onChange('off')} />
      )}
    </div>
  );
}
