# SatQuery application architecture

See the [Phase 3 working overview](architecture/01-architecture.md) for the proposed geospatial integration.

## Approved build baseline — 2026-12-27

The owner approved the Phase 1 and 2 design through live dictation. This is the target for the build. GeoLens runs in `app.py`. The React chat runs separately with FastAPI and local PostgreSQL. See [startup instructions](../README.md#local-chat).

### Screen references and acceptance criteria

| Screen | Expected behavior |
| --- | --- |
| Welcome in [dark](mockups/chat-4-dark.png) and [light](mockups/chat-4-light.png) themes | Keep the blue wireframe Earth, cropped horizon, centered composer, suggested prompts and top-right theme switch. Rotate slowly, allow drag and pause, honor reduced motion and stop rendering when hidden or in chat. Omit realistic lighting. Choose the renderer after profiling. |
| [Active chat](mockups/active-chat.png) | On first send create a history entry, remove the globe and move the composer to the bottom. Right-align user bubbles. Stream assistant Markdown on the left. Support copy, regenerate and stop. Keep attachment and mic controls in the design despite the missing plus in the image. Preview and remove attachments before sending. |
| [Activity](mockups/active-details.png) | Show one brief current status. View details opens a dismissible right panel for that reply. Show planned steps and recorded events, including failures and cancellation. Restore past activity by run ID. Never expose private reasoning or invent progress. |
| [Earlier dictation concept](mockups/live-dictation.png) | Version 6.1 uses a dedicated listening panel with a full-width waveform, scrolling preview, elapsed time, Cancel and Done. Only Send submits. |

Keep the collapsible left sidebar stable in both themes. Include New chat, search, pinned and date-grouped history, rename, archive, settings and local workspace. Preserve drafts and scroll position per conversation when switching. Restore saved conversations and context after restart. Mock imagery, statuses and messages are illustrative. Only expose operational controls when their capabilities are available.

### Build sequence

1. Start the React, TypeScript and Vite frontend with Tailwind CSS, shadcn/ui and Lucide. Build the welcome and active layouts with temporary data. Verify two independent chats in both themes before wiring services.
2. Add loopback FastAPI, Pydantic validation, local PostgreSQL, identity and audit records. Verify persistence and ownership checks below.
3. Connect local Ollama streaming, stop controls and per-response activity. Test interruptions. The owner selected OpenAI Whisper Turbo with CUDA. Test human English, Malayalam and mixed-language clips separately from synthetic smoke checks.
4. Defer geospatial integration, extensions, Rust optimization and Supabase Auth to later work. Profile before adding native processing. The globe is decorative and supplies no geographic evidence.

## Repository layout

Use one repository and one modular FastAPI backend. Keep the existing Python package in place so Streamlit, scripts and tests can continue using it.

```text
frontend/                       React, TypeScript and Vite
  src/
    app/                        routes, layout and application setup
    features/chat/              workspace, history sidebar, messages and composer
      data/                     chat interface, in-memory adapter, HTTP adapter
    shared/                     components used by multiple features
  tests/                        browser workflow tests
src/satquery/
  server/                       new Python application
    main.py                     FastAPI entry point and dependency wiring
    identity/                   local actor and future Supabase token verification
    chat/                       routes, schemas, service and repository
    db/                         SQLAlchemy connection, sessions and shared metadata
    providers/                  local Ollama adapter
    audit/                      append-only operational events
  historical.py                 existing scientific modules stay alongside server/
  language.py
  ...
migrations/                     Alembic schema history
tests/                          existing Python tests
  server/                       API, ownership and persistence tests
app.py                          existing Streamlit prototype
scripts/                        existing command-line tools
configs/                        analysis configuration
docs/                           design decisions and verification notes
graphify-out/                   generated project map
```

Keep UI unit tests beside their components. Keep feature-specific database models in their feature directory. Reserve `native/` for the first measured Rust workload. Defer map and extension modules until chat works. Keep credentials, local data, models and generated evidence out of Git.

## Study-area workspace

The React workspace offers Chat, Split and Map. Leaflet loads on first map use.
OpenStreetMap supplies navigation tiles. Area measurement uses Turf on GeoJSON
longitude/latitude rings. The local map API uses Leaflet latitude/longitude
pairs without a closing duplicate. It validates coordinates, edges, vertex
count, rectangle shape and the 25 km² spherical area limit. Revalidate
geometry and data suitability independently before scientific execution.

[Migration 002](../src/satquery/server/migrations/versions/002_study_areas.py)
adds append-only study areas. Each record has a UUID and a per-chat version.
The highest version is current, including a null boundary for removal.
The existing conversation JSONB stores map settings in its map field.
A map revision changes on any saved update. Area versions change only on
boundary changes. The first accepted message can include an initial_map
in the same transaction. The browser reviews legacy local selections before
saving them. No PostgreSQL extension is required.

| Operation | Behavior |
| --- | --- |
| GET /api/chats/{chat}/map | Read current settings, revision, area, areaId and version scoped to the local owner. |
| PATCH /api/chats/{chat}/map | Submit mode, view, width, dim, area and expected revision. Lock the conversation and reject stale or archived edits with 409. Save boundary events atomically. |
| GET /api/chats/{chat}/areas | Read up to 25 versions newest first, optionally before an exclusive version number. Reconfirming a different historic shape appends a version. |

### Chat orchestration

[Migration 004](../src/satquery/server/migrations/versions/004_chat_ndvi.py)
adds optional NDVI request metadata on chat runs and a source_run foreign key
on plans. [The router](../src/satquery/server/orchestration.py) recognizes
explicit NDVI requests and suggests two years when unambiguous. The request
and reply are saved atomically without calling Ollama. The frontend opens
Split on the new response only. Saved replies restore their own cards.

A new area confirmation for the latest active NDVI turn opens Split and
requests one plan after the map save succeeds and the current version is
loaded. Existing areas and missing dates retain manual review. Only an
explicit approval can start execution. The card uses the same endpoints as map planning. POST can include source_run
and GET can filter by it. The backend verifies the source turn belongs to
the chat, rejects duplicate active proposals and checks area version at
planning and approval. Earlier attempts remain in map history. The latest
linked plan drives the chat card. Running plans poll until a terminal state.
Results come from the saved viewer evidence. The model does not write
measurements or trigger decisions. Matching suggestions check the most
recent 25 plans in this chat for the same version, analysis mode and year range.

### Manual NDVI analysis

[Migration 003](../src/satquery/server/migrations/versions/003_analysis.py)
creates three append-only PostgreSQL tables. A plan references the immutable
study area UUID and freezes the normalized request, provider, collection,
resolution and workflow version. A single decision per plan records actor
and time. Approval allocates a unique analysis run UUID in that transaction.
The result references the run UUID. Chat reply IDs remain separate.

| Operation | Behavior |
| --- | --- |
| POST /api/chats/{chat}/analyses | Validate mode (quick by default or detailed), area_version, start_year and end_year against a saved rectangle. No imagery request. |
| POST /api/chats/{chat}/analyses/{plan}/decision | Accept only a boolean approve. Lock the owned chat and revalidate the current area UUID and workflow settings before approval. |
| GET /api/chats/{chat}/analyses | List 25 plans newest first with offset pagination, original geometry, decision, execution status and outcome. |

The [API](../src/satquery/server/analysis.py) admits one analysis at a time
using a transaction advisory lock and a check for unfinished runs. A background
task uses the approved inputs after commit. Startup on a single API worker
marks unfinished executions interrupted without retrying. Use a single API
process per database. The worker writes snapshot.json beside the historical
run directory. These local files are ordinary copies. PostgreSQL protects
the authoritative records from routine edits. Reopening a run neither
retrieves imagery nor changes the current map. CLI and Streamlit runs remain
independent of this chat approval flow.

### Monthly NDVI

The detailed mode registers [monthly_vegetation v1.0](../src/satquery/monthly.py)
separately from the annual workflow. It uses the same rectangle and year limits.
Earth Search queries span each full UTC calendar year. Follow next links on
the provider search endpoint and deduplicate by scene ID. Failed, cyclic or
truncated searches (including the 100-page safety limit) flag the year as
incomplete. Keep readable scenes and identify individual failures. Reuse
validated grid-specific band caches. Skip red and near-infrared reads when
the scene classification layer has no valid pixels in classes 4, 5 or 6.

Compute NDVI after reflectance correction and numerical checks. For each
UTC day, platform and relative orbit (exact timestamp fallback), take the
first valid value in scene ID order at overlaps. Calculate a per-cell median
across passes, one month at a time. One valid pass suffices for a mapped
cell. A mean of the monthly medians is available only for closed months with
at least 80% valid area and no known catalogue or read gaps. This is a
coverage rule, not an accuracy estimate. There is no interpolation, seasonal
adjustment or common-area trend calculation in detailed mode.

Each run saves monthly/run.json with searches, sources, acquisition times,
quality outcomes and a complete calendar. Under monthly/months each usable
month has NDVI, pass counts and valid-mask GeoTIFFs plus a display PNG.
PostgreSQL stores compact month summaries and available_periods. The saved
viewer uses YYYYMM integers for the left/right selections and the NDVI
layer only. The overlay URL ends in /{YYYYMM}/ndvi. Annual runs retain
their existing year keys, imagery and approval snapshots.

### Saved result viewer

The [imagery API](../src/satquery/server/imagery.py) checks ownership and a
completed run under `/api/chats/{chat}/analyses/{run}/viewer`. GET returns
the approved bounds, original area version, observations, coverage and
common-pixel means when the evidence permits them. GET on the suffix
`/{year}/{layer}` accepts only rgb or ndvi for an available acquisition.
It reads the corresponding display PNG and valid-mask GeoTIFF under the run
directory and reprojects to Web Mercator with nearest-neighbor sampling and
transparent invalid pixels. Analysis rasters remain unchanged.

The map JSONB viewer field is optional for older chats. It holds the run UUID,
layer, left and right years, comparison toggle, divider percentage and chart.
The server checks the chat and available years on save. Selecting an older
run displays its own extent without replacing the current study area.
Closing the viewer clears that selection. No database migration is required.

## Chat flow

1. The current workspace opens at `/`. Local storage remembers the last chat ID. PostgreSQL stores submitted messages. Drafts, scroll state and attachment previews are browser-only. URL routing and pinning remain future work.
2. Vite proxies `/api` to the single local FastAPI worker. The client chooses UUIDs for the conversation and run. The first accepted Send atomically creates the conversation, user message and pending assistant reply. Each run receives its own NDJSON stream. A unique running index prevents concurrent replies in the same conversation.
3. FastAPI resolves the actor from a local-only dependency. Never accept an owner ID from the browser. The chat service checks ownership through the repository on every operation, including access to messages by ID.
4. Save a user message and a pending reply before calling Ollama. Release the database transaction during generation. Stream updates to the originating conversation and persist the final reply or an explicit failure or interruption. Reopening a conversation reads saved messages without invoking the model.

## Inference boundaries

- Ollama receives text only. A 2,048-token context uses a conservative byte budget for the current question and up to eight recent complete pairs. A global lock serializes Qwen calls. Five GPU layers are requested by default. On a server error or read timeout before output starts, the server may retry once on CPU. Execution details include first-token time and the model’s token counts when available.
- VoiceComposer selects the mode at microphone start. Blank drafts keep PCM16 in browser memory until explicit Done. At 60 seconds or microphone loss, capture ends and the unsent clip expires after another minute. A nonblank draft keeps its typed prefix visible and separate from the spoken preview.
- For typed drafts, amplitude variation can trigger previews after 800 ms and at intervals of at least 1.8 seconds. Each request carries at most the latest six seconds of 16 kHz mono PCM16. The browser aligns shared phrases near the previous tail, skips uncertain joins and appends disjoint speech after pauses. Matching words appear brighter. The full recording is decoded at Done or the typed-mode limit and can revise any preview word.
- Only one preview runs at once. Two consecutive decodes over two seconds or a preview error pause previews for that recording. Done aborts preview delivery and requests the full clip. A running server inference can still occupy the slot, so the final client retries busy responses with bounded backoff. Failed final requests allow a 60-second in-memory retry. Cancel, navigation and page exit release capture and discard client session state.
- Preview text never enters saved history. WebRTC VAD, amplitude variation and Whisper segment checks are heuristics. Background speech may pass. Geographic disambiguation remains future work.
- The API uses the same Turbo loader as the standalone benchmark. It caches weights until shutdown. A second concurrent voice request receives a busy response. Cancelling discards client audio and stops capture, though a running inference may finish on the server.

## Storage and identity

Use local PostgreSQL with SQLAlchemy and Alembic. Start with stable UUIDs for actors, conversations and messages. Each conversation has an owner. Each message has a conversation, sequence number, role, content, status and timestamp. Enforce unique sequence numbers within a conversation. Keep structured context in versioned JSONB per conversation. Link audit events to the original actor, conversation and request. Restrict audit edits and exclude secrets and private reasoning.

Bind local services to loopback. Later, verify Supabase Auth tokens in the identity module and map the verified issuer and subject to an internal actor. Disable local identity fallback in authenticated mode. Require explicit assignment of historical chats and preserve original audit attribution. Moving PostgreSQL hosting is a separate decision. Enable PostGIS when spatial data is introduced.

## Delivery checks

- First UI task — create two temporary chats, switch between them and verify separate messages and drafts. No database or model required.
- Persistence — restart both services and reopen chats in order. Test that a second actor cannot read or modify another actor's chats.
- Model integration — switch chats during generation, interrupt a reply and reopen the original conversation. Check that no reply is misplaced or regenerated.
- After each task, update the project log, refresh Graphify and check the affected entries.

### Building history

The registered building_history v1.0 workflow uses mode buildings in the
existing plan, decision and replay endpoints. The legacy ndvi JSON field
also carries building intents with this explicit mode. The server freezes
the local endpoint dates, grids and SHA-256 fingerprints at review and checks
them again before execution. Google fallback and cross-check are both
disclosed at review. No paid imagery search or implicit year substitution.

[Building workflow](../src/satquery/buildings.py) reads Google Open Buildings
Temporal v1 fractional counts and presence. It sums native fractional cells
inside the rectangle only at full coverage. A 4 m average presence layer and
mask are saved separately for display. The Google series covers the entire
rectangle. An aligned pair triggers MCI inference on one 128 m square.
Compare endpoint scores on the chip grid, grouping 8 × 8 native cells into
4 m blocks. Require all samples valid at both endpoints. Flag a Google
signal for a mean score crossing from ≤0.3 to ≥0.7 or vice versa. Flag MCI
when any pixel has class 2. Report shared and source-only counts and the
total comparable blocks. These heuristic thresholds have no local accuracy
calibration. Dates, alignment and model behavior differ. Missing endpoints
withhold comparison and failure in one branch preserves the other.

PostgreSQL retains the approved snapshot and compact summaries. Per-run
buildings/run.json, masks, display PNGs, presence rasters and optional MCI
artifacts stay local. The presence viewer uses annual keys and is restricted
to building runs. The pilot cache under outputs/building-pilot is optional.

### Presence comparisons

The shared workspace exposes a conversation slot to trusted change views
in frontend/src/features/map/changeViews.tsx. The building view supplies
periods, legend, controls and evidence inspection. Display options and
selected rank use the existing versioned map save. Settings open closed.
The cell inspector is transient. A different area clears the active viewer.
The original run and approvals remain available independently.

GET /api/chats/{chat}/analyses/{run}/changes requires chronological start
and end years. The server checks ownership and the saved run, validates
the 4 m projected grid, and checks SHA-256 fingerprints for new products.
Existing full-coverage observations have no original fingerprints. Legacy
partial observations are withheld. New runs mark cells touched by invalid
native samples unsupported. The comparison excludes a one-cell perimeter
to avoid partial edges. Grid percentages use cell centres inside the AOI.
A valid cell is not a verified building footprint. Do not infer event dates,
construction, demolition, or positional accuracy from a score difference.

The API calculates common-cell means, later minus earlier scores and
study-grid shares before projecting an RGBA overlay to Web Mercator.
With lat and lon it returns a cell reading. The display cutoff changes
shares and optional exploratory groups, never the original scores.
The visible flag bits are missing, below filter, decrease and increase.
At a zero cutoff exact zeros stay neutral. Hotspots use four-neighbour
connectivity, at least four cells and rank by projected cell area. Missing
cells are outside each polygon, so within-group coverage is 100% by
definition. More than 60,000 class boundary transitions withholds grouping.
These defaults have no independent calibration.

Views are derived on demand from retained files. The audit event stores
a reference, algorithm version, area version, analysis run, input digests,
cutoff and computed summaries. A region citation resolves in its own chat
against that saved event without Ollama or re-running imagery acquisition.
Display changes discard obsolete responses but cannot interrupt an already
running server calculation. No external geocoder or extra tile provider.
