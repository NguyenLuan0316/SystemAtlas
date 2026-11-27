# Analysis support

When statically declared Angular `AppMenu` navigation is available, Feature Mode uses its labels, sibling order, and hierarchy. It uses the deepest declared menu when several variants exist, and checks route ownership and visible action labels before attaching them to a screen. This represents the menu declared in source. Runtime user permissions and dynamic menu entries can differ. Projects without a recognized menu use the existing feature discovery.

| Area | Current coverage | Known limits |
| --- | --- | --- |
| C# / .NET | Projects, namespaces, declared types and members, semantic calls and references, inheritance and interfaces, selected DI calls, controller actions, Minimal API literals and BackgroundService overrides | The analyzer uses a static Roslyn compilation assembled from source. Project-specific package references, MSBuild properties, generators, complex partial types and conditional compilation can reduce resolution. |
| React and JavaScript | Functions, components with JSX, direct handler references, local calls and imports resolved by the TypeScript checker | Dynamic routing, indirect handler composition, runtime imports, JSX prop forwarding and framework aliases can remain unresolved. |
| Angular | Component decorators, external and inline templates, straightforward event-to-method bindings, static path/component route objects | Lazy routes, dynamic templates and complex binding chains are outside the current coverage. |
| HTTP | Literal fetch and common client calls matched by method and path to local endpoints, with ambiguous candidates retained | Proxies, generated clients and dynamically constructed paths need additional analysis. |
| Feature discovery | Modules, screens, controller actions, Minimal API actions, background service methods and source-backed links | Discovered features are inferred. Source Display attributes can provide localized names and descriptions. Runtime behavior is outside static verification. |
| Changes | Added, modified and removed structure, relationships and file fingerprints when comparing two successful scans | Refresh performs a full rescan. Rename-aware remapping and behavioral equivalence are outside this release. |

Source reading is local and read-only. The scanner does not build the selected repository. The browser source viewer retrieves current indexed files and flags content that changed after the latest scan. Source line redaction is heuristic.
