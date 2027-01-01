# SatQuery AI (GeoLens) — Repository Instructions

## Project purpose

SatQuery AI is an academic project inspired by the Smart India Hackathon SatQuery problem. The goal is an extensible geospatial analysis platform where people can ask questions about satellite imagery and geographic data in natural language. GeoLens is the current working prototype. Vegetation and infrastructure change detection are the first demonstrations of a broader platform.

Act as a critical technical collaborator: inspect the implementation before making assumptions, challenge unsupported claims, and prefer maintainable, reproducible solutions over unnecessary complexity.

## Product direction for future conversations

This section records the owner's intent from the master blueprint, the conversation history discussion and the December 2026 project memory and architecture notes. Use it as context when a new chat starts. The architecture and entry points below describe the current build. Treat proposed designs as discussion material and wait for an explicit implementation request before changing the project.

### Established goals

- Start with the user's question in one conversation alongside an interactive globe or map. Let the user select or confirm a region, provide imagery when needed and see the relevant maps, comparisons, charts and evidence. The system should determine which capabilities fit the question. Today GeoLens asks the user to choose one of two workflows first.
- Keep the first release local and single-user. Support multiple independent chats that survive restarts. Reopening a chat should restore its messages, confirmed area of interest (AOI), dates, map position, active layers and saved results without rerunning analysis. Use structured context and prior run IDs for follow-ups. Accounts, authentication and multi-user permissions come later.
- Keep conversation history, execution records and operational audit events linked by stable IDs. The teacher requested traceability for reviewing possible misuse. Record requests, validated parameters, datasets, tool and model versions, timestamps, outcomes, errors, blocked or cancelled actions, exports and artifact references. Protect audit records from ordinary modification. Exclude secrets and private model reasoning. A local actor ID establishes what happened on the installation. Identifying a person requires authentication.
- Use specialized agents for tasks such as acquisition, preprocessing, analysis, validation, visualization and reporting. One deterministic orchestrator can coordinate these workers in a modular application. A skill defines a procedure and scientific checks, a tool performs an operation, and a plugin packages capabilities. Use a trusted registry with typed inputs and outputs, versions, dependencies, permissions and resource limits.
- Limit LLM use to interpreting questions, clarifying ambiguity and explaining verified evidence. Use rules or templates where sufficient. The backend validates plans, executes approved operations and supplies measurements. Tie each factual claim to its run and evidence. Show missing observations, uncertainty and unsupported branches explicitly.

### Intended user experience

For “Compare vegetation loss and infrastructure growth in Aluva between 2020 and 2025,” confirm the boundary, distinguish greenness from vegetation area and clarify endpoint comparison versus annual trend. Check suitable imagery for each branch. Present the plan for approval. If only NDVI is supported, offer a greenness comparison and explain what the other requests require. For “What about roads in the same area?” reuse the confirmed boundary and check the new imagery requirements. Preserve earlier results and invalidate dependent state when inputs change.

### Proposals and open decisions

- The leading storage proposal is one PostgreSQL server with PostGIS and JSONB, plus local files for imagery, weights and generated artifacts. Link files by ID, path, checksum and provenance. Share source imagery across runs and distinguish temporary caches from retained evidence. SQLite remains an option. Redis, object storage and vector search are optional later additions.
- Keep Python for existing scientific libraries, inference and integration. Profile retrieval, preprocessing, inference, rendering, memory and data transfers before considering Rust for measured bottlenecks. Prioritize bounded execution and resource scheduling on the development laptop.
- The exact frontend, globe library, agent boundaries, plugin API, storage choice, retention rules, imagery access, thresholds, evaluation targets and SIH deliverables remain open. Gemini is an optional API candidate. CKCD is a research option for semantic transitions that requires independent evaluation before adoption.

## Project discussion log

### 01 — Extension-first vision

- The owner wants SatQuery to be an AI agent for orchestrating geospatial tools. Every user-facing capability should be available as an extension, including the existing vegetation and infrastructure workflows. A new chat should start from the question and the available capabilities.
- The academic contribution is how the agent selects, combines and checks tools, then explains the evidence on a map. Credit Change-Agent MCI as an upstream pretrained model. The team evaluated the installed checkpoint and integrated it locally. The SIH inspiration is established. Confirm the official problem statement, deliverables and evaluation criteria before fixing scope. Peer projects cite SIH26167.
- Treat the master blueprint, project memory, architecture notes and conversation-history discussion as design context. This log records later clarifications. Keep proposed features distinct from verified behavior and ask for explicit implementation approval.

### 02 — How the agent should use extensions

- An **extension** packages a capability for discovery through a trusted registry. A **skill** describes when to use it, required inputs, scientific rules, checks and interpretation limits. A **tool** performs a concrete operation. A **model** can be one dependency of a tool. A **workflow** connects compatible steps.
- Each extension should declare its supported questions, input and output schemas, version, dependencies, permissions, resource needs, quality checks and available visualizations. Use the same contract for built-in and future extensions. Start with trusted local packages. The packaging format and integration protocol remain open.
- The agent should read the question and confirmed context, identify relevant skills, check prerequisites, ask focused questions and present a plan for approval. The backend should validate the selection against registered capabilities, coordinate specialized workers and record each attempt. Keep execution bounded and cancellable. Reject arbitrary code and unregistered tool calls.
- Use one deterministic orchestrator with specialized workers for location, acquisition, preprocessing, analysis, validation, visualization and reporting. A simple question may need one predefined workflow. A mixed question may need several branches. Keep valid partial results and explain blocked branches. Record why a retry or replan happened. Ask before changing dates, provider, cost or scope.
- Return a direct answer with the relevant highlighted changes, before/after images, overlays, legends, charts, actual observation dates, coverage, limitations and evidence links. Use registered display components. Keep predictions, measurements, user assertions and interpretation identifiable.
- A proposed demonstration of extensibility is to register a new capability, ask for it in ordinary language and show the agent finding and executing it without editing the core router. Compare with a fixed workflow using task completion, recovery, unnecessary calls, latency, memory, scientific accuracy and effort to add the capability.

### 03 — Chat, map and timeline

- Aim for a single workspace with chat on one side and an interactive map or globe on the other. The owner wants familiar map navigation, place search and follow-ups. The frontend and map library are open choices. Use basemaps for navigation and separately sourced, licensed imagery for analysis.
- Let users draw a rectangle or polygon, or type a place such as Alappuzha. Resolve names through a geocoder or boundary source, show alternatives such as town versus district and zoom to the selected place. Nominatim is a candidate. A search bounding box frames the view. Confirm the exact analysis boundary before fetching imagery. Keep the current 25 km² limit as an initial policy.
- Keep the confirmed area fixed across dates. Search by area, time, sensor, resolution and quality. Show available acquisitions and missing periods. Clarify endpoints versus annual comparisons. Retrieve relevant windows, verify alignment and common coverage, and record actual acquisition dates separately from requested dates. Preserve gaps and avoid implying an exact event date.
- For larger high-resolution areas, a proposed infrastructure workflow uses matching overlapping 256 × 256 tiles on a common grid, then stitches predictions and clips to the selected area. At LEVIR-MCI's 0.5 m pixel spacing each tile covers 128 × 128 m. Check registration, edge effects and overlap before using this approach. Keep ungeoreferenced uploads in pixel coordinates.
- A timeline slider could display the source images and change layers for each interval. Reuse the confirmed area for “What about roads here?” and recheck imagery suitability. For “What about 2024?” clarify which date changes. Invalidate stale plans and retain the earlier conversation and evidence.

### 04 — Initial and future capabilities

- **Vegetation greenness** uses Sentinel-2 red and near-infrared reflectance, scene classification masks and NDVI. The existing historical runner supports two to five annual observations. A 2020–2025 annual request spans six years. Offer an explicit endpoint workflow or ask for a shorter range. Vegetation cover, hectares lost and tree counts need independently validated methods.
- **Infrastructure change** uses aligned, suitable RGB pairs. MCI predicts background, road change and building change. It has no car or parked-vehicle class. A road can be present in both images and have no predicted change. Construction, removal and widening require directional evidence, such as validated road footprints for each date.
- **Automatic infrastructure imagery** remains conditional. The checked open sources did not establish a suitable Alappuzha 2023–2025 pair. Sentinel-2's 10 m bands cannot supply the detail needed for this MCI use. Planet SkySat is a candidate pending archive coverage, access, licensing and cost checks. Offer aligned uploads when suitable imagery is unavailable. A proposed pilot uses one small area with three verified dates.
- **3D visualization** is the owner's example of a future extension. A website reportedly creates a 3D model from a position. Its identity, API, terms, coverage and output provenance are unknown. Check these with the owner before integration. Use confirmed coordinates and label the 3D source and date. A generated scene alone cannot establish historical change.
- Example request for a future demo: “What changed in this part of Alappuzha from 2020 to 2025? Highlight the changes and show the area in 3D.” Resolve the metric and dates, check imagery per branch, display supported layers and explain missing evidence.
- Future skills may cover water, floods, terrain, spatial statistics, land-cover transitions and exports. CKCD remains a research candidate. Check licensing, weights, resolution, memory and independent accuracy before adopting any model.

### 05 — History and accountability

- Start with one local workspace and independent conversations. Save the originating message, confirmed area, dates, map camera, layers, selected artifacts, plan and run IDs. Reopen prior results after restart without recomputation. Supply only relevant structured context to the LLM.
- Keep operational history linked to conversations, including rejected requests, tool failures, cancellations, exports and source references. Protect audit records from ordinary edits. The teacher requested this history to investigate misuse. A fixed local actor identifies the installation. Individual attribution requires later authentication.
- PostgreSQL with PostGIS and JSONB plus local files is the leading proposal. SQLite remains an option. Keep durable evidence distinct from disposable caches. Retention, deletion, access controls and backup policy still need agreement.

### 06 — Local verification and performance

- The December 2026 Windows run used the project virtual environment, Python 3.14.5, PyTorch 2.14.1+cpu and Ollama with `GEOLENS_OLLAMA_MODEL=qwen3.5:4b`. All 73 unit tests passed. The independent live compatibility run passed 11 of 13 cases. Mixed vegetation/construction and vegetation-cover requests failed evidence validation. Recheck before relying on those results.
- The laptop has an i5-12500H, 16 GB RAM and RTX 3050 with 4 GB VRAM. Sampled peaks across verification were 13.05 GiB RAM and 2,802 MiB VRAM. Keep MCI on CPU and schedule heavy inference to avoid GPU contention. The application loads MCI directly through PyTorch. Ollama serves the language model over loopback HTTP.
- The Alappuzha 2021–2025 run produced four usable years and 37,316 common-valid pixels. The only 2022 candidate failed coverage. Longer GDAL timeouts and serialized reads helped recover truncated downloads. See `outputs/geolens/historical/run-20261221T113039086468Z-4794be84d3/run.json`. The assistant audit incorrectly said success for this partial result.
- The original house demo used one predefined pair in both CLI and UI tests. The model processed supplied pixels. The identical-image control returned no change. A synthetic strip produced road predictions and some false building predictions. A real labelled road example, `test_001639.png`, reached 88.36% road IoU. Use the full test split for benchmark claims.
- The verified LEVIR-MCI ZIP and extracted dataset are local under `datasets/LEVIR-MCI/`. The installed checkpoint is `weights/MCI_model.pth`; the pinned upstream code and auxiliary weights are under `.cache/upstream/change-agent/`. These paths and generated results are ignored by Git.
- The full 1,929-pair LEVIR-MCI test used 126,418,944 pixels. Reference values were 0, 128 and 255 for background, road and building. The color masks used yellow for roads despite the dataset README describing blue. Both mask versions agreed pixel for pixel. The model flagged some change in 95 of 953 unchanged pairs.

| LEVIR-MCI test class | Pixel precision | Recall | F1 | IoU |
| --- | ---: | ---: | ---: | ---: |
| Road change | 90.96% | 86.36% | 88.60% | 79.54% |
| Building change | 90.65% | 89.57% | 90.11% | 82.00% |

