'use client';

import { useCallback, useEffect, useState, useTransition } from 'react';
import { BookOpen, Copy, KeyRound, Save } from 'lucide-react';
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
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  UserApiBlockBanner,
  UserApiRevokeButton,
  describeUserApiTokenStatus,
  formatUserApiDate,
} from '@/components/userApi/UserApiTokenParts';
import {
  createMapApiToken,
  getMapApiState,
  updateMapApiSettings,
} from '@/app/(app)/actions/mapApi';
import { API_SCOPE_DESCRIPTION, API_SCOPE_LABEL } from '@/lib/userApi/apiScopeLabels';
import type {
  ApiScope,
  MapApiState,
  UserApiSyncConfig,
  UserApiSyncDataSet,
  UserApiTokenListItem,
} from '@/types';
import { USER_API_SYNC_DATA_SETS } from '@/lib/userApi/syncConfig';
import { apertureConfig } from '../../../../aperture.config';

const API_REFERENCE_URL = `https://github.com/${apertureConfig.GITHUB_CHANGELOG_REPO}/blob/master/docs/api/README.md`;

const SCOPES: { scope: ApiScope; label: string; description: string; write?: boolean }[] = [
  { scope: 'map', label: API_SCOPE_LABEL.map, description: API_SCOPE_DESCRIPTION.map },
  {
    scope: 'signatures',
    label: API_SCOPE_LABEL.signatures,
    description: API_SCOPE_DESCRIPTION.signatures,
  },
  {
    scope: 'signatures_write',
    label: API_SCOPE_LABEL.signatures_write,
    description: API_SCOPE_DESCRIPTION.signatures_write,
    write: true,
  },
  {
    scope: 'connections_write',
    label: API_SCOPE_LABEL.connections_write,
    description: API_SCOPE_DESCRIPTION.connections_write,
    write: true,
  },
  {
    scope: 'systems_write',
    label: API_SCOPE_LABEL.systems_write,
    description: API_SCOPE_DESCRIPTION.systems_write,
    write: true,
  },
  { scope: 'pilots', label: API_SCOPE_LABEL.pilots, description: API_SCOPE_DESCRIPTION.pilots },
  { scope: 'notes', label: API_SCOPE_LABEL.notes, description: API_SCOPE_DESCRIPTION.notes },
  {
    scope: 'notes_write',
    label: API_SCOPE_LABEL.notes_write,
    description: API_SCOPE_DESCRIPTION.notes_write,
    write: true,
  },
  {
    scope: 'mass_log',
    label: API_SCOPE_LABEL.mass_log,
    description: API_SCOPE_DESCRIPTION.mass_log,
  },
  { scope: 'kills', label: API_SCOPE_LABEL.kills, description: API_SCOPE_DESCRIPTION.kills },
  {
    scope: 'structures',
    label: API_SCOPE_LABEL.structures,
    description: API_SCOPE_DESCRIPTION.structures,
  },
  {
    scope: 'structures_write',
    label: API_SCOPE_LABEL.structures_write,
    description: API_SCOPE_DESCRIPTION.structures_write,
    write: true,
  },
];
const SCOPE_LABEL = Object.fromEntries(SCOPES.map((s) => [s.scope, s.label])) as Record<
  ApiScope,
  string
>;

const EXPIRY_OPTIONS: { value: string; label: string; days: number | null }[] = [
  { value: '30', label: '30 days', days: 30 },
  { value: '90', label: '90 days', days: 90 },
  { value: '365', label: '1 year', days: 365 },
  { value: 'never', label: 'Never', days: null },
];
const EXPIRY_LABELS = Object.fromEntries(EXPIRY_OPTIONS.map((o) => [o.value, o.label]));

// While the tab is open and visible it re-reads its state on this cadence, so
// tokens minted, revoked or suspended elsewhere show up. A hard-coded constant,
// not a runtime knob.
const POLL_MS = 15_000;

function describeScopes(scopes: ApiScope[]): string {
  return scopes.map((s) => SCOPE_LABEL[s]).join(', ');
}

/**
 * The in-map Settings → API tab: the map's API switch and scopes for a holder
 * of `api_manage`, every token on the map for them, and the viewer's own
 * tokens with a mint form for everyone.
 */
