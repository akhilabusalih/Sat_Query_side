# SatQuery workspace

Use a cartographic atlas as the visual reference. Keep the cropped, draggable Earth on the welcome screen only. Its land samples and orbit are illustrative. Keep scientific imagery and its provenance separate.

- Use Space Grotesk for the opening question, Inter for controls and messages, and IBM Plex Mono for coordinates. Use local fonts so the workspace works offline.
- Use the theme variables in `frontend/src/style.css`. Ink navy and pale paper backgrounds share a blue accent. Reserve the atmospheric fade for the globe. Keep the composer translucent and prompt actions unboxed.
- Anchor question markers to the left edge of the chat pane, independent of the history sidebar. Reveal on scroll, hover or keyboard focus. Keep previews inside the pane and omit the answer in Split mode.
- Center the thread within 800 px. At 800 px and below the sidebar overlays the workspace. Below a 500 px main column, give each suggested prompt its own row.
- Use short press feedback and ease out over 180–230 ms for interaction changes. Keep the focus outline visible. Respect reduced motion and stop the globe when the tab is hidden.
- Check long titles, drafts, search results, empty states and the mobile keyboard path when changing the layout. Show service availability separately from satellite analysis capability. Keep the Chat, Split and Map switcher accessible in every view.
