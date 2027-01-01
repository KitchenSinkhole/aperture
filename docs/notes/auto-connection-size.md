# Handoff: set connection size automatically from the two systems

**Status:** research in progress, nothing built. Written 2026-12-30 against `124d1001`.

## The idea

A user asked for C1 connections to default to Medium. The wider version: when a wormhole connection is created and the classes of its two systems allow only one size, set `jump_mass_class` for the user.

Rules settled so far:

- **No guesses.** The team has ruled out an "M?" style estimate. If a pair can have two sizes, leave it blank.
- **Never overwrite a size that is already set.** (Proposed, not yet confirmed by the team.)

## What we know

**Without frigate holes, class would nearly always be enough.** Among catalogued types whose source and target class are both known, every class pair has exactly one size. The exceptions come from the types with a blank source class:

- **Eight frigate types** (S, 5,000 t per jump): `E004` to C1, `L005` to C2, `Z006` to C3, `M001` to C4, `C008` to C5, `G008` to C6, `Q003` to nullsec, `A009` to C13. None leads to highsec or lowsec.
- **`J377` and `J492`** (M), which each lead to one fixed lowsec system: Turnur (30002086) and Tabbetzur (30003465).

The static data does not say where the frigate types spawn, so we checked production.

**Frigate holes spawn all over J-space.** They were recorded in ordinary C1 to C6 systems as well as C13. `E004` was recorded in 8 different non-shattered C3s, on 9 signatures, 8 of them linked to a C1. So C1 to C3 cannot be set from class.

**They are close to absent in k-space.** Three signatures in total: one in highsec and two in lowsec. Only one was linked to anything.

**This contradicts our docs.** `src/lib/sde/ingest.md` says the source of these types is "a class 14-18 / shattered system", and `src/db/schema/universe/statics.md` calls them "shattered-access holes". Neither is right. Similar wording is in the comments in `src/db/schema/universe/statics.ts` and `src/lib/map/wormholeCatalog.ts`.

## Production numbers

One deployment, 2026-06-14 to 2026-12-29, about 28,800 connections created. Sizes are the last recorded value. "Unset" is what the feature could fill in.

### Pairs that look safe

| Pair | Size | Recorded S / M / L / XL | Unset |
|---|---|---|---|
| C1 to highsec | M | 0 / 344 / 4 / 0 | 97 |
| C2 to highsec | L | 1 / 3 / 1466 / 0 | 1351 |
| C3 to highsec | L | 0 / 0 / 774 / 0 | 203 |
| C4 to highsec | L | 0 / 0 / 49 / 0 | 26 |
| C5 to highsec | XL | 0 / 0 / 3 / 78 | 23 |
| C6 to highsec | XL | 0 / 0 / 0 / 9 | 2 |
| C1 to lowsec | M | 0 / 187 / 0 / 0 | 40 |
| C13 to C1-C6, C13 or nullsec | S | 203 / 0 / 0 / 0 | 13 |

C2 to highsec is the biggest win by far: nearly half of those connections have no size.

C1 to lowsec is safe even for Turnur and Tabbetzur, because those holes are M too.

### Pairs that need more work

| Pair | Expected | Recorded S / M / L / XL | Unset | Problem |
|---|---|---|---|---|
| C2 to lowsec | L | 0 / 10 / 345 / 0 | 104 | M may be `J377`/`J492` |
| C3 to lowsec | L | 1 / 19 / 2007 / 1 | 373 | M may be `J377`/`J492`; one `Z006` recorded in lowsec |
| C4 to lowsec | L | 0 / 12 / 109 / 0 | 38 | M may be `J377`/`J492` |
| C5 to lowsec | XL | 0 / 0 / 20 / 211 | 54 | 9% recorded as L |
| C6 to lowsec | XL | 0 / 0 / 1 / 26 | 8 | Small sample; fixed-destination systems |
| Lowsec to lowsec | XL | 0 / 3 / 5 / 292 | 142 | Fixed-destination systems |
| Highsec to highsec | XL | 0 / 1 / 0 / 28 | 264 | Mostly unset: are these all real wormholes? |
| Highsec to lowsec | XL | 0 / 0 / 2 / 54 | 61 | Same question, and fixed-destination systems |
| Nullsec to highsec | XL | 0 / 0 / 0 / 9 | 187 | Mostly unset, same question |
| Nullsec to lowsec | XL | 0 / 0 / 3 / 123 | 60 | Fixed-destination systems |
| Nullsec to nullsec | XL | 0 / 0 / 0 / 11 | 297 | Mostly unset, same question |

Thera, Pochven and Drifter pairs have too few records to judge, and some recorded pairs (Thera to C4, for example) have no matching type in the catalog.

### Pairs to leave blank

C1-C6 to C1-C6, and C1-C6 to nullsec. Frigate holes were recorded in every one of these combinations. For C1:

| C1 to | Typed connections | Frigate |
|---|---|---|
| C1 | 24 | 3 |
| C2 | 409 | 15 |
| C3 | 261 | 13 |
| C4 | 219 | 7 |
| C5 | 43 | 5 |
| C6 | 17 | 4 |
| Nullsec | 57 | 11 |

### How far to trust this

- **It is mostly one map.** Nearly all frigate sightings come from a single map.
- **Types are picked by hand.** About 1% of picks (165 of 19,329) were in a class the catalog says is impossible. Do not rely on one-off sightings.
- **Mistakes do get corrected.** Of 80 C1 connections ever marked S (C13 excluded), 7 were later changed to M or L, usually within a minute. The numbers here already use the final value, but mistakes nobody noticed are still in there.
- **"Linked to the right class" is not fully independent.** The post-jump prompt (`TransitSignaturePrompt.tsx`) filters signatures by destination class, which favours matches.

