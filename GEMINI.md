# Curio v2 Workspace Rules

## Schema & Database Safety (Live v2.1)
- Live `curio.db` runs pure Schema v2.1 (`CURIO_SCHEMA_VERSION=2`): legacy v1 tables (`user_saves`, `global_entities`, `smart_lists`, `list_items`, `entry_connections`, `curio_types`) and `users.google_sync_tokens` do not exist.
- Never run bare `db.select().from(users)` or `.returning()` with Drizzle `src/db/schema.ts` on v2-reachable paths — always use `USER_CORE_COLUMNS` (or explicit narrow column projections) so SQL never references `google_sync_tokens`.
- Keep pure DB-injected v2 handlers in `src/lib/v2/api/*.ts`; export ONLY Next.js HTTP verb handlers (`GET`/`POST`/`PATCH`/`PUT`/`DELETE`) from `route.ts` files (`next build` fails on extra exports).
- Gate every new or modified `/api/v1/*` route on `shouldUseV2(sqlite, user.id)` backed by a pure DB-injected handler (`src/lib/v2/api/*.ts`) and a `:memory:` unit test (`applyV2Schema(db, { isMemory: true })`); legacy Drizzle table code passes `tsc` but crashes on live v2.1.
- `updateItem(..., { facetsPatch })` validates against `.strict()` Zod schemas in `src/db/v2/facets.ts` — pass only declared facet keys for the item's `kind`.
- Never run `applyV2Schema` against shared `./data/curio-test.db` in unit tests; use `:memory:` or isolated `os.tmpdir()` databases cleaned in `finally`.
- Snapshot live WAL databases with `better-sqlite3` `.backup()` (never raw `cp` while `curio` is running) and validate `PRAGMA foreign_key_check` (`0` rows) + `PRAGMA integrity_check` (`ok`).
- Never run bare `sqlite3` against live `~/dockermounts/curio/curio.db` from the macOS host while `curio` is running (across OrbStack VirtioFS it unlinks `-wal`/`-shm` out from under PID 1, stranding container writes in `(deleted)` inodes); always inspect live DBs with `sqlite3 "file:///Users/carlosgmt/dockermounts/curio/curio.db?mode=ro&immutable=1"` and call `db.pragma("wal_checkpoint(TRUNCATE)")` after batch sync writes.
- Run local production builds with `DATABASE_PATH=:memory: bun run build` so parallel Next.js build workers never hit `SQLITE_BUSY` on disk SQLite.

## Honest UI & Deterministic Card Dispatch
- Never invent placeholder defaults (winery/vintage/radar scores, fake record labels/catalog numbers, synthetic `priceCents`, or search-URL `primarySource` stubs) in enrichment providers or lightbox modes; omit sections when fields are absent.
- Route silhouettes strictly through `silhouetteRegistry` + `resolveArchetypeFromV2` (`src/lib/v2/projection/archetypeMap.ts`) — never add `title.includes(...)` or `tags.includes(...)` heuristics in `PolymorphicCard.tsx`.

## Editorial UI, Media & 3D Restraint
- Style authenticated and public `/list/[slug]` views with theme CSS tokens (`--brand`, `--brand-soft`, `--brand-foreground`, `--mcp-scope`, `bg-background`, `bg-card`, `border-border`); never hardcode neutral/amber palette overrides, and keep the Curio wordmark single-instance per breakpoint (`md:hidden` vs `hidden md:inline-flex`).
- Keep mobile above-the-fold minimal (single sticky bar + omnibox); hide desktop keyboard hints, secondary filters, bulk tools, and KPI strips behind collapsible sheets/toggles (`Filter`, `Search & Stats`, `Tools`, Board Index Sheet). Keep global appearance, published boards, live connections, archive hygiene, and MCP scopes/audit centralized on `/settings`.
- Prefer isolated studio cutouts (`cutoutUrl`) over raw model/background photos for `closet-ui` garments. In `VirtualBookshelf3D.tsx`, keep the curved spine on `-X`, front cover on `+Z`, recessed fore-edge on `+X`, and positive showcase Y-rotation so the spine and front cover face the viewer.

## Vertical Coverage Standard (7 Pillars)
- Any new or upgraded vertical must stay on the single personal-first `items` + `item_identifiers` (`is_work_unique`) + `item_observations` model (no return to `global_entities`) and address: (1) strict Zod facets & canonical relation types, (2) credible online sources, (3) site importers, (4) personal app sync (Purchase Hub / Closet / Chef / Scrooge), (5) deterministic silhouette & honest inspector mode, (6) concrete UI actions, and (7) personal-to-global anchoring.
- External v2 sync handlers (`src/lib/v2/api/*.ts`) must not replace v1 adapters with thin stubs: archive media locally instead of storing expiring remote CDN URLs (e.g. `fbcdn.net`/`cdninstagram.com`), pass incremental early-stop sets/cursors (`knownShortcodes`), persist rotated auth tokens and `sync_connectors` error states (`expired`/`challenge`/`error`), and project `item_observations.source_state_json` in `src/lib/v2/projection/legacyCard.ts` when lightbox/card players depend on it.

## Local Ollama & Deployment Hygiene
- Release Ollama models (`keep_alive: 0` / `client.releaseModel` in `finally`) after batch embedding or LLM enrichment runs on `mini`.
- Pass `think: false` via `/api/chat` (`generateJsonCompletion(..., { think: false })`) for batch structured JSON classification on `gemma4:12b-it-qat` to avoid thinking-token timeouts.
- Deploy `curio` exclusively via Portainer GitOps (`main` push + bumped `REBUILD_VERSION` + zero git symlinks `mode 120000`), and rebuild `/Users/carlosgmt/Utilities/MCP/curio-mcp` (`bun run mcp:build`) after MCP changes.
