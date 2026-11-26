# AGENTS.md

Guidance for Codex and other coding agents in this repository.

## Overview

3MF Inspector is a desktop app that looks inside, checks and compares the 3MF projects of
Snapmaker Orca, OrcaSlicer and Bambu Studio (Creality Print shares their layout). It only ever
reads 3MF files. Built with [nsh](https://nsh.dev) 0.7.1 in mixed mode: the UI is TSX, the
parsing is a Rust crate (`nsh.json` has `"rust": "."` and no `"root"`). Targets: macOS and Windows.

Scope: Snapmaker Orca first. Its 3MF layout (`src/libslic3r/Format/bbs_3mf.cpp` in the Snapmaker
Orca / OrcaSlicer repos) is the reference; other Orca-family slicers get everything they share
with it; any other application's 3MF opens with its archive, geometry and 3MF checks only, and
the window says so.

```
App.tsx               # window, start screen, header, menu bar, recent files, comparing state
App.test.tsx          # headless UI tests and unit tests of the TS functions
src/parser.rs         # 3MF -> Report (zip + streaming XML) and the health checks; no UI code
src/lib.rs            # the `Inspector` native module TSX imports (`3mf-inspector/native`)
src/windows.rs        # Windows-only: the visible window's icon (windows-sys)
ui/types.ts           # the Report's TS shape: keep in sync with parser.rs (serde camelCase)
ui/controls.tsx       # the app's styled controls, from the theme's tokens; pages use these
ui/i18n.ts            # language choice and t()
ui/messages.ts        # every visible string, English and Chinese
ui/compare.ts         # how two projects differ (plates, objects, overview rows)
ui/Recent.tsx         # recent files: storage, the start screen's list, the menus
ui/*.tsx              # tabs: Overview, Objects, Settings, Files, and their compare views
fixtures/generate.py  # writes every test project in fixtures/
scripts/              # bundle-macos.sh, package-windows.ps1, icon.swift
resources/icon.png    # app icon (drawn by scripts/icon.swift)
examples/inspect.rs   # the Report as JSON, no UI
```

## Setup

- Rust (stable) and the nsh CLI at the version the project uses (CI's `NSH_VERSION`):
  `curl -fsSL https://nsh.dev/install.sh | NSH_VERSION=v0.7.1 sh` on macOS and Linux; on Windows,
  set `$env:NSH_VERSION = 'v0.7.1'` and run the release's `install.ps1`
  (`https://github.com/longbridge/nsh/releases/download/v0.7.1/install.ps1`).
- Python 3.10+ for `fixtures/generate.py`; Swift (Xcode command line tools) only to redraw the icon.
- `nsh check` generates the TypeScript declarations in `.nsh/types` (ignored by git), including
  `3mf-inspector/native.d.ts` from `src/lib.rs`. Run it once after cloning.

## Commands

```bash
nsh check                          # cargo check, then tsc against .nsh/types (generated from Rust)
nsh build                          # must print no warnings (CI fails on any "warn")
nsh test                           # cargo test, then App.test.tsx headless
nsh test App.test.tsx              # only the TS tests
cargo fmt --all --check            # rustfmt.toml: max_width 120, use_small_heuristics Max
cargo clippy --locked --all-targets -- -D warnings
python3 -I fixtures/generate.py --check   # fixtures hold what the script writes
nsh run                                                   # dev host; drop a .3mf on it
INSPECT_3MF=a.3mf nsh run                                 # open a file at launch
INSPECT_3MF=a.3mf INSPECT_3MF_COMPARE=b.3mf nsh run       # open a.3mf compared with b.3mf
cargo run --release --example inspect -- project.3mf      # Report as JSON
scripts/bundle-macos.sh [--install]                       # target/release/package/3MF Inspector.app + zip
powershell -ExecutionPolicy Bypass -File scripts\package-windows.ps1   # Windows portable zip
```

`nsh run`'s positional argument is the app's entry, not a file: use the environment variables.
A packaged app takes `.3mf` arguments (first opens, second compares).

Run `nsh check`, `nsh build`, `nsh test`, fmt and clippy before calling work done.

## Working with nsh

- Load the `nsh` skill before writing code, and the `nsh-design-guides` skill before designing or
  changing anything visible; follow their Coding Guides and Design Guides. Without the skills,
  read https://nsh.dev/docs/coding-guides.md and https://nsh.dev/docs/design-guides.md.
- Never invent an nsh API: look it up in `.nsh/types` (TSX) or the nsh crates' sources (Rust;
  `cargo metadata --format-version 1` gives where they are). The website follows the latest nsh;
  the project is on 0.7.1, so its types and sources win.
- Components run once; only bindings that read a changed signal run again. Read `t()`, props and
  signals inside JSX or a closure, never copy them at the top of a component.
- `List` cells are reused and can read their item once more after it is gone (a search filtered
  it out): renderers guard with a blank placeholder (`item() ?? blankSetting`, `blankRow`).
- Colors come from theme tokens (`nsh.json` `theme.cssVars`, classes like `text-muted-foreground`,
  `token("warning")`); no raw colors in presentation code except data (filament colors).
  Compose pages from `ui/controls.tsx`; extend it rather than styling base components per page.
- Desktop menus register commands and shortcuts through `Menu.setApplicationMenu` in an `effect`
  (App.tsx). macOS adds the app and Window menus. On Windows, File, Edit and View appear in the
  app window and open the same menu items with `Menu.popup` at the measured button position
  (`showMenuUnder`). The Windows File menu has Exit, and F11 toggles full screen.
- On macOS, open files by dragging them onto the window or passing them as launch arguments.
  Keep document types out of the bundle until the app can handle Finder's open-document events.
  On Windows, "Open with" passes the path as an argument.
- `os.platform()` (nsh's `os` module) says `"windows"`, not Node's `"win32"`; `platform.os` from
  `nsh` says the same.

## Parser and Report

- `ui/types.ts` mirrors `src/parser.rs`'s serialized `Report`; change both together.
- Every `Issue` has a `code`, named `params` and an English `message`. A new issue needs its code
  in both `en.issues` and `zh.issues` of `ui/messages.ts`; the English template must produce
  exactly the parser's `message`. Tests enforce both (`issue_codes_are_in_both_languages` in
  parser.rs, and an App.test.tsx test over the fixtures).
- Report what the file says; never repair or guess. Keys of the file (setting keys, metadata keys,
  file names) are shown as the file has them.

## Interface language

- Every visible string comes from `t()` (`ui/i18n.ts`), defined in `ui/messages.ts` for English
  and Chinese (`zh: Messages` must have every key). Keys name intent; strings with values are
  functions so each language orders and counts them; never assemble a sentence from fragments.
- Not translated: setting keys, metadata keys, file names, and Overview rows read straight from a
  key (`printer_settings_id`, `layer_height`…) which show that key.
- Chinese terms follow Snapmaker Orca's own translation
  (`localization/i18n/zh_CN/Snapmaker_Orca_zh_CN.po` in the OrcaSlicer repo): 盘, 对象, 零件,
  耗材丝, 工艺, 打印机, 预设, 负零件, 修改器, 支撑去除器, 支撑添加器, 文字浮雕. A project's settings
  are 参数 (设置 reads as the app's preferences, 配置 as a config file); the archive is "3MF 文件",
  never 归档. Chinese puts a space between numbers and CJK ("2 个盘").
- English UI uses sentence case; native menu items use title case (macOS convention).
- Tests run in English: `open()` gets `locale: "en-US"` (the `desktop` options) and the test file
  calls `setLanguageChoice("en")` for pure functions.

## Tests

- `App.test.tsx` runs from `asset:` URLs: build fixture paths with `fixturePath()` / `localPath()`
  (on Windows they become `\…` paths without a drive, as the app reports them). Tests have no
  filesystem access (`fs` is not granted); checks that read sources belong in Rust tests.
- Headless runs cannot answer the system's open dialog: flows that start with a picker are tested
  up to the dialog, or through drops and the `INSPECT_3MF*` variables.
- To see the UI, write a temporary `zz_shot.test.tsx` that opens `./App.tsx` (storage can preset
  `language`, `appearance`, `recent`) and calls `app.screenshot(path)` with a path outside the
  repository (a temporary directory), run it with `nsh test zz_shot.test.tsx --target macos`
  (environment variables reach the app), look at the PNG, then delete the test file.
  Screenshots need `--target macos`; headless runs have no pixels.

## Fixtures

- Every file in `fixtures/` is written by `fixtures/generate.py` from its own meshes, settings and
  thumbnails; its docstring says what each project is for and what the tests rely on. Never copy
  third-party or slicer-exported 3MF files into the repository: real projects from slicers or
  model sites are for local checks only.
- After changing the script, run it and commit the regenerated files. `--check` compares entries
  and uncompressed contents (each platform's zlib compresses to other bytes); thumbnails use stored
  deflate blocks so their bytes never depend on zlib.

## Git and CI

- Commit straight to `main`; no branches, no merge commits. Sync with `git pull --ff-only` (or
  `--rebase`). Only commit or push when the user asks.
- Commit subjects use conventional prefixes (`feat:`, `fix:`, `docs:`, `test:`, `ci:`, optional
  scope like `fix(settings):`), the body says what changed and why.
- A commit an AI wrote or helped write ends with a `Co-Authored-By:` line naming the tool and the
  model actually used, in the tool's own convention: Claude Code writes
  `Co-Authored-By: Claude <model> <noreply@anthropic.com>` (e.g. `Claude Opus 5.5`), Codex its own.
  Name the model in use now, never one copied from older commits. A commit a person wrote alone
  has none.
- Never force-push on your own. If history must be rewritten on the remote, prepare it locally
  and give the user the `git push --force-with-lease=main:<old sha> origin main` command.
- CI (`.github/workflows/ci.yml`): Linux runs fmt, clippy, cargo test and the fixtures check;
  macOS and Windows run `nsh check`, `nsh build` (no warnings), `nsh test`, then package and upload
  the zips as artifacts (two weeks). Actions are pinned by SHA. Runs on `main` queue one at a time;
  a newer pending run replaces an older pending one. The Windows job is slow (about 30 minutes).
- `nsh.json`'s `version` and `Cargo.toml`'s must match (the packaging scripts check it). The app
  id is still the placeholder `com.example.3mfinspector` on purpose: changing it resets the
  stored recent files and preferences.
