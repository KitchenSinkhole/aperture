import type { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
// Type-only (erased at compile) — `Layout` is RGL's `readonly LayoutItem[]`. Safe to
// pull into this server-imported barrel; no runtime client/server coupling.
import type { Layout } from 'react-grid-layout';
import type { ActivityGrid } from '@/lib/map/activityGrid';
import type { SignatureActivity } from '@/lib/map/siteActivity';
import type {
  apAccessGrant,
  apCharacter,
  apCharacterRole,
  apAlliance,
  apCorporation,
  apEventKind,
  apInstance,
  apInstanceOwner,
  apMap,
  apMapApiToken,
  apMapConnection,
  apMapConnectionLog,
  apMapEvent,
  apMapNote,
  apMapRoleAccess,
  apMapShare,
  apMapSignature,
  apMapSystem,
  apMapTrackingSeed,
  apMetricSnapshot,
  apRole,
  apRouteDestination,
  apSdeState,
  apStructure,
  apStructureEvent,
  apSystemStats,
  apUser,
  universeCategory,
  universeConstellation,
  universeDogmaAttribute,
  universeGroup,
  universeRegion,
  universeStargateEdge,
  universeSystem,
  universeSystemStatic,
  universeSovereigntyMap,
  universeFactionWarSystem,
  universeActivityGrid,
  universeKillmail,
  universeType,
  universeTypeAttribute,
  universeTypeOverride,
  universeWormhole,
} from '@/db/schema';
import type {
  accessCapability,
  accessMode,
  accessPrincipal,
  accessScope,
  apiScope,
  apiTokenRevokeReason,
  authzLevel,
  connectionScope,
  eolSource,
  eolStage,
  errorLevel,
  errorSource,
  intelScope,
  mapCapability,
  mapNoteSeverity,
  mapRight,
  mapScope,
  mapType,
  roleSource,
  routeSafety,
  sharePresenceMode,
  signatureClassKind,
  signatureGroupKey,
  structureEventKind,
  systemStatus,
  tagScheme,
  whJumpMass,
  whMass,
} from '@/db/schema/ap/enums';

export type UniverseRegion = InferSelectModel<typeof universeRegion>;
export type NewUniverseRegion = InferInsertModel<typeof universeRegion>;

export type UniverseConstellation = InferSelectModel<typeof universeConstellation>;
export type NewUniverseConstellation = InferInsertModel<typeof universeConstellation>;

export type UniverseSystem = InferSelectModel<typeof universeSystem>;
export type NewUniverseSystem = InferInsertModel<typeof universeSystem>;

export type UniverseStargateEdge = InferSelectModel<typeof universeStargateEdge>;
export type NewUniverseStargateEdge = InferInsertModel<typeof universeStargateEdge>;

export type UniverseCategory = InferSelectModel<typeof universeCategory>;
export type NewUniverseCategory = InferInsertModel<typeof universeCategory>;

export type UniverseGroup = InferSelectModel<typeof universeGroup>;
export type NewUniverseGroup = InferInsertModel<typeof universeGroup>;

export type UniverseType = InferSelectModel<typeof universeType>;
export type NewUniverseType = InferInsertModel<typeof universeType>;

export type UniverseDogmaAttribute = InferSelectModel<typeof universeDogmaAttribute>;
export type NewUniverseDogmaAttribute = InferInsertModel<typeof universeDogmaAttribute>;

export type UniverseTypeAttribute = InferSelectModel<typeof universeTypeAttribute>;
export type NewUniverseTypeAttribute = InferInsertModel<typeof universeTypeAttribute>;

export type UniverseTypeOverride = InferSelectModel<typeof universeTypeOverride>;
export type NewUniverseTypeOverride = InferInsertModel<typeof universeTypeOverride>;

export type UniverseSystemStatic = InferSelectModel<typeof universeSystemStatic>;
export type NewUniverseSystemStatic = InferInsertModel<typeof universeSystemStatic>;

export type UniverseSovereigntyMap = InferSelectModel<typeof universeSovereigntyMap>;
export type NewUniverseSovereigntyMap = InferInsertModel<typeof universeSovereigntyMap>;

export type UniverseFactionWarSystem = InferSelectModel<typeof universeFactionWarSystem>;
export type NewUniverseFactionWarSystem = InferInsertModel<typeof universeFactionWarSystem>;

export type UniverseWormhole = InferSelectModel<typeof universeWormhole>;
export type NewUniverseWormhole = InferInsertModel<typeof universeWormhole>;

export type UniverseKillmail = InferSelectModel<typeof universeKillmail>;
export type NewUniverseKillmail = InferInsertModel<typeof universeKillmail>;

export type UniverseActivityGrid = InferSelectModel<typeof universeActivityGrid>;
export type NewUniverseActivityGrid = InferInsertModel<typeof universeActivityGrid>;
export type ActivityGridEntity = UniverseActivityGrid['entityType'];
export type { ActivityGrid };

export type ApUser = InferSelectModel<typeof apUser>;
export type NewApUser = InferInsertModel<typeof apUser>;

export type ApRouteDestination = InferSelectModel<typeof apRouteDestination>;
export type NewApRouteDestination = InferInsertModel<typeof apRouteDestination>;

export type ApCharacter = InferSelectModel<typeof apCharacter>;
export type NewApCharacter = InferInsertModel<typeof apCharacter>;

export type ApMap = InferSelectModel<typeof apMap>;
export type NewApMap = InferInsertModel<typeof apMap>;

export type ApMapSystem = InferSelectModel<typeof apMapSystem>;
export type NewApMapSystem = InferInsertModel<typeof apMapSystem>;

export type ApMapNote = InferSelectModel<typeof apMapNote>;
export type NewApMapNote = InferInsertModel<typeof apMapNote>;

export type ApMapConnection = InferSelectModel<typeof apMapConnection>;
export type NewApMapConnection = InferInsertModel<typeof apMapConnection>;

export type ApMapConnectionLog = InferSelectModel<typeof apMapConnectionLog>;
export type NewApMapConnectionLog = InferInsertModel<typeof apMapConnectionLog>;

/**
 * Display row for the connection mass-log. One per logged jump,
 * joined to the acting character + ship type, with a running cumulative mass.
 * `mass`/`cumulativeMass` cross the wire as `number` (kg fits in a JS safe int).
 */
export type ConnectionMassLogEntry = {
  id: string;
  characterId: string | null;
  characterName: string | null;
  shipTypeId: number | null;
  shipTypeName: string | null;
  mass: number;
  cumulativeMass: number;
  jumpedAt: string;
};

/** A mass-log entry from a map-wide listing: a `ConnectionMassLogEntry` naming its connection. */
export type MapConnectionMassLogEntry = ConnectionMassLogEntry & { connectionId: string };

export type ShipClass =
  | 'capsule'
  | 'shuttle'
  | 'corvette'
  | 'frigate'
  | 'destroyer'
  | 'cruiser'
  | 'battlecruiser'
  | 'battleship'
  | 'dreadnought'
  | 'carrier'
  | 'supercarrier'
  | 'titan'
  | 'mining-frigate'
  | 'mining-destroyer'
  | 'mining-barge'
  | 'industrial'
  | 'industrial-command'
  | 'industrial-capital';

export type ApMapSignature = InferSelectModel<typeof apMapSignature>;
export type NewApMapSignature = InferInsertModel<typeof apMapSignature>;

export type ApMapEvent = InferSelectModel<typeof apMapEvent>;
export type NewApMapEvent = InferInsertModel<typeof apMapEvent>;

export type ApMapTrackingSeed = InferSelectModel<typeof apMapTrackingSeed>;
export type NewApMapTrackingSeed = InferInsertModel<typeof apMapTrackingSeed>;

export type ApEventKind = InferSelectModel<typeof apEventKind>;
export type NewApEventKind = InferInsertModel<typeof apEventKind>;

export type ApSystemStats = InferSelectModel<typeof apSystemStats>;
export type NewApSystemStats = InferInsertModel<typeof apSystemStats>;

export type ApMetricSnapshot = InferSelectModel<typeof apMetricSnapshot>;
export type NewApMetricSnapshot = InferInsertModel<typeof apMetricSnapshot>;

export type ApCorporation = InferSelectModel<typeof apCorporation>;
export type NewApCorporation = InferInsertModel<typeof apCorporation>;

export type ApAlliance = InferSelectModel<typeof apAlliance>;
export type NewApAlliance = InferInsertModel<typeof apAlliance>;

export type ApRole = InferSelectModel<typeof apRole>;
export type NewApRole = InferInsertModel<typeof apRole>;

export type ApCharacterRole = InferSelectModel<typeof apCharacterRole>;
export type NewApCharacterRole = InferInsertModel<typeof apCharacterRole>;

export type ApMapRoleAccess = InferSelectModel<typeof apMapRoleAccess>;
export type NewApMapRoleAccess = InferInsertModel<typeof apMapRoleAccess>;

export type ApMapShare = InferSelectModel<typeof apMapShare>;
export type NewApMapShare = InferInsertModel<typeof apMapShare>;

export type ApMapApiToken = InferSelectModel<typeof apMapApiToken>;
export type NewApMapApiToken = InferInsertModel<typeof apMapApiToken>;

export type ApInstance = InferSelectModel<typeof apInstance>;
export type NewApInstance = InferInsertModel<typeof apInstance>;

export type ApInstanceOwner = InferSelectModel<typeof apInstanceOwner>;
export type NewApInstanceOwner = InferInsertModel<typeof apInstanceOwner>;

export type ApAccessGrant = InferSelectModel<typeof apAccessGrant>;
export type NewApAccessGrant = InferInsertModel<typeof apAccessGrant>;

export type ApStructure = InferSelectModel<typeof apStructure>;
export type NewApStructure = InferInsertModel<typeof apStructure>;

export type ApStructureEvent = InferSelectModel<typeof apStructureEvent>;
export type NewApStructureEvent = InferInsertModel<typeof apStructureEvent>;

export type ApSdeState = InferSelectModel<typeof apSdeState>;
export type NewApSdeState = InferInsertModel<typeof apSdeState>;

// Enum unions. `pgEnum` exposes its values via `.enumValues`; the
// `[number]` index extracts the union of string literals.
export type AuthzLevel = (typeof authzLevel.enumValues)[number];
export type EolSource = (typeof eolSource.enumValues)[number];
export type IntelScope = (typeof intelScope.enumValues)[number];
export type MapCapability = (typeof mapCapability.enumValues)[number];
export type MapRight = (typeof mapRight.enumValues)[number];
export type MapType = (typeof mapType.enumValues)[number];
export type RoleSource = (typeof roleSource.enumValues)[number];
export type RouteSafety = (typeof routeSafety.enumValues)[number];
export type SharePresenceMode = (typeof sharePresenceMode.enumValues)[number];
export type SignatureGroupKey = (typeof signatureGroupKey.enumValues)[number];
export type StructureEventKind = (typeof structureEventKind.enumValues)[number];
export type TagScheme = (typeof tagScheme.enumValues)[number];
export type WhJumpMass = (typeof whJumpMass.enumValues)[number];

// Permissions-overhaul enum unions.
export type AccessMode = (typeof accessMode.enumValues)[number];
export type AccessPrincipal = (typeof accessPrincipal.enumValues)[number];
export type AccessScope = (typeof accessScope.enumValues)[number];
export type AccessCapability = (typeof accessCapability.enumValues)[number];
export type ApiScope = (typeof apiScope.enumValues)[number];
export type ApiTokenRevokeReason = (typeof apiTokenRevokeReason.enumValues)[number];
export type ErrorLevel = (typeof errorLevel.enumValues)[number];
export type ErrorSource = (typeof errorSource.enumValues)[number];

/**
 * Why a connection died, recorded on its `connection.delete` event. One value per
 * delete site, except `rolled`, which is derived from the mass state at death and
 * takes precedence over `manual_removed`.
 */
export type ConnectionDeathCause =
  | 'manual_removed'
  | 'rolled'
  | 'sig_orphaned'
  | 'eol_reaped'
  | 'expired_swept';

/**
 * A connection's state at the moment it was deleted, read inside the deleting
 * transaction (its mass log and bound signatures cascade with it). Rides the
 * `connection.delete` payload; timestamps are ISO strings.
 */
export type ConnectionDeathSnapshot = {
  cause: ConnectionDeathCause;
  bornAt: string;
  /**
   * Lower bound on "known open at": the latest of birth, logged jump,
   * confirmation or edit. Edits don't count on an `expired` hole.
   */
  lastAliveAt: string;
  scope: (typeof connectionScope.enumValues)[number];
  massStatus: (typeof whMass.enumValues)[number];
  isRolling: boolean;
  isStatic: boolean;
  eolStage: (typeof eolStage.enumValues)[number];
  eolAt: string | null;
  /** Provenance of `eolStage` at death: `auto` (the cron's estimate), `observed` (a human), null (never set). */
  eolSource: EolSource | null;
  /** `confirmed_at IS NULL` at death (an endpoint system had been removed). */
  wasDormant: boolean;
  /** The single non-K162 code bound to the hole, `K162` when only K162 is bound, else null. */
  wormholeCode: string | null;
};

/** The instance-wide Blackout switch, read from the `ap_instance` singleton. */
export type BlackoutState = {
  active: boolean;
  /** When the current Blackout began; null while off. */
  since: Date | null;
  /** The admin who turned it on; null while off or once that character is erased. */
  byCharacterId: bigint | null;
};

/** One viewer's standing under Blackout: the input to the presence predicate. */
export type BlackoutViewer = {
  active: boolean;
  /** The viewer's account is on the cleared list (or holds a global admin). */
  cleared: boolean;
  /** The viewer's account (`ap_user.id`). */
  userId: number;
};

/** Stable machine-readable refusal codes of the `/api/v1/*` user API. */
export type UserApiErrorCode =
  | 'invalid_token'
  | 'account_blocked'
  | 'token_suspended'
  | 'api_disabled'
  | 'access_lost'
  | 'rate_limited'
  | 'scope_not_granted'
  | 'server_error';

/**
 * A user API bearer token resolved with its map, its owning account and that
 * account's main. The input to the pure access decision (`authorize.ts`).
 */
export type UserApiTokenRecord = {
  token: {
    id: bigint;
    mapId: bigint;
    /** The owning account (`ap_user.id`). */
    userId: number;
    label: string;
    prefix: string;
    scopes: ApiScope[];
    expiresAt: Date | null;
    revokedAt: Date | null;
    revokedReason: ApiTokenRevokeReason | null;
    suspendedUntil: Date | null;
  };
  map: {
    id: bigint;
    name: string;
    deletedAt: Date | null;
    apiEnabled: boolean;
    apiScopes: ApiScope[];
  };
  account: {
    userId: number;
    /** The account's main, when it is set and still on this account. */
    mainCharacterId: bigint | null;
    mainCharacterName: string | null;
    apiBlockedAt: Date | null;
    apiBlockedUntil: Date | null;
    apiBlockReason: string | null;
  };
  /**
   * The main's standing, evaluated only for a token that is neither revoked,
   * expired nor on a deleted map when resolved; null otherwise.
   */
  access: {
    /** `canViewMap(main, map)`. */
    mainCanView: boolean;
    /** The login gate on the main's cached affiliation. */
    mainLoginAllowed: boolean;
    /** The owning account's standing under Blackout. */
    blackout: BlackoutViewer;
  } | null;
};

/** The outcome of the user API's token access decision (pipeline steps 3 to 5, and 7). */
export type UserApiDecision =
  | { ok: true; record: UserApiTokenRecord }
  | {
      ok: false;
      status: 401 | 403;
      code: UserApiErrorCode;
      /** Seconds until a suspension ends; set only for `token_suspended`. */
      retryAfterSec?: number;
      /** The resolved token, or null when the token is malformed or unknown. */
      record: UserApiTokenRecord | null;
    };

/** The user API's per-IP gate (pipeline step 2): a failed-auth block or the per-IP cap refuses. */
export type UserApiIpGateDecision = { ok: true } | { ok: false; retryAfterSec: number };

/**
 * The user API's per-token, per-account and global request limit (pipeline
 * step 6). `limit` and `remaining` describe one budget: on a refusal the cap
 * that refused, on an allow whichever of the token's, the account's and the
 * whole API's has the fewest requests left; `resetSec` is the time until the
 * window rolls. `strike` is set on the refusal that completes a
 * strike's worth of hot windows; the caller then applies the strike.
 */
export type UserApiRateDecision =
  | { ok: true; limit: number; remaining: number; resetSec: number }
  | {
      ok: false;
      limitedBy: 'token' | 'account' | 'global';
      limit: number;
      remaining: 0;
      resetSec: number;
      retryAfterSec: number;
      strike: boolean;
    };

/** What one strike on a user API token did (`applyUserApiStrike`). */
export type UserApiStrikeOutcome =
  | { action: 'suspended'; strike: number; until: Date; eventId: number }
  | {
      action: 'revoked';
      strike: number;
      /** False when the account was already blocked, so the existing block stands. */
      accountBlocked: boolean;
      /** The new block's end; null for an indefinite block or when none was applied. */
      accountBlockedUntil: Date | null;
      eventId: number;
    };

/** Endpoint label of `user_api_requests_total`: the `/api/v1/<endpoint>` path segment. */
export type UserApiEndpoint =
  | 'token'
  | 'map'
  | 'signatures'
  | 'pilots'
  | 'notes'
  | 'mass-log'
  | 'kills';

/** Outcome label of `user_api_requests_total`. */
export type UserApiRequestOutcome =
  | 'ok'
  | 'not_modified'
  | 'rate_limited'
  | 'unauthorized'
  | 'forbidden'
  | 'error';

/** `data` of `GET /api/v1/token`: what the presented token is and what it may do right now. */
export type UserApiTokenInfo = {
  map: { id: string; name: string };
  scopes: {
    /** Fixed when the token was minted. */
    granted: ApiScope[];
    /** The granted scopes the map still exposes. */
    effective: ApiScope[];
  };
  expiresAt: string | null;
  rateLimit: {
    perToken: number;
    /** Shared by every token the owning account holds. */
    perAccount: number;
    windowSeconds: number;
  };
};

/** A resource the user API projects from one map (`src/lib/userApi/projection.ts`). */
export type UserApiResource = 'map' | 'signatures' | 'pilots' | 'notes' | 'mass_log' | 'kills';

/** A visible system on the token's map. `id` is the `ap_map_system.id` that connection endpoints name. */
export type UserApiSystem = {
  id: string;
  /** EVE solar-system id. */
  systemId: number;
  name: string;
  alias: string | null;
  tag: string | null;
  status: (typeof systemStatus.enumValues)[number];
  security: string | null;
  trueSec: number | null;
  effect: string | null;
  regionName: string;
  constellationName: string;
  statics: { label: string; typeId: number }[];
  tradeHub: { name: string; jumps: number } | null;
  locked: boolean;
  lockedByCharacterId: string | null;
  lockedByName: string | null;
  rallyAt: string | null;
  positionX: number;
  positionY: number;
};

/** A confirmed connection between two visible systems; `source` / `target` are `UserApiSystem.id`s. */
export type UserApiConnection = {
  id: string;
  source: string;
  target: string;
  scope: (typeof connectionScope.enumValues)[number];
  massStatus: (typeof whMass.enumValues)[number];
  jumpMassClass: WhJumpMass | null;
  eolStage: (typeof eolStage.enumValues)[number];
  eolAt: string | null;
  /** Provenance of `eolStage`: `auto` (an age-based estimate), `observed` (a human), null (never set). */
  eolSource: EolSource | null;
  preserveMass: boolean;
  isRolling: boolean;
  isStatic: boolean;
  sourceBubbled: boolean;
  targetBubbled: boolean;
  createdAt: string;
};

/** The `map` resource: the map header, its visible systems and its confirmed connections. */
export type UserApiMap = {
  map: {
    id: string;
    name: string;
    scope: (typeof mapScope.enumValues)[number];
    type: MapType;
    homeMapSystemId: string | null;
  };
  systems: UserApiSystem[];
  connections: UserApiConnection[];
};

/** A signature in a visible system, carrying that system's EVE id and name. */
export type UserApiSignature = {
  id: string;
  mapSystemId: string;
  systemId: number;
  systemName: string;
  connectionId: string | null;
  sigId: string;
  groupKey: SignatureGroupKey | null;
  classKind: (typeof signatureClassKind.enumValues)[number] | null;
  activityOverride: SignatureActivity | null;
  typeId: number | null;
  wormholeCode: string | null;
  name: string | null;
  description: string | null;
  eolStage: (typeof eolStage.enumValues)[number];
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
};

/** An online tracked pilot as the token's owner may see them. No account id. */
export type UserApiPilot = {
  characterId: string;
  characterName: string;
  mainCharacterId: string | null;
  mainCharacterName: string | null;
  systemId: number;
  systemName: string | null;
  systemSecurity: string | null;
  systemTrueSec: number | null;
  shipTypeId: number | null;
  shipTypeName: string | null;
  shipClass: ShipClass | null;
  shipName: string | null;
  locationAt: string;
};

/** A free-standing map note. */
export type UserApiNote = {
  id: string;
  title: string;
  content: string | null;
  severity: (typeof mapNoteSeverity.enumValues)[number];
  locked: boolean;
  positionX: number;
  positionY: number;
  createdByCharacterId: string | null;
  createdByName: string | null;
  lastEditedByCharacterId: string | null;
  lastEditedByName: string | null;
  createdAt: string;
  updatedAt: string;
};

/** A visible system's intel-notes text. */
export type UserApiSystemNote = {
  mapSystemId: string;
  systemId: number;
  systemName: string;
  intelNotes: string;
};

/** The `notes` resource: free-standing notes plus the intel notes of visible systems that have any. */
export type UserApiNotes = {
  notes: UserApiNote[];
  systemNotes: UserApiSystemNote[];
};

/** One jump through a confirmed, visible connection, with the EVE ids of its two ends. */
export type UserApiMassLogEntry = {
  id: string;
  connectionId: string;
  sourceSystemId: number;
  targetSystemId: number;
  characterId: string | null;
  characterName: string | null;
  shipTypeId: number | null;
  shipTypeName: string | null;
  mass: number;
  cumulativeMass: number;
  jumpedAt: string;
};

/**
 * A cached kill in a visible system, from the local killmail cache only: ids,
 * the SDE ship-type name, and zKillboard's ISK estimate when one was recorded.
 */
export type UserApiKill = {
  killmailId: string;
  killmailTime: string;
  mapSystemId: string;
  /** EVE solar-system id. */
  systemId: number;
  systemName: string;
  shipTypeId: number | null;
  shipTypeName: string | null;
  victimCharacterId: string | null;
  victimCorporationId: string | null;
  victimAllianceId: string | null;
  attackerCount: number;
  totalValue: number | null;
};

/** The `data` each user API resource carries. */
export type UserApiProjectionData = {
  map: UserApiMap;
  signatures: UserApiSignature[];
  pilots: UserApiPilot[];
  notes: UserApiNotes;
  mass_log: UserApiMassLogEntry[];
  kills: UserApiKill[];
};

/**
 * The envelope fields a resource contributes besides `ok` and `generatedAt`.
 * `hidden: true` appears only on a `mass_log` withheld by Blackout, with `data` empty.
 */
export type UserApiPayload<R extends UserApiResource = UserApiResource> = {
  data: UserApiProjectionData[R];
  hidden?: true;
};

/** A cached user API resource: its payload, the serialised success body and a weak ETag over the payload. */
export type UserApiProjectionEntry<R extends UserApiResource = UserApiResource> = {
  payload: UserApiPayload<R>;
  generatedAt: string;
  body: string;
  etag: string;
};

/** Loads one resource of one map as `viewer` may see it; the projection cache's loader. */
export type UserApiProjectionLoader = (
  mapId: bigint,
  resource: UserApiResource,
  viewer: BlackoutViewer,
) => Promise<UserApiPayload>;

/** Reads a token by hash and evaluates its standing at `now`; the auth cache's loader. */
export type UserApiTokenLoader = (hash: string, now: Date) => Promise<UserApiTokenRecord | null>;

/** A served user API success body, and its weak ETag when the resource has one. */
export type UserApiServed = { body: string; etag: string | null };

/** Serves one `/api/v1/*` resource for a token that passed every gate. */
export type UserApiServe = (
  request: NextRequest,
  record: UserApiTokenRecord,
) => Promise<UserApiServed>;

/** The `GET` and `OPTIONS` exports of one `/api/v1/*` route. */
export type UserApiRouteHandlers = {
  GET: (request: NextRequest, ctx: unknown) => Promise<Response>;
  OPTIONS: (request: NextRequest, ctx: unknown) => Promise<Response>;
};

/**
 * Computed standing of one non-revoked user API token, in the order the API's
 * own decision applies them: `expired`, `map_deleted` (the map is
 * soft-deleted), `blocked` (the owning account is blocked), `suspended`,
 * `api_disabled` (the map's API is off), `lost_access` (the account's main can
 * no longer use the map), else `active`.
 */
export type UserApiTokenStatus =
  | 'active'
  | 'suspended'
  | 'expired'
  | 'map_deleted'
  | 'api_disabled'
  | 'lost_access'
  | 'blocked';

/** One non-revoked user API token as a list row. Never carries the raw token or its hash. */
export type UserApiTokenListItem = {
  id: string;
  /** The token's map. */
  mapId: string;
  mapName: string;
  label: string;
  /** First 6 characters of the random part, for telling tokens apart. */
  prefix: string;
  scopes: ApiScope[];
  /** The owning account's current main; null when it has none, or for another account's token while Blackout restricts the viewer. */
  ownerName: string | null;
  /** Owned by the viewer's account. */
  own: boolean;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  requestCount: string;
  status: UserApiTokenStatus;
  /** Set only while `status` is `suspended`. */
  suspendedUntil: string | null;
};

/** A standing user API account block; `until` is null for an indefinite block. */
export type UserApiAccountBlock = { reason: string | null; until: string | null };

/** The Account Settings API tokens section's state (`getAccountApiTokens`). */
export type AccountApiState = {
  /** The operator's instance-wide switch. */
  instanceEnabled: boolean;
  /** The account's block; null when not blocked. */
  block: UserApiAccountBlock | null;
  /** Every non-revoked token the account owns, on any map, newest first. */
  tokens: UserApiTokenListItem[];
};

/** The Map Settings API tab's state for one map and one viewer (`getMapApiState`). */
export type MapApiState = {
  /** The operator's instance-wide switch. */
  instanceEnabled: boolean;
  apiEnabled: boolean;
  apiScopes: ApiScope[];
  /** The viewer holds `api_manage`. */
  canManage: boolean;
  /** The viewer's account block; null when not blocked. */
  block: UserApiAccountBlock | null;
  /** The viewer's account's tokens on this map. */
  ownTokens: UserApiTokenListItem[];
  /** Every token on this map; null unless the viewer holds `api_manage`. */
  mapTokens: UserApiTokenListItem[] | null;
  limits: {
    /** Live tokens one account may hold on one map. */
    perMap: number;
    /** Live tokens one account may hold across every map. */
    perAccount: number;
    /** Live tokens the viewer's account holds across every map. */
    liveOnAccount: number;
  };
};

/** One Blackout cleared-list entry (a `blackout_view` grant) as the admin panel lists it. */
export type BlackoutClearance = {
  grantId: string;
  principalKind: 'character' | 'role';
  principalId: string;
  /** Character name, or the title's label; null when the principal is no longer known. */
  name: string | null;
  /** A title's issuing corporation; null for a character. */
  corporationName: string | null;
  expiresAt: string | null;
  /** Past its expiry, so it no longer clears anyone. */
  expired: boolean;
  note: string | null;
};

/** A corp title the cleared list can name (`ap_role`, `source='corp_title'`). */
export type BlackoutTitleOption = {
  roleId: string;
  label: string;
  corporationId: string;
  corporationName: string;
};

/** Everything `/admin/settings` renders for Blackout. Ids and dates are strings. */
export type BlackoutPanelData = {
  active: boolean;
  since: string | null;
  /** The admin who turned the current Blackout on; null while off or once erased. */
  byCharacterName: string | null;
  clearances: BlackoutClearance[];
  /** Active characters Aperture knows, for the by-name picker. */
  characters: { id: string; name: string }[];
  titles: BlackoutTitleOption[];
};

/**
 * The redaction flags a resolved share token carries, keyed off `ap_map_share`'s
 * per-token columns. `loadPublicMapView` (Stage 2) branches on exactly this and
 * nothing else to decide what a public viewer may see.
 */
export type ShareRedactionProfile = {
  presenceMode: SharePresenceMode;
  showSignatures: boolean;
  showConnectionSigIds: boolean;
  showBubbles: boolean;
};

/**
 * One share link as the management panel renders it. Carries the raw `token`
 * so the panel can rebuild the `/live/<token>` URL for the copy button — this
 * shape is only ever returned to a viewer holding `share_manage`. `expired` is
 * resolved server-side against `now()` so the row's status does not depend on
 * the client's clock.
 */
export type MapShareListItem = ShareRedactionProfile & {
  id: string;
  token: string;
  label: string;
  expiresAt: string | null;
  expired: boolean;
  createdAt: string;
  createdByName: string | null;
};

/**
 * The minimum a viewer needs to be told the map is being published: one entry
 * per live share, no token. Everyone who can see the map gets these, not just
 * managers — a live share is deliberately visible to the people it exposes.
 */
export type LiveShareBadge = {
  id: string;
  label: string;
  expiresAt: string | null;
};

/** The six cosmic-signature groups (every group except `wormhole`). Their site
 * names are baked into the EVE client and have no SDE rows, so they're carried
 * as free-text `name` strings rather than a `typeId` FK. */
export type CosmicSignatureGroupKey = Exclude<SignatureGroupKey, 'wormhole'>;

/**
 * Per-account, already-resolved settings for the stale/unscanned signature map
 * indicators. `thresholdMinutes` is the *effective* value (the user override
 * already capped to the global default); the two booleans gate each indicator.
 * Resolved server-side by `getSignatureIndicatorPrefs` and consumed on the
 * client by `MapSignatureIndicatorContext`.
 */
export type SignatureIndicatorPrefs = {
  thresholdMinutes: number;
  showStale: boolean;
  showUnscanned: boolean;
};

/** A heatmap the map canvas can draw. */
export type HeatmapKind =
  | 'scanNeed'
  | 'gas'
  | 'ore'
  | 'kills'
  | 'latestKills'
  | 'iskDestroyed'
  | 'danger'
  | 'hunting'
  | 'primeTime';

/** One recent killmail in a system on a map. */
export type RecentMapKill = { killmailId: string; systemId: number; killedAt: string };

/** ISK destroyed in a system on a map over the last day. */
export type MapSystemIskDestroyed = { systemId: number; iskDestroyed: number };

/**
 * A group of pilots who killed together in a system on a map within the last two
 * hours. Names nobody: only how many they are, when they last killed, and the
 * gates they seem to be camping.
 */
export type MapGang = {
  systemId: number;
  pilots: number;
  lastAt: string;
  camps: MapCamp[];
};

/**
 * A gang's repeated kills on one stargate, named by the system the gate leads to.
 * `pilots` and `lastAt` are of the kills on that gate alone.
 */
export type MapCamp = { gate: string; pilots: number; lastAt: string };

/** The gangs about, and the time to weigh their age against. */
export type MapDanger = { gangs: MapGang[]; nowMs: number };

/** A camp named for a whole map. */
export type CampPick = { systemName: string; gate: string; pilots: number };

/**
 * The row each view of a map's recent kills answers with: every kill in the last
 * hour, each system's newest, each system's ISK destroyed, or the gangs about.
 */
export type MapKillRows = {
  hour: RecentMapKill;
  latest: RecentMapKill;
  value: MapSystemIskDestroyed;
  gangs: MapGang;
};

/** Which view of a map's recent kills a heatmap asks for. */
export type MapKillView = keyof MapKillRows;

/**
 * A system with NPC kills within reach of an exit. `score` is what it adds to
 * that exit's score: its kills in the hour, weighted down by distance.
 */
export type HuntingTarget = {
  systemId: number;
  systemName: string;
  jumps: number;
  npcKills: number;
  score: number;
};

/** How much there is to hunt around one k-space system on a map, best targets first. */
export type MapSystemHunting = { systemId: number; score: number; targets: HuntingTarget[] };

/**
 * The hunting around each k-space system on a map. `hour` is the hour the NPC
 * kills are for; without recent data it is null and no system is listed.
 */
export type MapHunting = { hour: string | null; systems: MapSystemHunting[] };

/** A target named for a whole map, with the exit it is nearest to. */
export type HuntingPick = HuntingTarget & { exitName: string };

/**
 * The usual week of one system on a map. `corporations` names the structure owners
 * whose kills `grid` counts; it is empty when they are the kills in the system
 * itself. Without a grid, `status` tells one not fetched yet from too few kills.
 */
export type MapSystemActivity = { systemId: number } & (
  | { status: 'ready'; grid: ActivityGrid; corporations: string[] }
  | { status: 'tooFewKills' | 'notFetched' }
);

/** One hour of the EVE week: `weekday` 0 to 6, Sunday first, and `hour` 0 to 23. */
export type EveHour = { weekday: number; hour: number };

/** The hour the prime time heatmap shows. `choose(null)` returns to following the clock. */
export type PrimeTimeChoice = {
  at: EveHour;
  isNow: boolean;
  choose: (at: EveHour | null) => void;
};

/** Which heatmap the map canvas is showing. */
export type MapHeatmap = 'off' | HeatmapKind;

/** One source of heat on the map canvas: a centre in flow coordinates and a strength in (0, 1]. */
export type HeatSpot = { id: string; x: number; y: number; heat: number };

/** The area of a heatmap at or above one heat level, as SVG path data in flow coordinates. */
export type HeatZone = { level: number; path: string };

/**
 * Raw (un-resolved) signature-indicator settings for the Account Settings dialog:
 * the global cap, the account's own override (`null` ⇒ use the global), and the
 * two toggles. Shaped by `getSignatureIndicatorAccountSettings` (`session.ts`).
 */
export type SignatureIndicatorAccountSettings = {
  globalThresholdMinutes: number;
  userThresholdMinutes: number | null;
  showStale: boolean;
  showUnscanned: boolean;
};

// routes-module. Configurable multi-hop route planner: shortest path from a
// picked character's current system to saved destinations, over K-space
// stargates + the live wormhole chain (+ optional EVE-Scout). Computed by
// `src/lib/map/routePlanner.ts`, rendered by `RoutePlannerModule`.

/**
 * Per-account route-planner settings (resolved from `ap_user`). `minShipClass`
 * is the smallest hull that must fit every wormhole on the route (`null` ⇒ no
 * minimum); the three `avoid*` flags drop reduced/critical-mass and EOL holes;
 * `includeEveScout` folds the public Thera/Turnur network into the graph.
 */
export type RoutePrefs = {
  safety: RouteSafety;
  minShipClass: WhJumpMass | null;
  avoidReduced: boolean;
  avoidCritical: boolean;
  avoidEol: boolean;
  includeEveScout: boolean;
};

/**
 * One system on a computed route. `via` is how this hop was *entered* from the
 * previous one (`origin` for the starting system); `connectionId` is the
 * `ap_map_connection.id` for a mapped wormhole/jumpbridge hop (null for gate /
 * eve_scout / origin); `onMap` marks systems present on the current map; `tag`
 * is the map's per-system label (`ap_map_system.tag`), null when off-map/untagged.
 */
export type RouteHop = {
  systemId: number;
  name: string;
  security: string | null;
  securityStatus: number | null;
  via: 'origin' | 'gate' | 'wh' | 'jumpbridge' | 'eve_scout';
  connectionId: number | null;
  onMap: boolean;
  tag: string | null;
  /**
   * The in-game sig code in the *previous* hop's system for the wormhole
   * traversed to reach this one — the hole you leave through. Null on every
   * hop that isn't `via: 'wh'`, and on wormholes with no sig recorded on the
   * departure side.
   */
  viaSigId: string | null;
};

/** A computed route from the origin to one destination. `jumps = hops.length - 1`. */
export type RoutePlan = {
  destinationSystemId: number;
  destinationName: string;
  reachable: boolean;
  jumps: number;
  hops: RouteHop[];
};

/**
 * One piece of a rendered route instruction. `system` and `sig` are called out
 * so the UI can tint a system by its map colour and set a sig code in mono,
 * while the clipboard form just concatenates every `text`.
 */
export type RouteInstructionToken =
  | { kind: 'text'; text: string }
  | { kind: 'system'; text: string; point: RouteSegmentPoint }
  | { kind: 'sig'; text: string };

/** Which kind of space a system sits in, for route segmentation. */
export type RouteSpaceKind = 'kspace' | 'jspace' | 'pochven' | 'abyssal' | 'unknown';

/** One end of a route segment, resolved for display. */
export type RouteSegmentPoint = {
  hopIndex: number;
  systemId: number;
  /** The map tag when set, else the system name — how a pilot refers to it. */
  label: string;
  name: string;
  security: string | null;
  securityStatus: number | null;
  space: RouteSpaceKind;
};

/**
 * A run of route hops that reads as one navigational instruction — a gate burn,
 * a chain traversal, a wormhole entry/exit. `fromHopIndex`/`toHopIndex` are
 * inclusive indices into `RoutePlan.hops`; consecutive segments share a
 * boundary index, and together they tile the whole hop list.
 */
export type RouteSegment = {
  kind:
    | 'origin_only'
    | 'gate_run'
    | 'chain_run'
    | 'wh_jump'
    | 'wh_transit'
    | 'jumpbridge'
    | 'eve_scout'
    | 'eve_scout_transit';
  fromHopIndex: number;
  toHopIndex: number;
  from: RouteSegmentPoint;
  to: RouteSegmentPoint;
  /** Hop count spanned (`toHopIndex - fromHopIndex`). */
  jumps: number;
  /** `wh_transit` / `eve_scout_transit` only — the system passed through. */
  through: RouteSegmentPoint | null;
  /** Sig departed through at `from`. */
  entrySigId: string | null;
  /** `wh_transit` only — sig departed `through` by. */
  exitSigId: string | null;
  /** `wh_jump` only — the crossing's direction relative to J-space. */
  direction: 'enter' | 'exit' | 'lateral' | null;
};

/** A saved destination joined to its solar-system display fields, for the panel. */
export type RouteDestinationView = {
  id: number;
  systemId: number;
  name: string;
  security: string | null;
  securityStatus: number | null;
  label: string | null;
};

// Read-only map view-model types (shaped in src/lib/map/loadMap.ts).
export type {
  MapSystemNode,
  MapConnectionEdge,
  MapSignature,
  MapNote,
  MapPresenceEntry,
  MapViewData,
  MapListItem,
  MapSettings,
  AdminMapListItem,
} from '@/lib/map/loadMap';

// Redacted public-share view-model types (shaped in src/lib/map/loadPublicMap.ts).
export type {
  PublicMapSystemNode,
  PublicMapConnectionEdge,
  PublicMapSignature,
  PublicPresenceSystemCount,
  PublicPresencePilot,
  PublicMapPresence,
  PublicMapViewData,
} from '@/lib/map/loadPublicMap';
export type { PublicMapEntrance, PublicMapEntranceHop } from '@/lib/map/publicEntrances';

// Per-title feature-delegation view-model (src/app/(app)/actions/mapRoles.ts).
/** One corp title with the capabilities currently delegated to it on a map. `view` is implicit and never listed. */
export interface DelegationRole {
  roleId: string;
  label: string;
  capabilities: MapCapability[];
}

/** Delegation state for a map's Roles & Permissions tab. `available` is false on non-corp maps (v1). */
export type MapDelegationState =
  | { available: false }
  | { available: true; roles: DelegationRole[] };

// Map import/export document + result types (src/lib/map/transfer.ts).
export type { MapExportFile, ImportSummary, ImportResult } from '@/lib/map/transfer';

// Thera module view-model + sync types (src/lib/map/thera.ts).
export type { TheraHub, TheraConnection, TheraSyncInput, TheraSyncResult } from '@/lib/map/thera';

// Fixed-destination resolve result (src/lib/map/fixedDestination.ts).
export type { ResolveDestinationResult } from '@/lib/map/fixedDestination';

// Auto-tagging strategy contract + view-model (src/lib/tagging/types.ts).
export type {
  ActiveScheme,
  TagSystem,
  TagEdge,
  TagContext,
  TagStrategy,
  AvailableTags,
} from '@/lib/tagging/types';

// Route module view-model (computed in src/lib/map/route.ts).
export type { HubRoute } from '@/lib/map/route';

// Bookmark-scheme contract + input (src/lib/bookmarking/types.ts).
export type { BookmarkInput, BookmarkScheme } from '@/lib/bookmarking/types';

// Read-side intel module view-models (computed in src/lib/map/intel.ts).
export type {
  SovereigntyIntel,
  FactionWarIntel,
  SystemExternalLinks,
  SystemIntelSummary,
} from '@/lib/map/intel';

// Third-party read-side integration summaries.
export type { RecentKillSummary } from '@/lib/integrations/zkb';
export type { EveScoutConnectionSummary } from '@/lib/integrations/evescout';
export type { ChangelogRelease } from '@/lib/integrations/github';

// Realtime WebSocket wire contracts (schemas in src/lib/realtime/protocol.ts).
export type {
  Envelope,
  ServerToClientTask,
  ClientToServerTask,
  ServerToClientMessage,
  ClientToServerMessage,
  BlackoutStatus,
} from '@/lib/realtime/protocol';

// Realtime client connection status (provider in src/lib/realtime/useRealtime.tsx).
export type { RealtimeStatus } from '@/lib/realtime/useRealtime';

// Map-event payload contract (schemas in src/lib/realtime/protocol.ts).
export type { MapEventPayload, MapEventKind, MapEventPatch } from '@/lib/realtime/protocol';

// Map mutation core result type (src/lib/map/mutations/core.ts).
export type { ActionResult, CommitMapEventArgs } from '@/lib/map/mutations/core';

// System mutation input types (src/lib/map/mutations/systems.ts).
export type {
  AddSystemInput,
  AddSystemResult,
  RemoveSystemInput,
  UpdateSystemInput,
  UpdateSystemPatch,
} from '@/lib/map/mutations/systems';

// Connection mutation input types (src/lib/map/mutations/connections.ts).
export type {
  CreateConnectionInput,
  DeleteConnectionInput,
  UpdateConnectionInput,
  UpdateConnectionPatch,
} from '@/lib/map/mutations/connections';

// Signature mutation input types (src/lib/map/mutations/signatures.ts).
export type {
  CreateSignatureInput,
  UpdateSignatureInput,
  UpdateSignaturePatch,
  DeleteSignatureInput,
} from '@/lib/map/mutations/signatures';

// Bulk signature-paste orchestrator types (src/lib/map/mutations/bulkSignatures.ts).
export type {
  BulkPasteOptions,
  BulkPasteSummary,
  BulkPasteResult,
  PasteSignaturesInput,
} from '@/lib/map/mutations/bulkSignatures';

// Delete-subchain orchestrator types (src/lib/map/mutations/subchain.ts).
export type {
  DeleteSubchainInput,
  SubchainDeleteSummary,
  SubchainDeleteResult,
} from '@/lib/map/mutations/subchain';

// Restore-connection orchestrator types (src/lib/map/mutations/restoreConnection.ts).
export type {
  RestoreConnectionInput,
  RestoreConnectionResult,
} from '@/lib/map/mutations/restoreConnection';

// Wormhole-catalog lookup result types (src/lib/map/wormholeTypes.ts).
export type {
  WormholeCatalogEntry,
  WormholeTypeOption,
  WormholeGroups,
  WormholeClassSubgroup,
} from '@/lib/map/wormholeCatalog';
export type { StaticMatch } from '@/lib/map/wormholeTypes';

// Solar-system name search result (src/lib/map/systemSearch.ts).
export type { SystemNeighbourhood, SystemSearchResult } from '@/lib/map/systemSearch';

// Read-side structure-intel view-models (computed in src/lib/structures/read.ts).
export type { StructureIntel, UpwellStructureType } from '@/lib/structures/read';

// Rolling 24h activity totals per system (computed in src/lib/map/stats.ts).
export type { SystemStatsSummary } from '@/lib/map/stats';

// Corporation name-search result for the structure owner picker (src/lib/structures/corpSearch.ts).
export type { CorpSearchResult } from '@/lib/structures/corpSearch';

// Structure mutation input types (src/lib/structures/mutations.ts).
export type {
  CreateStructureInput,
  UpdateStructureInput,
  UpdateStructurePatch,
  DeleteStructureInput,
} from '@/lib/structures/mutations';

// Shared JSON fetch result (src/lib/http/fetchJson.ts).
export type { FetchResult } from '@/lib/http/fetchJson';

// Structure client request-body shapes (src/lib/structures/client.ts).
export type { CreateStructureBody, UpdateStructureBody } from '@/lib/structures/client';

// Signature paste parser + resolver (src/lib/map/signatureParser.ts, signatureReader.ts).
export type { ParsedSigRow } from '@/lib/map/signatureParser';
export type { ResolvedSigRow } from '@/lib/map/signatureReader';

// D-Scan paste parser (src/lib/map/dscanParser.ts) + the ship-type catalog a
// paste is read against (src/lib/eve/shipTypes.ts).
export type { ParsedDscanRow } from '@/lib/map/dscanParser';
export type { ScanTypeRow } from '@/lib/eve/shipTypes';

// Scanner-level signature group catalog (src/lib/map/signatureGroups.ts).
export type { SignatureGroupOption } from '@/lib/map/signatureGroups';

// Localized signature Class catalog (src/lib/map/signatureClasses.ts).
export type { SignatureClassKind, SignatureClassOption } from '@/lib/map/signatureClasses';

// Site-safety (combat vs exploration) classifier (src/lib/map/siteActivity.ts).
export type { SignatureActivity };

// ESI opKey identifiers (map in src/lib/esi/opkeys.ts).
export type { OpKey, OpDef } from '@/lib/esi/opkeys';

// Static reference data for the system-reference dialogs.
export type { SystemEffect, SystemEffectBonus, SystemEffectKey } from '@/lib/eve/systemEffects';
export type { WormholeJumpInfoRow } from '@/lib/eve/wormholeJumpInfo';

// Sound-cue vocabulary and the account-level preference blob (src/lib/sounds/prefs.ts).
export type {
  SoundCueSystem,
  SoundEvent,
  SoundId,
  SoundMuteGroup,
  SoundMutes,
  SoundPrefs,
  SoundVariant,
  SystemSoundMute,
  VoicePackId,
} from '@/lib/sounds/prefs';

// Activity-statistics view-models (computed in src/lib/stats/activity.ts).
export type {
  ActivityStatScope,
  ActivityStatPeriod,
  ActivityTriplet,
  ActivityStatRow,
  ActivityStatsResponse,
} from '@/lib/stats/activity';

// /api/integrations/activity-stats response shape (src/lib/integrations/activityStats.ts).
export type {
  IntegrationActivityBucket,
  IntegrationCharacterActivity,
  IntegrationActivityStatsResponse,
} from '@/lib/integrations/activityStats';

// Presence projections over ap_character_presence (src/lib/integrations/presence.ts) —
// /api/integrations/presence-sessions response shape and the activity-stats `online` block.
export type {
  IntegrationPresenceSession,
  IntegrationCharacterPresence,
  IntegrationPresenceResponse,
  IntegrationOnlineSummary,
} from '@/lib/integrations/presence';

// Audit console row model (src/lib/map/auditDescribe.ts).

export type AuditSubjectType = 'system' | 'connection' | 'signature' | 'note' | 'map' | 'access';

export type AuditAction = 'added' | 'changed' | 'removed';

/** Per-map behaviour toggles a `map.update` event can carry. */
export type AuditMapSetting =
  | 'deleteExpiredConnections'
  | 'deleteEolConnections'
  | 'autoEolConnections'
  | 'trackAbyssalJumps';

/**
 * The previous value of each changed field, keyed by canonical audit field key and
 * stored raw (as `ap_map_event.audit.prev`) so relabelling never rewrites it. A key
 * that is present with `null` was empty; an absent key means the value is unknown.
 */
export type AuditPrev = {
  status?: (typeof systemStatus.enumValues)[number];
  alias?: string | null;
  tag?: string | null;
  intel?: string | null;
  locked?: boolean;
  /** ISO instant the rally was set at. */
  rally?: string | null;
  scope?: (typeof connectionScope.enumValues)[number];
  mass?: (typeof whMass.enumValues)[number];
  size?: WhJumpMass | null;
  eol?: (typeof eolStage.enumValues)[number];
  rolling?: boolean;
  preserve_mass?: boolean;
  static?: boolean;
  bubble?: { source?: boolean; target?: boolean };
  group?: SignatureGroupKey | null;
  /** Wormhole code, not the type id. */
  type?: string | null;
  name?: string | null;
  /** `ap_map_system` id of the linked connection's far end. */
  leads_to?: string | null;
  notes?: string | null;
  /** ISO expiry. */
  lifetime?: string;
  title?: string;
  body?: string | null;
  severity?: (typeof mapNoteSeverity.enumValues)[number];
  settings?: Partial<Record<AuditMapSetting, boolean>>;
};

/** `ap_map_event.audit`: facts about an event that must not be broadcast. */
export type AuditExtras = {
  prev?: AuditPrev;
  /**
   * Map tag of each system the event touches, as the event left it, by `ap_map_system`
   * id. A system without one had no tag, or its tag is unknown.
   */
  tags?: Record<string, string>;
  /**
   * On `connection.delete`: the jumps logged on the connection, newest first and
   * capped to the newest 500. Empty when none were logged; absent means unknown.
   */
  jumps?: AuditJump[];
};

/** One logged jump through a deleted connection. Keys are short because a hole can carry hundreds. */
export type AuditJump = {
  /** `ap_character` id of the pilot; null when unknown. One erased since matches no row. */
  c: string | null;
  /** `universe_type` id of the ship; null when unknown. It can match no row either. */
  s: number | null;
  /** Mass of the jump in kg. */
  m: number;
  /** ISO instant of the jump. */
  t: string;
};

/** Canonical key of a changed field, as stored in `ap_map_event.changed` and used by `field:`. */
export type AuditFieldKey = keyof AuditPrev;

/** One clickable chip naming what an event acted on. */
export type AuditTarget = {
  kind: 'signature' | 'system' | 'title';
  label: string;
  /** Class label of a system (`universe_system.security`), for its colour. */
  security?: string | null;
  /** What stands beside a system's name: its tag, with its class on an ABC map. */
  code?: string;
};

export type AuditChange = {
  key: AuditFieldKey;
  label: string;
  /** Null when the previous value is unknown; a known-empty one renders as a dash. */
  from: string | null;
  to: string;
  /** Class label of the system a value names or tags, for its colour. */
  fromSecurity?: string | null;
  toSecurity?: string | null;
};

/** One audit event as separately renderable, clickable and searchable parts. */
export type AuditDescriptor = {
  subjectType: AuditSubjectType;
  /** Stringified id of the system, connection, signature or note; null for map and access events. */
  subjectId: string | null;
  action: AuditAction;
  verb: string;
  noun: string;
  targets: AuditTarget[];
  changes: AuditChange[];
  note: string | null;
  /** Stringified id of every `ap_map_system` the event touches. */
  systemIds: string[];
};

// Audit console query and view (src/lib/map/auditQuery.ts).

/** Who made a change. A pilot whose character was deleted since is still a pilot. */
export type AuditSource = 'pilot' | 'automation';

/** One `key:value` term of an audit query. */
export type AuditFilter = { exclude: boolean } & (
  | { key: 'actor' | 'system' | 'sig'; value: string }
  | { key: 'type'; value: AuditSubjectType }
  | { key: 'action'; value: AuditAction }
  | { key: 'field'; value: AuditFieldKey }
  | { key: 'source'; value: AuditSource }
);

export type AuditFilterKey = AuditFilter['key'];

/**
 * Filters with the same key are OR, different keys are AND, exclusions are AND,
 * and every `text` entry must match.
 */
export type AuditQuery = {
  filters: AuditFilter[];
  /** Free-text words and quoted phrases, in the case they were typed. */
  text: string[];
};

/** A part of an audit query or URL that could not be read. */
export type AuditQueryError = {
  /** The offending part as written. */
  token: string;
  message: string;
};

export type AuditRangePreset = '15m' | '1h' | '3h' | '6h' | '24h' | '3d' | '7d' | '30d' | 'all';

/** Two ISO instants in UTC, both inclusive. */
export type AuditSpan = { from: string; to: string };

/** A preset counted back from now, or a span. */
export type AuditRange =
  | { preset: AuditRangePreset }
  /** `zoomedFrom` is what the page's "Reset zoom" goes back to. It selects nothing. */
  | (AuditSpan & { zoomedFrom?: { preset: AuditRangePreset } | AuditSpan });

/** Everything the audit page encodes in its URL. */
export type AuditView = {
  /** The query string as typed. */
  q: string;
  range: AuditRange;
  sort: 'desc' | 'asc';
  tz: 'eve' | 'local';
  /** Whether the table shows a burst of like events as one row. */
  group: boolean;
  /** Id of the event whose detail panel is open. */
  event: string | null;
};

// Audit console feed (src/lib/map/auditFeed.ts).

/** Who made a change: the acting character and the main of its account as of now. */
export type AuditLogActor = {
  mainId: string;
  mainName: string;
  actingId: string;
  actingName: string;
};

/** One event of the audit log. `auditCursor` turns it into a paging position. */
export type AuditLogRow = AuditDescriptor & {
  id: string;
  /** ISO instant, to the millisecond events are stored with. */
  occurredAt: string;
  kind: string;
  source: AuditSource;
  /** Null for automation. Absent while actors are hidden. */
  actor?: AuditLogActor | null;
};

export type AuditLogPage = {
  rows: AuditLogRow[];
  /** Position of the last row, or null when nothing follows it. */
  nextCursor: string | null;
};

/** One event with everything stored about it, for the detail panel. */
export type AuditLogEvent = {
  row: AuditLogRow;
  /** The payload as stored, in the shape current when it was written. */
  payload: unknown;
  /** Without jumps while actors are hidden. */
  audit: AuditExtras | null;
  /** Set on every `connection.delete` while actors are hidden, whether or not it has jumps. */
  jumpsHidden?: boolean;
};

// Audit console summary and suggestions (src/lib/map/auditSummary.ts).

export type AuditBucket = {
  /** ISO instant the bucket starts at; the next one starts `bucketSeconds` later. */
  start: string;
  count: number;
  /** How many of `count` are removals. */
  removed: number;
};

/** Counts over every event of a view. */
export type AuditSummary = {
  total: number;
  bucketSeconds: number;
  /** Oldest first, without gaps. */
  buckets: AuditBucket[];
  /** Each counted as if the view had no filter on that facet's own key. */
  facets: {
    type: Record<AuditSubjectType, number>;
    action: Record<AuditAction, number>;
    /** Events no pilot made. */
    automation: number;
    /** Different actors, each account counted once; null while actors are hidden. */
    pilots: number | null;
  };
};

/** The filter keys whose values the log can suggest. */
export type AuditSuggestKey = Extract<AuditFilterKey, 'actor' | 'system' | 'sig'>;

/** One value for a filter that is being typed. */
export type AuditSuggestion = {
  /** The filter value that selects it. */
  value: string;
  label: string;
  /** What tells it apart from, or explains it among, the others. */
  hint: string | null;
  /** Events in the range that the filter finds. */
  count: number;
};

// Audit console lifespan trace (src/lib/map/auditTrace.ts).

/** The subject types that have a lifespan to trace. */
export type AuditTraceType = Extract<
  AuditSubjectType,
  'system' | 'connection' | 'signature' | 'note'
>;

/** An event of a trace, oldest first. */
export type AuditTraceEvent = AuditLogRow & {
  /**
   * Why it is in the trace: it is the subject's own, it is of a signature linked to the
   * connection, or it happened in a system the trace covers.
   */
  relation: 'own' | 'signature' | 'nearby';
};

/** When a life began or ended. */
export type AuditTraceMoment = {
  /** ISO instant. */
  at: string;
  /** The event that says so; null when only the row or a later event does. */
  eventId: string | null;
};

/** One time a system was on the map. */
export type AuditTraceStint = {
  /** ISO instant; null when no event says when it began. */
  from: string | null;
  /** ISO instant; null when it is the current one, or when no event says when it ended. */
  to: string | null;
};

/** One stretch of a state lane. */
export type AuditTraceSegment<V> = {
  /** Null where no event says. */
  value: V | null;
  /** ISO instants; `to` is the `from` of the next segment. */
  from: string;
  to: string;
};

export type AuditTraceEol = {
  stage: (typeof eolStage.enumValues)[number];
  /** Set by the age-based estimate rather than by a pilot, as far as the events say. */
  isEstimated: boolean;
};

/** One jump through the traced connection. */
export type AuditTraceJump = {
  /** ISO instant. */
  at: string;
  massKg: number;
  /** Null when the ship is unknown. */
  shipName: string | null;
  /** Null when the pilot is unknown or erased. */
  pilot: AuditLogActor | null;
};

/** What a trace says of a connection only. */
export type AuditTraceConnection = {
  /** Null while it lives, and for deaths recorded without a cause. */
  cause: ConnectionDeathCause | null;
  isStatic: boolean | null;
  /** The hole type its signatures give, as in `ConnectionDeathSnapshot`. */
  wormholeCode: string | null;
  /** Each lane covers the whole life without gaps, or is empty when that has no length. */
  lanes: {
    mass: AuditTraceSegment<(typeof whMass.enumValues)[number]>[];
    eol: AuditTraceSegment<AuditTraceEol>[];
    rolling: AuditTraceSegment<boolean>[];
  };
  /** Set while actors are hidden, whether or not there are jumps. The next two are then absent. */
  jumpsHidden?: boolean;
  /** Oldest first. Null when unknown, as opposed to an empty list: no jump was logged. */
  jumps?: AuditTraceJump[] | null;
  /** The list may lack older jumps, so counts and masses are minimums. */
  isJumpListCapped?: boolean;
};

/** One account, automation, all deleted pilots' changes, or every jump whose pilot is unknown. */
export type AuditTracePerson = {
  who: 'pilot' | 'automation' | 'deleted' | 'unknown';
  /** The account's main; null unless `who` is `pilot`. */
  mainId: string | null;
  mainName: string | null;
  changes: number;
  jumps: number;
};

/** The lifespan of one entity. */
export type AuditTrace = {
  /** `targets` name it as far as known, as the chips of its rows do. */
  subject: { type: AuditTraceType; id: string; targets: AuditTarget[] };
  summary: {
    /** `lost`: it is gone, and no event says when. */
    status: 'alive' | 'ended' | 'lost';
    /**
     * It is `alive` but off the map: a connection because an end system was removed, which
     * for a wormhole lasts until it is confirmed again, even with that system back; a
     * signature with its system. Never set for a system, whose removal ends it.
     */
    isHidden: boolean;
    /** Null when unknown. */
    born: AuditTraceMoment | null;
    /** Null unless `ended`. */
    died: AuditTraceMoment | null;
    /** For a system, its time on the map over all stints. Null when unknown. */
    livedMs: number | null;
    /** The subject's own events plus the included ones of linked signatures. */
    changes: number;
  };
  events: AuditTraceEvent[];
  /** There are more nearby events than returned; the newest were kept. */
  isNearbyCapped: boolean;
  /** Oldest first. Empty unless the subject is a system. */
  stints: AuditTraceStint[];
  /** Null unless the subject is a connection. */
  connection: AuditTraceConnection | null;
  /** Who made the counted changes and jumps, most first. Absent while actors are hidden. */
  people?: AuditTracePerson[];
};

// ESI client decoded-response types.
export type {
  EsiStatus,
  EsiLocation,
  EsiRoute,
  EsiSovereigntyMap,
  EsiFactionWarSystems,
} from '@/lib/esi/decoders';

/**
 * Visual configuration for a map-node "underglow" — a pulsing colored glow
 * rendered beneath a `SystemNode`. The component is intentionally
 * notification-agnostic; callers (`underglowPresets.ts`) pick the look per
 * notification kind (killmail = red, future rally/unscanned-sig presets, …).
 */
export type UnderglowConfig = {
  /** Any CSS color. */
  color: string;
  /** Peak glow intensity, 0..1. */
  brightness: number;
  /** Transient lifetime in ms; `0` ⇒ persistent until explicitly cleared. */
  durationMs: number;
  /** Duration of one pulse cycle in ms. */
  speedMs: number;
};

// Free-form map layout (map-layout-builder). The user's per-account global dashboard
// arrangement, persisted on `ap_user.map_layout` and applied to every map they open.
/** Every draggable card in the map dashboard grid. */
export type PanelId =
  | 'canvas'
  | 'signatures'
  | 'sigSearch'
  | 'inspector'
  | 'route'
  | 'intel'
  | 'structure'
  | 'killStats'
  | 'systemGraph'
  | 'systemKillboard'
  | 'tags'
  | 'thera'
  | 'bookmarks';

/** Responsive breakpoint keys. Each holds an independent arrangement. */
export type Breakpoint = 'lg' | 'md' | 'sm';

/**
 * A grid cell's occupants: an ordered list of member panels shown as tabs, plus
 * the currently-active tab. A single-member group is an untabbed panel. `id` is
 * the grid item `i` in `layouts[bp]`; a singleton reuses its member's `PanelId`.
 */
export interface PanelGroup {
  /** Grid item `i`; for a singleton, `id === members[0]`. */
  id: string;
  /** Ordered = tab order; nonempty, unique. */
  members: PanelId[];
  /** The shown tab; always one of `members`. */
  active: PanelId;
}

/**
 * The stored layout. `layouts[bp]` is react-grid-layout's `Layout` (a
 * `readonly LayoutItem[]` — `{ i, x, y, w, h, minW?, minH?, … }`); each item's `i` is a
 * group id (a singleton group's id is its member `PanelId`), enforced at the Zod
 * boundary. `groups[bp]` maps each grid item to its member panels and active tab;
 * grouping is per-breakpoint, parallel to `layouts`. A `PanelId` present in the
 * registry but missing from a saved breakpoint is auto-placed as a new singleton
 * group on load, so new panels need no data migration. `hidden` is the flat,
 * breakpoint-independent set the user removed from the grid.
 */
export interface MapLayoutConfig {
  version: number;
  layouts: Record<Breakpoint, Layout>;
  groups: Record<Breakpoint, PanelGroup[]>;
  hidden: PanelId[];
}

/**
 * A layout blob as read from storage or an imported file, before normalisation:
 * a pre-v2 blob has no `groups`. `migrateLayout` turns this into a complete
 * `MapLayoutConfig` by deriving singleton groups.
 */
export type StoredMapLayout = Omit<MapLayoutConfig, 'groups'> & {
  groups?: Record<Breakpoint, PanelGroup[]>;
};

/**
 * A right-click target on the map canvas, carrying both the kind/id of what was
 * clicked and the client (screen) coordinates of the cursor used to anchor the
 * context menu. `null` ⇒ no menu open. `system`/`connection`/`note` carry the row
 * id; `pane` is the empty-canvas background. Right-click does not change selection
 * — the menu operates on `id` directly.
 */
export type MapContextMenuTarget =
  | { kind: 'system'; id: string; x: number; y: number }
  | { kind: 'connection'; id: string; x: number; y: number }
  | { kind: 'connectionEnd'; id: string; end: ConnectionEnd; x: number; y: number }
  | { kind: 'note'; id: string; x: number; y: number }
  | { kind: 'pane'; x: number; y: number };

/** Which mouth of a connection an operation refers to. */
export type ConnectionEnd = 'source' | 'target';

/** Filter state for the `sigSearch` panel (`SignatureSearchModule`). Owned by `MapCanvas` so it persists across the session. */
export type SigSearchFilters = {
  name: string;
  groupKey: SignatureGroupKey | null;
  maxAgeHours: number | null;
  /** `MapSystemNode.security` labels to include; empty = all. */
  securityClasses: string[];
  /** Show sigs classed as Cosmic Anomaly. Sigs with no group bypass this. */
  includeAnomalies: boolean;
  /** Show sigs classed as Cosmic Signature. Sigs with no group bypass this. */
  includeSignatures: boolean;
  /** Effective site-safety to include; `null` = any. */
  activity: SignatureActivity | null;
  /** Show only sigs in the Home chain; ignored on maps without a Home. */
  inChain: boolean;
};

// --- Observability: health probe (Phase 1) ---
// Consumed by `/api/health/ready`, the external monitor, and (later) alerting.

/**
 * A readiness component's status. `unknown` is for a probe that errored in a
 * non-critical way; for severity it ranks alongside `degraded` (does not 503).
 */
export type HealthComponentStatus = 'ok' | 'degraded' | 'down' | 'unknown';

/** The components reported by the deep readiness probe. */
export type HealthComponentName = 'db' | 'realtimeBus' | 'worker' | 'esi' | 'migrations';

/** One component's result. `detail` is a human-readable, PII-free one-liner. */
export type HealthComponent = {
  status: HealthComponentStatus;
  detail?: string;
};

/** Deep readiness report from `GET /api/health/ready`. */
export type HealthReport = {
  /** Worst component status. The route returns 503 iff this is `down`. */
  status: HealthComponentStatus;
  /** ISO-8601 instant the probe ran. */
  checkedAt: string;
  components: Record<HealthComponentName, HealthComponent>;
};

// --- Observability: metrics registry (Phase 2) ---
// Produced by the in-process registry; consumed by `/api/metrics` (Phase 3) and
// the snapshot job (Phase 5). PII-free by construction — labels are operation
// ids and fixed outcome tags, never character names or IPs.

export type MetricLabels = Record<string, string>;

/** The distinct outcomes an `esiCall` is tallied under (`esi_requests_total`). */
export type EsiMetricOutcome =
  | 'success'
  | 'http_error'
  | 'decode_error'
  | 'breaker_open'
  | 'downtime'
  | 'rate_limited'
  | 'token_error';

/** Display phase for the Eve-time clock around CCP's daily downtime. */
export type EveClockPhase = 'normal' | 'pre' | 'downtime';

/** Outcome label for `job_runs_total` — the `withInstrumentation` choke point. */
export type JobOutcome = 'success' | 'failure';

/**
 * Bounded outcome label for `location_polls_total`, one per poll invocation.
 * Mirrors the `PollNotes` stop reasons plus the live online/offline/back-off
 * branches so tracking health is legible without per-character labels.
 */
export type LocationPollOutcome =
  | 'no-payload'
  | 'no-tracking'
  | 'character-inactive'
  | 'character-missing'
  | 'token-loss'
  | 'online'
  | 'offline'
  | 'esi-outage';

/** Outcome label for `webhook_deliveries_total`, from the Discord dispatch result. */
export type WebhookOutcome =
  | 'success'
  | 'rate_limited'
  | 'http_4xx'
  | 'http_5xx'
  | 'network_error'
  | 'blocked_url';

/**
 * Outcome label for `public_ws_upgrades_total`, one per public spectator
 * upgrade handshake. `at_cap` is the per-token connection ceiling, which the
 * client reads as "degrade to polling" rather than as an error.
 */
export type PublicWsUpgradeOutcome = 'accepted' | 'rate_limited' | 'unauthorized' | 'at_cap';

/** Outcome label for `esi_token_refresh_total` in the SSO refresh exchange. */
export type TokenRefreshOutcome =
  | 'success'
  | 'missing_token'
  | 'invalid_grant'
  | 'network_error'
  | 'http_error'
  | 'invalid_response';

/** Outcome label for `jwk_cache_refresh_total` — one per genuine remote JWKS fetch. */
export type JwkRefreshOutcome = 'success' | 'error';

/** One counter metric: a name/help plus a value per label-set. */
export type CounterSnapshot = {
  name: string;
  help: string;
  series: Array<{ labels: MetricLabels; value: number }>;
};

/**
 * One histogram metric. `buckets` are the finite upper bounds (the `+Inf`
 * bucket equals `count`); each series' `counts[i]` is the cumulative number of
 * observations `<= buckets[i]` (Prometheus `le` semantics).
 */
export type HistogramSnapshot = {
  name: string;
  help: string;
  buckets: number[];
  series: Array<{ labels: MetricLabels; counts: number[]; sum: number; count: number }>;
};

/** Point-in-time view of all cumulative metrics held by the registry. */
export type MetricsSnapshot = {
  counters: CounterSnapshot[];
  histograms: HistogramSnapshot[];
};

/**
 * Instantaneous gauges sampled at scrape/snapshot time. Not held in the
 * registry — they're computed on demand from the DB and the live process.
 */
/** One table's estimated row count (`pg_class.reltuples`), partitions summed under the parent. */
export type TableRowEstimate = { table: string; rows: number };

export type GaugeReadings = {
  trackedCharacters: number;
  visibleSystems: number;
  wsConnections: number;
  /** Live anonymous spectator sockets across every share token. */
  publicWsConnections: number;
  openEsiBreakers: number;
  jobBacklog: number;
  jobsAbandoned: number;
  dbPoolTotal: number;
  dbPoolIdle: number;
  dbPoolWaiting: number;
  processRssBytes: number;
  processHeapUsedBytes: number;
  processHeapTotalBytes: number;
  eventLoopLagMs: number;
  /** User API tokens neither revoked nor expired. */
  userApiTokensLive: number;
  /** Live user API tokens currently suspended. */
  userApiTokensSuspended: number;
  /** Per-table row estimates; rendered as the labelled `db_table_rows{table}` gauge. */
  tableRows: TableRowEstimate[];
};

// --- Observability: metrics history (Phase 5) ---
// View-model for the admin metrics page. `deriveSeries` turns the cumulative
// `ap_metric_snapshot` rollups into per-interval rates/averages; gauges pass
// through. Points carry an epoch-ms `t`; the client formats axis/tooltip labels
// from it per the selected range.

/** Selectable history windows on the admin metrics page. */
export type MetricRange = '1h' | '24h' | '7d' | '30d';

/** One derived point — rates over the interval ending at `t`, gauges sampled at `t`. */
export type MetricHistoryPoint = {
  t: number;
  esiRequestRate: number | null; // requests/min over the interval
  esiFailurePct: number | null; // % of ESI requests with a non-success outcome
  esiAvgLatencyMs: number | null; // mean ESI latency over the interval
  routeAvgLatencyMs: number | null; // mean route-plan time over the interval
  trackedCharacters: number;
  visibleSystems: number;
  wsConnections: number;
  esiBreakersOpen: number;
  jobBacklog: number;
  jobsAbandoned: number;
  processRssMb: number;
  processHeapUsedMb: number;
  eventLoopLagMs: number;
};

/** Job-run success ratio per time bucket (sourced from `ap_job_run`, not the registry). */
export type JobSuccessPoint = {
  t: number;
  successPct: number | null; // null when no runs finished in the bucket
  runs: number;
};

/** Everything the admin metrics page graphs for one `range`. */
export type MetricHistory = {
  range: MetricRange;
  /** Window bounds (epoch ms) — the fixed X-axis domain, independent of how much data exists. */
  fromMs: number;
  toMs: number;
  points: MetricHistoryPoint[];
  jobRuns: JobSuccessPoint[];
};

// --- Observability: instance alerting (Phase 6) ---
// Drives the in-process alert loop (`src/lib/alerts/`). Deliberately DB-free at
// the type level — alert state lives in memory, not in a table, so alerting can
// fire about a degraded DB. PII-free by construction (rule keys + counts only).

/** The conditions the alert loop watches. */
export type AlertRuleKey = 'db' | 'worker' | 'esi_breakers' | 'job_abandoned' | 'error_rate';

/**
 * A rule's evaluated status. `down`/`degraded` are bad (drive firing); `ok`
 * resolves; `unknown` means the signal was unreachable (e.g. a DB-backed rule
 * during a DB outage) and is a no-op — it never fires or resolves.
 */
export type AlertRuleStatus = 'ok' | 'degraded' | 'down' | 'unknown';

/**
 * One gather of every signal the rules read, filled by the scheduler. Each field
 * is `null` when its source was unreachable/timed out, so the rules can map it to
 * `unknown` rather than a false `ok`.
 */
export type AlertSignals = {
  /** `SELECT 1` probe latency in ms, or `null` if it errored/timed out. */
  dbProbeMs: number | null;
  /** Age (ms) of the most recent finished `ap_job_run`, or `null` if unreadable. */
  workerStaleMs: number | null;
  /** Open ESI circuit breakers right now (in-process; always available). */
  openBreakers: number;
  /** Count of un-ended `ap_job_run` rows older than the abandon threshold, or `null`. */
  abandonedJobs: number | null;
  /** error|fatal `ap_error_log` rows in the lookback window, or `null` if unreadable. */
  recentErrors: number | null;
};

/** One rule's evaluation result. `detail` is a PII-free, human-readable one-liner. */
export type AlertRuleResult = {
  key: AlertRuleKey;
  status: AlertRuleStatus;
  detail: string;
};

/** A state-machine transition the scheduler dispatches to Discord. */
export type AlertTransition = {
  key: AlertRuleKey;
  kind: 'fire' | 'resolve';
  /** Worst status seen while firing (`down`/`degraded`); `'ok'` on resolve. */
  status: AlertRuleStatus;
  detail: string;
  /** Epoch ms the condition started firing — present on both fire and resolve. */
  firingSince: number;
};

// --- Account-level character tracking ---

/** Where one character is tracked: live maps it can view by name, every other row counted. */
export type CharacterTracking = {
  maps: { mapId: bigint; name: string }[];
  /** Tracking rows on any other map (soft-deleted, or not viewable by the character). */
  otherCount: number;
};

/** One character's account-level tracking state, as the Characters panel reads it (ids as strings). */
export type AccountCharacterTracking = {
  characterId: string;
  autoTrackNewMaps: boolean;
  maps: { id: string; name: string }[];
  otherMapCount: number;
};