export function MapApiPanel({
  mapId,
  apiEnabled,
  apiScopes,
}: {
  mapId: string;
  apiEnabled: boolean;
  apiScopes: ApiScope[];
}) {
  const [state, setState] = useState<MapApiState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // A background refresh that fails keeps the state already shown rather than
  // replacing the tab with the error.
  const load = useCallback(
    (background = false) => {
      startTransition(async () => {
        const result = await getMapApiState(mapId);
        if (result.ok) {
          setState(result.data);
          setError(null);
        } else if (!background) {
          setError(result.error);
        }
      });
    },
    [mapId],
  );

  const liveScopesKey = apiScopes.join(',');
  useEffect(() => {
    load();
  }, [load, apiEnabled, liveScopesKey]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') load(true);
    };
    const id = setInterval(refresh, POLL_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  // The reveal sits outside the error and loading branches, so a reload that
  // fails right after a mint cannot unmount the only copy of the raw token.
  const reveal = <RevealDialog token={revealed} onClose={() => setRevealed(null)} />;
  if (error || !state) {
    return (
      <>
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : (
          <p className="text-sm text-muted-foreground">Loading…</p>
        )}
        {reveal}
      </>
    );
  }

  const liveOnMap = state.ownTokens.filter((t) => t.status !== 'expired').length;
  const mintBlocker = !state.instanceEnabled
    ? 'The API is turned off on this instance.'
    : state.block
      ? 'Your account cannot create tokens while it is blocked.'
      : !apiEnabled
        ? 'The API is turned off on this map.'
        : apiScopes.length === 0
          ? 'This map does not expose any data yet.'
          : liveOnMap >= state.limits.perMap
            ? `You have ${state.limits.perMap} live tokens on this map. Revoke one to create another.`
            : state.limits.liveOnAccount >= state.limits.perAccount
              ? `Your account has ${state.limits.perAccount} live tokens. Revoke one to create another.`
              : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        API tokens let your own tools read this map and, when you grant{' '}
        <code className="text-xs">signatures_write</code>, upload probe-scanner pastes. A token sees
        exactly what you see and stops working if you lose access to the map.{' '}
        <a
          href={API_REFERENCE_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-foreground underline underline-offset-2"
        >
          <BookOpen className="size-3.5" />
          API reference
        </a>
      </p>

      {!state.instanceEnabled && (
        <p className="rounded-lg border border-border bg-muted px-3 py-2 text-sm">
          The operator has turned the API off for this whole instance. Existing tokens do not work
          until it is turned back on.
        </p>
      )}
      {state.block && <UserApiBlockBanner block={state.block} />}

      {state.canManage && (
        <ManagerSettings
          key={`${state.apiEnabled}:${state.apiScopes.join(',')}:${JSON.stringify(state.apiSync)}`}
          mapId={mapId}
          enabled={state.apiEnabled}
          scopes={state.apiScopes}
          apiSync={state.apiSync}
          onSaved={load}
        />
      )}
      {state.mapTokens && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Every token on this map</h3>
          <TokenTable tokens={state.mapTokens} showOwner onRevoked={load} />
        </section>
      )}

      <section className="flex flex-col gap-2 border-t border-border pt-4">
        <h3 className="text-sm font-medium">Your tokens</h3>
        <TokenTable tokens={state.ownTokens} showOwner={false} onRevoked={load} />
        <CreateTokenForm
          mapId={mapId}
          exposed={apiEnabled ? apiScopes : []}
          blocker={mintBlocker}
          onCreated={(token) => {
            setRevealed(token);
            load();
          }}
        />
      </section>

      {reveal}
    </div>
  );
}

const SYNC_LABEL: Record<UserApiSyncDataSet, string> = {
  map: 'Map (systems and connections)',
  signatures: 'Signatures',
  notes: 'Notes',
  structures: 'Structure intel',
  kills: 'Kills',
  pilots: 'Pilots',
  massLog: 'Mass log',
};

