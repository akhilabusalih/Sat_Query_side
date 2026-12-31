# SatQuery Architecture Specification v1.0

**Working overview · 31 December 2026 · Specification work paused**

The baseline is commit `3845226`. The sections below describe the target, not a claim that Phase 3 is complete. The first implementation checks are in [historical workflow tests](../../tests/test_historical.py) and [assistant audit tests](../../tests/test_language.py).

## First user outcome

A user draws a study area, asks for an annual comparison of vegetation greenness from 2021 through 2025, reviews the exact inputs and approves one plan. SatQuery shows usable observations, gaps and supported differences on the map. Reopening the chat restores those layers and their evidence without another search, inference or analysis.

The first implementation uses a manually selected workflow. Natural-language selection comes after the same operation works with Qwen offline. A question about roads can reuse the boundary, but must pass a separate imagery check.

## Starting point

| Working area | At the baseline | Phase 3 change |
| --- | --- | --- |
| [React workspace](../../frontend/src/app/App.tsx) | Chat and map share the screen. The browser holds geometry and can insert coordinates into text. | Submit confirmed geometry separately, persist versions and restore results by ID. |
| [FastAPI chat](../../src/satquery/server/chat.py) | Streams local Qwen text and explicitly disclaims tool access. | Preserve ordinary chat. Use separate plan and run actions for authorized analysis. |
| [PostgreSQL](../../src/satquery/server/migrations/versions/001_chat.py) | Conversation JSONB, message pairs, model runs and append-only events. | Add analysis records independently of model generation. |
| [GeoLens](../../app.py) | Streamlit calls historical NDVI and uploaded-image MCI workflows. | Adapt the existing Python modules behind registered capabilities. Keep Streamlit and CLI regression tests. |

See the [application baseline](../architecture.md) for startup and earlier UI decisions. This specification governs Phase 3 where earlier proposals differ.

## System boundaries

```mermaid
flowchart TD
  UI["React • chat, voice, map"] --> API["FastAPI • actor and request checks"]
  API --> C["Controller • context, approvals, recovery"]
  C --> P["Planner • templates and capability registry"]
  P -. "optional interpretation" .-> Q["Local Qwen"]
  Q -. "structured proposal" .-> P
  P --> V["Backend policy and scientific checks"]
  V --> C
  C -->|"approved snapshot"| E["Bounded executor"]
  E --> T["Trusted tools • acquisition, NDVI, MCI"]
  T --> R["Validate outputs and record provenance"]
  R -->|"outcome"| C
  C <--> DB["PostgreSQL • context, plans, runs, events"]
  R --> F["Local files • imagery and evidence"]
  F --> A["Authorized artifact access"]
  DB --> A
  A --> UI
```

Use one modular Python application, one local PostgreSQL server and local files. Keep FastAPI responsive during heavy work. An executor can run in a dedicated worker without splitting the application into network services. React renders approved result types. Whisper only creates editable drafts. A microphone action never approves an analysis.

## Decision authority

| Decision | Authority and boundary |
| --- | --- |
| What did the user ask? | Qwen may extract objectives and references. Validate years against the request or confirmed context. Ask when meaning is ambiguous. |
| Which place and dates? | A location service can suggest matches. The user confirms the precise geometry, time mode and scope. A map viewport is never an analysis boundary. |
| Which operations? | The planner prefers a tested template. A trusted registry supplies eligible operations. The backend rejects unregistered names and incompatible inputs. |
| What may run? | The user approves the displayed plan. Backend policy enforces permissions, versions, resource limits and scientific prerequisites. |
| What happened? | Tools produce measurements. Validators decide which comparisons are usable. The controller can retry within approved limits or return for clarification. |
| What may be said? | A deterministic summary is always available for a validated result. Qwen can explain supported claims with evidence IDs. The renderer controls displayed units, scales and missing data. |

Start with one controller and ordinary Python modules. Later, supervisor, geospatial, planning and evidence roles may share one Qwen instance when they need distinct decisions. Record their observable inputs, actions and outcomes. Reserve multi-agent claims for demonstrated coordination between independent decision makers.

## Request routing

| Example | Action |
| --- | --- |
| “What does NDVI measure?” | Explain directly. No acquisition. |
| “Use a different map palette.” | Update presentation only. Keep numeric values, legend and units consistent. |
| “Show the previous comparison.” | Load the selected saved run and check artifact availability. |
| “Compare greenness here.” | Resolve “here” to the confirmed area. Clarify missing years and annual versus endpoint comparison. Propose a template. |
| “Why did it decrease?” | Check evidence for the stated decrease. Identify unknown causes and avoid causal claims. |
| “Show the change in 3D.” | Check elevation, renderer and spatial compatibility. Preserve a usable 2D result if 3D is unavailable. |

## State ownership

- **Conversation** is mutable. The backend owns the active area reference, dates, map view, visible layers and pending plan. A new unsent draft may stay local until a chat exists. Existing browser geometry requires explicit review before becoming a confirmed server record.
- **Execution** uses an immutable copy of the approved inputs. A boundary edit creates a new revision and invalidates dependent pending approvals. A running job retains its original revision. Its result remains available under that revision and cannot replace the new active map automatically.
- **Evidence** is retained by run and artifact ID. Derived images, masks and statistics link to their parents. A missing file produces an unavailable state, never a silent recomputation.
- **History** records messages and operational events separately. Give Qwen only relevant facts and shortlisted operations. Do not include private reasoning, credentials, raw audio, full imagery or arbitrary paths.

## Constraints and deferred decisions

Keep local single-user operation and loopback inference. Online map tiles can disclose the viewport. An approved satellite search can disclose search bounds and dates. Show the provider and outbound data before approval. Do not send chat history to imagery providers. No paid provider or remote model is enabled by this design.

Use PostgreSQL JSONB for initial context and Python geometry checks. Evaluate PostGIS when database spatial queries warrant it. Defer Redis, vector retrieval, a plugin marketplace, dynamic frontend loading, external agent frameworks, MCP and Rust until measured needs justify them. The current 16 GB RAM and 4 GB VRAM laptop is the initial test target, not a guarantee of capacity.
