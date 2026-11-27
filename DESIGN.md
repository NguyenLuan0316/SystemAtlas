# SystemAtlas design

The fourth reference establishes the workspace proportions, selected-node treatment, rectangular tree, orthogonal connectors and bottom detail area. The first three references inform the density, icon buttons and canvas navigation. Set the feature tree top to bottom and the code graph left to right by default.

| Surface | Dark | Light |
| --- | --- | --- |
| Canvas | #101319 | #edf0f6 |
| Explorer | #161A22 | #f8f9fc |
| Inspector | #191E27 | #ffffff |
| Toolbar | #191D25 | #f9fafc |
| Node | #1C232E | #ffffff |
| Node border | #3B4657 | #94a2b8 |
| Accent | #A99AF8 | #5943ab |
| Selection | #322D50 | #ece6ff |
| Text | #E7EAF1 | #202838 |
| Muted | #929BAC | #526078 |
| Edge | #596579 | #78869d |
| Divider | #2B313C | #d5dbe5 |

Use Inter when available and Segoe UI as the Windows fallback. Use JetBrains Mono or Consolas for code. Text ranges from 11px metadata to 14px navigation, with 13px graph labels. Use a 4px spacing scale, 7px node radius and single-pixel borders.

| Component | Specification |
| --- | --- |
| Top bar | 50px, product and project at left, mode switch centered, refresh and settings at right |
| Explorer | 250px default, 180–420px resize, independent scrolling, 34px collapsed rail |
| Workspace | 40px graph toolbar, dot grid on the canvas, minimap and zoom controls in the corners |
| Node | Compact icon and short label, side affordance for expansion, colored icon by type, bordered lavender selection |
| Edges | Muted orthogonal hierarchy, dashed related edges, accent on selection |
| Inspector | Below canvas, 250px default, 240–300px nominal, six tabs, independently scrolling content |
| Status | 24px, scan state and repository metadata |

Open details on selection. Expansion preserves visible positions and the viewport. Layout and viewport belong to each project and mode. Keep views sparse on first load and reveal branches on demand. Keyboard focus is visible and resize handles support arrows. No page scrolling or details dialogs.
