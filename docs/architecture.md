# SatQuery application architecture

## Approved build baseline — 2026-12-27

The owner approved the Phase 1 and 2 design through live dictation. This is the target for the build. The current runnable UI remains `app.py`. Create modules as needed and preserve GeoLens during the transition.

### Screen references and acceptance criteria

| Screen | Expected behavior |
| --- | --- |
| Welcome in [dark](mockups/chat-4-dark.png) and [light](mockups/chat-4-light.png) themes | Keep the blue wireframe Earth, cropped horizon, centered composer, suggested prompts and top-right theme switch. Rotate slowly, allow drag and pause, honor reduced motion and stop rendering when hidden or in chat. Omit realistic lighting. Choose the renderer after profiling. |
| [Active chat](mockups/active-chat.png) | On first send create a history entry, remove the globe and move the composer to the bottom. Right-align user bubbles. Stream assistant Markdown on the left. Support copy, regenerate and stop. Keep attachment and mic controls in the design despite the missing plus in the image. Preview and remove attachments before sending. |
| [Activity](mockups/active-details.png) | Show one brief current status. View details opens a dismissible right panel for that reply. Show planned steps and recorded events, including failures and cancellation. Restore past activity by run ID. Never expose private reasoning or invent progress. |
| [Live dictation](mockups/live-dictation.png) | Supersedes active-voice.png. Show partial text above a thin monochrome waveform and timer within the normal composer height. Scroll to the latest words. Cancel restores the prior draft. Confirm stops recording and leaves editable text. Only Send submits. Discard temporary audio by default. |

Keep the collapsible left sidebar stable in both themes. Include New chat, search, pinned and date-grouped history, rename, archive, settings and local workspace. Preserve drafts and scroll position per conversation when switching. Restore saved conversations and context after restart. Mock imagery, statuses and messages are illustrative. Only expose operational controls when their capabilities are available.

### Build sequence

1. Start the React, TypeScript and Vite frontend with Tailwind CSS, shadcn/ui and Lucide. Build the welcome and active layouts with temporary data. Verify two independent chats in both themes before wiring services.
2. Add loopback FastAPI, Pydantic validation, local PostgreSQL, identity and audit records. Verify persistence and ownership checks below.
3. Connect local Ollama streaming, stop controls and per-response activity. Test interruptions. Evaluate local Faster-Whisper CPU INT8 for partial transcript latency, resource use and English, Malayalam and mixed-language accuracy before committing to a model.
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

## Chat flow

1. The workspace opens at `/` for a new chat or `/chats/:id` for an existing one. The sidebar lists conversations. The URL selects the active conversation. Keep drafts separate by conversation ID.
2. The UI uses one chat interface to list, create, open and send messages. Start with an in-memory implementation and clearly label temporary data. Switch to the HTTP implementation when FastAPI is ready.
3. FastAPI resolves the actor from a local-only dependency. Never accept an owner ID from the browser. The chat service checks ownership through the repository on every operation, including access to messages by ID.
4. Save a user message and a pending reply before calling Ollama. Release the database transaction during generation. Stream updates to the originating conversation and persist the final reply or an explicit failure or interruption. Reopening a conversation reads saved messages without invoking the model.

## Storage and identity

Use local PostgreSQL with SQLAlchemy and Alembic. Start with stable UUIDs for actors, conversations and messages. Each conversation has an owner. Each message has a conversation, sequence number, role, content, status and timestamp. Enforce unique sequence numbers within a conversation. Keep structured context in versioned JSONB per conversation. Link audit events to the original actor, conversation and request. Restrict audit edits and exclude secrets and private reasoning.

Bind local services to loopback. Later, verify Supabase Auth tokens in the identity module and map the verified issuer and subject to an internal actor. Disable local identity fallback in authenticated mode. Require explicit assignment of historical chats and preserve original audit attribution. Moving PostgreSQL hosting is a separate decision. Enable PostGIS when spatial data is introduced.

## Delivery checks

- First UI task — create two temporary chats, switch between them and verify separate messages and drafts. No database or model required.
- Persistence — restart both services and reopen chats in order. Test that a second actor cannot read or modify another actor's chats.
- Model integration — switch chats during generation, interrupt a reply and reopen the original conversation. Check that no reply is misplaced or regenerated.
- After each task, update the project log, refresh Graphify and check the affected entries.
