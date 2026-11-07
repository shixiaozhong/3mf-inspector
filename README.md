# 3MF Inspector

A desktop app for looking inside 3MF projects written by Snapmaker Orca, OrcaSlicer and Bambu Studio.
Snapmaker Orca comes first; the other two share its 3MF layout. A 3MF from any other application
(PrusaSlicer, Cura…) opens with its archive, geometry and 3MF checks only, and the window says so.
Built with [nsh](https://nsh.dev): the UI is TSX (`App.tsx`, `ui/`) and the parsing is Rust (`src/`).

- **Overview**: plate thumbnails, application and 3MF version, printer/process presets, filaments, slice results
- **Objects**: objects → parts (normal / negative / modifier / support blocker…), face counts, per-object and per-part setting overrides, mesh repairs
- **Settings**: all of `project_settings.config`, searchable, with the keys that differ from the system presets (`different_settings_to_system`)
- **Files**: every archive entry with its size and compressed size; click one to preview it whole (images, or text with XML/JSON highlighting and folds by tag or bracket; binaries are not shown), with find (⌘F, Enter / ⌘G for the next match, ⇧⌘G for the previous, match case and regex)
- **Issues**: health checks: missing required files, broken `.rels` and component references, plates pointing to missing objects or thumbnails, filament count mismatches, out-of-range extruders, repaired meshes, slicing warnings

## Use

```sh
nsh run                                   # then drop a .3mf on the window, or press "Open 3MF…"
INSPECT_3MF=/path/to/project.3mf nsh run  # open a file at launch (a .3mf argument works too)
cargo run --release --example inspect -- project.3mf   # the same report as JSON, no UI
```

## Develop

```sh
nsh check      # cargo check, then type-check the TSX
nsh test       # Rust unit tests (src/parser.rs) + headless UI tests (App.test.tsx)
nsh package --target macos
```

| Path | What |
|---|---|
| `src/parser.rs` | Reads a 3MF into a `Report` (zip + streaming XML: a 36 MB model parses in ~0.4 s) and runs the health checks. No UI code. |
| `src/lib.rs` | The `Inspector` module TSX imports: `pick()`, `open(path)`, `preview(path, entry)`, `image(path, entry)`, `launchPath()` |
| `ui/types.ts` | The report's TypeScript shape (keep in sync with `parser.rs`) |
| `App.tsx`, `ui/*.tsx` | The window, tabs and views |
| `fixtures/` | Test projects copied from the OrcaSlicer repo (`tests/data`, `resources/`), `cube_changed.3mf` (`cube_lines.3mf` with a `different_settings_to_system`), and `prusa_tetra.3mf`, a hand-written PrusaSlicer-style 3MF |

The 3MF layout follows `src/libslic3r/Format/bbs_3mf.cpp` in Snapmaker Orca.
