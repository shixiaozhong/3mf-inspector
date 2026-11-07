# 3MF Inspector

A desktop app for looking inside 3MF projects written by Snapmaker Orca, OrcaSlicer and Bambu Studio.
Snapmaker Orca comes first; the others share its 3MF layout (Creality Print writes it too). A 3MF from
any other application (PrusaSlicer, Cura…) opens with its archive, geometry and 3MF checks only, and the
window says so.
Built with [nsh](https://nsh.dev): the UI is TSX (`App.tsx`, `ui/`) and the parsing is Rust (`src/`).

- **Overview**: the health checks first (errors, warnings and notes: missing required files, broken `.rels` and component references, plates pointing to missing objects or thumbnails, filament count mismatches, out-of-range extruders, repaired meshes, slicing warnings); the project's key metadata by its keys (title, designer, application, format version, model site id and region, origin, license); the print (printer, process, nozzle, layer height, objects, slice totals) beside the filaments; then the plates, each with its thumbnail, objects, filament colors and slice, which open the Objects tab at that plate
- **Objects**: by plate, a table of objects (filament, parts, faces); those with more than one plain part expand to their parts (normal / negative / modifier / support blocker / embossed text…), each part's filament, setting overrides and mesh repairs
- **Settings**: all of `project_settings.config`, searched by words in any order with the matches highlighted; lists shown item by item, long G-code folded to its first lines; the keys that differ from the system presets (`different_settings_to_system`), with where they differ (process, filament, printer)
- **Files**: every archive entry with its type, size and compressed size, in folders sorted with numbers by value; click one to preview it whole (images, or text with XML/JSON highlighting and folds by tag or bracket; binaries are not shown), with find (⌘F, Enter / ⌘G for the next match, ⇧⌘G for the previous, match case and regex)

## Use

```sh
nsh run                                   # then drop a .3mf on the window, or press "Open 3MF…" (⌘O)
INSPECT_3MF=/path/to/project.3mf nsh run  # open a file at launch (a .3mf argument works too)
INSPECT_3MF=a.3mf INSPECT_3MF_COMPARE=b.3mf nsh run   # open a.3mf compared with b.3mf (or two .3mf arguments)
cargo run --release --example inspect -- project.3mf   # the same report as JSON, no UI
```

Two .3mf dropped together, or chosen with **Compare two files…** on the start screen, open the newer
(last modified) compared with the older. **Compare with…** puts another 3MF beside the open one, in every tab until Stop comparing: the
Overview counts the plates, objects and settings that differ and puts both files' project metadata, print
and filaments side by side, what differs outlined; the Objects tab pairs plates by number and objects by name, and lists what differs (a plate's name, lock,
filament map and slice; an object's filament, parts, faces, copies and own settings, its parts' too,
or that it is on another plate or in one file only); the Settings tab compares key by key.

The last ten projects opened are listed on the start screen, under the ▾ beside "Open 3MF…" and in
File › Open Recent; one moved or deleted since shows as not found. The ▾ beside "Compare with…" (and
File › Compare With Recent) compares with one of them, as a recent file's context menu on the start screen does (Compare With); a
file compared with joins them too.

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
| `ui/compare.ts`, `ui/OverviewCompare.tsx`, `ui/ObjectsCompare.tsx` | How two projects differ, and the Overview and Objects tabs while comparing |
| `ui/Recent.tsx` | The recent files: kept in the app's storage, the start screen's list and the menus' items |
| `ui/controls.tsx` | The app's styled controls (buttons, fields, tabs, badges, tags, highlighted text), from the theme's tokens (`nsh.json`); pages use these |
| `App.tsx`, `ui/*.tsx` | The window, tabs and views |
| `fixtures/` | Test projects, all written by `fixtures/generate.py` (`python3 fixtures/generate.py`; the same bytes every run): `cube.3mf` (Snapmaker Orca), `cube_changed.3mf` (with a `different_settings_to_system`), `cube_v2.3mf` (another version of the cube, to compare with), `bambu_plate.3mf` (Bambu Studio, with a plate thumbnail), `geometry_only.3mf` and `prusa_tetra.3mf` (PrusaSlicer). The script says what each one is for |

The 3MF layout follows `src/libslic3r/Format/bbs_3mf.cpp` in Snapmaker Orca.
