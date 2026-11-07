<div align="center">
  <img src="resources/icon.png" alt="3MF Inspector" width="120" />
  <h1>3MF Inspector</h1>
  <p><em>A desktop app to look inside, check and compare the 3MF projects of Snapmaker Orca, OrcaSlicer and Bambu Studio</em></p>
  <p>English · <a href="README_CN.md">中文</a></p>
  <a href="https://github.com/shixiaozhong/3mf-inspector/actions/workflows/ci.yml"><img src="https://github.com/shixiaozhong/3mf-inspector/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <img src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey?style=flat-square" alt="Platform">
  <img src="https://img.shields.io/badge/nsh-0.4.0-orange?style=flat-square" alt="nsh 0.4.0">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue?style=flat-square" alt="License: Apache-2.0"></a>
</div>

<!-- Screenshot: add it under docs/images/ and reference it here, e.g. the Overview of a sliced project -->

> An unofficial tool maintained by an individual. It is not affiliated with or endorsed by Snapmaker, the OrcaSlicer project, Bambu Lab or Creality. The repository contains no files exported or copied from their applications: the test projects are written by a script in this repository, and the app only reads the 3MF files you open.

## Why

A slicer's 3MF project is a zip of XML, JSON and images: the meshes, a few hundred settings, the plates and what is on them, every object's and part's own settings, thumbnails and, once sliced, the slice results. The slicer shows it as one scene and keeps the rest out of sight. When a project prints differently than expected, or two versions of it differ and you don't know where, the answers are in those files, spread over `model_settings.config`, `project_settings.config`, `slice_info.config` and the models.

3MF Inspector reads a project the way Snapmaker Orca writes it and puts it in front of you: what is wrong with it, what it prints with, every setting and which ones differ from the system presets, each plate's objects and parts, and every file in the archive. Two projects compare side by side, tab by tab. Nothing is ever written to the 3MF.

## Quick start