- These are pooled pixel metrics for this benchmark. Local geographical accuracy remains unverified. See `outputs/verification/levir-mci-test/metrics.json`, `test_pairs.csv` in the same folder and `outputs/verification/evaluate_levir_test.py`.
- The six-thread CPU evaluation took 571.3 seconds including file reads, label checks, preprocessing, inference and scoring. Profile each stage on cold and warm caches before moving code to Rust. Test bounded batching, windowed reads and reuse first. Tile preparation and stitching are possible Rust candidates if profiling identifies bottlenecks. A language change alone does not improve algorithmic complexity.

### 07 — Lessons from other SIH projects

- The review covered supplied exports and public source. The external projects were not executed. [Ayushnot41](https://github.com/Ayushnot41/Satquery-Ai) illustrates specialized workers, place search and execution traces. Its reviewed paths include demo imagery, coordinate-derived spectral values and a Siamese inference path without trained weight loading.
- [krishpr07](https://github.com/krishpr07/SatQuery-AI) illustrates chat-driven tool selection. Its change tool uses structural similarity and its benchmark script prints fixed scores. [satquery-banana](https://github.com/Anindya-Dev/satquery-banana) illustrates geocoding, catalogue search and raster windows. Its mock fallback and undated previews require caution.
- For SatQuery, connect place search to the existing Earth Search workflow and show the actual observations behind every result. Keep demo fixtures clearly labelled and never substitute them for missing imagery or failed analysis.

## Working rules

- Read the relevant source, tests, and documentation before changing behavior. Check Git status and preserve unrelated and uncommitted work.
- Do not install dependencies, download models or datasets, run destructive commands, or commit/push changes without the user's approval.
- Make small, focused changes. Preserve existing working workflows unless an agreed requirement changes them.
- Never fabricate test results, model performance, imagery provenance, or implementation details. Distinguish code inspection, reported historical results, and newly executed verification.
- Preserve local-only defaults for the LLM and Streamlit server. Do not introduce paid APIs, credentials, remote LLM services, or heavyweight frameworks without agreement.
- Keep weights, upstream checkouts, generated outputs, data caches, virtual environments, and secrets out of Git. Do not redistribute samples with unresolved permissions.

## Current architecture and entry points

The current UI exposes exactly two workflows: Buildings and infrastructure (uploaded RGB image pair) and Vegetation history (historical Sentinel-2 NDVI). They have different imagery requirements and must not be treated as interchangeable.

| Path | Responsibility |
| --- | --- |
| `app.py` | Streamlit UI, map interaction, session state, explicit run actions, results |
| `src/satquery/change_agent.py` | Pinned Change-Agent MCI model loading, inference, masks, caption, provenance |
| `src/satquery/geolens.py` | Bounded uploads, explicit RGB preparation, unique run directories, result validation |
| `src/satquery/infrastructure.py` | Uploaded-pair intent, dates, fingerprints, deterministic responses and audit |
| `src/satquery/historical.py` | AOI validation, Earth Search STAC, grids, raster caching, annual NDVI comparisons |
| `src/satquery/language.py` | Loopback Ollama, structured interpretation, validated tool plans, execution, evidence-bound answers |
| `src/satquery/vegetation.py` | Prepared two-date reflectance/NDVI processing and shared numerical/rendering helpers |
| `configs/` | Example and pinned real two-date vegetation configurations |
| `scripts/` | Environment/LLM checks, preparation scripts and CLI entry points |
| `tests/` | Unittest regression tests; add focused tests with behavior changes |

The prepared two-date vegetation comparison remains supported through `scripts/run_vegetation_comparison.py`, even though it is no longer a separate UI mode. Historical CLI entry point: `scripts/run_historical_demo.py`. MCI CLI entry point: `scripts/run_change_agent.py`.

Read `README.md`, `docs/PROJECT_STATUS.md`, `docs/v1-scope.md`, `docs/model-feasibility.md`, and `docs/vegetation-analysis.md` as context, not proof that each capability currently works.

## Environment and verification

Use the project-local Python environment. The earlier macOS ARM64/Python 3.11 baseline and the Windows run above are historical results. Verify the actual interpreter and dependencies. The Windows import and patch line endings were addressed locally. The preparation shell script still uses POSIX commands.

From the repository root, on Windows PowerShell:

```powershell
.\.venv\Scripts\python.exe scripts/check_environment.py
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
.\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8501
```

On macOS/Linux, use `.venv/bin/python` instead. Direct dependencies are documented in `requirements.in`. The default local model is `qwen3:8b` via Ollama; `scripts/check_llm.py` makes real local structured-output requests and requires a running service/model. The preparation scripts download or write assets and must not be invoked without approval.

The 73 test definitions at the October 2026 baseline cover contracts, numerical fixtures, caching, state and language validation. Recount and rerun as the suite changes. Synthetic tests and successful inference are not evidence of geographical or ecological accuracy. When runtime checks cannot be performed, clearly state why.

## Scientific and model safeguards

- Keep LLM interpretation separate from numerical calculations and model inference. The LLM must not invent coordinates, dates, counts, imagery, measurements or unsupported findings.
- MCI requires a suitable, already aligned 256 x 256 RGB pair. Resizing is not registration or improved ground resolution. Never feed upsampled Sentinel-2 imagery into MCI to claim individual building or road changes.
- MCI class predictions and pixel fractions are not verified changes, object counts, area or accuracy. Its caption is a separate model output, not mask-derived evidence.
- Calculate NDVI from red and NIR surface reflectance with validated provider-specific scale/offset. Avoid double application of BOA offsets. Do not use ordinary RGB as NDVI input.
- Maintain CRS, affine grid, acquisition dates, quality masks and exact AOI provenance. Use appropriate continuous/categorical resampling. Distinguish common-valid, annual-valid and pair-valid populations.
- NDVI differences indicate changes in the index, not vegetation extent, tree counts, health, deforestation, cause or statistical significance. Preserve missing observations and withhold conclusions when coverage or numerical validity is insufficient.
- Use independent, licensed reference data for scientific evaluation. Report class-wise metrics and limitations rather than claiming model accuracy from demonstration images.

## Agentic design

The current system uses human-approved workflows. The historical planner executes NDVI and records unsupported intents. The uploaded-pair handler runs MCI separately. Streamlit session state holds the active conversation and map context, and run artifacts are saved locally.

For future work, use predefined workflows for simple requests and compose compatible steps for complex requests. Validate inputs, dependencies and evidence, bound retries, support cancellation and ask for approval before changing scope. Evaluate specialized workers against simpler workflows using task completion, recovery, unnecessary calls, latency, memory and scientific accuracy.

## Development priorities

1. Recheck the Windows baseline when changing behavior. Preserve both working analysis engines.
2. Address analytical reliability: final annual and pairwise coverage, empty overlap, status propagation, LLM-independent fallbacks, STAC pagination/candidate recovery, and cache provenance.
3. Establish scientific evaluation using appropriate independent data and explicit metrics.
4. Define extension contracts and connect the existing tools to a shared planner, persistent conversation history and map workspace. Add bounded adaptive planning and clarification.
5. Expand geographical capabilities only when suitable imagery, licensing, validation and academic requirements justify them.

Keep `README.md` and technical documentation aligned with actual behavior when changing public interfaces or supported capabilities.

## Ongoing project log

**Standing instruction for every SatQuery conversation** — Before finishing a turn, append new project updates at the very end of this file. Do this for discussions, research, reviews, experiments and implementation. The owner has authorized these log updates without a separate reminder. Implementation still requires an explicit request.

- Continue the numbering from the last entry. Use the date when known and a short topic heading. Keep earlier entries in order. If a finding or decision changes, append a correction that references the earlier entry.
- Record each meaningful action and what we learned in concise bullets. Capture the owner's intent, decisions and reasons, proposals still under discussion, files changed, checks performed, results, failures, blockers and open questions as applicable.
- Distinguish discussion, code inspection, reported evidence and newly executed verification. Link to relevant source files, run records or external references. Record the scope of any measurements.
- Keep entries focused on new information. Omit repeated material, routine tool output, credentials, private data and hidden reasoning. Skip an entry when a turn adds no project information.
- Read the latest entries when resuming the project. Use the newest explicit owner decision when it supersedes an earlier proposal. Preserve the history so a new chat can follow how the project evolved.

### 08 — Ongoing record across conversations

- The owner requested an append-only record of new ideas, discoveries, decisions, actions and lessons after each substantive discussion or work session. Entries 01–07 summarize the earlier discussions. Future updates continue here in chronological order.
- Added this standing instruction to `AGENTS.md` so future chats can maintain the record. This was a documentation update only.

### 09 — 2026-12-27 — Framework discussion

- Inspected `app.py` imports and `requirements.in` to confirm the Streamlit and Folium prototype. Proposed a Python orchestrator and extension registry first, then FastAPI, React with TypeScript and MapLibre GL JS for the shared workspace. Start with a saved, reopenable NDVI run and then integrate MCI through the same contract.
- Framework choices remain proposals. No application changes or runtime tests.

### 10 — 2026-12-27 — Chat-first delivery and hybrid backend

- The owner selected Python/FastAPI plus Rust for the backend and proposed starting with chat and history. Refines entry 09. Recommend building persistent chat and map restoration first alongside a minimal extension contract, then connecting NDVI and MCI. Select Rust operations by profiling and compare outputs and end-to-end timings.
- Inspected session state in `app.py` and run record handling in `historical.py`. Proposed PostgreSQL with PostGIS, JSONB and local artifacts. [Supabase Auth](https://supabase.com/docs/guides/auth) is a possible later account service. Database and auth choices remain open. No application changes or benchmarks.

### 11 — 2026-12-27 — Chat interface first

- Owner narrowed entries 09–10 to application foundation and chat. Start with the standalone chat interface, connect persistence and model later, and defer map and geospatial integration. Use /graphify after each task to keep the project map current.
- Queried the existing Graphify index. Proposed a React chat feature with a replaceable data source. Supabase could supply PostgreSQL and Auth together with PostGIS enabled later. Hosting and accounts remain undecided. Discussion only.

### 12 — 2026-12-27 — Adding Supabase Auth later

- Discussed keeping local PostgreSQL while adding [Supabase Auth](https://supabase.com/docs/guides/auth/jwts) independently. Proposed stable internal owner IDs, owner-scoped chat queries and a single FastAPI identity dependency. Explicitly assign existing chats during onboarding and preserve original audit actors.
- [Database migration](https://supabase.com/docs/guides/platform/migrating-to-supabase/postgres) remains optional. No provider decision or implementation.

### 13 — 2026-12-27 — Chat architecture and repository layout

- Owner chose local PostgreSQL now and Supabase later. This resolves the provider direction in entry 12. Database hosting migration remains separate from adding Auth.
- Recorded the target layout and delivery checks in [docs/architecture.md](docs/architecture.md). Use a React frontend and one FastAPI backend in `src/satquery/server/` to preserve existing Python entry points. Start with two independent in-memory chats. No scaffolding, installation or runtime changes.

### 14 — 2026-12-27 — Chat workspace design discussion

- Proposed a collapsible history sidebar, centered new-chat prompt and bottom composer during conversations. Create history entries on first send, preserve drafts and scroll position per chat, and label temporary sessions. Visual direction and behavior await owner feedback. No UI code.

### 15 — 2026-12-27 — Three welcome screen mockups

- Generated [left history](docs/mockups/chat-1.png), [recent chats below](docs/mockups/chat-2.png) and [right history](docs/mockups/chat-3.png) for comparison. The third shows a redundant empty state. Sample prompts and history are illustrative. No layout selected or UI implemented.

### 16 — 2026-12-27 — Blue globe theme pair

- Interpreted the owner's blue-black preference as the globe design. Created [dark](docs/mockups/chat-4-dark.png) and [light](docs/mockups/chat-4-light.png) welcome mockups with history consolidated on the left and a top-right theme switch. Static design review only.

### 17 — 2026-12-27 — Natural Earth and sunlight

- Owner liked iteration 4 and requested research before redesign. Keep the cropped horizon, replace the wireframe with a rotating natural-color Earth and add sunlight in both themes while limiting processing.
- Proposed a welcome-only [Three.js sphere with ocean highlights](https://threejs.org/docs/pages/MeshPhongMaterial.html), a [NASA composite](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/), fixed lighting, drag, pause and static fallback. Frame budget requires laptop testing.
- Calculated text contrast for navy/cyan and cool white/deep teal themes (16.39 and 13.83 to 1 for primary text). [Color psychology review](https://pubmed.ncbi.nlm.nih.gov/23808916/) supports caution about universal recommendations. Research only.

### 18 — 2026-12-27 — Hairline skills

- Installed project-local hairline-create and hairline-adopt from [Hairline](https://github.com/lucasmarkes/hairline/tree/034f4bf9902c6adcf3cf39d82f85e6010cb4e094/skills) with MIT notices. The line-only rules suit a stylized globe or orbital logo. Keep the textured Earth proposal for realistic reflections.
- Inspected helper scripts. Preview via look.mjs can install playwright-core into a cache, so check approval before running it. No preview, runtime package installation or performance test.

### 19 — 2026-12-27 — Resource-first welcome screen

- Owner prioritizes low resource use over optional rotation. Default to static globe artwork in both themes for the first build, following iteration 4. Defer the animation proposals in entries 17–18. No runtime costs were measured or application changes made.

### 20 — 2026-12-27 — Correction to 19, rotating wireframe Earth

- Owner wants rotation retained on the blue line-based globe from iteration 4 in both themes. Keep the cropped horizon and refine blue shades. Omit photorealistic textures, sunlight and reflections. Aim for low rendering cost and verify by profiling before claiming savings. Design clarification only.

### 21 — 2026-12-27 — Active conversation concept

- Proposed keeping the sidebar stable, stopping the welcome globe on first send, and anchoring the composer below a centered thread. Use right-aligned user bubbles, open assistant text, removable file previews and collapsible progress backed by real task events. Design discussion only.

### 22 — 2026-12-27 — Activity sidebar and local dictation

- Owner refined entry 21. Keep one short current status inline. More details opens a right sidebar for the selected response's actual task events. Exclude private reasoning. Owner wants local voice typing into an editable draft.
- Reviewed [SYSTRAN faster-whisper](https://github.com/SYSTRAN/faster-whisper) and [OpenAI Whisper](https://github.com/openai/whisper). Propose testing multilingual base on CPU INT8 with English, Malayalam and mixed place names. Project Python 3.14.5 has neither Whisper package nor CTranslate2. No installation, recordings or performance tests.

### 23 — 2026-12-27 — Active chat mockups

- Generated [inline status](docs/mockups/active-chat.png), [activity drawer](docs/mockups/active-details.png) and [voice recording](docs/mockups/active-voice.png) in dark mode. The generated composer omits the planned attachment control. All thumbnails and processing states are illustrative. No analysis, recording or implementation.

### 24 — 2026-12-27 — Compact live dictation

- Owner replaced entry 23's large waveform with [live transcript above a thin monochrome waveform](docs/mockups/live-dictation.png) inside the normal composer. Confirm should leave an editable draft. Static mockup only. Local partial transcription latency remains untested.

### 25 — 2026-12-27 — Design approved for build

- Owner approved the design through compact live dictation. Consolidated the decisions, five visual references, build sequence and checks in [docs/architecture.md](docs/architecture.md). Begin with independent temporary chats in both themes when the owner starts the build. Renderer and speech performance remain unverified. Documentation only.

### 26 — 2026-12-27 — Frontend foundation

- Owner authorized local npm dependencies. Added [React preview](frontend/src/app/App.tsx), Tailwind, Lucide, local CVA button, stylized Canvas globe with pause and drag, search and temporary chat drafts. README covers startup. No GeoLens changes, backend or model integration.
- Node 24 production build and two session tests passed. Sandbox dev server timed out in the browser. Verified two chats, theme switching and draft restoration via loopback production preview on port 4173. Globe resource use remains unmeasured.

### 27 — 2026-12-27 — Welcome screen visual refinement

- Reworked frontend App.tsx, style.css and Globe.tsx after the owner flagged the hard cutoff. Moved glow to the page, softened globe edges, added decorative dotted land and orbital detail, translucent controls and a responsive layout.
- Both frontend tests and production build passed. Verified the existing port 4173 preview at 1107 × 639 in light and dark themes without the inner scrollbar. No new dependencies. Rendering cost remains unmeasured.

### 28 — 2026-12-27 — Taste skills

- Installed both [Taste Skill](https://github.com/Leonxlnx/taste-skill) skills locally for Codex with npx. Verified design-taste-frontend and taste-copywriting manifests under .agents/skills and the new skills-lock.json. No UI changes.

### 29 — 2026-12-27 — Emil Kowalski skills

- Installed [emilkowalski/skills](https://github.com/emilkowalski/skills) with skills@latest for project-local Codex use. Verified all 17 lockfile entries have SKILL.md manifests under .agents/skills. No application changes.

### 30 — 2026-12-27 — React workspace redesign

- Applied Taste, Emil motion and manual Impeccable guidance to the React preview. Updated App.tsx, Globe.tsx and style.css. Recorded the atlas typography, motion and responsive choices in DESIGN.md. Cached decorative land samples, added Ctrl+K search and keyboard dismissal. No dependencies added.
- Production build and two frontend tests passed. Inspected dark desktop and light mobile layouts, long messages, keyboard focus and empty search in the production preview. Impeccable's native engine was unavailable in the sandbox. No automated accessibility certification or performance measurements.

### 31 — 2026-12-27 — Compact composer

- Replaced the two-row composer in App.tsx and style.css with a 54 px single-line bar, local file picker, mic and send. Updated session.ts to retain files per draft and message. Mic explains that dictation is pending. README updated.
- Production build and three frontend tests passed. Checked the welcome screen, prompt insertion, send and voice notice in the browser. File selection through the native dialog was not exercised.

### 32 — 2026-12-27 — Orbiting satellites and station

- Replaced the static dot in Globe.tsx with two opposing SVG satellite passes and a larger station on separate 24, 31 and 47 second loops. Updated style.css for both themes. The icons are decorative. Shared pause, hidden-tab handling and reduced motion apply.
- Production build and three existing session tests passed. Observed motion in the browser and checked pause and resume and both themes. Resource use was not benchmarked.

### 33 — 2026-12-28 — Ollama connection and UI logging

- Owner requested brainstorming before integration and wants a dedicated log folder covering UI activity too. Proposed correlated JSON Lines files for UI, API and model events, separate PostgreSQL conversation history and protected audit events. Event scope and retention remain open.
- Inspected frontend/src/app/App.tsx and frontend/src/features/chat/session.ts. Send updates in-memory state. Keep src/satquery/language.py structured analysis separate from planned FastAPI chat streaming. Local ollama list confirmed qwen3.5:4b (3.3 GB) outside the sandbox. No generation test, downloads or application changes.

### 34 — 2026-12-28 — Dictation, attachments and Qwen

- Owner confirmed Qwen as primary chat model and Whisper for speech-to-text only. Proposed one editable composer, temporary audio, validated local attachments linked by ID and explicit Send. Route files by task and log processing outcomes without duplicating content.
- Inspected App.tsx, docs/architecture.md and geolens.py. Files remain browser-local and mic shows a notice. The project environment lacks whisper, faster_whisper and ctranslate2. No installation, inference or application edits.
- Entry 33 Graphify refresh reported worker failures. Existing index queries still work, freshness unverified.

### 35 — 2026-12-28 — Multilingual Whisper selection

- Owner requires a multilingual large-family checkpoint and reproducible teammate setup. Compared [OpenAI Whisper](https://github.com/openai/whisper#available-models-and-languages) large-v3 and turbo. Recommend turbo for dictation pending owner selection and local Malayalam testing. Both reference VRAM estimates exceed 4 GB.
- Found existing weights/whisper/base.pt and untracked scripts/prepare_whisper.py targeting Base only. Propose sharing a pinned downloader with checksum verification while keeping weights ignored. No downloads or inference.

### 36 — 2026-12-28 — Medium versus Turbo on 4 GB VRAM

- Owner reopened Medium as a multilingual option. Verified RTX 3050 Laptop 4096 MiB and project PyTorch 2.14.1+cpu. [OpenAI estimates](https://github.com/openai/whisper#available-models-and-languages) exceed VRAM for both Medium and Turbo. Proposed testing [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper) Turbo CPU INT8 with Qwen resident. Model and runtime undecided. No downloads or benchmarks.

### 37 — 2026-12-28 — English-only memory tradeoff

- Owner explored English-only dictation. [OpenAI model table](https://github.com/openai/whisper#available-models-and-languages) lists the same parameter count for Medium and Medium.en and no Turbo.en. Consider Small multilingual to reduce memory while retaining Malayalam. No change to language requirements or runtime measurements.

### 38 — 2026-12-28 — Model residency between turns

- Owner explored sequential GPU use. Existing structured client requests five minutes of [Ollama residency](https://docs.ollama.com/faq) in src/satquery/language.py. Explicit unloading could reduce overlap but adds reload latency and each model still needs to fit. CPU dictation remains a candidate. No scheduling changes or timings.

### 39 — 2026-12-28 — English dictation across accents

- Owner superseded the multilingual requirement in entries 35–37. Prioritize English dictation across accents, especially Indian English. Recommend testing [Whisper small.en](https://github.com/openai/whisper#available-models-and-languages) locally on CPU with multiple speakers, Indian place names, dates and geospatial terms. Checkpoint choice remains open. No downloads or speech tests.

### 40 — 2026-12-28 — Small.en selected and downloaded

- Owner approved English Whisper Small.en for initial CPU testing across accents, especially Indian English. Retain Qwen for chat and avoid GPU swapping initially.
- Updated scripts/prepare_whisper.py and README.md. Downloaded [OpenAI checkpoint](https://github.com/openai/whisper/blob/main/whisper/__init__.py) to weights/whisper/small.en.pt (483,615,683 bytes, Git ignored). SHA-256 passed on download and reuse. Existing Base verified via --model base. PyTorch CPU loaded 479 tensors, all finite. Scripts-only Graphify snapshot includes downloader.
- No Whisper runtime installed or speech tested. Faster-Whisper INT8 would need a compatible CTranslate2 checkpoint. Microphone integration pending.

### 41 — 2026-12-28 — English voice test setup

- Owner approved installation and deferred voice testing. Installed openai-whisper 20250625, sounddevice 0.5.6 and psutil 7.2.2 in project Python 3.14.5. Added optional requirements-voice.txt and README instructions. pip check passed and Whisper loaded Small.en on CPU as English-only. No microphone access or inference.
- Later compare manually verified speech with transcripts for word errors, names and dates. Measure process RAM, CPU and cold versus warm timings. Direct audio arrays avoid the unavailable FFmpeg file decoder.

### 42 — 2026-12-28 — Streamlit Voice test page

- Added pages/1_Voice_test.py, src/satquery/voice_test.py, tests/test_voice_test.py and README guidance. Browser capture up to 60 s, CPU Small.en, editable reference, word error rate and repeated process measurements. No intentional audio or transcript files. Separate page preserves both analysis modes.
- All 76 tests passed. AppTest navigation succeeded. Synthetic Windows English speech (4.97 s) in a separate Python process took 3.17 s for imports/model setup and 1.62 s transcription, peak sampled RSS 1677 MiB, average CPU 33.2%, sampled peak 84.8%. No personal microphone or accent evaluation. Graphify page snapshot refreshed. Port 8501 sandbox connectivity failed, local port 8502 returned HTTP 200.

### 43 — 2026-12-28 — Kerala place-name recognition

- Owner reports good conversational English but errors on Kochi and Alappuzha. No recordings or measured error rates reviewed. Inspected src/satquery/voice_test.py and installed Whisper. Proposed same-audio comparison with a fixed regional initial_prompt, scoring place names separately and checking for false insertions. No application changes.

### 44 — 2026-12-28 — Same-recording Kerala comparison

- Updated pages/1_Voice_test.py, src/satquery/voice_test.py, tests/test_voice_test.py and README.md. A runs without hints and B uses a fixed 20-name prompt on identical audio. Show exact ordered listed-name recall, missed and extra names, word errors and paired performance. Reference edits rescore without inference.
- 77 tests passed. One synthetic Windows speech sample produced Al-Apaza and Qachi in A versus Alappuzha and Kochi in B. No personal accent evaluation. Refreshed Graphify page snapshot. Fresh local Streamlit port 8503 returned HTTP 200, preserving the existing session.

### 45 — 2026-12-28 — Owner voice result and geographic disambiguation

- Owner screenshot of one 9.90 s recording shows A heard Alapura and Pochi (0/2, 20% word error rate). B matched Alappuzha and Kochi (2/2, 0%). This is one personal trial.
- Discussed proposed Mode C after transcription. Suggest candidate places from a geographic name index, preserve the transcript and confirm ambiguous locations and boundaries. No application changes.

### 46 — 2026-12-28 — Intent errors and GPU attribution

- Owner reports compare/compile confusion and regional names including Trivandrum. Proposed separate checks for intent, aliases and confirmed geography. Clarify ambiguous wording before analysis.
- Confirmed voice_test.py uses CPU. Owner's 20% GPU observation does not identify Codex's model or VRAM needs. [ChatGPT dictation](https://help.openai.com/en/articles/12168547-voice-dictation-faq) and [RTX Voice filtering](https://www.nvidia.com/en-us/geforce/guides/nvidia-rtx-voice-setup-guide/) are distinct. No synchronized GPU benchmark or application changes.

### 47 — 2026-12-28 — Mode C selected

- Owner chose Mode C and set aside GPU investigation. Following the latest comparison, C means Small.en with regional names, geographic terminology and example phrases. This supersedes the Mode C label for separate geographic resolution in entry 45. Retain A/B as controls and check both compare and compile in context. Decision only, no application changes.

### 48 — 2026-12-28 — Global place vocabulary

- Owner wants worldwide coverage independent of the speaker's location. Current voice_test.py has a fixed 20-name list. Proposed a local [GeoNames](https://www.geonames.org/export/) place and alias index, short context-selected hints, global fallback and a separate confirmed boundary from a suitable source such as [geoBoundaries](https://www.geoboundaries.org/api).
- Evaluate unseen places, cross-border requests, aliases and compare/compile intent separately. Keep Mode C dynamic vocabulary distinct from shared location resolution. Discussion only, no data downloads or implementation.

### 49 — 2026-12-28 — Local multilingual trial

- Owner reopened multilingual testing. Verified existing Base checksum. Updated pages/1_Voice_test.py, src/satquery/voice_test.py, tests/test_voice_test.py and README.md for checkpoint switching, language selection, auto detection and Unicode word scoring. 78 tests passed. Local 8504 returned HTTP 200. Page graph refreshed.
- Windows synthetic Heera and Ravi (Indian English) and Zira (US English), one sentence with Alappuzha and Kochi. Exact mentions without hints Small.en 3/6, Base 1/6. With hints both 6/6. CPU hinted inference 1.56–1.60 s and 0.49–0.53 s respectively. Base auto detected Zira English. No real non-English or personal recording tested. No new downloads or changes to default model.

### 50 — 2026-12-28 — Multilingual feedback

- Owner reports poorer multilingual results. Confirmed the page offers Base multilingual and Small.en only. Multilingual Small remains untested. No transcript or score supplied for this trial. No changes to model selection.

### 51 — 2026-12-28 — Turbo-first comparison

- Owner prefers testing multilingual Large V3 Turbo first, then comparing smaller models on the same clips. Base feedback is specific to the owner's trial. Confirmed installed Whisper maps turbo to large-v3-turbo, missing locally. Snapshot showed 5.41 GiB available system RAM. Proposed isolated CPU run before Streamlit integration to measure load peak. Requested approval for the new checkpoint.

### 52 — 2026-12-28 — Turbo CPU benchmark after closing servers

- Owner approved download and requested process cleanup. Stopped SatQuery servers 8501–8504, left unrelated Blender helpers. Available RAM afterward 7.62 GiB. First download failed checksum. Ranged retry verified SHA-256 for weights/whisper/large-v3-turbo.pt. Updated downloader, voice page, tests, README and model switching to clear prior weights before loading. Refreshed page graph.
- Repeated entry 49 synthetic English sentence on CPU. Turbo matched 2/6 exact place mentions without hints and 4/6 with hints. Hinted inference 6.45–6.68 s with ~74% average CPU and ~3.5 GiB sampled process RSS. First load 6.56 s, first run peak 4.81 GiB. Auto detection on Zira English took 12.84 s including transcription. No human or non-English verification. Servers left stopped.

### 53 — 2026-12-28 — Turbo Streamlit check

- Started one local server on port 8501. Voice page HTTP 200 and health OK. Separate Streamlit AppTest with actual Turbo, English selected and synthetic Heera speech returned 1/2 names and 10% WER without hints, 2/2 and 0% with hints. No microphone recording. Server left running.

### 54 — 2026-12-28 — Voice test prompts

- Proposed manual dictation cases covering command pairs, unseen places, aliases, multilingual speech, dates, negation and controls without names. Check meaning separately from word errors and the fixed 20-name score. No new measurements.

### 55 — 2026-12-28 — Turbo field feedback and name verification

- Owner favors Turbo provisionally. Reported difficulty with Tiruchirappalli, Coimbatore, Chikmagalur, Thanjavur and especially Tirunelveli, plus some wording errors. Western Ghats worked. No raw transcripts reviewed.
- Confirmed none of these is in the current 20-name prompt or exact scorer. Proposed testing regional hints separately from post-transcription place lookup, preserving raw text and confirming uncertain candidates. No code or default changes.

### 56 — 2026-12-28 — Responsive location checks

- Owner prioritizes speed and favors general vocabulary with optional geographic verification. Proposed one transcription pass, immediately editable text and asynchronous indexed local lookup only for location requests. Confirm geography before analysis. Measure lookup latency separately from dictation. Current Voice test runs A and B sequentially. Discussion only.

### 57 — 2026-12-28 — RTX 3050 Turbo automatic language detection

- Installed isolated torch 2.14.1+cu130 in ignored .cache/voice-cu130. Added scripts/run_voice_gpu.py, device selection, GPU mixed precision, synchronized timings, peak tensor memory, single pass and cache release in the voice page and voice_test.py. Updated tests and README. Restarted one loopback server on 8501 with GPU defaults. HTTP 200, health OK, 79 tests passed, page Graphify snapshot refreshed.
- Same 5.92 s synthetic US English Zira clip, unprompted Turbo auto detection plus transcription. CUDA cold setup 6.44 s plus 1.40 s inference, warm 0.563–0.577 s (three runs) versus CPU warm 12.85 s. Peak PyTorch allocation 1594 MiB during inference, excluding driver overhead. Both produced Alapuzza and Cochi. Separate real CUDA Streamlit AppTest passed. No multilingual or user speech measured.

### 58 — 2026-12-28 — Turbo GPU direction and live dictation

- Owner prefers Turbo on NVIDIA GPU and asked about on-the-fly text. Current page transcribes finished recordings. Proposed overlapping audio windows and stable partial text following [Whisper-Streaming](https://arxiv.org/abs/2307.14743). Entry 57 timings exclude live buffering. Measure first words, revisions, final delay and GPU contention before committing latency targets. No implementation.

### 59 — 2026-12-28 — Prefer keeping both models loaded

- Owner prefers trying simultaneous residency before adding model swapping. Snapshot showed 2,016 MiB used and 1,947 MiB free with no Ollama model loaded. Joint peak usage and latency remain untested. No configuration changes.

### 60 — 2026-12-28 — Whisper storage cleanup

- Owner selected Turbo with NVIDIA and requested removal of superseded test weights. Verified hashes and deleted only base.pt and small.en.pt (628,878,490 bytes total). No Medium found. Verified Turbo SHA-256, CUDA tensor execution on RTX 3050 and Turbo as sole remaining weights/whisper file. Left other workflows, partial MCI downloads and optional model choices intact.

### 61 — 2026-12-28 — Next chat handoff

- Resume from entries 33–60. Use scripts/run_voice_gpu.py for the Streamlit Voice test. Only Turbo is installed. Entry 57 measured a 5.92 s synthetic English clip at 0.56–0.58 s warm on GPU, not live dictation. Qwen and Turbo joint residency remains untested.
- React remains a preview. Pending work includes live editable dictation with explicit Send, general vocabulary and asynchronous geographic verification, FastAPI logging, local PostgreSQL, Qwen streaming and attachments. Owner paused for a new chat. Confirm the next implementation task before edits.

### 62 — 2026-12-28 — Connecting the React preview

- Owner requested a walkthrough. Inspected frontend/src/app/App.tsx, frontend/src/features/chat/session.ts, language.py and voice_test.py. Proposed FastAPI text chat first, followed by streaming and Whisper transcription into editable drafts. Keep structured analysis separate.
- Local qwen3.5:4b manifest present. Ollama list could not connect on loopback. Project Python found Uvicorn but no FastAPI. No installation, application changes or inference tests.

### 63 — 2026-12-28 — Python message overhead and Rust

- Owner asked about growing prompts and response latency. Inspected language.py. Structured calls wait for complete JSON and the 2,000-character request limit excludes system prompts and schemas. Proposed bounded chat context, streaming ordinary replies and timing model stages before porting code.
- Project Python synthetic ASCII JSON dump, UTF-8 encode and load, median of five batches of 25 iterations per size. 2,080 / 20,674 / 103,314 / 1,033,014 bytes took 0.009 / 0.055 / 0.257 / 4.191 ms per iteration. Excludes HTTP, inference and UI. No Rust comparison or application changes.

### 64 — 2026-12-28 — Selective Rust acceleration

- Owner clarified entry 63 and the subsequent Rust API proposal. Keep Python/FastAPI for ordinary backend work. Consider Rust for measured bottlenecks such as repeated CPU-heavy loops or parsing. The goal is lower end-to-end latency. Compare algorithms, existing native operations, transfer costs and output equivalence before adopting a port. No new benchmark or implementation.

### 65 — 2026-12-28 — Storage plan and Supabase quotas

- Owner asked whether history warrants multiple databases. Retain entry 13 and docs/architecture.md. Recommend one local PostgreSQL database with separate chat, run, audit and artifact tables, local files for large evidence, disposable audio by default, PostGIS with maps and optional Supabase Auth later. Keep backups of database and retained files together. Retention policy still open.
- Checked [Free pricing](https://supabase.com/pricing) and [disk limits](https://supabase.com/docs/guides/platform/database-size). The 500 MB hosted quota does not apply to local PostgreSQL. Existing Alappuzha run ending 4794be84d3 contained 25 files totaling 2,068,834 bytes including 63,741-byte run.json. No database size benchmark. Windows service query denied, PostgreSQL availability unconfirmed. No installation or application edits.

### 66 — 2026-12-28 — Backend foundation and Windows readiness

- Owner approved backend Python packages and a local PostgreSQL setup if absent. No postgres.exe found on C: or D:, registered service or standard listener. Installed requirements-server.txt in .venv and Zonky PostgreSQL 18.7 binaries in ignored .cache/pgsql18. scripts/local_db.py manages the cluster on 127.0.0.1:55432 with SCRAM and restricted data/local-db permissions. Started server, verified app login and restart persistence, removed probe table. No chat schema yet.
- Added src/satquery/server health and status endpoints, Vite development proxy, README instructions and tests/test_server_status.py. Temporary Vite to API checks confirmed database login and model inventory. Servers for this check stopped. 79 baseline and 82 final Python tests passed, 3 frontend tests passed, Vite build and pip check passed.
- Corrects entry 62 connectivity diagnosis. Host Ollama 0.40.26 lists qwen3.5:4b. Default inference failed CUDA initialization. Six GPU layers timed out at 90 s. CPU-only 2048 context returned OK. No persistent model setting changed. Whisper Turbo checksum matched and isolated CUDA inference ran on synthetic silence. Live speech and joint residency untested.
- Next implement migrations, persistent owner-scoped chats and protected audit events, then streaming and dictation. Keep data/local-db out of Git and protect backups. Graphify first pass failed in worker pool, retried.

### 67 — 2026-12-28 — Qwen GPU log review

- Ollama server.log showed GPU discovery timeouts and CUDA shared object initialization failure after offloading 15/33 layers. Six layers offloaded on retry. No confirmed out-of-memory diagnosis. NVIDIA reported 1,950 MiB free of 4,096 MiB at later inspection. No configuration changes. Entry 66 Graphify retry also failed in the worker pool.

### 68 — 2026-12-28 — Released idle Whisper GPU memory

- Windows counters identified scripts/run_voice_gpu.py holding 1,841 MiB. Stopped only that test server after confirming no browser connection to port 8501. NVIDIA usage fell from 1,977 to 150 MiB with 3,813 MiB free on recheck. Ollama had no model loaded. This explains prior background VRAM use but does not establish the cause of entry 67. Qwen was not reloaded.

### 69 — 2026-12-28 — Prepare source checkpoint

- Owner requested staging and a suggested commit message before publishing. Updated .gitignore to exclude installed skills, Graphify output, local storage, credentials and generated artifacts. Retain project code, tests, docs, design mockups and dependency lockfiles. Git will not back up the local database, weights or run evidence. No commit or push requested at this stage.

### 70 — 2026-12-28 — Published source checkpoint

- Owner approved the message from entry 69 and publication. Committed 47 files as [98cf1c7](https://github.com/akhilabusalih/Sat_Query_side/commit/98cf1c70fe38294cb34bc7f98f45ee77303ea512) and pushed main to GitHub. The remote advanced from 2530621 to 98cf1c7. Local database contents, datasets, weights and generated evidence remain outside Git.

### 71 — 2026-12-29 — README quick start

- Reorganized README.md around a first GeoLens run on Windows or macOS/Linux. Separated the manual Alappuzha demo from MCI, Ollama, voice, React and backend setup. Added troubleshooting and restart instructions.
- Streamlit AppTest reached Run historical analysis after validating the default request. Checked local links, section anchors and git diff whitespace. No fresh installation, remote imagery retrieval or publication.

### 72 — 2026-12-30 — React model connection check

- Verified the microphone notice and AI offline label in frontend/src/app/App.tsx are static UI behavior. FastAPI exposes only health and status. The separate voice benchmark disables previous-text conditioning. No app-level speech gate or verified silence/noise rejection in React. No model execution or code changes.

### 73 — 2026-12-30 — Local chat, PostgreSQL and Whisper integration

- Owner approved Phase 2 and installation of webrtcvad-wheels and react-markdown. Tested both models together first. On this RTX 3050, Turbo used CUDA and Ollama reported 75% CPU / 25% GPU for Qwen with five requested GPU layers and 2,048 context. Concurrent warm requests took 0.58 s for one second of silence and 3.03 s for a short Qwen prompt. 992 MiB VRAM free afterward, not a peak measurement. This configuration succeeded after the earlier failures in 67.
- Added SQLAlchemy and Alembic history in src/satquery/server, local identity, run-linked audit events protected by a trigger, streaming, cancellation, CPU retry and bounded recent context. The initial migration rolled back on a JSON bind parsing error, corrected and applied. PostgreSQL and FastAPI started on loopback. Existing Vite server reached health and chats. Use one API worker. See README.md and docs/architecture.md.
- Connected React chat search, rename, archive, restore, Markdown replies, copy, regenerate, stop and activity. AudioWorklet supplies PCM to WebRTC VAD and Whisper Turbo with editable confirmation and explicit Send. Files remain preview-only. Audio stays in memory. A synthetic fan initially produced a stray word. Added active-frame energy variation and regression tests. Silence, white noise, synthetic fan and click returned empty on retest. Synthetic English mixed with fan transcribed correctly. Whisper used slower timing kernels when Triton was unavailable. No live human or Malayalam validation. Geographic correction is deferred.
- Verified 86 Python tests including isolated PostgreSQL and live Qwen, four frontend tests and Vite production build. Headless Chrome with a synthetic mic verified speech to draft, Send, reload, stop, cancel preserving draft, chat switching and archive/restore. Temporary database schemas removed by the tests. React and API remain separate from GeoLens analysis. No commit or push.
- Graphify CLI worker failure recovered with the installed Python module and GRAPHIFY_MAX_WORKERS=2. Verified the refreshed useVoice links to App.tsx and the API client.

### 74 — 2026-12-30 — Design Critique review

- Reviewed the shared SatQuery Design Critique conversation against App.tsx, useHistory.ts and style.css. Proposed one conversation that opens geographic selection and evidence panels as needed. Keep the lightweight welcome globe, reduce sidebar emphasis and separate brand colours from map legends.
- The offline label still names FastAPI and the dot stays cyan. Prioritize actionable service states and prompts matching actual chat capabilities. Voice is connected as of 73. NDVI measures greenness, not health. Typography, naming and layout changes remain proposals. No UI edits or runtime tests.

### 75 — 2026-12-30 — Globe reference before mockups

- Owner wants a rotating blue globe retained for dark and light redesign mockups and requested a preview link first. Reviewed demo pages and proposed [Aceternity GitHub Globe](https://ui.aceternity.com/components/github-globe) as a visual reference. Awaiting review before mockups. No implementation or profiling.

### 76 — Blue dotted globe welcome mockups

- Owner liked the Aceternity reference. Generated [dark](docs/mockups/chat-5-dark.png) and [light](docs/mockups/chat-5-light.png) static welcome concepts with an India-facing dotted globe, connection arcs, outlined New chat button and two-row composer. History and status are illustrative. No animation or frontend code changes.

### 77 — 2026-12-30 — Review of iteration 5

- Reviewed the supplied critique of both mockups. Proposed retaining the blue dotted globe with less glow and illustrative ground tracks, neutral light surfaces, focus-only composer accent and separate service indicators. Check actual viewport proportions before resizing. Keep shortcuts honest about available workflows.
- Suggested designing the transition from a Kochi question to a confirmed boundary and imagery availability check next. No design approved, UI changed or runtime tests performed.

### 78 — 2026-12-30 — Version 6 review mockups

- Generated and verified four static concepts in docs/mockups, [dark](docs/mockups/chat-6-dark.png), [light](docs/mockups/chat-6-light.png), [chat and services](docs/mockups/chat-6-status.png) and [Kochi boundary review](docs/mockups/chat-6-map.png). Smaller globe with satellite tracks and scan footprint, neutral composer and lighter palette. Service states, geography and boundary are illustrative. No frontend or animation implementation.

### 79 — 2026-12-30 — External review of Version 6

- Reviewer favoured retaining the welcome design and prioritizing the workflow after Send. Proposed Chat/Split/Map views, structured clarification, separate service states, theme-independent scientific layers and distinct explanation versus analysis actions.
- A sample rectangle in Ernakulam cannot support a Kochi-wide claim. Recommend showing scope, boundary source, area limit and method availability before confirmation. Checked historical.py (25 km² default) and App.tsx (archive access and empty-send disabling already present). Discussion only, no UI changes or usability tests.

### 80 — 2026-12-31 — Version 6 workspace and study areas

- Owner approved interactive selection, Leaflet, Turf area, local fonts and online OpenStreetMap tiles. Updated frontend dependencies, App, Globe, Services, useHistory and styles for both themes, decorative satellite tracks, service status and responsive Chat/Split/Map views. Updated README, DESIGN and docs/architecture.md.
- Added frontend/src/features/map/StudyMap.tsx and area.ts for local place shortcuts, coordinates, rectangle/polygon drawing, GeoJSON import, editing and explicit confirmation up to 25 km². Confirmed areas stay in this browser per chat. Add to draft copies coordinates for review. Tile requests disclose the viewed area. No automatic analysis, administrative boundary lookup or database storage for areas.
- Frontend build and all eight frontend tests passed including area.test.mjs. Browser checks covered desktop and phone layouts, both themes, drawing, confirmation, draft insertion and reload. Fixed lost Leaflet layout classes and checked tile visibility after resizing. Local API status checked. No new inference or scientific verification. Refreshed Graphify code index and verified StudyMap lookup.

### 81 — 2026-12-31 — Live dictation and composer review

- Compared the owner's screenshots and reviewer notes with entries 58, 61 and 73, useVoice.ts, App.tsx, style.css, server/voice.py and test_phase2.py. React requests a preview after four seconds and at least four seconds apart using up to ten seconds of audio. Each result replaces the previous preview and status. Finish waits for any preview before decoding the whole clip.
- Recommend Option B with a dedicated accumulating preview, distinct listening and finishing states, real full-width waveform and editable final draft. Test speech-triggered updates, stable wording, final latency with Qwen, background speech and geographic names. Review only, no application changes or new runtime measurements.

### 82 — 2026-12-31 — Version 6.1 Option B voice composer

- Implemented the requested voice upgrade in App.tsx, VoiceComposer.tsx, useVoice.ts, transcript.ts and style.css. Local waveform, matching and provisional words, elapsed time and limit warning, keyboard controls, cancellation, editable confirmation, undo and timed in-memory retry. Geographic verification remains deferred. Updated README and docs/architecture.md.
- Full-prefix previews use the existing local Whisper endpoint. Start after at least 1.6 seconds with amplitude variation, space by at least 1.8 seconds, pause on error or two consecutive requests over 2 seconds. Done cancels delivery and retries busy responses. Server inference already in progress can still finish. Preserved WebRTC and confidence checks. Fixed isolated clicks triggering previews over steady hum.
- Build, 12 frontend tests including transcript.test.mjs, three targeted Python checks and diff check passed. Opt-in database integration skipped. Refreshed Graphify code index and checked VoiceComposer lookup. Isolated Chrome checked dark desktop, light phone, editable insertion, undo, Escape, simulated failure and retry, busy response, recovery and stale preview cancellation.
- Local synthetic speech on RTX 3050 CUDA showed first text in 3.7 s and editable text 1.3 s after Done on a 12.2 s recording. Repeated looping speech produced a severely shortened final result. Added manual comparison for substantial shortening of agreed text. This cannot recover every omission.
- Varied 60 s synthetic browser run with a concurrent CPU-configured Qwen prompt showed first words at 3.2 s, final request 3.84 s and sampled total GPU memory up to 3647 MiB (42 samples). Previews paused after the 30.1 s request. Recording continued to the limit and retained the passage including some repeated fixture audio. No human microphone result yet. Noise filtering cannot identify the intended speaker.

### 83 — 2026-12-31 — Draft-aware dictation proposal

- Owner proposes showing existing typed text with live speech appended inline. With an empty draft, show the waveform and controls and skip preview requests until Done to reduce GPU work. Current App.tsx appends only after finalization and useVoice.ts schedules previews in both cases. Bounded overlapping previews remain an option for typed drafts. Discussion only, no application changes or measurements.

### 84 — 2026-12-31 — Hybrid dictation implemented

- Updated App.tsx, VoiceComposer.tsx, useVoice.ts, transcript.ts and style.css. Empty and whitespace-only drafts show waveform only. Done starts full transcription. At the one-minute limit an empty recording waits up to another minute for Done or Cancel. Typed drafts show text inline with overlapping six-second previews starting at 800 ms of eligible audio. Phrase matching skips uncertain joins. The full final pass remains editable. Retained server speech and confidence checks, slow-preview protection, retry, cancel and undo.
- Updated README and docs/architecture.md. Frontend build, 15 frontend tests including new transcript.test.mjs cases, three targeted Python checks and diff check passed. Opt-in database test skipped. Refreshed Graphify and verified stitch lookup.
- Chrome synthetic speech with local CUDA verified zero requests before Done on a blank draft, one request after Done, and no requests through a 60-second whitespace recording and cancellation. The short clip returned 2024 instead of intended 2025, so review remains important. Typed previews appeared in 1.86 and 2.69 s in two runs and continued through the last six-second window before the limit. One-minute final decode request took 3.43 s. Verified undo and typed prefix retention. No human speech or GPU power measurements.

### 85 — 2026-12-31 — Conversation navigation design discussion

- Reviewed screenshot references and the native .thread scrollbar and streaming follow behavior. Proposed a small horizontal mark per question, current-position highlight, hover and keyboard preview and click to jump. Created an isolated sample in .cache/chat-navigation.html for comparing left/right placement and themes. Script syntax checked. No application changes or design decision.

### 86 — 2026-12-31 — Left-side conversation navigation

- Owner favors the chat panel’s left edge to keep the map clear. Proposed hiding markers when idle, revealing on scroll, pointer proximity or keyboard focus, and using question-only previews in narrow Split layouts. Discussion only. The standalone prototype still shows idle marks.

### 87 — 2026-12-31 — Left-side conversation navigator

- Implemented ConversationNavigator.tsx, navigation.ts, App.tsx and style.css changes. Scrollable conversations have auto-hiding question bars, nearby marker expansion, hover and keyboard previews, jump highlighting and native scrolling with the thread scrollbar hidden. Split previews stay in the chat pane. Touch-first devices retain swipe scrolling. No new dependencies. The optional 21st search tool was unavailable.
- Updated README and DESIGN. Added navigation.test.mjs. All 17 frontend tests, production build and diff check passed. Chrome checks with synthetic conversations caught a parent ref timing issue, fixed before rechecking dark Chat and light Split, mouse and keyboard jumps, auto-hide, Map, empty and short chats, an 80-question chat with simulated incoming updates, and a 390 px viewport. No physical touchscreen test. Refreshed Graphify and verified the component lookup.

### 88 — 2026-12-31 — Stage local chat and map workspace checkpoint

- Staged 39 files on main including source, migration, tests, dependency manifests, documentation and six UI mockups. Verified both ignore files exclude local environments, weights, data, caches, dependencies and builds. No tracked ignored files or common credential pattern matches found. Staged whitespace check passed. No ignore changes, commit or push.

### 89 — 2026-12-31 — Published local AI chat, dictation and map workspace

- With owner approval, committed the 39 files from entry 88 using the agreed message and pushed [98e0893](https://github.com/akhilabusalih/Sat_Query_side/commit/98e089325802f70d2c5ac3bebd9a7234ba2dfaee) to GitHub main. Verified the remote branch matched the local commit after the push.
- This checkpoint includes FastAPI, PostgreSQL chat history, Ollama, hybrid Whisper dictation, the Version 6 workspace, browser-local study areas, conversation navigation, tests and documentation. Local weights, databases and generated artifacts remain outside Git. No new runtime tests during publication.

### 90 — 2026-12-31 — Phase 3 integration discussion

- Inspected React draft and map handling, FastAPI chat, PostgreSQL migration 001, app.py and the historical, language and infrastructure modules. Chat accepts text, the database already has conversation context JSONB, and the historical engine reconstructs rectangles from bounds. The existing planner executes historical analysis only. Streamlit runs MCI separately.
- Proposed persisting versioned areas and map state, linking approved analysis jobs and artifacts to chat turns, then delivering a replayable Sentinel-2 NDVI comparison before aligned image-pair uploads. Never replace a polygon with its enclosing rectangle silently. Decide initial geometry and date support with the owner. Discussion only, no application changes or runtime tests.

### 91 — 2026-12-31 — Adding a 3D landscape extension

- Owner asked whether new capabilities can be added independently. Proposed a 3D terrain extension that declares elevation data, confirmed geometry, permissions and resource requirements, supplies executable code and registers an interactive viewer if needed. A generic planner could reuse earlier analysis layers and report missing inputs. The current language.py executor is still historical-only. Discussion only.

### 92 — 2026-12-31 — Review of Phase 3 architecture feedback

- Reviewed the supplied critique against historical.py, language.py and migration 001. Recommend capability-level discovery, typed geospatial artifacts, trusted renderers and a manually approved NDVI workflow before dynamic planning. Keep the first registry small and defer a general extension SDK.
- Historical results distinguish partial and no-data outcomes but execute_tool_plan marks returned runs successful. Proposed separating execution from evidence completeness and testing polygon identity, restoration and bounded recovery. New viewer types may require a frontend build. Recommendations only, no application changes or runtime tests.

### 93 — 2026-12-31 — Phase 3 scope and status verification

- Reviewed the follow-up critique. Recommend a short v1 specification and one approved NDVI workflow from chat to map, followed by MCI to test extensibility and a third capability to test composition. Separate operational context, capability availability and controlled recovery from model conversation and graph execution. No implementation decision yet.
- Reproduced entry 92 with two isolated vegetation-only execute_tool_plan calls using test_language.FakeProvider and synthetic historical results. Both partial and no_data returned success in the tool and overall audit status. No imagery retrieval, live model or application edits.

### 94 — 2026-12-31 — Phase 3 design convergence

- Reviewed the latest feedback. Recommend freezing high-level direction, capturing approved inputs in immutable run snapshots and separately reporting execution, observation completeness, comparison validity and limitations. Test boundary edits during execution and withhold comparisons lacking usable overlap.
- Proposed four short specification documents, trusted local extensions, checks at every milestone and a three-way evaluation of fixed workflows, direct tool selection and controlled planning under common execution safeguards. Discussion only. No specification or application changes and no new experiments.

### 95 — 2026-12-31 — Phase 3.1 begins with registered NDVI and evidence status

- Owner paused the four-document specification and requested implementation. Kept [one working overview](docs/architecture/01-architecture.md), checked all seven links and linked it from docs/architecture.md.
- Added workflows.py and evidence.py. Streamlit, the historical CLI and interpreted plans resolve a trusted annual NDVI workflow with request revalidation. Fixed entry 93's status propagation in language.py. Historical records separate execution, availability, common-pixel trend suitability and limitations. Added final annual NDVI coverage check and withheld zero-overlap differences. Updated README, CLI and Streamlit summaries.
- Python unittest discovery ran 89 tests, 88 passed and the opt-in PostgreSQL test skipped. New offline tests cover unknown and changed plans, real processing with synthetic imagery without Qwen, disjoint coverage, invalid annual pixels and saved partial/no-data audit results. Checked CLI help and Git whitespace. Refreshed Graphify and verified AnnualWorkflow. No live acquisition, model inference or geographic accuracy test.
- This is an initial implementation. Database-backed study area versions, durable approval and execution snapshots, health checks, scheduling and React integration remain pending. No commit or push.

### 96 — 2026-12-31 — Persistent map views and study-area history

- Applied additive Alembic migration 002_study_areas to the project PostgreSQL instance and restarted only the verified SatQuery API after checking for unfinished replies. Chat-scoped map settings live in conversations.context. Append-only boundary UUIDs, versions and removal records live in study_areas. Added ownership checks, validation, stale-write rejection and audit events in server geography, history, chat and main.
- Connected App, useHistory, useGeography, StudyMap and styles. First accepted Send saves new-chat map state atomically. Reopening restores layout, center, zoom, dim setting, split width and confirmed geometry. Earlier areas can be reviewed and reconfirmed. Legacy browser areas require confirmation. Updated README, docs/architecture.md and tests/test_phase2.py.
- All 90 Python tests passed including isolated PostgreSQL, 17 frontend tests passed, production build and Git whitespace checks passed. Isolated Chrome with a temporary database schema and stub model replies verified first Send, browser storage clearing, matching center after reload, rectangle and polygon versions, removal, restoring an older area and switching independent chats. Temporary schema cleaned up. Live API reported database connected. Refreshed Graphify and checked useGeography. No live inference, satellite processing, commit or push.

### 97 — 2026-12-31 — Version-bound NDVI approvals and execution history

- Added server/analysis.py and migration 003_analysis. Append-only proposals reference the exact study_areas UUID and freeze the annual NDVI request, provider and workflow version. A single decision admits a run or declines the plan. Stale approvals are blocked. The worker uses approved inputs after subsequent map edits, writes snapshot.json beside the run directory and records the terminal outcome separately from evidence quality. Single-worker startup marks unfinished runs interrupted without retry.
- Added AnalysisPanel in StudyMap, styles, README and docs/architecture.md. Saved chats support manual review, approval, decline and history for rectangles only. No model-driven execution, polygon analysis, cancellation or result overlays. CLI and Streamlit remain independent.
- Applied 003_analysis after checking for active replies, restarted the identified API and verified database connectivity through Vite. All 95 Python tests including tests/test_analysis.py in isolated PostgreSQL schemas and 17 frontend tests passed. Production build and Git whitespace check passed. Isolated headless Chrome verified review, approval, synthetic execution, reload and decline. No live satellite acquisition or model inference tested. Refreshed Graphify and queried propose(). No commit or push.

### 98 — 2026-12-31 — Real Alappuzha analysis and chat reopen test

- Used an isolated Chrome profile with the running Vite, FastAPI, Ollama and PostgreSQL services. Created the saved Alappuzha 2021–2025 NDVI chat, confirmed the built-in 4.878 km² rectangle, reviewed and approved the [analysis](outputs/geolens/analyses/60043758-7a3d-4f3b-ae28-e9718f76cd4a/run-20261231T135102812816Z-12bde024c1/run.json). Switched to New chat, reopened from the sidebar and reloaded. Messages, Split map settings, area v1 and analysis records matched exactly. Audit showed one proposal, approval and completion. Verified snapshot, 11 PNGs, 12 GeoTIFFs and recalculated common mask and means.
- Chat reused 20 real cached windows. A separate [fresh CLI comparison](outputs/verification/real-60043758/run-20261231T135135852081Z-572cd8e43a/run.json) queried Earth Search for every year, retrieved 20 selected windows with no cache hits in 44.39 s and reproduced all 12 raster grids and pixel arrays exactly. Used SERIAL multirange and 90 s GDAL timeout for this independent check. Four usable observations shared 37,316 pixels (76.83%). The single 2022 candidate had 0.0247% valid SCL coverage against 80% required. Partial data, conditional comparison. No application changes or commit.

### 99 — 2026-12-31 — Saved Sentinel-2 comparison viewer

- Added server/imagery.py and registered read-only chat/run endpoints for observation summaries and projected true-color or NDVI PNGs. Valid-mask GeoTIFFs supply alignment and transparency. Updated geography/history to validate the optional viewer in existing map JSONB against the chat and usable years. No migration or new dependency.
- Connected Imagery, StudyMap, AnalysisPanel, useGeography, App and styles. View on map opens single or paired dates with a draggable, keyboard-accessible divider and common-pixel NDVI or annual coverage bars. Missing years stay visible. Earlier results use their own boundary. Updated README and architecture docs.
- Restarted the verified API after checking for active runs. All 96 Python tests including isolated PostgreSQL viewer checks and 17 frontend tests passed. Production build and whitespace check passed. Chrome testing found and fixed a Leaflet cleanup error and initial map sizing. Verified desktop and narrow layouts, zoom, layer and date switching, single mode, chat switch and page reload with the real Alappuzha record. The same run restored 2023/2025 NDVI at 42% with coverage selected. Left the chat on mean NDVI after testing both charts. No new satellite processing. Refreshed Graphify and checked Imagery links. No commit or push.

### 100 — 2026-12-31 — Chat and map routing gap

- Investigated the screenshot through the local API. The selected Alappuzha chat had no saved area or runs. The similarly titled Split chat still held area v1 and the saved comparison. server/chat.py sends text history only and explicitly tells Qwen it lacks tool access. Entry 99 verified manual map interaction, not a typed request triggering a workflow.
- Proposed routing NDVI questions to a confirmed area and approved plan or verified saved results with explicit selection across chats. Discussion only. No application or chat changes.

### 101 — 2026-12-31 — Chat-driven NDVI approval and results

- Added a deterministic explicit NDVI route in server/orchestration.py, chat/history and analysis. Applied additive PostgreSQL migration 004_chat_ndvi linking proposals to originating turns. Restarted only the verified idle API and confirmed database connectivity and the previous Alappuzha result. Existing chat replies remain unchanged.
- Added NdviCard, wired App, chat API/history and StudyMap to open Split, center a single locally recognized place, request explicit rectangle and annual range review, accept approval or decline, poll the linked run and display saved observations, shared means and limitations alongside the viewer. Matching results are offered within the same area version and chat among 25 recent plans. No automatic area inference, model-issued approvals or cross-chat reuse. Updated README and architecture docs.
- All 98 Python tests and 17 frontend tests passed, production build and whitespace checks passed. Isolated Chrome and PostgreSQL verified pending and completed reloads with synthetic and cached real Sentinel-2 data. The real test waited for chat readiness after an initial startup timeout. No fresh imagery downloads. Four usable years, 37,316 shared pixels and missing 2022 matched prior evidence. A concurrent display warning prompted explicit grid checks and serialization in imagery.py. All 48 subsequent parallel-request render outputs matched sequential output without warnings. Refreshed Graphify and verified NdviCard. No commit or push.

### 102 — 2027-01-01 — Manual Chrome NDVI walkthrough and approval friction

- Sent “Alappuzha 2021–2025 NDVI” in a new chat in the owner’s Chrome window. Drew a custom 4.939 km² rectangle. Reproduced Add to draft as the prominent map action after Confirm area. StudyMap only saves the shape. NdviCard independently enables Confirm area & review plan in the left pane. The exact prompt populated both years correctly. The separate AnalysisPanel always shows 2–5 year guidance when enabled.
- Reviewed and approved the plan in chat. Verified [new run](outputs/geolens/analyses/75d96131-dd7e-4d4d-b92c-e60b7b037e0e/run-20261231T184329092902Z-886e8a762a/run.json) against the displayed table, paired overlays and chart. Twenty selected asset windows retrieved, four usable years, 2022 unavailable, 44,585 shared pixels. Left results open. Recommend advancing to plan review after area confirmation for a valid active NDVI request while preserving approval. Diagnosis only, no application changes.

### 103 — 2027-01-01 — Automatic NDVI plan review after confirmation

- Updated App, StudyMap and NdviCard with a one-time confirmation for the latest active NDVI turn. After the rectangle is saved, valid years trigger plan review in Split. Add to draft is hidden during that flow. Existing areas and missing dates allow manual review. Approval remains explicit. Added ndviReview.ts and tests, updated README and architecture notes.
- Production build and 19 frontend tests passed. Repeated the exact prompt in a new chat in the owner’s visible Chrome window and drew the same 4.939 km² rectangle. One Confirm area click opened the plan, with Add to draft absent. Reload preserved pending approval. Approve & run displayed the table, comparison and chart for 44,585 shared pixels, four usable years and a gap in 2022. The API confirmed one plan and one completed run (3219e2d4-8c9c-40c8-8c81-756f7f399866). All 20 selected Sentinel-2 windows came from cache. Left results open. Refreshed Graphify and checked reviewAfterSave. No commit or push.

### 104 — 2027-01-01 — Phase 3.1 staging review

- Staged 35 files covering NDVI orchestration, study-area history, approvals, imagery, evidence checks, tests and documentation. Verified root and frontend ignore rules exclude local database files, imagery, weights, secrets, dependencies and build outputs. No ignore changes needed. Staged whitespace and common credential-pattern checks found no issues. No commit or push.

### 105 — 2027-01-01 — Published Phase 3.1 NDVI workflow

- Committed the 35 files reviewed in entry 104 with the approved message and pushed [d64744a](https://github.com/akhilabusalih/Sat_Query_side/commit/d64744a0452b31b6b59c26b11076690707084512) to GitHub main. Verified that the remote branch matched the full local commit ID. This checkpoint includes chat-driven plan review, versioned boundaries, approval and execution history, and the restorable imagery viewer.
- The published checkpoint covers source, migrations, documentation and tests. The local PostgreSQL database, imagery, generated evidence and model files remain outside Git. See entries 101–103 for prior verification.

### 106 — 2027-01-01 — Phase 3.1 review and proposed 3.2 scope

- Compared the paused [v1 overview](docs/architecture/01-architecture.md), application architecture, entries 90–95 and published code through 2bcb6db. No approved numbered 3.2 definition found. The NDVI path works through approval and replay. The viewer still lacks saved difference layers, durable artifact IDs and integrity checks for all evidence. Recommended handling these before expanding.
- Inspected saved run 3219e2d4-8c9c-40c8-8c81-756f7f399866. The endpoint difference used 46,077 pixels (+0.0112), while the annual series used 44,585 common pixels (+0.0160 between endpoints). Label populations separately and preserve the 2022 gap.
- Proposed testing extensibility with registered MCI on aligned RGB uploads through shared approval, execution and replay, plus evidence-bound follow-ups. Scope awaits owner discussion. No application changes, new analysis, tests, commit or push.

### 107 — 2027-01-01 — Observation completeness and plain-language change reporting

- Owner wants all available observations assessed throughout requested years and a location-specific explanation of change. Inspected historical.py and saved run 3219e2d4-8c9c-40c8-8c81-756f7f399866. January–March searches recorded 18, 1, 18, 18 and 19 candidates. Only one per year was screened, four usable. This is a snapshot series.
- Recounted the saved 2021–2025 difference GeoTIFF. Of 46,077 comparable cells, 18.91% increased beyond +0.10 and 16.20% decreased beyond −0.10. In a rough four-quadrant split, increases were concentrated in the northeast, with poorer coverage in the southeast. These are index changes between acquisitions. No verified land-cover transitions or causes.
- Proposed paginated full-period screening, per-pixel quality masks, matched monthly comparisons, gaps and persistence checks, plus plain-language change summaries linked to map evidence. Discussion and local file inspection only. No new downloads or application changes.

### 108 — 2027-01-01 — Owner's reporting principle for every analysis

- A number alone leaves the reader guessing. In the owner's example, “2.20 metres” becomes meaningful when we say it is the distance between pole A and pole B. Every result should explain what was measured, where, over which dates and against which baseline, in ordinary language.
- Lead with what the evidence shows, including direction and magnitude when a comparison is valid. Explain gaps, uncertainty and what cannot be inferred. Keep technical metrics available for verification. A greenness index alone cannot establish tree counts, land-cover transitions or causes.

### 109 — 2027-01-01 — Phases 3.1.1 and 3.1.2, detailed Sentinel-2 analysis

- Kept Quick as the default annual snapshot workflow. Added [monthly_vegetation](src/satquery/monthly.py) as a separately approved workflow in [workflows.py](src/satquery/workflows.py). Full UTC year searches follow pagination, screen all discovered scenes, retain clear pixels from partially cloudy scenes and combine overlapping tiles per pass. Save monthly median NDVI, per-pixel counts, masks, source records and gaps. Withhold monthly area averages below 80% coverage, for open/future months or incomplete processing. This threshold is a reporting choice, not independent accuracy validation.
- Connected the mode to chat, map planning, execution progress, saved results, month selectors, coverage and NDVI values, swipe and restore. Quick explains the difference between dated observations. Detailed uses monthly NDVI only. Varying coverage precludes treating these means as a matched change analysis. Persistence, localization and causal claims remain outside this work. See [README](README.md) and [architecture](docs/architecture.md).
- Passed 105 Python tests including isolated PostgreSQL approval and viewer restore, synthetic 24-month composites, pagination and partial failures. Passed 21 frontend tests and production build. Refreshed Graphify and checked run_monthly links. Reloaded the idle API and verified an existing annual result and database connectivity.
- Cache-only demonstration with five previously selected Alappuzha scenes yielded four maps. March 2022 lacked cached red/NIR. No live full-archive retrieval, manual browser test or new geographic accuracy evaluation. No commit or push.

### 110 — 2027-01-01 — Historical imagery for visual review

- Owner suggested Google Earth's timeline for spotting local changes. Proposed exporting the confirmed rectangle as KML for manual review alongside SatQuery monthly maps. [Imagery dates](https://support.google.com/earth/answer/6327779) can span mosaics. [Earth terms](https://www.google.com/help/terms_maps-earth/) restrict copying and prohibit mass downloads. Retain independently licensed imagery for automated analysis. No Alappuzha availability check or implementation.

### 111 — 2027-01-01 — Alappuzha 2021–2025 imagery investigation

- Queried OpenAerialMap metadata for the demo bounds 76.34,9.48,76.36,9.50 (zero records) and a wider box 76.15,9.1,76.7,9.95 (four, all 2018). Reviewed earlier Maxar event check in docs/PROJECT_STATUS.md. No verified free, licensed RGB pair or annual series.
- [NRSC FAQ](https://bhoonidhi.nrsc.gov.in/bhoonidhi/htmls/FAQ2.html) lists Cartosat-3 PAN and MX separately, free for eligible government entities and priced otherwise. Check institutional eligibility, actual footprints, same-pass bands, permitted model inference and publication of derived masks before ordering. Planet SkySat and Airbus remain alternatives with unconfirmed dates and rights. Metadata and terms review only, no orders, imagery downloads or implementation.

### 112 — 2027-01-01 — Free-only building history, Alappuzha metadata verified

- Owner excludes paid imagery. Checked [Google Open Buildings Temporal v1](https://sites.research.google/gr/open-buildings/temporal/) and public manifests for 3b EPSG:32643. Projected the demo bounds (76.34,9.48,76.36,9.50) and located tile_mIITnWkpuD4.tif under v1/geotiffs/3b08c_YYYY_06_30 each year 2016–2023. Anonymous HEAD returned 200 and byte range support for all eight. Metadata only, no raster download or local accuracy assessment.
- Proposed separate CC BY 4.0 attributed annual building estimates extension using local window reads and stable area summaries. Effective resolution about 4 m, 0.5 m grid. Check drift and cloud sensitivity. No road layer, verified individual events or 2024–2025 estimates. No implementation.

### 113 — 2027-01-01 — Handoff for the 8 AM local discussion

- Entries 108–112 cover the reporting principle, Quick and Detailed NDVI, historical imagery research and free-only decision. Phase 3.1.1–3.1.2 changes remain in the working tree. Still pending are a live full-period test, browser verification, matched seasonal comparisons, persistence checks and location-specific explanations linked to map evidence.
- Discuss Google Open Buildings 2.5D Temporal v1 as a possible Phase 3.2 extension. Start with the same Alappuzha rectangle in 2021, 2022 and 2023. After approval, test partial GeoTIFF reads, bandwidth, memory, valid area, cloud effects and alignment across years. Google already computed the annual predictions from Sentinel-2 stacks centered around June 30. No local model inference is needed to read them. Attribute Google and identify modifications under the proposed CC BY 4.0 option.
- Explore annual presence maps, aggregated fractional count estimates and heights masked by building presence for possible future 3D views. Confidence scores are uncalibrated. Validate against independent evidence before interpreting changes. Earlier example counts were illustrative only. Keep MCI separate for suitable aligned RGB pairs. Leave roads and 2024–2025 explicitly unsupported by Google Temporal v1.
- Longer-term ideas include a timeline with playback and comparison, plus mapping where increasing building estimates coincide with falling greenness over shared years such as 2018–2023. Explain the relationship without claiming causation. These are proposals, not approved downloads or implementation.
- Stopped the verified local SatQuery Uvicorn backend at the owner's request. Confirmed port 8000 closed and no matching Python server remained. No restart scheduled.

### 114 — 2027-01-01 — Alappuzha Streamlit building pilot before Phase 3.2

- Owner authorized the 2021–2023 real-data pilot. Isolated scripts and evidence in ignored outputs/building-pilot/ (fetch.py, analyse.py, preview.py, results.json). Read public Google Open Buildings Temporal v1 count and presence blocks via HTTP 206, clipped to entry 112 bounds. Successful raster bodies totalled 63,305,783 bytes against 1,824,386,180 full bytes. Local clipped rasters total 55,541,626 bytes. Partial reads include block edges. No height band.
- Matching grids, 19,427,080 valid 0.5 m cells per year. Raw fractional count sums rounded to 7,408 / 8,963 / 9,387. All quadrants increased. Trimming about 20 m retained +26.5% vs +26.7% overall. Presence score ≥0.5 mapped 54.88 / 57.32 / 55.27 ha. Endpoint direction depends on threshold. Correlation on 2 m previews suggests about 2 m horizontal displacement. No independent reference counts or verified construction totals. Recommend exploratory use pending independent local validation.
- Streamlit AppTest passed default metrics and 0.7 cutoff interaction. Local preview started at http://127.0.0.1:8512 and health returned ok. No main app changes or Phase 3.2 integration.

### 115 — 2027-01-01 — Proposed fallback for missing imagery

- Owner suggested Google Open Buildings Temporal as backup evidence. Offer a separately labelled annual building estimate series for supported years with approval. Preserve missing original imagery, NDVI and road results. Use the same source across comparison years. No automatic substitution or higher accuracy claim.
- Rechecked outputs/building-pilot/results.json. From 2021 to 2023 presence area rose at 0.5 but fell at 0.7. Independent local validation remains necessary. Discussion only.

### 116 — 2027-01-01 — Phase 3.2 building evidence integration

- Added [building_history](src/satquery/buildings.py) to the approved registry, chat, plan review, persistent reports and annual presence swipe viewer. Uses Google Open Buildings Temporal v1 for 2016–2023, one enclosing tile per year. Missing estimates stay blank. No paid provider. Optional trusted local data/buildings/YYYY.tif pair must be dated, aligned, 256 × 256 RGB at 0.5 m inside the rectangle. See README and docs/architecture.md.
- With a pair, compare CPU Change-Agent class 2 with Google score shifts across 0.3/0.7 cutoffs on common 4 m chip cells. Experimental signals only. No individual construction confirmation or road fallback. Source failures preserve independent evidence.
- Started local PostgreSQL after initial connection refusal. Fixed a saved overlay path error. All 112 backend tests passed with isolated schemas and real cached pilot data, 22 frontend tests passed, production build passed. Replayed estimates 7408/8963/9387 and three PNGs after reconnect. Real CPU MCI on identical synthetic RGB reported zero while deliberately changed synthetic presence flagged 1024 cells. No genuine Alappuzha RGB pair for accuracy evaluation.
- Verified live public manifest lookup only, no new remote raster download or manual browser run. Refreshed Graphify. Started local API and Vite, checked proxied database status and component delivery. Changes remain uncommitted.

### 117 — Kochi date selection usability

- Owner confirmed a 19.68 km² area but could not tell how to proceed. NdviCard.tsx disables review for 2025 in building mode. Proposed showing the date conflict before drawing, offering explicit “Use 2020–2023 and review” and directing attention to the same action after confirmation. Preserve the requested dates until accepted. Discussion only.

### 118 — 2027-01-01 — Guided analysis and Chrome Kochi test

- Added Area → Dates → Review → Run → Results, explicit supported date overlap suggestions, collapsed settings and source details, active map guidance and waiting timer. Preserved approval. Removed distracting sample, duplicate planning and polygon actions during chat guidance. Updated README.
- In desktop Chrome sent the original Kochi 2020–2025 question in a new chat, drew 1.224 km² near Mattancherry, confirmed and accepted 2020–2023. Review initially needed manual scrolling. Adjusted scrolling and duplicate heading during the run, moved map action above results and verified the latter in Chrome. Revised approval scroll was not retested in a second fresh run.
- Run a0d8ab82-a130-484f-a559-70ad5ce54cd3 returned Google estimates 5799, 5800, 7549, 7311 with full valid coverage. No high-resolution pair or independent verification. Verified comparison visually, dragged to 69% and reloaded Chrome with years and divider restored. 23 frontend tests and production build passed. Refreshed project index. No commit or push.

### 119 — 2027-01-01 — Map timeline and zoom

- Reviewed motion and layout guidance and 21st range controls. Chose a custom discrete timeline so missing observations remain visible. Replaced dropdowns with side selection, date ticks, previous/next and building estimates. Preserved the spatial divider. Updated README.
- Added pointer-centered fractional wheel zoom and animated zoom buttons, reduced-motion support, deferred tile updates and map-coordinate swipe clipping without layout reads. Camera validation now accepts fractional zoom. The motion adapter uses Leaflet 1.9 internals with a native fallback. Recheck before upgrading.
- Restarted the idle API. Chrome Kochi check changed right from 2021 to 2023, dragged divider to 49%, zoomed from 300 m to 200 m scale and confirmed restoration after reload. No FPS benchmark or monthly browser test. All 112 Python and 24 frontend tests passed and production build passed.

### 120 — 2027-01-01 — Remaining phase review

- Compared entries 106–119 with docs/architecture.md, workflows.py and server/orchestration.py. Three registered workflows share review and replay, but explicit NDVI takes precedence over buildings in a mixed request. Proposed finishing verification and evidence handling before adding contextual routing and multi-workflow plans. No new phase numbers approved, application changes or tests.

### 121 — 2027-01-01 — Phase 3.2 discussion

- Owner confirmed 3.1.1 and 3.1.2 verification complete, superseding the pending status in the previous roadmap. No new verification run here.
- Inspected buildings.py and BuildingReport.tsx. Proposed a signed presence-score change map using saved rasters and common valid masks, followed by aligned RGB uploads and separate building and road predictions. Entry 115 motivates avoiding a single threshold for overall growth. Scope remains under discussion. No application edits.

### 122 — 2027-01-01 — Proposed 3.2.2 map interaction

- Reviewed Timeline.tsx, Imagery.tsx and buildings.py. Proposed a Changes view with From/To years, a single signed overlay, distinct missing-data hatching and selectable cell scores. Compare saved 4 m averages on matching grids. Existing masks validate the average but do not establish full source coverage per cell. Keep annual estimates separate. Discussion only, no runtime tests.

### 123 — 2027-01-01 — Review of supplied 3.2.2 critique

- Checked buildings.py, server/imagery.py and periodSelection.ts. Existing viewer reprojects overlays to Web Mercator. Left/right years can be reversed. Proposed chronological Changes dates and comparison only over matching valid source support, since equal coverage fractions may cover different portions of a cell.
- Recommend continuous score differences, fixed common-cell summaries and separate display filters. Defer calibrated transitions and hotspots. Discussion only, no tests or implementation.

### 124 — 2027-01-01 — Changes mode design mockups

- Generated docs/mockups/changes-controls.png, changes-summary.png and changes-hotspots.png using chat-6-map.png as reference. Revised the hotspot caption to avoid inferring removal. Synthetic geography and values, static designs only. No application changes.

### 125 — 2027-01-01 — Review of Changes workspace feedback

- Supplied critique recommends summary first, collapsed settings and optional hotspots later. App.tsx already has a draggable split and StudyMap.tsx adds a metric scale. Proposed keeping saved summaries distinct from live display filters and disclosing hotspot ranking. Discussion only, no UI changes or runtime tests.

### 126 — 2027-01-01 — Refined Changes mockups

- Saved four static designs under docs/mockups/changes-v2-*.png for summary, settings, ranked hotspots and full-screen cell inspection. Sample maps and values only. No implementation or runtime testing.

### 127 — 2027-01-01 — Phase 3.2.2 shared Changes workspace

- Owner approved the revised designs and incremental implementation. Added the workspace evidence slot, registered change view, responsive dock, collapsed controls, chronological timeline, cell inspection, plain basemap option, hotspot navigation and saved display settings. Reused local search, sidebar, splitter and approval flow. See frontend/src/features/map/changeViews.tsx, README and docs/architecture.md.
- Added raster_change.py, server/change_view.py, new support masks and hashes in buildings.py, scoped comparison API and audit-backed region references. Default 0.30 display cutoff and four-cell grouping are exploratory. Grid area and presence scores cannot establish construction or demolition. Legacy partial inputs are withheld. Region references return a saved summary only.
- Started existing database. Sandbox loopback timed out. Isolated PostgreSQL suite outside sandbox passed all 114 Python tests including cached Alappuzha endpoint comparison, threshold invariance and synthetic provenance checks. Fixed Windows encoding issues. Production build and 25 frontend tests passed. Graphify rebuilt with two workers.
- Headless Chrome production preview used synthetic responses and blocked map tiles after fixing fixture injection. Checked layout widths 1440, 1024, 390 and 320 and exercised settings, hotspot selection, Map and cell inspection. No live end-to-end run, geographic accuracy evaluation, performance benchmark or assistive-technology audit. No dependencies installed, commits or pushes.

### 128 — 2027-01-01 — Live Kochi verification of 3.2.2

- Checked for unfinished work, restarted only FastAPI and Vite, and confirmed PostgreSQL through the proxy. Tested saved Google run a0d8ab82-a130-484f-a559-70ad5ce54cd3 in isolated headless Chrome with real API and tiles. Verified summary, settings, ranked regions, reload, map inspection, swipe, timeline and 390 px layout. Restored Split with 2020–2023 Changes at 0.30 and hotspots off.
- Fixed Leaflet listeners left after overlay changes, tiny differences rounded to negative zero, hotspot label alignment, chat scrolling, dim basemap contrast, report header and inspection marker visibility in changeViews.tsx and style.css. Repeated browser sequence without exceptions. All 25 frontend tests and production build passed.
- Independently checked saved GeoTIFFs with NumPy and flood fill. 75,045 / 76,151 comparable cells, mean difference −0.00013577, grid increases 3.67%, decreases 2.92% and top three group areas 1,104 / 560 / 496 m². Filter 0.60 reduced positive share to 0.41% without changing the mean. No new acquisition or independent ground truth. Chrome screenshots under .cache/kochi-*.png.

### 129 — 2027-01-01 — Processing feedback and composer spacing

- Reviewed motion skills and 21st spinner patterns. NdviCard now uses a 16 px CSS ring with reduced-motion support, processing text and elapsed time from approval. App.tsx hides the redundant available status under the composer while retaining service warnings. Reduced active chat bottom padding with safe-area support.
- All 26 frontend tests and production build passed. Isolated Chrome with simulated API states verified elapsed time, animation stopping, reduced motion, absent healthy status row and 10 px desktop inset. No live analysis or dependency installation. Graphify refreshed.

### 130 — Chat-driven location lookup

- Confirmed by inspection of App.tsx, area.ts and StudyMap.tsx that routed requests with exactly one listed place recenter the map. Kochi is listed, Chennai is absent. A new chat can therefore show default Kochi for Chennai. General geocoding and explicit unresolved-place handling remain proposed for Phase 3.3. No application changes or live test.

### 131 — Roadmap checkpoint after 3.2.2

- Reviewed entries 127–130, workflows.py and area.ts. Core 3.2.2 passed the recorded Kochi functional checks. Cross-extension follow-ups and independent accuracy evaluation remain open. Recommended moving the shared place lookup portion of proposed 3.3 ahead of 3.2.3 acquisition, then completing MCI integration and validation. No scheduling decision, application edits or new tests.

### 132 — Phase 3.2.2 publication checkpoint

- Owner requested staging and publishing the current work on main. Extended .gitignore for local raster sidecars, coverage and browser test reports. Kept the seven Changes design mockups with the documentation.
- Pre-push verification passed all 114 Python tests with isolated PostgreSQL schemas and cached pilot imagery, 26 frontend tests and the production build. Confirmed private local data, model weights and generated outputs stay ignored. General place resolution remains pending.
