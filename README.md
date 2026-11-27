# SystemAtlas

## Windows desktop

Download and open `SystemAtlas.exe` on Windows x64. The desktop app ships the .NET runtime, frontend and Node.js analyzer in the executable. It uses the Microsoft Edge WebView2 Runtime, which is installed on most Windows 10 and Windows 11 systems.

On the first launch, SystemAtlas extracts the bundled files for your Windows account. The desktop app stores projects, scan results and notes in `%LOCALAPPDATA%\SystemAtlas\desktop`. This is separate from the data used by the development server.

Build the executable from source on Windows x64 with the .NET 10 SDK and Node.js 24.

```powershell
.\scripts\publish-windows.ps1
```

The build produces `publish/windows-x64/SystemAtlas.exe` and checks that the packaged frontend, SQLite, C# analyzer and TypeScript analyzer load. The release workflow builds the same executable for version tags.

SystemAtlas is a local workspace for exploring a project through its functions and source code. Feature Mode shows modules, screens and actions. Code Mode shows symbols, calls and references. Selecting a node opens its evidence, relationships, notes and changes below the canvas.

## Run on Windows

Install the .NET 10 SDK and Node.js 24. Git is optional for branch and commit metadata. In PowerShell at the project root:

```powershell
.\start.ps1
```

Open [SystemAtlas](http://127.0.0.1:5173) if the browser does not open automatically. The first run restores dependencies. After installation, scanning and browsing run locally without Internet or an AI key. Press Ctrl+C in the terminal to stop the workspace.

## Explore a project

1. Choose **Open source folder** and enter a local path or use **Browse**. To reproduce the reference workspace, select the project's `samples/E-Commerce` folder and name it **E-Commerce**.
2. Expand **Giỏ hàng** in Feature Mode. Select **Xóa sản phẩm** and open **Source Evidence** or **Notes** in the bottom inspector.
3. Select **View in Code Mode**, then **References**, to see local call sites and dependencies.
4. Hold Shift while selecting multiple canvas nodes, or double-click a node to focus on its neighbors. Use **Layout** to recalculate the graph and **Fit view** to bring visible nodes into view.
5. Edit an indexed file and select **Refresh**. Use **Filter** for changed nodes, removed nodes and the previous successful snapshot.
6. Press Ctrl+K to search features, symbols, files and existing notes.

For additional file filtering, set `ATLAS_INCLUDE` or `ATLAS_EXCLUDE` before launch to semicolon-delimited wildcard patterns against project-relative paths (for example `*.cs;*.tsx`). When the source folder is a Git repository root, Git applies its ignore rules to untracked files.

Scan snapshots and notes live in SQLite under `%LOCALAPPDATA%\SystemAtlas`. The browser saves the layout and viewport for each project and mode. Removing a project deletes its saved workspace data while preserving the source folder.

See [analysis support](docs/ANALYSIS_SUPPORT.md) for the analyzer's boundaries and [implementation status](docs/IMPLEMENTATION_STATUS.md) for test results. Visual review images are in [docs/screenshots](docs/screenshots/).
