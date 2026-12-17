'use client';

import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { Copy, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  getDeviceApprovalState,
  revealDeviceApprovalTokens,
  submitDeviceApproval,
} from '@/app/(app)/actions/deviceAuth';
import { API_SCOPE_DESCRIPTION, API_SCOPE_LABEL } from '@/lib/userApi/apiScopeLabels';
import { formatUserCodeForDisplay } from '@/lib/userApi/device';
import type { ApiScope, DeviceApprovalMap } from '@/types';
import { apertureConfig } from '../../../aperture.config';

export function DeviceApprovalPage({ userCode }: { userCode: string }) {
  const [clientDisplayName, setClientDisplayName] = useState<string | null>(null);
  const [scopes, setScopes] = useState<ApiScope[]>([]);
  const [maps, setMaps] = useState<DeviceApprovalMap[]>([]);
  const [multipleMaps, setMultipleMaps] = useState(false);
  const [storedCode, setStoredCode] = useState('');
  const [mapId, setMapId] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failedMapId, setFailedMapId] = useState<string | null>(null);
  const [rollbackBanner, setRollbackBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'approved' | 'denied' | null>(null);
  const [linkedMapCount, setLinkedMapCount] = useState(0);
  const [linkedMapNames, setLinkedMapNames] = useState<string[]>([]);
  const [mintedTokens, setMintedTokens] = useState<
    Array<{ token: string; mapName: string; mapId: string }>
  >([]);
  const [revealError, setRevealError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const maxMaps = apertureConfig.USER_API_DEVICE_MAX_MAPS_PER_APPROVAL;

  const load = useCallback(async () => {
    if (!userCode) {
      setError('Enter the code shown in your app.');
      return;
    }
    const res = await getDeviceApprovalState(userCode);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setClientDisplayName(res.data.clientDisplayName);
    setScopes(res.data.scopes);
    setMaps(res.data.maps);
    setMultipleMaps(res.data.multipleMaps);
    setStoredCode(res.data.userCode);
    setError(null);
    setRollbackBanner(null);
    setFailedMapId(null);
    setSelected(new Set());
    setMapId('');
  }, [userCode]);

  useEffect(() => {
    start(() => {
      void load();
    });
  }, [load, start]);

  const eligibleMaps = useMemo(() => maps.filter((m) => m.eligible), [maps]);
  const selectedCount = multipleMaps ? selected.size : mapId ? 1 : 0;

  const toggleMap = (id: string, eligible: boolean) => {
    if (!eligible) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < maxMaps) next.add(id);
      return next;
    });
  };

  const submit = (approve: boolean) => {
    if (!userCode) return;
    if (approve) {
      if (multipleMaps) {
        if (selected.size === 0) {
          setError('Pick at least one map.');
          return;
        }
      } else if (!mapId) {
        setError('Pick a map.');
        return;
      }
    }
    start(async () => {
      const res = await submitDeviceApproval({
        userCode,
        approve,
        mapId: !multipleMaps && approve ? mapId : undefined,
        mapIds: multipleMaps && approve ? [...selected] : undefined,
      });
      if (!res.ok) {
        const err = 'error' in res ? res.error : 'Request failed.';
        setError(err);
        if ('rollback' in res && res.rollback) {
          setRollbackBanner(err);
          const failed = maps.find((m) => m.name === res.rollback!.mapName);
          if (failed) setFailedMapId(failed.id);
        }
        return;
      }
      if ('data' in res && res.data) {
        setLinkedMapCount(res.data.linkedMapCount);
        setLinkedMapNames(res.data.linkedMapNames);
      }
      setDone(approve ? 'approved' : 'denied');
    });
  };

  const revealForCopy = () => {
    if (!userCode) return;
    start(async () => {
      setRevealError(null);
      const res = await revealDeviceApprovalTokens(userCode);
      if (!res.ok) {
        setRevealError('error' in res ? res.error : 'Could not reveal tokens.');
        return;
      }
      setMintedTokens(res.data.tokens);
    });
  };

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      toast.success('Token copied.');
    } catch {
      toast.error('Could not copy.');
    }
  };

  const codeDisplay = storedCode ? formatUserCodeForDisplay(storedCode) : userCode;

  if (done === 'approved') {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-xl font-semibold">
          Linked {linkedMapCount > 1 ? `${linkedMapCount} maps` : '1 map'}
        </h1>
        {clientDisplayName ? (
          <p className="mt-2 text-muted-foreground">
            <span className="font-medium text-foreground">{clientDisplayName}</span> was approved
            for {linkedMapCount > 1 ? 'these maps' : 'this map'}.
            {linkedMapNames.length > 0 ? (
              <span className="mt-1 block text-xs">{linkedMapNames.join(' · ')}</span>
            ) : null}
          </p>
        ) : null}
        {mintedTokens.length > 0 ? (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-muted-foreground">
              Copy each token into the app if needed. Each token is shown once and cannot be
              retrieved again.
            </p>
            {mintedTokens.map((t) => (
              <div key={t.mapId} className="space-y-1">
                <p className="text-sm font-medium">{t.mapName}</p>
                <div className="flex gap-2">
                  <code className="flex-1 break-all rounded border px-3 py-2 text-xs">{t.token}</code>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => void copyToken(t.token)}
                  >
                    <Copy className="size-4" />
                  </Button>
                </div>
              </div>
            ))}
            <p className="text-sm text-muted-foreground">
              Or return to the app and wait for it to pick up the tokens automatically.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <p className="text-sm text-muted-foreground">
              Return to the app and wait for it to pick up the tokens automatically.
            </p>
            <Button type="button" variant="outline" disabled={pending} onClick={revealForCopy}>
              Show tokens to copy
            </Button>
            {revealError ? <p className="text-sm text-destructive">{revealError}</p> : null}
          </div>
        )}
      </main>
    );
  }
  if (done === 'denied') {
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <h1 className="text-xl font-semibold">Denied</h1>
        <p className="mt-2 text-muted-foreground">This request was not authorized.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <h1 className="text-xl font-semibold">Authorize API access</h1>
      {clientDisplayName ? (
        <p className="mt-2 text-muted-foreground">
          <span className="inline-flex items-center gap-2 font-medium text-foreground">
            {clientDisplayName}
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-400">
              <ShieldCheck className="size-3.5" />
              Verified app
            </span>
          </span>{' '}
          wants {multipleMaps ? 'tokens for one or more maps' : 'a map API token'}.
        </p>
      ) : null}

      {codeDisplay ? (
        <div className="mt-6 rounded-lg border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">
            Only approve if this matches the code shown in the app that opened this page.
          </p>
          <p className="mt-2 font-mono text-2xl tracking-widest">{codeDisplay}</p>
        </div>
      ) : null}

      {scopes.length > 0 ? (
        <div className="mt-6">
          <p className="text-sm font-medium">It is asking to</p>
          <ul className="mt-2 space-y-1 text-sm">
            {scopes.map((s) => (
              <li key={s} className="flex flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span>{API_SCOPE_LABEL[s] ?? s}</span>
                  {s.endsWith('_write') ? (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      Write
                    </span>
                  ) : null}
                </span>
                <span className="text-xs text-muted-foreground">
                  {API_SCOPE_DESCRIPTION[s] ?? ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {rollbackBanner ? (
        <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <p className="font-medium">Nothing was linked.</p>
          <p className="mt-1">{rollbackBanner}</p>
        </div>
      ) : null}

      {error && !rollbackBanner ? <p className="mt-4 text-sm text-destructive">{error}</p> : null}

      {maps.length === 0 && !error ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No maps expose these scopes with the API on. Turn it on in Map Settings first.
        </p>
      ) : null}

      {maps.length > 0 && multipleMaps ? (
        <div className="mt-6 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">Choose maps</p>
            <p className="text-xs text-muted-foreground">
              {selectedCount} of {maxMaps} selected
            </p>
          </div>
          <ul className="space-y-2">
            {maps.map((m) => {
              const ticked = selected.has(m.id);
              const failed = failedMapId === m.id;
              return (
                <li
                  key={m.id}
                  className={`rounded-lg border px-3 py-2 ${
                    failed ? 'border-destructive/50 bg-destructive/10' : 'border-border'
                  }`}
                >
                  <label
                    className={`flex items-start gap-3 ${m.eligible ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-1 size-4 shrink-0 rounded border border-border"
                      checked={ticked}
                      disabled={!m.eligible || pending}
                      onChange={() => toggleMap(m.id, m.eligible)}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="font-medium">{m.name}</span>
                      {!m.eligible && m.disabledReason ? (
                        <span className="text-xs text-destructive">{m.disabledReason}</span>
                      ) : null}
                      {failed ? (
                        <span className="text-xs text-destructive">
                          Could not be linked: see message above.
                        </span>
                      ) : null}
                    </span>
                    {!m.eligible ? (
                      <span className="text-xs text-muted-foreground">Unavailable</span>
                    ) : null}
                    {failed ? <span className="text-xs font-medium text-destructive">Failed</span> : null}
                  </label>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-muted-foreground">
            The same permissions apply to every map you tick. Up to {maxMaps} maps per approval. Each
            map gets its own token.
          </p>
          <Button disabled={pending || selectedCount === 0} onClick={() => submit(true)}>
            Approve {selectedCount} {selectedCount === 1 ? 'map' : 'maps'}
          </Button>
        </div>
      ) : null}

      {maps.length > 0 && !multipleMaps ? (
        <div className="mt-6 space-y-4">
          <Select
            value={mapId}
            onValueChange={(value) => {
              if (value !== null) setMapId(value);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Choose map" />
            </SelectTrigger>
            <SelectContent>
              {eligibleMaps.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button disabled={pending || !mapId} onClick={() => submit(true)}>
            Approve
          </Button>
        </div>
      ) : null}

      <p className="mt-6 text-xs text-muted-foreground">
        Any linked app can set your main character&apos;s in-game destination to a system on an
        approved map. No extra scope is required for that.
      </p>

      <div className="mt-6">
        <Button variant="outline" disabled={pending} onClick={() => submit(false)}>
          Deny
        </Button>
      </div>
    </main>
  );
}