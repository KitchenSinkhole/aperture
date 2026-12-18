'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { getAccountApiTokens, revokeMapApiTokensForClient } from '@/app/(app)/actions/mapApi';
import {
  UserApiBlockBanner,
  UserApiRevokeButton,
  describeUserApiTokenStatus,
  formatUserApiDate,
} from '@/components/userApi/UserApiTokenParts';
import type { AccountApiState, UserApiTokenListItem } from '@/types';
import { getUserApiDeviceClient } from '../../../aperture.config';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';

function groupTokens(tokens: UserApiTokenListItem[]) {
  const linked = new Map<string, UserApiTokenListItem[]>();
  const manual: UserApiTokenListItem[] = [];
  for (const t of tokens) {
    if (t.client) {
      const list = linked.get(t.client) ?? [];
      list.push(t);
      linked.set(t.client, list);
    } else {
      manual.push(t);
    }
  }
  return { linked, manual };
}

/**
 * Account Settings' linked apps and API tokens: device-linked clients grouped,
 * manual map-settings tokens listed separately.
 */
export function AccountApiTokens() {
  const [state, setState] = useState<AccountApiState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revokingClient, setRevokingClient] = useState<string | null>(null);
  const [confirmClientId, setConfirmClientId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const load = useCallback(() => {
    startTransition(async () => {
      const result = await getAccountApiTokens();
      if (result.ok) {
        setState(result.data);
        setError(null);
      } else {
        setError(result.error);
      }
    });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(
    () => (state ? groupTokens(state.tokens) : { linked: new Map(), manual: [] }),
    [state],
  );

  const revokeAllForClient = (clientId: string) => {
    setConfirmClientId(null);
    setRevokingClient(clientId);
    startTransition(async () => {
      const res = await revokeMapApiTokensForClient(clientId);
      setRevokingClient(null);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(res.data.count > 0 ? `Revoked ${res.data.count} tokens.` : 'No tokens to revoke.');
      load();
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5 px-1">
        <span className="text-sm font-medium text-foreground">Linked apps and API tokens</span>
        <span className="text-xs text-muted-foreground">
          Tokens from linked apps renew automatically. Manual tokens come from a map&apos;s Settings
          → API tab.
        </span>
      </div>

      {error ? (
        <p className="px-1 text-sm text-destructive">{error}</p>
      ) : !state ? (
        <p className="px-1 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          {!state.instanceEnabled && (
            <p className="rounded-lg border border-border bg-muted px-3 py-2 text-sm">
              The operator has turned the API off for this whole instance. Your tokens do not work
              until it is turned back on.
            </p>
          )}
          {state.block && <UserApiBlockBanner block={state.block} />}
          {state.tokens.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
              No tokens.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {([...groups.linked.entries()] as Array<[string, UserApiTokenListItem[]]>).map(
                ([clientId, tokens]) => {
                const client = getUserApiDeviceClient(clientId);
                const name = client?.displayName ?? clientId;
                return (
                  <section
                    key={clientId}
                    className="rounded-lg border border-border bg-card/40"
                  >
                    <header className="flex items-center gap-2 border-b border-border px-3 py-2">
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-foreground">{name}</span>
                        <span className="text-xs text-muted-foreground">
                          Client · {tokens.length} {tokens.length === 1 ? 'map' : 'maps'}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={revokingClient === clientId}
                        onClick={() => setConfirmClientId(clientId)}
                      >
                        Revoke all
                      </Button>
                    </header>
                    <ul>
                      {tokens.map((token) => (
                        <li
                          key={token.id}
                          className="flex items-center gap-2 border-t border-border px-3 py-2 text-sm first:border-t-0"
                        >
                          <div className="grid min-w-0 flex-1 grid-cols-[1fr_auto] gap-x-3 gap-y-0.5">
                            <span className="truncate font-medium text-foreground">
                              {token.mapName}{' '}
                              <span className="font-mono text-xs font-normal text-muted-foreground">
                                apu_{token.prefix}…
                              </span>
                            </span>
                            <span className="text-xs text-muted-foreground">Device</span>
                            <span className="col-span-2 text-xs text-muted-foreground">
                              {token.scopes.join(', ')}
                            </span>
                            <span className="col-span-2 text-xs text-muted-foreground">
                              {describeUserApiTokenStatus(token)} · Last used{' '}
                              {formatUserApiDate(token.lastUsedAt, 'never')}
                            </span>
                          </div>
                          <UserApiRevokeButton token={token} onRevoked={load} />
                        </li>
                      ))}
                    </ul>
                  </section>
                );
              },
              )}
              {groups.manual.length > 0 ? (
                <section className="rounded-lg border border-border bg-card/40">
                  <header className="border-b border-border px-3 py-2">
                    <span className="font-medium text-foreground">Manual tokens</span>
                    <p className="text-xs text-muted-foreground">
                      Created in Map Settings → API tab
                    </p>
                  </header>
                  <ul>
                    {groups.manual.map((token) => (
                      <li
                        key={token.id}
                        className="flex items-center gap-2 border-t border-border px-3 py-2 text-sm"
                      >
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate font-medium text-foreground">
                            {token.label}{' '}
                            <span className="font-mono text-xs font-normal text-muted-foreground">
                              apu_{token.prefix}…
                            </span>
                          </span>
                          <span className="truncate text-xs text-muted-foreground">{token.mapName}</span>
                          <span className="text-xs text-muted-foreground">
                            {describeUserApiTokenStatus(token)} · Last used{' '}
                            {formatUserApiDate(token.lastUsedAt, 'never')}
                          </span>
                        </div>
                        <UserApiRevokeButton token={token} onRevoked={load} />
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          )}
        </>
      )}

      <Dialog open={confirmClientId !== null} onOpenChange={(open) => !open && setConfirmClientId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Revoke all tokens for this app?</DialogTitle>
            <DialogDescription>
              Every live token for{' '}
              {confirmClientId
                ? (getUserApiDeviceClient(confirmClientId)?.displayName ?? confirmClientId)
                : 'this app'}{' '}
              stops working on its next request.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              variant="destructive"
              disabled={revokingClient !== null}
              onClick={() => confirmClientId && revokeAllForClient(confirmClientId)}
            >
              Revoke all
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}