## Second signal: a heavy ship jumped

For the pairs left blank, a jump can rule out a frigate hole. If a hull over 5,000 t went through, the hole is not S, and the class pair then gives the size.

- The location poll already logs wormhole jumps by tracked characters. The logged mass is the base hull mass (`shipMass()` reads `universe_type.mass`), not the fitted mass.
- Heavy interdictors can reduce their mass, so exclude them.
- Evidence is thin. The log has existed since 2026-12-04 and rows are deleted with their connection. Of 13 C1 connections with logged jumps, 7 had a hull over 5,000 t, and all 7 were already marked M.

## Open questions

1. **What are the L records on C5 to lowsec?** The catalog allows only XL. Either people mis-set them or a type is missing or wrong in the catalog. C5 and C6 to nullsec show the same thing (23 and 11 records). Check which hole types they carry.
2. **Do `J377` and `J492` explain the M records on lowsec pairs?** If so, the rule is "skip these two systems". Compare the lowsec system on each M record with Turnur and Tabbetzur.
3. **Do frigate holes ever spawn in k-space?** Every highsec and lowsec row assumes they do not. The three sightings look like mis-picks but have not been checked.
4. **Are the unset k-space to k-space connections real wormholes?** They may be gates or bridges drawn with the wrong scope.
5. **Do the newest hole types change anything?** SDE build 3857798 (2026-12-17) adds `R327` and `O753`, both L, apparently to Pochven. Neither is in `scripts/data/wormhole-classes.csv`.
6. **Does another deployment agree?** A second group's history would address the one-map problem.

## Implementation notes

Not a design, just what the code looks like today.

- **Where connections are created:** `src/lib/map/mutations/connections.ts` (UI and API), `src/lib/jobs/locationCommit.ts` (tracked jumps) and `src/lib/map/ensureTopology.ts` (used by the Thera sync). The last two always insert a null size. `src/lib/map/transfer.ts` (import) should keep whatever the file says.
- **Set it in the insert.** The size then travels in the existing `connection.create` event, with no second event. It also means a user who clears the size will not have it filled in again.
- **Wormholes only.** Apply it when `scope` is `wh`.
- **Class labels** come from `universe_system.security`, not `security_class`.
- **Picking a hole type already sets the size** (`SignatureModule.tsx`, `TransitSignaturePrompt.tsx`) and overwrites what is there. K162 leaves it alone. That lets a real type correct an automatic size.
- **Routing changes.** The route planner's minimum ship size filter lets blank connections through, so filling in sizes will remove some holes from routes.
- **Possible approach:** record the observed source classes for the frigate types in `wormhole-classes.csv`, then derive the size from the catalog, with an explicit list of reviewed pairs. This would also stop the type picker offering frigate holes in k-space.

## Rerunning the numbers

Read-only, and it returns only counts per class pair. `typed` counts connections with a hole type other than K162; `frigate` is the subset with a frigate type.

```sql
BEGIN READ ONLY; SET LOCAL statement_timeout = '60s';
WITH e AS (
  SELECT id, kind, payload p, payload->>'id' oid FROM ap_map_event
  WHERE kind IN ('signature.create','signature.update','connection.create','connection.update')
), typed AS (
  SELECT DISTINCT ON (oid) oid sig, (p->>'typeId')::int type_id FROM e
  WHERE kind LIKE 'signature%' AND p ? 'typeId' ORDER BY oid, id DESC
), link AS (
  SELECT DISTINCT ON (oid) oid sig, p->>'mapConnectionId' conn FROM e
  WHERE kind LIKE 'signature%' AND p->>'mapConnectionId' IS NOT NULL ORDER BY oid, id DESC
), size AS (
  SELECT DISTINCT ON (oid) oid conn, p->>'jumpMassClass' size FROM e
  WHERE kind LIKE 'connection%' AND p ? 'jumpMassClass' ORDER BY oid, id DESC
), conn AS (
  SELECT DISTINCT ON (oid) oid conn, (p->>'source')::bigint a, (p->>'target')::bigint b FROM e
  WHERE kind = 'connection.create' AND p->>'scope' = 'wh' ORDER BY oid, id
), codes AS (
  SELECT l.conn, string_agg(DISTINCT w.name, '+' ORDER BY w.name) codes
  FROM link l JOIN typed t USING (sig) JOIN universe_wormhole w USING (type_id)
  WHERE w.name <> 'K162' GROUP BY l.conn
)
SELECT least(x.security, y.security) a, greatest(x.security, y.security) b, count(*) conns,
  count(*) FILTER (WHERE size = 's') s, count(*) FILTER (WHERE size = 'm') m,
  count(*) FILTER (WHERE size = 'l') l, count(*) FILTER (WHERE size = 'xl') xl,
  count(*) FILTER (WHERE size IS NULL) unset,
  count(codes) typed,
  count(*) FILTER (WHERE codes ~ 'A009|C008|E004|G008|L005|M001|Q003|Z006') frigate
FROM conn JOIN ap_map_system ma ON ma.id = conn.a JOIN ap_map_system mb ON mb.id = conn.b
JOIN universe_system x ON x.id = ma.system_id JOIN universe_system y ON y.id = mb.system_id
LEFT JOIN size USING (conn) LEFT JOIN codes USING (conn)
GROUP BY 1, 2 ORDER BY 1, 2;
ROLLBACK;
```
