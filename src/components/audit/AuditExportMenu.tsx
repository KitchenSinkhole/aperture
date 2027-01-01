'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { useAuditTotal, type useAuditReading } from '@/components/audit/useAuditData';
import { Button, buttonVariants } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { count } from '@/lib/map/auditDescribe';
import { AUDIT_EXPORT_LIMIT } from '@/lib/map/auditQuery';

export interface AuditExportMenuProps {
  mapId: string;
  /** Requests the count as part of what the page shows. */
  ask: ReturnType<typeof useAuditReading>['ask'];
  /** The view as the API takes it, in the window the list shows; null while that is unknown. */
  params: string | null;
  /** Which events go first, and so which are kept when there are too many. */
  isNewestFirst: boolean;
  /** The view's range counts back from whenever it is opened. */
  isRangeRolling: boolean;
  onCopyLink: () => void;
}

export function AuditExportMenu({ params, ...menu }: AuditExportMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  // Live moves the window on, and the file must hold the events that were counted.
  const [pinned, setPinned] = useState(params);
  return (
    <Popover
      open={isOpen}
      onOpenChange={(open) => {
        if (open) setPinned(params);
        setIsOpen(open);
      }}
    >
      <PopoverTrigger render={<Button variant="outline" size="sm" disabled={params === null} />}>
        <Download />
        Export
      </PopoverTrigger>
      <PopoverContent
        aria-label="Export and link"
        className="flex w-[340px] max-w-[calc(100vw-1rem)] flex-col gap-2.5"
      >
        {pinned !== null && <ExportCard {...menu} params={pinned} />}
      </PopoverContent>
    </Popover>
  );
}

function ExportCard({
  mapId,
  ask,
  params,
  isNewestFirst,
  isRangeRolling,
  onCopyLink,
}: AuditExportMenuProps & { params: string }) {
  const { total, error } = useAuditTotal(mapId, ask, params);
  const limit = AUDIT_EXPORT_LIMIT.toLocaleString('en-US');

  let title = 'Counting events…';
  if (error !== null) title = `The count is unavailable. Export up to ${limit} events`;
  else if (total === 0) title = 'No events to export';
  else if (total !== null && total > AUDIT_EXPORT_LIMIT) {
    title = `Export the ${isNewestFirst ? 'newest' : 'oldest'} ${limit} of ${count(total, 'matching event')}`;
  } else if (total !== null) title = `Export ${count(total, 'matching event')}`;

  return (
    <>
      <p role="status" className="font-semibold text-foreground">
        {title}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {total !== 0 &&
          ['csv', 'json'].map((format) => (
            <a
              key={format}
              href={`/api/map/${mapId}/audit/export?${params}&format=${format}`}
              // An answer that is no file must not replace the page.
              download
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              {format.toUpperCase()}
            </a>
          ))}
        <Button variant="outline" size="sm" onClick={onCopyLink}>
          Copy link to this view
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Exports the current filters and range, up to {limit} events. The link reopens the same view
        for anyone with audit access
        {isRangeRolling && ', with the range counting back from when it is opened'}.
      </p>
    </>
  );
}
