import { Fragment, type CSSProperties } from 'react';
import { systemClassColor } from '@/components/map/styling';
import type { AuditTarget } from '@/types';

/** The colour the map gives a system of this class. None for anything that is not one. */
export function systemTextStyle(security: string | null | undefined): CSSProperties | undefined {
  return security ? { color: systemClassColor(security) } : undefined;
}

/** What a target is called, a system with its tag, in the colour of its class. */
export function AuditTargetLabel({ target }: { target: AuditTarget }) {
  const { label, security, code } = target;
  return (
    <span style={systemTextStyle(security)}>
      {label}
      {code && (
        <>
          {' '}
          <span className="font-bold">{code}</span>
        </>
      )}
    </span>
  );
}

/** The targets of an event in a line of text. */
export function AuditTargetList({
  targets,
  separator,
  quoteTitles = false,
}: {
  targets: AuditTarget[];
  separator: string;
  quoteTitles?: boolean;
}) {
  return targets.map((target, i) => {
    const isQuoted = quoteTitles && target.kind === 'title';
    return (
      <Fragment key={i}>
        {i > 0 && ` ${separator} `}
        {isQuoted && '“'}
        <AuditTargetLabel target={target} />
        {isQuoted && '”'}
      </Fragment>
    );
  });
}
