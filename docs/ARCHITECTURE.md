# Architecture

The workspace consists of a React and TypeScript client, an ASP.NET Core API, an EF Core SQLite database and two static analyzers. The client talks to the API through Vite's local proxy. Dagre lays out the visible hierarchy. React Flow manages the interactive canvas.

1. The API validates a local path and registers the project.
2. The scan worker discovers supported files, skips hidden directories and links, and computes content hashes.
3. Roslyn resolves local C# declarations and relationships in a synthetic compilation. A Node.js subprocess runs the TypeScript checker and Angular template parser over the indexed source text.
4. The scanner joins literal HTTP requests to matching controller and Minimal API routes and projects source evidence into feature nodes.
5. SQLite commits a snapshot after the pipeline completes. Failed and cancelled runs preserve the last successful snapshot.
6. The client derives a progressively expanded view with a 150-node limit. Notes and per-mode viewport and positions persist independently of scans.

## Extension points

Analyzers emit nodes, semantic edges, source locations, discoveries and HTTP observations through AnalyzerOutput. New analyzers can reuse the projection and snapshot pipeline. Keep uncertain matches and evidence visible in the output. Preserve stable identities across line shifts.

## Research

| Project | Relevance |
| --- | --- |
| [codeSee](https://github.com/Kaka-cheaper/codeSee) | MIT. Reviewed its separate semantic graph and layout files and its overview-to-detail exploration. Its feature generation depends on an AI or structured specification. |
| [floorplan](https://github.com/haydenschmitty/floorplan) | MIT. Reviewed its plain-language architecture map and progressive navigation. Its generation workflow targets coding agents. |
| [CodeBoarding](https://github.com/CodeBoarding/CodeBoarding) | MIT analysis engine and CLI. Reviewed its combination of static relationships and semantic naming. |
| [visualizeflow](https://github.com/imbafls/visualizeflow) | MIT. Reviewed evidence-backed links pinned to repository state and read-only discovery. |
| [CodeBread](https://github.com/honow48-tech/CodeBread) | Reviewed source pointers, snapshot comparisons and minimap navigation. The project uses its own Python CLI and renderer. |
| [React Flow](https://github.com/xyflow/xyflow) | MIT. Used for custom nodes, selection, pan, zoom, drag and minimap. |
| [ELK.js](https://github.com/kieler/elkjs) | Reviewed as a layered layout option. The implementation uses the cached Dagre package for hierarchical layout. |
| [Roslyn](https://github.com/dotnet/roslyn) | MIT. Used SDK assemblies for C# syntax and semantic symbol resolution. |
| [ts-morph](https://github.com/dsherret/ts-morph) | MIT. Reviewed the wrapper and used the TypeScript Compiler API directly. |
| [Tree-sitter](https://github.com/tree-sitter/tree-sitter) | MIT. Reviewed as a parser for additional languages. |
