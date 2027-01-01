# SatQuery AI

Use **GeoLens** to compare satellite imagery on your computer. The easiest first
run is a vegetation greenness timeline for Alappuzha, Kerala. It needs Python
and internet access. You can skip Ollama, model weights, Node.js, PostgreSQL
and GPU setup for this demo.

| What you want to try | Where to start |
| --- | --- |
| Analyse Sentinel-2 vegetation history | [Run GeoLens](#quick-start) |
| Compare buildings and roads in two aligned images | [Infrastructure setup](#infrastructure-setup) |
| Ask questions in GeoLens | [Local Ollama setup](#local-language-model-interface) |
| Chat with Qwen using text or voice | [React chat](#local-chat) |
| Test microphone transcription separately | [Whisper voice test](#optional-dictation-checkpoints) |
| Check backend services | [FastAPI and PostgreSQL](#local-api) |

## Quick start

### 1. Get the project

Install Git and Python. The project has been tested on Windows with Python 3.14
and on Apple Silicon with Python 3.11. If you already have the repository,
open a terminal in the folder containing `app.py` and skip the clone step.

```sh
git clone https://github.com/akhilabusalih/Sat_Query_side.git
cd Sat_Query_side
```

### 2. Install once and launch

Choose **one** block for your system. Run each command from the repository
root. The first install includes PyTorch and can take several minutes.
These commands use the virtual environment directly, so activation is optional.

**Windows PowerShell**

```powershell
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.in
.\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8501
```

**macOS or Linux** with Python 3.11

```sh
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements.in
.venv/bin/python -m streamlit run app.py --server.address 127.0.0.1 --server.port 8501
```

Open [GeoLens at 127.0.0.1:8501](http://127.0.0.1:8501) and leave the terminal
open. Press **Ctrl+C** in that terminal to stop the server. On later visits,
run only the last command in your block.

### 3. Run your first analysis

1. In the sidebar, choose **Vegetation history**. The Alappuzha demo area
   should already be confirmed. If needed, click **Load Alappuzha demo area**.
2. Expand **Manual structured request (fallback)**. This works even if the
   page warns that the local language model is unavailable.
3. Choose **Vegetation NDVI timeline** and leave the years at **2021–2025**.
4. Click **Validate structured request**, review the boundary and dates,
   then click **Run historical analysis**.
5. Review the timeline and **View evidence and technical details**. Find
   saved runs under `outputs/geolens/historical/`.

The first analysis queries Earth Search and reads remote Sentinel-2 imagery.
Missing years can mean coverage was insufficient or a download failed.
NDVI measures greenness. It cannot establish tree counts or hectares lost.

### Common startup problems

| Symptom | What to do |
| --- | --- |
| `py` or `python3.11` is missing | Install the indicated Python version or use its full executable path in the first command. |
| `No module named streamlit` | Run the install command above with the same virtual environment used to launch the app. |
| Port 8501 is busy | Stop your previous server with **Ctrl+C**, or change the port to `8502` and open that port in the browser. |
| Satellite reads time out | Check internet access and see the [GDAL timeout settings](#local-language-model-interface). |
| You see a globe and chat box but no analysis controls | You opened the React chat. Launch Streamlit with step 2. |

## Infrastructure setup

The **Buildings and infrastructure** workflow needs the Change-Agent files,
a [running local Ollama model](#local-language-model-interface) and an aligned
RGB pair. The weights are excluded from Git. Follow the [MCI preparation
instructions](#reproduce-the-experiment) before using this workflow.

The preparation script requires a POSIX shell, Git, curl, shasum, awk and
`.venv/bin/python`. On Windows, use a separate Linux checkout and Linux
virtual environment in WSL for this path. The script cannot use a native
PowerShell `.venv\Scripts` environment. Run GeoLens and Ollama in the same
environment so the loopback address reaches the model.

## GeoLens

SatQuery AI is an early satellite change-analysis prototype with exactly two
user-facing GeoLens workflows over two independent analysis paths:

- **Buildings and infrastructure:** Change-Agent MCI inference on an uploaded,
  already aligned before/after RGB pair.
- **Vegetation history:** a bounded historical Sentinel-2 annual NDVI timeline
  for a user-confirmed rectangle.

The corrected prepared two-date Sentinel-2 comparison remains implemented and
covered by tests and command-line instructions, but it is no longer a separate
main-selector workflow.

The vegetation calculations remain deterministic numerical geospatial
processing. A separate, constrained local language-model layer may interpret a
request and explain validated tool results; it does not calculate or alter
reflectance, masks, NDVI, retrieval or model predictions.

**Buildings and infrastructure** requires a natural-language question plus
both a before and an after PNG/JPEG. Optional acquisition dates are accepted as
user-supplied ISO dates and are never inferred from image pixels. A single
image cannot run a comparison: the interface asks for the missing half. The
model still receives only 256 × 256 RGB inputs. Optional resizing is explicit,
produces a prepared-copy preview, and does not imply registration, alignment,
suitable ground resolution, or restored detail. Analysis starts only after the
user confirms that the pair depicts the same already aligned location and
clicks **Analyse uploaded pair**.

The local language model extracts constrained building, road, general-change,
count and location-question intent. GeoLens then renders checked prose from
that intent and the recorded MCI mask classes. It does not let the language
model invent objects or locations. MCI does not detect or temporally match
building instances, so questions such as “How many new buildings?” receive an
explicit unsupported-count explanation; connected mask components are never
reported as buildings. Road-change pixels are not called new roads. The raw
caption remains a separate model-head output and may disagree with the mask.
Each run preserves the original MCI record plus `answer.md` and an assistant
audit record.

**Vegetation history** is the default GeoLens mode. On its first session run it
activates the documented Alappuzha demo area through the same validator used
for custom rectangles, shows the confirmed bounds and area, and keeps the map
and chat as the primary interaction. Custom selection remains available in a
secondary expander; changing or resetting the area invalidates the old plan and
result. The non-LLM structured request is retained in a fallback expander. The
workflow supports two to five annual observations, defaults to 2021–2025, and
rejects historical construction/road requests rather than applying the
fine-resolution MCI model to Sentinel-2. Its chat field uses the local model
only to extract a typed plan and choose from constrained, validated result
statements. The main answer describes the direction of satellite-observed
vegetation greenness in ordinary language without raw index values, pixel
counts or threshold notation. Exact NDVI metrics, populations, coverage,
thresholds and provenance remain under **View evidence and technical
details**. Analysis still starts only after an explicit Run action.

The analysis selector contains only **Buildings and infrastructure** and **Vegetation
history**. Their inputs and results are not moved between workflows. The
prepared two-date NDVI runner remains available through the documented command
line path below.

GeoLens writes every execution to a new ignored directory beneath
`outputs/geolens/`. Uploaded images receive unique internal filenames; weights,
prepared data, uploads, and generated results remain excluded from Git. The
local upload limit is 10 MB per image.

## Run the historical Alappuzha demonstration

The documented rectangle is WGS84 bounds
`[76.34, 9.48, 76.36, 9.50]`, approximately 4.878 km² and below the
configurable 25 km² limit. The preset labels this rectangle “Alappuzha demo
area,” displays it on the map, records `demo_preset` as its application-state
source, and sets the manual year defaults to 2021–2025. It does not overwrite
years explicitly extracted from a new question. A direct verification uses
the same engine and defaults as the app:

```sh
.venv/bin/python scripts/run_historical_demo.py
```

For each year, GeoLens searches January 1–March 31 in
[Element 84 Earth Search](https://github.com/Element84/earth-search)'s
[`sentinel-2-c1-l2a` collection](https://earth-search.aws.element84.com/v1/collections/sentinel-2-c1-l2a).
It ranks by catalogue cloud cover,
inspects at most five candidates, and accepts the first with at least 80% SCL
4/5/6 coverage inside the AOI. It never widens the season to hide a missing
year. Only the AOI windows for blue, green, red, NIR and SCL are read.
Continuous bands use bilinear resampling and SCL uses nearest neighbour on one
10 m UTM grid.

The historical CLI and Streamlit use the registered `historical_vegetation`
workflow. The final numerically valid NDVI pixels must also meet the annual
coverage requirement. A rejected year remains a gap. A pair with no shared
valid pixels produces no difference raster.

In `run.json`, `outcome` separates execution, observation counts, common-pixel
trend validity and limitations. Top-level `status` is `no_data` for zero usable
years, `partial` for gaps or a withheld trend, and `success` for a complete
series with a supported comparison. These checks address comparability within
the configured policy. They do not establish geographic accuracy.

Collection-1 reflectance scaling is verified independently for every selected
asset: item-level `raster:bands` scale/offset must exactly match the remote COG
header before the affine conversion is applied. The verified acquisitions use
`stored * 0.0001 - 0.1`. This differs from the legacy Earth Search assets in
the two-date scaling audit; GeoLens does not reuse the legacy offset decision
blindly. The annual true-colour panels use one fixed display-only 0.00–0.30
reflectance range and gamma 2.2; neither setting changes reflectance or NDVI.

The verified 2021–2025 run was partial: 2021-02-07, 2023-01-08, 2024-01-18
and 2025-01-17 were accepted. The sole January–March 2022 candidate had only
0.0247% accepted in-AOI SCL coverage, so 2022 remained unavailable. The
population valid across all four available observations retained 76.83% of the
AOI. Its mean NDVI was 0.4664 in 2021 and 0.4824 in 2025; this is an NDVI
comparison, not evidence of vegetation gain/loss, plant health, deforestation,
damage or cause. Adjacent comparisons touching 2022 are shown as unavailable
and are not bridged.

Exact-AOI search results and prepared raster windows are cached under the
ignored `data/cache/geolens-historical/` tree. Each execution still creates a
unique ignored directory under `outputs/geolens/historical/`. A verified repeat
loaded all 20 selected band windows from cache and did not retrieve another
AOI's data. Annual true-colour/NDVI PNGs, available difference PNGs, the
deterministic summary and result JSON are downloadable in the app.

Before reporting a cache hit, GeoLens now revalidates the exact search request,
provider collection, observation IDs, asset/band URLs, AOI key, analysis grid,
resampling, cached raster dtype/nodata and reflectance scale/offset. A mismatch
uses the existing bounded retrieval path; if retrieval is unavailable, the
mismatched cache is rejected rather than substituted.

### Investigated historical capabilities

Vegetation-covered area and building counts are not currently supported
GeoLens findings. They remain separate from NDVI and changed-pixel outputs.

- [Dynamic World V1](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_DYNAMICWORLD_V1)
  is a promising 10 m, nine-class, per-Sentinel-2 land-cover probability
  product available from June 2015 onward under CC BY 4.0. Its own guidance
  calls for top-class probability thresholding. GeoLens has not yet selected
  or locally validated a confidence/compositing policy for heterogeneous,
  water-rich Alappuzha, aligned it to the accepted L2A observations, or
  evaluated transition errors. SCL classes are therefore not repurposed as a
  vegetation-extent classifier.
- [ESA WorldCover](https://esa-worldcover.org/en/data-access) is 10 m and CC BY
  4.0, but only the 2020 and 2021 maps are available. ESA also warns that those
  maps use different algorithm versions, so their differences mix real change
  with algorithm change. It cannot provide the requested 2021–2025 timeline.
- [Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/)
  provides annual building-presence and fractional-count rasters for India
  from 2016–2023 under CC BY 4.0 or ODbL 1.0. It is derived from stacks of 32
  Sentinel-2 images, not the same individual GeoLens observations; it does not
  identify temporal building instances, its confidence is uncalibrated, and
  the publisher documents spatial drift. The model is available only by
  request and was run on TPUs. No suitable freely usable, dated
  high-resolution image series and evaluated local model for the same
  Alappuzha area was established, so GeoLens does not expose counts or
  new/removed-building claims.

Adding either capability requires a separate, reproducible validation against
local reference data, exact provenance and masks, and projected ground-area or
temporal object-matching evaluation. No large asset or model was downloaded for
this investigation.

## Local language-model interface

The verified provider is local Ollama 0.32.5 with the already-installed
`qwen3:8b` model (8.2B parameters, Q4_K_M). No OpenAI, Azure OpenAI,
Anthropic, Google or other external API credential/provider was configured or
used. GeoLens accepts only a loopback Ollama endpoint and never downloads a
model automatically.

Run `ollama list` first. If the service is unavailable, start `ollama serve`
in a separate terminal and leave it running. In your project terminal:

```sh
# Run this only when the model is not already installed:
ollama pull qwen3:8b
.venv/bin/python scripts/check_llm.py
```

The optional configuration variables are:

```sh
export GEOLENS_OLLAMA_URL=http://127.0.0.1:11434
export GEOLENS_OLLAMA_MODEL=qwen3:8b
```

On Windows PowerShell, select an already-installed model for the current shell.
For example, to check `qwen3.5:4b` and launch GeoLens with that same model:

```powershell
$env:GEOLENS_OLLAMA_MODEL = 'qwen3.5:4b'
.\.venv\Scripts\python.exe scripts/check_llm.py
.\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8501
```

If Sentinel-2 raster reads time out, set `GDAL_HTTP_TIMEOUT` to `180` and
`GDAL_HTTP_MULTIRANGE` to `SERIAL` in the same shell before starting GeoLens.

The compatibility command makes thirteen small structured-output calls: ten
vegetation-history cases covering
infrastructure, buildings plus roads, vegetation greenness, vegetation cover,
individual-tree counts, combined requests, omitted dates, and a conflicting
named location, plus three uploaded-pair cases covering building/road intent,
unsupported building counts and requested spatial descriptions. It does not
run satellite retrieval or MCI inference. The app only probes
Ollama's model list on startup; it loads the model after the user submits a
question.

Interpretation uses a JSON schema with separate vegetation-greenness,
vegetation-cover, individual-tree-count, construction/building and road
intents, years, and a reference to the current boundary. “Infrastructure”
resolves to both building and road intent. Every asserted intent and boundary
reference must include an exact source-text quotation.
Extracted years are discarded unless the exact year token occurs in the
question. The result is then passed through the existing AOI, date-range,
five-observation and sensor-suitability validators. The model receives no
coordinate field and cannot create or replace a confirmed AOI.

When an AOI is already confirmed, a question such as `Compare vegetation from
2021 to 2025` uses that AOI deterministically from application state; the word
“here” is not required and no boundary quote is invented. The plan displays
“Using the Alappuzha demo area” for the preset. An explicitly named conflicting
place, such as Kochi while Alappuzha is active, is blocked until that different
location is resolved and confirmed.

The historical plan preserves unsupported construction/road intent and
explains that aligned 256 × 256 RGB before/after inputs belong in **Buildings
and infrastructure**. A combined request can run the supported historical vegetation tool only
after the plan is reviewed and the user clicks **Run interpreted request**.
GeoLens never executes model-generated code, shell commands or arbitrary tool
names.

For the final answer, the model receives a compact result containing requested
and available years, actual dates, missing observations, common-pixel metrics,
pair-valid comparisons, thresholds, unsupported analyses and tool failures.
The model does not write unrestricted prose: it selects a schema-constrained
answer kind, lead claim and complete set of allowed claim identifiers. GeoLens
then renders short conversational paragraphs from checked dates, intervals,
metric identities and pixel populations in the execution record.

This separation prevents an invented number, date, comparison interval or
unsupported conclusion from entering the displayed answer. Validation checks
the claim set and conclusion type as well as the numerical source values; it
does not claim that number checking alone verifies arbitrary prose. If the
model service or claim plan fails validation, GeoLens renders the same readable
evidence-backed explanation deterministically and records the rejection reason
in technical details.

The conversational answer appears before the imagery and charts and is saved
as a downloadable `answer.md`. Maps and satellite previews remain directly
visible. Raw plans, per-year metrics, pairwise records, provider details,
timings and machine-readable JSON are placed in expandable **View evidence and
technical details** sections. Ordinary Streamlit reruns reuse the answer kept
in session state rather than regenerating it.

Each interpreted execution writes an ignored
`outputs/geolens/assistant/assistant-*/assistant.json` audit record containing
the original question, provider/model, evidence-backed interpretation,
validated tool arguments, execution status, result references/errors, final
answer validation metadata and the `answer.md` path. Changing the question or
AOI invalidates the old plan and result.

## Historical MCI verification on macOS

CPU inference succeeded on an Apple M4 using Python 3.11.17 and native
arm64 PyTorch 2.14.1. The verified example produced a 256 × 256 indexed mask
containing background (`0`) and building change (`2`) and the caption “some
houses are built along the road.” The caption is a separate model-head output,
not a fact derived from the mask.

MPS inference was unavailable during that test.
`torch.backends.mps.is_built()` is true, but `is_available()` is false. The
CPU path remains the supported prototype path. Accuracy has not been measured
because the selected official example does not include a matching reference
mask.

## Reproduce the experiment

Create a project-local Python 3.11 environment and install only the tested
direct dependencies. Do not install these globally.

```sh
/opt/homebrew/bin/python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements.in
.venv/bin/python scripts/check_environment.py
```

Fetch the pinned upstream source, required model assets, and the two small
academic-example images, verify their hashes, and apply the tracked
compatibility transformation:

```sh
./scripts/prepare_change_agent.sh
```

The preparation script is idempotent: existing verified artifacts are reused.
It does not download the LEVIR-MCI dataset or an external language model. All
downloaded code, weights, sample data, and generated outputs remain ignored by
Git. The sample repository does not state a dataset licence; use it only for
this academic experiment and do not redistribute it until permission is
clarified.

Run the command that succeeded locally:

```sh
.venv/bin/python scripts/run_change_agent.py \
  --before data/input/before.png \
  --after data/input/after.png \
  --checkpoint weights/MCI_model.pth \
  --output-dir outputs/change-agent-cpu \
  --device cpu
```

The adapter rejects unreadable, non-RGB, or non-256 × 256 inputs. It performs
no resizing or registration. A successful run writes `class_mask.png`,
`color_mask_with_legend.png`, `overlay.png`, `comparison.png`, `caption.txt`,
and `run.json` under the selected output directory.

Run the lightweight tests without downloading or loading model weights:

```sh
.venv/bin/python -m unittest discover -s tests -v
```

## Compare vegetation index between dates

NDVI needs the Sentinel-2 red (B04) and near-infrared (B08) surface-reflectance
bands. The comparison figure also accepts native B03 and B02 reflectance bands
and combines them with B04 for true colour. An RGB PNG is insufficient as an
analysis input: it has no NIR channel and normally discards the radiometric,
no-data, CRS, transform, and quality-mask metadata needed for a defensible
calculation.

Copy [the example configuration](configs/vegetation.example.json), replace its
paths and provenance placeholders with two prepared, same-grid Level-2A
observations, then run:

```sh
.venv/bin/python scripts/run_vegetation_comparison.py \
  --config configs/vegetation.local.json
```

A fixed credential-free real example can be prepared and run with:

```sh
.venv/bin/python scripts/prepare_vegetation_sample.py
.venv/bin/python scripts/run_vegetation_comparison.py \
  --config configs/vegetation.real-example.json
```

The preparation script performs no live search: it reads the same 256 × 256
native 10 m window from B02, B03, B04, and B08 (plus the corresponding 128 ×
128 native 20 m SCL) for two pinned public Earth Search acquisitions over
Bengaluru. Downloaded rasters remain ignored by Git; exact product IDs, asset
URLs, processing baselines, window, scale/offset, and usage terms are tracked
in the configuration.

Each invocation creates a new timestamped directory beneath `output_root` and
writes quality-masked and raw numerical NDVI GeoTIFFs, a delta GeoTIFF,
common-valid and interpretation masks, a comparison PNG, `run.json`, and
`summary.txt`. The PNG has same-date true-colour before/after images above the
before NDVI, after NDVI, and NDVI-difference panels. B02/B03/B04 are required
to match the analysis grid exactly. Both RGB panels use the same display-only
reflectance range (`0.00–0.30`) and gamma (`2.2`); these adjustments never feed
back into NDVI, masks, GeoTIFFs, or statistics. The workflow rejects mismatched
spectral grids rather than resizing them. A 20 m SCL mask may be placed on the
10 m analysis grid only by the explicitly configured categorical
nearest-neighbour operation.

The command prints its new output directory. Open only its comparison image in
Preview, for example:

```sh
open -a Preview outputs/vegetation-real/run-YYYYMMDDTHHMMSSZ/comparison.png
```

The default example threshold of ±0.1 is an exploratory starting point, not a
universal change threshold. Output classes describe NDVI increase, decrease,
and approximate stability—not vegetation gain/loss, health, damage, or cause.
See the [vegetation comparison guide](docs/vegetation-analysis.md) for the full
input contract, preparation notes, interpretation, limitations, and test
status.

## Optional dictation checkpoints

After the [Python setup](#quick-start), install the extra dependencies and
choose a checkpoint. For Turbo on Windows, stop Streamlit first and run:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-voice.txt
.\.venv\Scripts\python.exe scripts/prepare_whisper.py --model large-v3-turbo
.\.venv\Scripts\python.exe -m streamlit run app.py --server.address 127.0.0.1 --server.port 8501
```

On macOS/Linux replace `.\.venv\Scripts\python.exe` with `.venv/bin/python`.
Select **Voice test** and the checkpoint you downloaded.

Turbo needs about 1.6 GB of disk space. For a smaller checkpoint replace
`large-v3-turbo` with `base` (multilingual) or `small.en` (English only).
The preparation script verifies the SHA-256 and stores weights under
`weights/whisper/`. The browser test uses in-memory microphone samples.

Allow microphone access on localhost, record up to 60 seconds, then set the
reference to what you said. Select **Compare A and B** for unprompted speech and
the same audio with a fixed English Kerala vocabulary prompt. Switch between
Small.en, Base and Turbo to reuse the recording and reset results.
Base and Turbo support auto detection or explicit English, Malayalam, Tamil and Hindi
in this test. Use a matching reference script. Name scoring is English only.
The reference only scores results. Place-name recall counts exact, ordered
mentions from the displayed list. Review missed and extra names alongside
word error rate. Select **Compare again** for warm timings.
The local page uses browser audio and defaults to CPU Whisper. It caches the most recently
used checkpoint and does not save recordings or transcripts to disk.

### Optional Windows NVIDIA voice test

For the project's Python 3.14 environment with the voice dependencies above and
a compatible NVIDIA driver, install the matching CUDA PyTorch wheel once into
an isolated directory. The standard CPU installation stays in place.

```powershell
.\.venv\Scripts\python.exe -m pip install --target .cache/voice-cu130 --no-deps --index-url https://download.pytorch.org/whl/cu130 torch==2.14.1+cu130
.\.venv\Scripts\python.exe scripts/run_voice_gpu.py
```

Use a free port 8501 and open http://127.0.0.1:8501/Voice_test. The launcher
selects Turbo, CUDA, auto detection and one unprompted pass. Repeat the same
recording for warm latency. Switch to CPU for a comparison. The GPU mode
uses half precision with float32 layer normalization and reports synchronized
inference time and peak PyTorch GPU allocations, excluding driver overhead.
Use **Unload model from memory** to release cached weights between experiments.

## Local chat

This single-user React app saves chats in PostgreSQL and streams replies from
Ollama. You can run annual or monthly NDVI directly from the map.
Qwen cannot approve runs or read attachments in this chat.

**First run on Windows.** Use the Python environment from the quick start,
Node.js 24 and the [local database binaries](#windows-database). Install the
following from the project root. Skip installation on subsequent starts.

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-server.txt -r requirements-voice.txt
npm.cmd --prefix frontend ci
```

Start Ollama locally. Check `ollama list` for `qwen3.5:4b`. If missing,
`ollama pull qwen3.5:4b` downloads the model. For dictation, prepare Turbo
once with `.\.venv\Scripts\python.exe scripts/prepare_whisper.py --model large-v3-turbo`.
The API uses the [isolated CUDA wheel](#optional-windows-nvidia-voice-test)
when available. Close the standalone voice tester to free its GPU memory.

**Terminal 1** starts the database and API. Run one API worker. It applies
Alembic migrations and marks unfinished runs as interrupted on startup.

```powershell
.\.venv\Scripts\python.exe scripts/local_db.py start
.\.venv\Scripts\python.exe -m uvicorn satquery.server.main:app --app-dir src --host 127.0.0.1 --port 8000
```

**Terminal 2** starts the frontend from the same folder.

```powershell
npm.cmd --prefix frontend run dev
```

Open the loopback address printed by Vite (usually http://127.0.0.1:5173).
The development server forwards `/api` to FastAPI. Use the development server
for chat. The static preview has no API proxy.

- Send a text message, then reload to reopen the saved conversation. Use
  the sidebar to search. Rename or archive the selected conversation from
  the header. Archived chats can be restored. Drafts and file previews stay
  in the tab. Only submitted text is sent and saved.
- In scrollable chats, move the pointer along the left edge of the chat panel
  to reveal one bar per question. Hover for a preview or click to jump.
  Split view shows just the question. Keyboard users can Tab to the current
  marker, use the arrow keys or Home/End, then Enter to jump or Esc to close.
  Normal wheel, touch and keyboard scrolling still work.
- Click the microphone, allow browser access and speak for up to 60 seconds.
  With an empty or whitespace-only draft, the waveform shows microphone
  activity and Whisper waits for **Done**. At the recording limit the mic
  stops. Choose Done or Cancel within 60 seconds before the clip expires.
- With text already in the composer, spoken words appear after your draft.
  Live previews use up to six seconds of recent audio. Muted words may
  change and previews can pause on slower systems. At the one-minute
  limit this mode automatically finishes into an editable draft.
- **Done** (Ctrl or Cmd + Enter) stops the mic and transcribes the full clip
  into an editable draft. **Cancel** (Esc) keeps your previous draft.
  **Undo dictation** restores that draft before your next edit. Review names
  and numbers before pressing **Send**. Dictation never sends automatically.
  If the final text is much shorter than the agreed preview, expand the
  comparison to review the earlier wording before deciding which to keep.
- Audio stays in memory. After a failed final request you have 60 seconds
  to retry locally. Cancel or change chats to discard the recording sooner.
- Speech detection, energy, confidence and repetition checks can reject
  quiet speech or accept background speakers. No geographic verification
  runs in chat. Use the separate Voice test page for controlled comparisons.
- The latest question has a 1,300 UTF-8 byte limit. Recent complete exchanges
  are included as space permits. View details shows saved execution events.
  Regeneration appends a new attempt and retains the old answer.
- For CPU-only operation set `$env:SATQUERY_GPU_LAYERS='0'` and
  `$env:SATQUERY_VOICE_DEVICE='cpu'` before starting the API. Defaults request
  five GPU layers for Qwen and CUDA when available for Turbo.
- Press **Ctrl+C** in each terminal to stop Vite and FastAPI. PostgreSQL
  stays running until stopped separately. Keep the app on loopback. Anyone
  with access to this local session shares the same chat history.

### Study area selection

Choose **Split** for a resizable chat and map, or **Map** to focus on the
boundary. Choose **Chat** to return. The sidebar can be reopened in either
view. The map loads [OpenStreetMap](https://www.openstreetmap.org/copyright)
tiles on demand over HTTPS. The tile server receives the viewed area.
Use the layers button to change map brightness independently of the app theme.

1. Enter a city from the local suggestions or a latitude, longitude pair.
   This only moves the map. It never selects a municipal boundary.
2. Draw a rectangle using opposite corners, add polygon vertices and finish,
   import a single GeoJSON Polygon or Feature (one closed WGS84 ring, no holes,
   up to 100 vertices and 100 KB), or try the Alappuzha sample.
3. Drag corners or undo edits. With keyboard focus on the map, use arrow
   keys to pan and Enter to place points at the center. The app rejects
   crossings and areas above 25 km². Areas are spherical estimates.
4. **Confirm area** stores the boundary in local PostgreSQL for the current
   chat. A new unsent chat keeps the selection in this browser until the first
   message is accepted. Draft edits do not replace a confirmed area.
5. Reopen the chat to restore its last Chat, Split or Map view, map center,
   zoom, split width, brightness and current boundary. In Chat, click the
   area label to return to Split. A restored map requests online tiles.
   For areas saved by older versions in this browser, review the old
   selection and confirm once to save it in PostgreSQL.
6. **Earlier areas** lists previous versions. Choose one to preview it,
   then confirm to restore it as a new version. **Clear selection** followed
   by **Remove saved area** records removal and retains the earlier shapes.
   Moving the map never creates a new boundary version.
7. **Add to draft** inserts coordinates into editable text. Saving the map
   alone does not send coordinates to Qwen. Archived maps can be viewed.
   Restore the chat to save changes. If another tab changed the same map,
   **Reload saved map** discards unsaved changes and loads the database copy.

### Compare building estimates (Phase 3.2, experimental)

Ask **Alappuzha building changes 2021–2023** or select **Building history**
under **Analysis & history**. Confirm a rectangle and review the years and
source choice before approval. Choose two different years within 2016–2023.
The chat guide shows Area, Dates, Review, Run and Results. For a request
like Kochi 2020–2025, choose **Draw rectangle**, click two opposite corners
and confirm. **Use 2020–2023 and review** explicitly accepts the shorter
range. **Change dates or analysis** lets you edit it. Only **Approve & run**
starts the analysis. The app checks the local endpoint files described below. Without a suitable
pair, approval runs the Google fallback. With a pair it runs Change-Agent
on CPU and compares the two signals on the shared chip.

Google Research [Open Buildings Temporal v1](https://sites.research.google/gr/open-buildings/temporal/)
([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), modified Copernicus
Sentinel-2 data) supplies annual estimates. The app clips, summarizes and
colors the data. It reuses the local Alappuzha pilot clips when available.
Otherwise Google Cloud Storage receives public catalogue and regional raster
requests after approval. No paid provider is used. A rectangle must fit in
one supported Google tile per year. Missing years stay blank. Reopen the
chat to view saved maps without another download.

**Explore changes.** With both requested endpoints available, open the result
in Split for the comparison summary. Map expands the same viewer. Select
Presence for one observation or Compare for a swipe. In Changes select From
or To and choose a year. Inspect a cell by clicking or focus the map, pan
with the arrow keys and press Enter. The map search accepts listed cities
and latitude, longitude. The layers menu switches between OpenStreetMap
and a plain background. Use the sidebar toggle or resize Split by dragging
the separator or pressing its left and right arrow keys. Narrow panes stack.

The signed score is later minus earlier predicted presence. Blue shows
increase, orange decrease and hatching marks unsupported comparisons.
Display settings control opacity, palette, visibility and the absolute
cutoff (initially 0.30, uncalibrated). The distribution describes shares
of the study grid including hidden categories. Means use common supported
cells regardless of the filter. Hotspots ranks up to three same-direction
groups by grid area at the current cutoff. Select a numbered region and
use Reference region in draft to request its saved summary. Sending a
reference only retrieves that summary. Cross-extension tasks are pending.

See [comparison rules and limitations](docs/architecture.md#presence-comparisons).

**Optional primary pair.** Place trusted, licensed, already registered
GeoTIFFs in `data/buildings/YYYY.tif` for the first and last year, for
example `2021.tif` and `2023.tif`. Use the same north-up projected metre
grid, 256 × 256 pixels, 0.5 m spacing, three valid uint8 bands in RGB order
and an `ACQUISITION_DATE` tag in YYYY-MM-DD format. Both files must cover
the same 128 m square entirely within the study rectangle. This local folder
supports one chip per year. Confirm actual registration and licensing before
placing files there. Ordinary chat attachments and unlocated PNGs do not
qualify. A changed pair requires a fresh plan.

Annual totals are model estimates for the rectangle. The cross-check is
limited to the chip. Neither confirms construction, demolition or road
changes. See [comparison rules](docs/architecture.md#building-history).

### Use the map timeline

Select **Left** or **Right** and click a date, or step through available
dates with the arrows. Choosing the opposite side’s date swaps the two.
Turn **Compare** off to inspect a single observation. Gaps remain visible
and unavailable. The map saves fractional zoom, the selected dates and
the divider position with the chat.

### Run an annual or monthly NDVI comparison

**Start from chat.** Send a message such as “Alappuzha 2021–2025 NDVI”.
SatQuery opens Split view and centers a single recognized city from its local
list. Check the location or enter coordinates. Place names do not establish
an analysis boundary. Choose **Try Alappuzha sample** for the small test area
or draw a rectangle. Check the years and select **Confirm area**. Once the
rectangle is saved, the plan appears automatically in chat. If years are
missing or you are using an already saved area, enter the years and choose
**Review plan**. Review the bounds, provider and quality thresholds before
**Approve & run**. You can decline instead. **Add to draft** is hidden
during the active NDVI request.

The result card shows observed dates, annual or monthly valid coverage and mean NDVI
where supported. Open the evidence details for limitations and the local
record path. Reopening the chat restores the linked plan or result. The
chat can also offer a matching recent result for the same area version, mode and
years in this conversation. To try a request sent before this feature was
added, send it again. Existing replies are preserved.

The local router recognizes explicit NDVI requests in English. Ask
“What does NDVI measure?” for a general explanation. Model responses
cannot authorize downloads. Opening the map still requests online tiles.

**Start from the map.**

1. In a saved chat, open **Split** or **Map** and confirm a rectangle up to
   25 km². For a new chat, send the first message to save it. Polygons can
   be saved but cannot be used for NDVI. No administrative boundary is inferred.
2. Expand **Analysis & history** below the map. Select **Quick comparison**
   (default, one January–March snapshot per usable year) or **Detailed analysis**
   (all calendar months). In chat, try “Alappuzha 2021–2025 monthly NDVI”
   to preselect Detailed. Confirm the rectangle and check the mode before approval.
   Use **Decline & edit** to change an unapproved plan. Choose 2–5 consecutive
   years starting in 2017 or later. **Review plan** saves the exact area
   version, dates, workflow and quality settings without querying imagery.
3. Check the coordinates, seasonal window and provider. **Decline** closes
   the plan. **Approve & run** sends search bounds and dates to Earth Search
   and reads Sentinel-2 imagery for local processing. Leave the API running.
4. Reopen **Analysis & history** for the original plan, observation dates,
   coverage limitations and local record path. A completed run may have
   missing years or no usable data. NDVI measures greenness, not hectares lost.
   Files are under `outputs/geolens/analyses/<run UUID>/`.
5. Choose **View on map** on a result with usable imagery. For Quick, switch between
   **True color** and **NDVI**. Choose **Left** or **Right**, click a timeline date and drag the divider
   or focus it and use the arrow keys. Turn **Compare** off for a single date.
   Invalid pixels show the basemap underneath. Use **Fit imagery** to recenter.
6. In Quick, **Mean NDVI** compares the same valid pixels across usable years.
   **Coverage** shows the valid fraction of the area for each acquisition.
   A dash means unavailable. Missing years are never interpolated.
7. Leave the viewer open when switching chats to restore the result, layer,
   dates, divider and chart. **Close imagery** returns to boundary editing.

**Detailed analysis** searches each selected year and screens every returned
Sentinel-2 scene, including partially cloudy scenes. It can take much longer
and use more bandwidth and disk than Quick. Keep the API running. The plan
shows monthly progress. Expand each year in the chat result for acquisition
dates, coverage and gaps. In the map, select a month or compare two monthly
NDVI maps with the divider. Monthly maps combine multiple dates and have
no single true-color photograph.

Each location shows the median greenness index across its usable passes
that month. Coverage is the fraction of the rectangle with at least one
usable value. A monthly mean summarizes those locations only. It is withheld
below 80% coverage, for unfinished months or when processing was incomplete.
Missing months stay blank. Different months can cover different parts of
the rectangle. These averages alone do not establish long-term change.
See [processing and evidence](docs/architecture.md#monthly-ndvi) for details.
   Earlier results display their original boundary version. Keep the local
   run directory intact. Reopening uses saved files without a satellite search.
   Archived chats allow viewing without saving new settings.

Changing the saved area invalidates pending plans. A run already approved
stays with its original version. Reopening history never reruns it.
Use one API worker. An interrupted run requires a new plan and approval.

## Local API

Open [health](http://127.0.0.1:8000/api/health) to check that the API responds.
Open [status](http://127.0.0.1:8000/api/status) for model inventory and database
connectivity. This does not run inference. If PostgreSQL was offline when
the API started, start PostgreSQL and restart the API before sending messages.

### Windows database

The Windows development database uses the [Zonky PostgreSQL 18.7.0 Windows
archive](https://repo.maven.apache.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-windows-amd64/18.7.0/embedded-postgres-binaries-windows-amd64-18.7.0.jar)
(SHA-256 `789d0261833f6c1fc9ea9e0a882ba5ef5d49366144516a44ed6fd7461d08c3f8`).
Extract the inner TXZ into `.cache/pgsql18` so `bin/postgres.exe` is present.
Only the binaries are disposable. Keep `data/local-db` private, including
the generated keys. Use a PostgreSQL backup or stop the database before
copying the cluster. This development setup does not register a Windows service.

Start PostgreSQL on port 55432 before starting the API. The first start creates the cluster.

```powershell
.\.venv\Scripts\python.exe scripts/local_db.py start
```

To stop it, run `.\.venv\Scripts\python.exe scripts/local_db.py stop`.

## Documentation

- [v1 prototype scope](docs/v1-scope.md)
- [model feasibility and first inference](docs/model-feasibility.md)
- [Sentinel-2 vegetation comparison](docs/vegetation-analysis.md)
- [Project status and scaling audit](docs/PROJECT_STATUS.md)