function ManagerSettings({
  mapId,
  enabled: savedEnabled,
  scopes: savedScopes,
  apiSync: savedSync,
  onSaved,
}: {
  mapId: string;
  enabled: boolean;
  scopes: ApiScope[];
  apiSync: UserApiSyncConfig;
  onSaved: () => void;
}) {
  const [enabled, setEnabled] = useState(savedEnabled);
  const [scopes, setScopes] = useState<Set<ApiScope>>(() => new Set(savedScopes));
  const [sync, setSync] = useState<UserApiSyncConfig>(() => savedSync);
  const [pending, startTransition] = useTransition();

  function toggleScope(scope: ApiScope, on: boolean) {
    setScopes((prev) => {
      const next = new Set(prev);
      if (on) next.add(scope);
      else next.delete(scope);
      return next;
    });
  }

  function onToggleEnabled(on: boolean) {
    setEnabled(on);
    // A save that turns the API off cannot also change its scopes.
    if (!on) setScopes(new Set(savedScopes));
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    startTransition(async () => {
      const apiSync: Record<string, unknown> = {};
      for (const key of USER_API_SYNC_DATA_SETS) {
        const entry = sync[key];
        const def = savedSync[key];
        if (JSON.stringify(entry) !== JSON.stringify(def)) apiSync[key] = entry;
      }
      const result = await updateMapApiSettings({
        mapId,
        enabled,
        scopes: [...scopes],
        apiSync: Object.keys(apiSync).length > 0 ? apiSync : null,
      });
      if (result.ok) {
        toast.success('API settings saved.');
        onSaved();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <label className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="font-medium text-foreground">Enable the API on this map</span>
          <span className="text-xs text-muted-foreground">
            Lets anyone who can see this map create tokens for the data you choose below. Turning it
            off stops every token on the map at once.
          </span>
        </div>
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={enabled}
          onChange={(e) => onToggleEnabled(e.target.checked)}
          aria-label="Enable the API on this map"
        />
      </label>

      <fieldset className="flex flex-col gap-1" disabled={!enabled}>
        <legend className="px-2 pb-1 text-xs text-muted-foreground">
          What tokens on this map may read or write
        </legend>
        {SCOPES.map((s) => (
          <label
            key={s.scope}
            className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
          >
            <div className="flex flex-1 flex-col gap-0.5">
              <span className="font-medium text-foreground">{s.label}</span>
              <span className="text-xs text-muted-foreground">{s.description}</span>
              {s.write ? (
                <span className="text-xs text-amber-400">A linked app can change map data.</span>
              ) : null}
            </div>
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={scopes.has(s.scope)}
              onChange={(e) => toggleScope(s.scope, e.target.checked)}
              aria-label={`Expose ${s.label}`}
            />
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2" disabled={!enabled}>
        <legend className="px-2 pb-1 text-xs text-muted-foreground">
          Sync intervals for linked apps (poll at most this often; apps may poll slower)
        </legend>
        {USER_API_SYNC_DATA_SETS.map((key) => {
          const entry = sync[key];
          const onDemand = 'mode' in entry;
          return (
            <label key={key} className="flex flex-wrap items-center gap-2 px-2 text-sm">
              <span className="min-w-48 flex-1 font-medium">{SYNC_LABEL[key]}</span>
              <select
                className="rounded border border-border bg-background px-2 py-1 text-sm"
                value={onDemand ? 'on_demand' : String(entry.intervalSec)}
                onChange={(e) => {
                  const v = e.target.value;
                  setSync((prev) => ({
                    ...prev,
                    [key]:
                      v === 'on_demand'
                        ? { mode: 'on_demand' as const }
                        : { intervalSec: Number(v) },
                  }));
                }}
              >
                <option value="on_demand">On demand only</option>
                {!onDemand ? (
                  <option value={entry.intervalSec}>{entry.intervalSec}s (current)</option>
                ) : null}
                {[15, 30, 60, 120, 300, 600].map((s) => (
                  <option key={s} value={s}>
                    {s}s
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </fieldset>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>
          <Save />
          {pending ? 'Saving…' : 'Save'}
        </Button>
      </div>
    </form>
  );
}

function TokenTable({
  tokens,
  showOwner,
  onRevoked,
}: {
  tokens: UserApiTokenListItem[];
  showOwner: boolean;
  onRevoked: () => void;
}) {
  if (tokens.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
        No tokens.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-muted-foreground">
            <th className="px-2 py-1.5 text-left font-medium">Label</th>
            {showOwner && <th className="px-2 py-1.5 text-left font-medium">Owner</th>}
            <th className="px-2 py-1.5 text-left font-medium">Scopes</th>
            {!showOwner && <th className="px-2 py-1.5 text-left font-medium">Expires</th>}
            <th className="px-2 py-1.5 text-left font-medium">Last used</th>
            {showOwner && <th className="px-2 py-1.5 text-left font-medium">Requests</th>}
            <th className="px-2 py-1.5 text-left font-medium">Status</th>
            <th className="px-2 py-1.5" />
          </tr>
        </thead>
        <tbody>
          {tokens.map((token) => (
            <tr key={token.id} className="border-t border-foreground/10">
              <td className="px-2 py-1.5">
                <div className="font-medium">{token.label}</div>
                <div className="font-mono text-xs text-muted-foreground">apu_{token.prefix}…</div>
              </td>
              {showOwner && (
                <td className="px-2 py-1.5 text-muted-foreground">
                  {token.ownerName ?? 'Unknown'}
                </td>
              )}
              <td className="px-2 py-1.5 text-muted-foreground">{describeScopes(token.scopes)}</td>
              {!showOwner && (
                <td className="px-2 py-1.5 text-muted-foreground">
                  {formatUserApiDate(token.expiresAt, 'Never')}
                </td>
              )}
              <td className="px-2 py-1.5 text-muted-foreground">
                {formatUserApiDate(token.lastUsedAt, 'Never')}
              </td>
              {showOwner && (
                <td className="px-2 py-1.5 text-muted-foreground">{token.requestCount}</td>
              )}
              <td className="px-2 py-1.5 text-muted-foreground">
                {describeUserApiTokenStatus(token)}
              </td>
              <td className="px-2 py-1.5">
                <div className="flex justify-end">
                  <UserApiRevokeButton token={token} onRevoked={onRevoked} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CreateTokenForm({
  mapId,
  exposed,
  blocker,
  onCreated,
}: {
  mapId: string;
  exposed: ApiScope[];
  /** Why a token cannot be created right now; null when it can. */
  blocker: string | null;
  onCreated: (token: string) => void;
}) {
  const [label, setLabel] = useState('');
  const [chosen, setChosen] = useState<Set<ApiScope>>(() => new Set());
  const [expiry, setExpiry] = useState('90');
  const [pending, startTransition] = useTransition();
  const offered = SCOPES.filter((s) => exposed.includes(s.scope));
  const disabled = blocker !== null;

  function toggle(scope: ApiScope, on: boolean) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(scope);
      else next.delete(scope);
      return next;
    });
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) {
      toast.error('Give the token a label so you can tell your tokens apart.');
      return;
    }
    const scopes = offered.map((s) => s.scope).filter((s) => chosen.has(s));
    if (scopes.length === 0) {
      toast.error('Choose at least one scope.');
      return;
    }
    startTransition(async () => {
      const result = await createMapApiToken({
        mapId,
        label: label.trim(),
        scopes,
        expiresInDays: EXPIRY_OPTIONS.find((o) => o.value === expiry)?.days ?? null,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setLabel('');
      setChosen(new Set());
      onCreated(result.data.token);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3 pt-2">
      <div className="text-sm font-medium">New token</div>
      {blocker && <p className="text-sm text-muted-foreground">{blocker}</p>}

      <fieldset className="flex flex-col gap-3" disabled={disabled}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="api-token-label" className="text-sm">
              Label
            </label>
            <Input
              id="api-token-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={60}
              placeholder="e.g. Chain bot"
              disabled={disabled}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="api-token-expiry" className="text-sm">
              Expires
            </label>
            <Select
              value={expiry}
              onValueChange={(v) => setExpiry(v as string)}
              disabled={disabled}
            >
              <SelectTrigger id="api-token-expiry">
                <SelectValue>{EXPIRY_LABELS[expiry]}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {EXPIRY_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {offered.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="px-2 text-xs text-muted-foreground">What the token may read</span>
            {offered.map((s) => (
              <label
                key={s.scope}
                className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted"
              >
                <div className="flex flex-1 flex-col gap-0.5">
                  <span className="font-medium text-foreground">{s.label}</span>
                  <span className="text-xs text-muted-foreground">{s.description}</span>
                </div>
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={chosen.has(s.scope)}
                  onChange={(e) => toggle(s.scope, e.target.checked)}
                  aria-label={`Token reads ${s.label}`}
                />
              </label>
            ))}
          </div>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={disabled || pending}>
            <KeyRound />
            {pending ? 'Creating…' : 'Create token'}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

function RevealDialog({ token, onClose }: { token: string | null; onClose: () => void }) {
  async function onCopy() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      toast.success('Token copied.');
    } catch {
      toast.error('Could not copy. Select the token and copy it manually.');
    }
  }

  return (
    <Dialog open={token !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Your new API token</DialogTitle>
          <DialogDescription>
            Copy it now. It will not be shown again: Aperture keeps only a fingerprint of it, so a
            lost token cannot be recovered, only revoked and replaced.
          </DialogDescription>
        </DialogHeader>
        <Input
          readOnly
          value={token ?? ''}
          aria-label="New API token"
          className="font-mono text-xs"
          onFocus={(e) => e.currentTarget.select()}
        />
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => void onCopy()}>
            <Copy />
            Copy
          </Button>
          <DialogClose render={<Button type="button" />}>Done</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
