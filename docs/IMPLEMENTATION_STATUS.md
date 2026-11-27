# Implementation status

## Working

- Windows startup script, multiple local projects, folder picker, scan progress, cancellation, history and stored snapshots.
- ASP.NET Core and SQLite backend. Read-only C# semantic analysis and TypeScript, React and Angular AST analysis. Literal HTTP matching, ambiguity reports and source evidence.
- Interactive top-to-bottom Feature Mode and left-to-right Code Mode. Custom React Flow nodes, zoom, pan, minimap, fit, drag, progressive expansion, selection, path tracing, filtering, focus, fullscreen canvas and resize handles.
- Six inspector tabs, mapped navigation between modes, read-only source preview and persistent notes. Layout and viewport are stored per project and mode.
- Full refresh, snapshot comparison, structural change markers, removed-node filtering and preservation of the last successful snapshot after failures.

## Verified

| Check | Result |
| --- | --- |
| .NET solution build | Success without build warnings or errors |
| Frontend type check and production build | Success |
| E-Commerce .NET sample build | Success |
| C# analyzer checks | Three xUnit test methods passed in process. The separate VSTest host connection timed out in this environment. |
| Playwright end-to-end workflow | Opening a real source folder, C# and frontend discovery, HTTP matching, mapped navigation, evidence, notes, trace, fullscreen, resize, addition, removal, reload and preservation of the last successful snapshot after a failed scan |
| SystemAtlas self-scan | The scanner produced 419 code nodes and 65 feature nodes using SystemAtlas source |
| Visual review | Three review rounds and final screenshots at 1920×1080, 1440×900 and 1366×768. See [screenshots](screenshots/README.md). |

The sandbox blocked TCP loopback requests between test processes. The Playwright run used built frontend assets and the real ASP.NET Core pipeline through TestServer, with isolated SQLite databases. The normal Windows script was smoke-tested separately for process launch.

## Current limits

- Refresh uses a safe full rescan with file fingerprints. Incremental invalidation and rename-aware remapping remain open.
- C# uses an SDK Roslyn compilation assembled from source. MSBuildWorkspace, package-specific compilation contexts and generated code support remain open.
- Static framework discovery covers common patterns. It can miss runtime routing, reflection, generated clients and complex cross-layer relationships.
- The client renders up to 150 nodes at once. The API currently returns the full snapshot, so large repositories still need server-side graph paging and neighborhood queries.
- Notes persist separately, including notes for removed targets. Management of orphaned notes, user-confirmed feature overrides, IDE handoff and optional AI enrichment remain open.
- Scan progress uses polling. The source inspector uses a local read-only viewer.
