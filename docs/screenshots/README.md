# Visual review

All screenshots show the running SystemAtlas UI with data scanned from `samples/E-Commerce`.

| View | 1920×1080 | 1440×900 | 1366×768 |
| --- | --- | --- | --- |
| Feature Mode | [PNG](final-feature-1920x1080.png) | [PNG](final-feature-1440x900.png) | [PNG](final-feature-1366x768.png) |
| Code Mode | [PNG](final-code-1920x1080.png) | [PNG](final-code-1440x900.png) | [PNG](final-code-1366x768.png) |
| Light theme | [PNG](final-light-1920x1080.png) | [PNG](final-light-1440x900.png) | [PNG](final-light-1366x768.png) |

## Review decisions

1. The first layout reversed sibling order, flattened the feature hierarchy and shrank labels at laptop width. The feature layout now follows Explorer order, puts shared functionality a rank below its callers and groups source-linked screens under the corresponding module.
2. The second pass still clipped short labels with indicators, crossed hierarchy edges with redundant screen links and spread Code Mode across unrelated symbols. Node widths now include controls, relationships originate from specific actions and mapped navigation opens the relevant neighborhood.
3. The third pass placed the root off center when a wide branch opened, clipped qualified code labels and had low light-theme surface separation. The final pass centers wide rows closer to their branch band, uses wider limits for technical symbols and increases light-theme canvas and node contrast.

## Reproduce

Build the frontend and start the app. From `src/frontend`, run `node visual.mjs final --both` after installing Playwright Chromium. For a network-restricted test run, build the solution, set `ATLAS_TEST_TRANSPORT=stdio` and run the same command against the isolated in-memory API transport.
