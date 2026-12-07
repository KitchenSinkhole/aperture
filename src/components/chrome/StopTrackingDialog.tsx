'use client';

import { useTransition } from 'react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { stopTrackingEverywhereAction } from '@/app/(app)/actions/character';
import type { AccountCharacterTracking } from '@/types';

export type StopTrackingTarget = AccountCharacterTracking & { name: string };

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function trackedCount(t: StopTrackingTarget): number {
  return t.maps.length + t.otherMapCount;
}

function mapSummary(t: StopTrackingTarget): string {
  const parts = t.maps.map((m) => m.name);
  if (t.otherMapCount > 0) {
    parts.push(
      t.maps.length > 0
        ? plural(t.otherMapCount, 'other map', 'other maps')
        : plural(t.otherMapCount, 'map', 'maps'),
    );
  }
  return parts.join(', ');
}

/**
 * Confirmation for "Stop tracking everywhere". Every target is stopped (which
 * also turns its "Track on new maps" off); only targets tracked somewhere are
 * listed, each with the maps it is tracked on.
 */
export function StopTrackingDialog({
  open,
  onOpenChange,
  targets,
  allCharacters,
  onStopped,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: StopTrackingTarget[];
  allCharacters: boolean;
  onStopped: () => void;
}) {
  const [pending, startTransition] = useTransition();
  const listed = targets.filter((t) => trackedCount(t) > 0);
  const single = !allCharacters && targets.length === 1 ? targets[0] : null;

  function onConfirm() {
    const ids = targets.map((t) => t.characterId);
    startTransition(async () => {
      const result = await stopTrackingEverywhereAction(ids);
      if (!result.ok) {
        toast.error(result.error);
        // A partial stop has still changed some characters; show the panel what landed.
        onStopped();
        return;
      }
      toast.success(
        single
          ? `Stopped tracking ${single.name} on ${plural(result.removed, 'map', 'maps')}.`
          : `Stopped tracking all characters. ${plural(result.removed, 'map selection', 'map selections')} cleared.`,
      );
      onOpenChange(false);
      onStopped();
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {single ? `Stop tracking ${single.name} everywhere?` : 'Stop tracking all characters everywhere?'}
          </DialogTitle>
          <DialogDescription>
            {single
              ? 'Aperture stops tracking this character on every map and turns off Track on new maps for it.'
              : 'Aperture stops tracking every character on your account on every map and turns off Track on new maps for each of them.'}{' '}
            Tracking on a map can be turned back on from that map, and Track on new maps from this panel.
          </DialogDescription>
        </DialogHeader>
        {listed.length > 0 && (
          <ul className="flex max-h-64 flex-col gap-2 overflow-y-auto">
            {listed.map((t) => (
              <li key={t.characterId} className="flex flex-col">
                <span className="font-medium">{t.name}</span>
                <span className="text-xs text-muted-foreground">{mapSummary(t)}</span>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="ghost" disabled={pending} />}>
            Cancel
          </DialogClose>
          <Button type="button" variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending ? 'Stopping…' : 'Stop tracking'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
