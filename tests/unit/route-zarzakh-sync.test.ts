import { describe, expect, it, vi } from 'vitest';
import {
  ROUTE_ALLOW_ZARZAKH_CHANNEL,
  announceRouteAllowZarzakh,
  subscribeRouteAllowZarzakh,
} from '@/lib/map/routeZarzakhSync';

/** Resolves once pending BroadcastChannel deliveries have had a turn. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('route allow-Zarzakh sync', () => {
  it("delivers another tab's saved value", async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRouteAllowZarzakh(listener);
    const otherTab = new BroadcastChannel(ROUTE_ALLOW_ZARZAKH_CHANNEL);

    otherTab.postMessage(true);
    await flush();

    expect(listener).toHaveBeenCalledWith(true);
    otherTab.close();
    unsubscribe();
  });

  it('ignores a message that is not a boolean', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRouteAllowZarzakh(listener);
    const otherTab = new BroadcastChannel(ROUTE_ALLOW_ZARZAKH_CHANNEL);

    otherTab.postMessage('true');
    await flush();

    expect(listener).not.toHaveBeenCalled();
    otherTab.close();
    unsubscribe();
  });

  it('does not echo a tab its own announcement', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRouteAllowZarzakh(listener);

    announceRouteAllowZarzakh(true);
    await flush();

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