You need [Rust](https://rustup.rs) (stable) and the [nsh](https://nsh.dev) 0.4.0 CLI (`curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.4.0 sh`).

```bash
git clone https://github.com/shixiaozhong/3mf-inspector.git
cd 3mf-inspector
nsh run                                                   # then drop a .3mf on the window, or "Open 3MF…" (⌘O)
INSPECT_3MF=project.3mf nsh run                           # or open a file at launch
INSPECT_3MF=new.3mf INSPECT_3MF_COMPARE=old.3mf nsh run   # or open new.3mf compared with old.3mf
```

A packaged app takes the files as arguments instead: one `.3mf` to open, a second to compare with.

<details>
<summary>The report as JSON, without the UI</summary>

```bash
cargo run --release --example inspect -- project.3mf
```

</details>

<details>
<summary>Build a macOS app</summary>

```bash
scripts/bundle-macos.sh             # builds target/release/package/3MF Inspector.app and a zip of it
scripts/bundle-macos.sh --install   # and copies it to ~/Applications/
```

The app needs macOS 14 or later. It is signed ad hoc for local use and is not notarized: on another Mac, confirm it in System Settings › Privacy & Security › Open Anyway. Double-clicking a `.3mf` in Finder does not open it yet; drop the file on the window, or `open -a "3MF Inspector" --args project.3mf`.

</details>

<details>
<summary>Build a portable Windows zip</summary>

On Windows (only Windows can embed the app's icon):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1
```

This builds `target\release\package\3mf-inspector-<version>-windows-x64.zip`. Unzip it anywhere and run `3MF Inspector.exe`; nothing is installed. The exe is not signed, so SmartScreen may ask to confirm it with "More info" → "Run anyway". "Open with" this exe opens a `.3mf` from Explorer.

</details>

Every CI run on `main` also builds both and keeps them for two weeks as the run's artifacts.

## Features

- **Health checks first**: errors, warnings and notes on the Overview: missing required files, broken `.rels` and component references, plates pointing to missing objects or thumbnails, filament count mismatches, out-of-range extruders, repaired meshes, slicing warnings, and keys that `different_settings_to_system` lists but the settings lack
- **Overview**: the project's key metadata by its keys in the file (title, designer, application, format version, model site id and region, origin, license); the print (printer, process, nozzle, layer height, objects, slice totals) beside the filaments; then the plates, each with its thumbnail, objects, filament colors and slice, one click from its objects
- **Objects**: by plate, a table of objects (filament, parts, faces); an object with more than one plain part expands to its parts (normal, negative, modifier, support blocker, embossed text…), each part's filament, own settings and mesh repairs
- **Settings**: all of `project_settings.config`, searched by words in any order with the matches highlighted; lists item by item, long G-code folded to its first lines; the keys that differ from the system presets, and where they differ (process, filament, printer)
- **Files**: every archive entry with its type, size and compressed size, in folders sorted with numbers by value; a preview of the whole file (images, or text with XML and JSON highlighting and folds), with find, match case and regex
- **Compare two projects**: in every tab until you stop. The Overview counts the plates, objects and settings that differ and puts both files' metadata, print and filaments side by side; the Objects tab pairs plates by number and objects by name, and lists what differs, down to a part's own settings, or that an object moved to another plate; the Settings tab compares key by key
- **Recent files**: the last ten, on the start screen, in File › Open Recent and under the buttons' ▾, to open or to compare with; a file moved or deleted since shows as not found
- **English and Chinese**: follows the system language or a choice from the globe button (or View › Language); light, dark and system appearance; both kept across launches

## Supported files

| Written by | What is read |
|---|---|
| Snapmaker Orca | Everything: the layout follows its `bbs_3mf.cpp` |
| OrcaSlicer, Bambu Studio, Creality Print | Everything they share with Snapmaker Orca; a note says Snapmaker Orca may convert their settings on load |
| Any other application (PrusaSlicer, Cura…) | The archive, the geometry and the 3MF checks; the window says that plates, settings and slice results are not read |

## Platforms

| Platform | Desktop app | Package |
|---|---|---|
| macOS | ✅ | `.app` and a zip (`scripts/bundle-macos.sh`) |
| Windows | ✅ (CI) | portable zip (`scripts/package-windows.ps1`) |
| Linux | — | — |

CI checks, builds and runs every test, the headless UI tests included, on macOS and Windows; the Rust parser's checks also run on Linux. The app is used day to day on macOS.

## Usage

| Action | macOS | Windows |
|---|---|---|
| Open a 3MF | `⌘O` | `Ctrl+O` |
| Find in a file's preview | `⌘F` | `Ctrl+F` |
| Next / previous match | `⌘G` / `⇧⌘G` (or Enter) | `Ctrl+G` / `Ctrl+Shift+G` (or Enter) |

| To compare | Do |
|---|---|
| Two files at once | Drop both on the window, or "Compare two files…" on the start screen: the newer (last modified) is compared with the older |
| The open file with another | "Compare with…", or its ▾ for a recent file |
| A recent file with another | Right-click it on the start screen › Compare With |

## Design principles

- **Read, never write**: the app opens 3MF files read-only; nothing is repaired or saved
- **Snapmaker Orca first**: its 3MF layout (`src/libslic3r/Format/bbs_3mf.cpp`) is the reference; the Orca family shares it, other slicers get what the 3MF standard says, and are told so
- **Report, never guess**: a check names the file and key it found the problem in; a value the file does not set shows as not set
- **Keys as the file has them**: settings and metadata show by their keys in the file, so what you see is what you can search for in the slicer or the archive

## FAQ

- **Will it change my 3MF?** No. Files are only read.
- **Which file is "this file" when two are compared?** The one opened first, or, for two dropped or chosen together, the newer one. Its column comes first.
- **Why are a PrusaSlicer project's settings not shown?** PrusaSlicer keeps them in its own format, which is not read; the geometry and the archive still are, and its config file can be previewed in the Files tab.
- **Does it read the G-code of a sliced project?** It lists and previews it in the Files tab and shows the slice results from `slice_info.config`; reading the G-code itself is planned.
- **How large a project can it open?** A 36 MB model parses in about 0.4 s.

## Development

```bash
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
nsh check        # cargo check, then the TSX type check
nsh build        # no warnings expected
nsh test         # Rust unit tests, then the headless UI tests (App.test.tsx)
python3 -I fixtures/generate.py --check   # the fixtures hold what the script writes
```

```
src/
├── parser.rs        # reads a 3MF into a Report (zip + streaming XML) and runs the health checks; no UI
└── lib.rs           # the Inspector module the TSX imports: open, preview, image, pick, recent files' checks
ui/
├── types.ts         # the report's TypeScript shape (keep in sync with parser.rs)
├── controls.tsx     # the app's styled controls, from the theme's tokens (nsh.json)
├── compare.ts       # how two projects differ
├── Recent.tsx       # the recent files: storage, the start screen's list and the menus
└── *.tsx            # the tabs: Overview, Objects, Settings, Files, and their compare views
App.tsx              # the window, the start screen, the header and the menu bar
App.test.tsx         # headless UI and unit tests
fixtures/            # test projects, all written by generate.py (the same contents every run)
examples/inspect.rs  # the report as JSON
scripts/             # macOS and Windows packaging, and the icon's drawing
resources/icon.png   # the app icon, drawn by scripts/icon.swift (swift scripts/icon.swift resources/icon.png)
```

The test projects are made by `fixtures/generate.py` from its own meshes, settings and thumbnails; its docstring says what each one is for. [CI](.github/workflows/ci.yml) runs formatting, clippy and the Rust tests on Linux, checks that the fixtures hold what the script writes (`--check`, entry by entry: each platform's zlib may compress them to other bytes), and runs `nsh check`, `nsh build` and `nsh test` on macOS and Windows (Windows with CRLF checkouts, as Git sets them up there).

## Acknowledgements

- [Snapmaker Orca](https://github.com/Snapmaker/OrcaSlicer) and [OrcaSlicer](https://github.com/SoftFever/OrcaSlicer): the 3MF layout this app reads comes from them
- [nsh](https://nsh.dev): the framework of the app, with its Coding Guides and Design Guides

## License

Apache License 2.0, see [LICENSE](LICENSE).
