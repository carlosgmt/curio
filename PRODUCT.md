<!-- impeccable:product-schema 1 -->
# Curio

Platform: web
Kind: Whole-life personal archive, planar-3D curation rooms, and modular HTTP-scoped MCP memory vault

## Product Truth
- Curio is a single searchable, sortable, and selectively shareable sovereign vault for a whole life: cultural rooms (`Wine Cellar`, `Library`, `Cinema`, `Music Digest`), curated boards (`Places`, `Recipes`, `Instagram Saves`, `M said`), wardrobe & wear logs (`Closet`), owned inventory (`My Stuff` / Purchase Hub), and encrypted private memos.
- Separates entry intent cleanly into three non-colliding verbs inside one persistent Command Stage `<input>`: **`/`** for full-vault hydrated search & server-counted facets (`includeCards=1`), **`N` / guarded `⌘V`** for inline domain quick-add (`/wine `, `/book `, `/film `, `/place `, `/memo `, `Alt+1..7`), and **`⌘K`** for global room and board teleportation.
- Dedicated rooms match each medium's physical form: Planar-3D telephoto wine bottles over Fourier maturity pebbles (`/curio/cellar`), Stripe Press 3D hardcover spines (`/curio/library`), poster galleries (`/curio/cinema`), private multi-source listening & concert digest (`/curio/music`), interactive coordinate maps (`/?board=places&view=map`), and 3D Moleskine notebooks (`/?board=m-said`).
- Enforces VirtioFS-free HTTP boundaries and default-deny privacy: `curio-mcp` and `Agent Gateway` proxy over loopback HTTP with live `user_mcp_audit` rows and default-deny scopes (`Closet`, `My Stuff`, `Cellar`, `Instagram Saves`), while `M said` (`child_quote`) and encrypted private memos are hard-sealed across embeddings, MCP, Gateway, and shares.
- Intentional sharing runs through a 2-tab CoS-safe `<CurioShareModal />`: redacted `Home` (`data.carlosgmt.com/s/`) or `CoS`-gated external static shares alongside `4:5 | 1:1 | 9:16` Editorial Litho Poster PNG exports that strip prices, locations, notes, and private fields.

## Aesthetic & Craft Constraints
- Aesthetic direction: **Aspect v8.8 Planographic Litho** (`@aspect/ui` Elevation-0 tonal washes, convex Fourier river-stone `MicroPebbleBadge` portals, `10px ↔ 20px` `.asp-connected-group` active morphs, zero drop shadows, and zero backdrop blur).
- Palette: **Archival Ochre** (`#C88E3E` seed, `split` OKLCH harmony yielding `#412700` deep ochre primary ink on `#FAF9F6` Warm Limestone, `#E8B878` on `#1C1B19` Warm Basalt, and `#FFBE69` on `#000000` Neon OLED); **Secondary Slate / Cyan** (`#235161` / `#00CAFC`) reserved strictly for active MCP & agent-scope boundaries.
- Typography: Self-hosted variable `Bricolage Grotesque` (`opsz`, `600–800`, tabular numerals) for display and titles, `Roboto Flex` (`GRAD 0 / -18 / -32` optical grade compensation) for UI/prose, and `JetBrains Mono` at a strict `>= 12px` (`text-xs`) floor for counts, shortcuts, and telemetry.
- Zero-CLS navigation (`CLS = 0.000`): Fixed `88px` 2-row `grid-area: 1 / 1` Stage Tray on `/` and `56px` 1-row bar + anchored `position: absolute` overlay rail on 3D rooms (`0px` WebGL canvas shift); mobile (`< 768px`) keeps a single sticky bar + omnibox + borderless Curio Directory Sheet, with global appearance centralized exclusively on `/settings`.
