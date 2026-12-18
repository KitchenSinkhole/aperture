import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { apCharacter, apMapApiToken } from '@/db/schema';
import { apertureConfig } from '../../../aperture.config';
import { decideUserApiAccess, resolveUserApiToken } from '@/lib/userApi/authorize';
import {
  translateBusMessageForApp,
  type AppWsClientContext,
} from '@/lib/userApi/appWsTranslate';
import { consumeUserApiSocketTicket } from '@/lib/userApi/socketTicket';
import { hashUserApiToken, parseUserApiBearer } from '@/lib/userApi/token';
import { clientIpOfNodeRequest } from '@/lib/http/clientKey';
import { getBuildId } from '@/lib/buildId';
import { requireIntelTenant } from '@/lib/structures/guard';
import type { UserApiTokenRecord } from '@/types';
import { bus } from './bus';
import {
  allowAppUpgrade,
  closeAppSocketsForToken,
  registerAppSocket,
  setAppWsInvalidationHooks,
} from './appSockets';

type AppClientState = AppWsClientContext & {
  tokenHash: string;
  isAlive: boolean;
  unsubscribe: () => void;
  deregister: (() => void) | null;
};

const clients = new Map<WebSocket, AppClientState>();

function bearerRaw(req: IncomingMessage): string | null {
  return parseUserApiBearer(req.headers.authorization);
}

async function tokenHashForUpgrade(
  req: IncomingMessage,
  ticket: string | null,
): Promise<string | null> {
  const raw = bearerRaw(req);
  if (raw) return hashUserApiToken(raw);
  if (!ticket) return null;
  const consumed = await consumeUserApiSocketTicket(ticket);
  if (!consumed) return null;
  const [row] = await db
    .select({ tokenHash: apMapApiToken.tokenHash })
    .from(apMapApiToken)
    .where(eq(apMapApiToken.id, consumed.tokenId))
    .limit(1);
  return row?.tokenHash ?? null;
}

async function authorizeHash(hash: string): Promise<UserApiTokenRecord | 'invalid' | 'forbidden'> {
  const nowMs = Date.now();
  const record = await resolveUserApiToken(hash, nowMs);
  const decision = decideUserApiAccess(record, new Date(nowMs));
  if (!decision.ok) return decision.status === 401 ? 'invalid' : 'forbidden';
  return decision.record;
}

async function loadOwnCharacterIds(userId: number): Promise<Set<number> | null> {
  try {
    const rows = await db
      .select({ id: apCharacter.id })
      .from(apCharacter)
      .where(eq(apCharacter.userId, userId));
    return new Set(rows.map((r) => Number(r.id)));
  } catch {
    return null;
  }
}

/** Same gate as `GET /api/v1/structures` (map intel tenancy). */
async function loadIntelTenantAdmitted(record: UserApiTokenRecord): Promise<boolean | null> {
  const mainId = record.account.mainCharacterId;
  if (mainId === null) return false;
  try {
    const tenant = await requireIntelTenant(record.map.id, mainId);
    return tenant.ok;
  } catch {
    return null;
  }
}

async function refreshAppSocket(ws: WebSocket, state: AppClientState): Promise<void> {
  state.standingReady = false;
  const next = await authorizeHash(state.tokenHash);
  if (next === 'invalid') {
    ws.close(4001, 'token invalid');
    return;
  }
  if (next === 'forbidden') {
    ws.close(4003, 'access lost');
    return;
  }
  state.record = next;
  const [ownIds, intel] = await Promise.all([
    loadOwnCharacterIds(next.account.userId),
    loadIntelTenantAdmitted(next),
  ]);
  state.ownCharacterIds = ownIds;
  state.intelTenantAdmitted = intel;
  state.standingReady = true;
}

function reauthorizeSockets(match: (state: AppClientState) => boolean): void {
  for (const [ws, state] of clients) {
    if (match(state)) void refreshAppSocket(ws, state);
  }
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(payload));
}

/** Third upgrade path: `/ws/app` for linked apps (bearer or single-use ticket). */
export function attachAppWsServer(httpServer: HttpServer): WebSocketServer {
  const appWss = new WebSocketServer({ noServer: true });

  setAppWsInvalidationHooks({
    onMapInvalidated: (mapId) => reauthorizeSockets((s) => s.record.map.id === mapId),
    onAccountInvalidated: (userId) =>
      reauthorizeSockets((s) => s.record.account.userId === userId),
    onAuthCacheCleared: () => {
      for (const [, state] of clients) {
        state.standingReady = false;
        state.ownCharacterIds = null;
        state.intelTenantAdmitted = null;
      }
      reauthorizeSockets(() => true);
    },
  });

  const offInstanceNotify = bus.onInstanceNotify(() => {
    for (const [, state] of clients) {
      state.standingReady = false;
      state.ownCharacterIds = null;
      state.intelTenantAdmitted = null;
    }
    reauthorizeSockets(() => true);
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const { pathname, searchParams } = new URL(req.url ?? '', 'http://localhost');
    if (pathname !== apertureConfig.WS_APP_PATH) return;

    void (async () => {
      try {
        if (!allowAppUpgrade(clientIpOfNodeRequest(req))) {
          socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
          socket.destroy();
          return;
        }
        const hash = await tokenHashForUpgrade(req, searchParams.get('ticket'));
        if (!hash) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        const record = await authorizeHash(hash);
        if (record === 'invalid') {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        if (record === 'forbidden') {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
        appWss.handleUpgrade(req, socket, head, (ws) => {
          appWss.emit('connection', ws, record, hash);
        });
      } catch {
        socket.destroy();
      }
    })();
  });

  appWss.on('connection', (ws: WebSocket, record: UserApiTokenRecord, tokenHash: string) => {
    const close = (code: number, reason?: string) => ws.close(code, reason);
    const registered = registerAppSocket(record.token.id, close);
    if (registered === 'at_cap') {
      ws.close(4008, 'too many connections');
      return;
    }

    const state: AppClientState = {
      record,
      tokenHash,
      standingReady: false,
      ownCharacterIds: null,
      intelTenantAdmitted: null,
      isAlive: true,
      unsubscribe: () => {},
      deregister: typeof registered === 'function' ? registered : null,
    };
    state.unsubscribe = bus.subscribe(record.map.id, (message) => {
      const frame = translateBusMessageForApp(message, state);
      if (frame) sendJson(ws, frame);
    });
    clients.set(ws, state);
    sendJson(ws, { type: 'connected', mapId: record.map.id.toString(), build: getBuildId() });

    void (async () => {
      const [ownIds, intel] = await Promise.all([
        loadOwnCharacterIds(record.account.userId),
        loadIntelTenantAdmitted(record),
      ]);
      state.ownCharacterIds = ownIds;
      state.intelTenantAdmitted = intel;
      state.standingReady = true;
    })();

    ws.on('pong', () => {
      state.isAlive = true;
    });
    ws.on('message', () => {});
    ws.on('close', () => {
      state.unsubscribe();
      state.deregister?.();
      clients.delete(ws);
    });
  });

  const heartbeat = setInterval(() => {
    for (const [ws, state] of clients) {
      if (!state.isAlive) {
        ws.terminate();
        continue;
      }
      state.isAlive = false;
      ws.ping();
      void refreshAppSocket(ws, state);
    }
  }, apertureConfig.WS_HEARTBEAT_MS);
  heartbeat.unref?.();

  appWss.on('close', () => {
    offInstanceNotify();
  });

  return appWss;
}

export function closeAppSocketsWhenTokenInvalidated(tokenId: bigint): void {
  closeAppSocketsForToken(tokenId, 4001, 'token invalid');
}