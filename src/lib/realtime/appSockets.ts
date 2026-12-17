// No `import 'server-only'`: imported from `appWsServer.ts` on the `server.ts` side.

import { apertureConfig } from '../../../aperture.config';

type CloseFn = (code: number, reason?: string) => void;

interface AppSocketState {
  byTokenId: Map<string, Set<CloseFn>>;
  upgradeGlobal: { count: number; start: number };
  upgradePerIp: Map<string, { count: number; start: number }>;
}

declare global {
  var __apertureAppSockets: AppSocketState | undefined;
}

const state: AppSocketState = globalThis.__apertureAppSockets ?? {
  byTokenId: new Map(),
  upgradeGlobal: { count: 0, start: 0 },
  upgradePerIp: new Map(),
};
globalThis.__apertureAppSockets = state;

export function allowAppUpgrade(clientKey: string, now: number = Date.now()): boolean {
  const windowMs = apertureConfig.PUBLIC_WS_UPGRADE_WINDOW_MS;
  if (now - state.upgradeGlobal.start >= windowMs) {
    state.upgradeGlobal = { count: 0, start: now };
    state.upgradePerIp.clear();
  }
  let ip = state.upgradePerIp.get(clientKey);
  if (!ip || now - ip.start >= windowMs) {
    ip = { count: 0, start: now };
    state.upgradePerIp.set(clientKey, ip);
  }
  if (
    state.upgradeGlobal.count >= apertureConfig.PUBLIC_WS_MAX_UPGRADES_GLOBAL ||
    ip.count >= apertureConfig.PUBLIC_WS_MAX_UPGRADES_PER_IP
  ) {
    return false;
  }
  state.upgradeGlobal.count += 1;
  ip.count += 1;
  return true;
}

export function appSocketCount(tokenId: bigint): number {
  return state.byTokenId.get(tokenId.toString())?.size ?? 0;
}

export function registerAppSocket(tokenId: bigint, close: CloseFn): () => void {
  const key = tokenId.toString();
  let set = state.byTokenId.get(key);
  if (!set) {
    set = new Set();
    state.byTokenId.set(key, set);
  }
  set.add(close);
  return () => {
    set!.delete(close);
    if (set!.size === 0) state.byTokenId.delete(key);
  };
}

export function closeAppSocketsForToken(tokenId: bigint, code: number, reason?: string): void {
  const set = state.byTokenId.get(tokenId.toString());
  if (!set) return;
  for (const close of set) close(code, reason);
}