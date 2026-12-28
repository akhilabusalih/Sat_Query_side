# SatQuery workspace

Use a cartographic atlas as the visual reference. Keep the cropped, draggable Earth on the welcome screen only. Its land samples and orbit are illustrative. Keep scientific imagery and its provenance separate.

- Set the opening question in Georgia with an italic final word. Use Segoe UI for controls and messages and monospace for shortcuts and section labels. Use local fonts so the workspace works offline.
- Use the theme variables in `frontend/src/style.css`. Ink navy and pale paper backgrounds share a blue accent. Reserve the atmospheric fade for the globe. Keep the composer translucent and prompt actions unboxed.
- Center the thread within 738 px. At 800 px and below the sidebar overlays the workspace. Below a 500 px main column, give each suggested prompt its own row.
- Use short press feedback and ease out over 180–230 ms for interaction changes. Keep the focus outline visible. Respect reduced motion and stop the globe when the tab is hidden.
- Check long titles, drafts, search results, empty states and the mobile keyboard path when changing the layout. Keep the temporary-session warning visible until persistence is available.
