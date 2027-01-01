'use client';

/** BroadcastChannel name that carries the account's saved Zarzakh opt-in to the device's other tabs. */
export const ROUTE_ALLOW_ZARZAKH_CHANNEL = 'aperture:route-allow-zarzakh';

const listeners = new Set<(enabled: boolean) => void>();
// One channel per tab for both directions: a BroadcastChannel never delivers to
// the object that posted, so the tab never hears its own announcement.
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === 'undefined') return null;
  channel = new BroadcastChannel(ROUTE_ALLOW_ZARZAKH_CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    if (typeof event.data !== 'boolean') return;
    for (const listener of listeners) listener(event.data);
  };
  return channel;
}

/** Tell the device's other tabs the account's Zarzakh opt-in was saved. */
export function announceRouteAllowZarzakh(enabled: boolean): void {
  getChannel()?.postMessage(enabled);
}

/** Receive the opt-in another tab on this device saved; returns an unsubscribe fn. */
export function subscribeRouteAllowZarzakh(listener: (enabled: boolean) => void): () => void {
  getChannel();
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
