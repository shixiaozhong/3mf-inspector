import { computed, effect, mount, setColorScheme, signal, Storage, Text, View, type ViewRef } from "nsh";
import { isAvailable as isDesktop, Menu, type MenuItem } from "nsh/desktop";
import { homedir } from "os";
import { Tabs } from "nsh/base";
import { Inspector } from "3mf-inspector/native";
import { formatBytes } from "./ui/common";
import { ActionButton, IconButton, PageTab, SegmentedControl } from "./ui/controls";
import { Files } from "./ui/Files";
import { compareOverview, compareProjects, diffSummary } from "./ui/compare";
import { Objects } from "./ui/Objects";
import { ObjectsCompare } from "./ui/ObjectsCompare";
import { Overview } from "./ui/Overview";
import { OverviewCompare } from "./ui/OverviewCompare";
import { loadRecent, RecentFiles, recentMenu, saveRecent, splitPath, withRecent, type RecentActions } from "./ui/Recent";
import { Settings } from "./ui/Settings";
import type { Report } from "./ui/types";
import chevronDownIcon from "./ui/icons/chevron-down.svg";
import monitorIcon from "./ui/icons/monitor.svg";
import moonIcon from "./ui/icons/moon.svg";
import sunIcon from "./ui/icons/sun.svg";

type TabId = "overview" | "objects" | "settings" | "files";

/** How the app looks: the system's appearance, or light or dark whatever the system's. */
type Appearance = "system" | "light" | "dark";
const appearances = [
  { value: "system", label: "System", icon: monitorIcon },
  { value: "light", label: "Light", icon: sunIcon },
  { value: "dark", label: "Dark", icon: moonIcon },
] as const;
const isAppearance = (v: string | null): v is Appearance => v === "system" || v === "light" || v === "dark";

function App() {
  const report = signal<Report | null>(null);
  const error = signal<string | null>(null);
  const loading = signal<string | null>(null);
  const dragging = signal(false);
  const tab = signal<TabId>("overview");
  // A plate the Objects tab shows when it opens (pressed in the Overview), until it has.
  const plateToShow = signal<number | null>(null);
  // The appearance chosen, kept across launches.
  const appearance = signal<Appearance>("system");
  const chooseAppearance = (value: Appearance) => {
    appearance.set(value);
    setColorScheme(value);
    Storage.setItem("appearance", value).catch(() => {});
  };
  Storage.getItem("appearance")
    .then((saved) => {
      if (isAppearance(saved)) {
        appearance.set(saved);
        setColorScheme(saved);
      }
    })
    .catch(() => {});
  const appearancePicker = () => (
    <SegmentedControl testID="appearance" options={appearances} value={appearance()} onChange={chooseAppearance} />
  );

  // Another project this one is compared with, while it is, and how they differ.
  const other = signal<Report | null>(null);
  const diff = computed(() => {
    const [r, o] = [report(), other()];
    return r && o ? compareProjects(r, o) : null;
  });
  async function compareAgainst(path: string) {
    try {
      const opened = JSON.parse(await Inspector.open(path)) as Report;
      other.set(opened);
      await recentLoaded;
      setRecent(withRecent(recent(), opened.path));
    } catch (e) {
      error.set(`Cannot compare: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  async function compareWith() {
    error.set(null);
    try {
      const path = await Inspector.pick();
      if (path) await compareAgainst(path);
    } catch (e) {
      error.set(`Cannot compare: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // The projects opened lately, newest first, and those of them not found any more.
  const recent = signal<string[]>([]);
  const missing = signal<string[]>([]);
  const home = (() => {
    try {
      return homedir();
    } catch {
      return undefined;
    }
  })();
  const setRecent = (list: string[]) => {
    recent.set(list);
    missing.set(Inspector.missing(list));
    saveRecent(list);
  };
  const removeRecent = (path: string) => setRecent(recent().filter((p) => p !== path));
  const clearRecent = () => setRecent([]);
  const recentActions: RecentActions = {
    onOpen: (path) => ifFound(path, load),
    onRemove: removeRecent,
    onClear: clearRecent,
  };
  // The recent files to compare with: all but the open one.
  const compareActions: RecentActions = {
    onOpen: (path) => ifFound(path, (p) => {
      error.set(null);
      compareAgainst(p);
    }),
    onRemove: removeRecent,
    onClear: clearRecent,
  };
  const comparable = () => recent().filter((p) => p !== report()?.path);
  // Loaded before a project opens, so that one goes first.
  const recentLoaded = loadRecent().then((list) => {
    recent.set(list);
    missing.set(Inspector.missing(list));
  });

  /** Opens `path`: whether it opened. */
  async function load(path: string): Promise<boolean> {
    loading.set(path.split("/").pop() ?? path);
    error.set(null);
    try {
      const opened = JSON.parse(await Inspector.open(path)) as Report;
      report.set(opened);
      other.set(null);
      tab.set("overview");
      await recentLoaded;
      setRecent(withRecent(recent(), opened.path));
      return true;
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      loading.set(null);
    }
  }

  async function pick() {
    try {
      const path = await Inspector.pick();
      if (path) await load(path);
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    }
  }

  /** Opens the newer of two files compared with the older: a newer version beside the one
   * before. Says so when they are not two. */
  async function openToCompare(paths: string[]) {
    if (paths.length !== 2) {
      error.set(`Choose two .3mf files to compare, not ${paths.length}.`);
      return;
    }
    const [newer, older] = Inspector.newestFirst(paths);
    if (await load(newer)) await compareAgainst(older);
  }

  async function pickToCompare() {
    error.set(null);
    try {
      const paths = await Inspector.pickToCompare();
      if (paths) await openToCompare(paths);
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    }
  }

  /** Opens recent file `path` compared with `against`, or with a file the user chooses first
   * (`against` null): nothing opens until there is one to compare with. */
  async function compareRecent(path: string, against: string | null) {
    error.set(null);
    let other = against;
    if (other == null) {
      try {
        other = await Inspector.pick();
      } catch (e) {
        error.set(`Cannot compare: ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
      if (!other) return;
    } else if (gone(other)) {
      return;
    }
    if (await load(path)) await compareAgainst(other);
  }

  /** Does `then` with a recent file, unless it has gone: then says so, and the lists show it
   * not found. */
  function ifFound(path: string, then: (path: string) => void) {
    if (!gone(path)) then(path);
  }

  /** Whether recent file `path` has gone: then says so, and the lists show it not found. */
  function gone(path: string): boolean {
    if (Inspector.missing([path]).length === 0) return false;
    missing.set(Inspector.missing(recent()));
    error.set(`Cannot find ${splitPath(path).name}: it was moved or deleted.`);
    return true;
  }

  // The header's menus of recent files, each under its button: to open, and to compare with.
  let recentButton: ViewRef | undefined;
  let compareRecentButton: ViewRef | undefined;
  async function showMenuUnder(button: ViewRef | undefined, items: MenuItem[]) {
    const at = await button?.measure();
    await Menu.popup(items, at ? { x: at.pagePosition.x, y: at.pagePosition.y + at.bounds.size.height + 4 } : undefined);
  }

  // The menu bar: File › Open… (⌘O) and Open Recent, with the standard app, Edit and Window menus.
  if (isDesktop) {
    effect(() =>
      Menu.setApplicationMenu([
        {
          label: "3MF Inspector",
          submenu: [
            { role: "about" },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "showAll" },
            { type: "separator" },
            { role: "quit" },
          ],
        },
        {
          label: "File",
          submenu: [
            { label: "Open…", shortcut: "mod+o", onSelect: pick },
            { label: "Open Recent", submenu: recentMenu(recent(), missing(), recentActions, home) },
            { type: "separator" },
            { label: "Compare With…", disabled: !report(), onSelect: compareWith },
            {
              label: "Compare With Recent",
              disabled: !report(),
              submenu: recentMenu(comparable(), missing(), compareActions, home),
            },
            { type: "separator" },
            { role: "close" },
          ],
        },
        {
          label: "Edit",
          submenu: [
            { role: "undo" },
            { role: "redo" },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            { role: "selectAll" },
          ],
        },
        {
          label: "Window",
          submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "toggleFullScreen" }],
        },
      ]),
    );
  }

  const launch = Inspector.launchPath();
  if (launch) {
    const against = Inspector.launchComparePath();
    load(launch).then(() => {
      if (against && report()) compareAgainst(against);
    });
  }

  const tabs = (): [TabId, string][] => [
    ["overview", "Overview"],
    ["objects", `Objects (${report()?.objects.length ?? 0})`],
    ["settings", `Settings (${report()?.settings.length ?? 0})`],
    ["files", `Files (${report()?.entries.length ?? 0})`],
  ];

  return (
    <View
      class="flex-1 bg-background"
      onFileDragEnter={() => dragging.set(true)}
      onFileDragLeave={() => dragging.set(false)}
      onFileDrop={(e) => {
        dragging.set(false);
        // One .3mf opens; two compare (the newer with the older).
        const projects = e.uris.filter((u) => u.toLowerCase().endsWith(".3mf"));
        const file = projects[0] ?? e.uris[0];
        if (projects.length >= 2) openToCompare(projects);
        else if (file) load(file);
      }}
    >
      <If
        when={report()}
        else={
          <View class="flex-1 items-center justify-center p-8">
            <View class="absolute top-4 end-5">{appearancePicker()}</View>
            <View class="w-md gap-6">
              <View
                class={`items-center justify-center gap-4 rounded-xl border-2 border-dashed p-12 ${dragging() ? "border-info" : "border-border"}`}
              >
                <Text class="text-foreground text-2xl font-semibold">3MF Inspector</Text>
                <Text class="text-muted-foreground">Drop a .3mf project here, or two to compare</Text>
                <View class="items-center gap-2">
                  <ActionButton label="Open 3MF…" variant="primary" size="lg" onPress={pick} />
                  <ActionButton label="Compare two files…" variant="ghost" onPress={pickToCompare} />
                </View>
                <If when={loading()}>{(name) => <Text class="text-sm text-muted-foreground">Reading {name()}…</Text>}</If>
                <If when={error()}>{(msg) => <Text class="text-destructive text-sm">{msg()}</Text>}</If>
              </View>
              <If when={recent().length > 0}>
                <RecentFiles
                  paths={recent()}
                  missing={missing()}
                  home={home}
                  {...recentActions}
                  onCompare={(path, against) => ifFound(path, (p) => compareRecent(p, against))}
                />
              </If>
            </View>
          </View>
        }
      >
        {(r) => (
          <View class="flex-1" selectable>
            <View class="flex-row items-center gap-3 px-5 pt-4 pb-2">
              <View class="flex-1 gap-0.5">
                <Text class="text-foreground text-lg font-semibold" style={{ numberOfLines: 1 }}>{r().fileName}</Text>
                <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
                  {formatBytes(r().fileSize)} · {r().summary.application || "unknown application"} · {r().path}
                </Text>
                <If when={!r().summary.orcaFamily}>
                  <Text testID="not-orca" class="text-xs text-info">
                    Not an Orca-family project: plates, settings and slice results are not read
                  </Text>
                </If>
              </View>
              <If when={loading()}>{(name) => <Text class="text-sm text-muted-foreground">Reading {name()}…</Text>}</If>
              {appearancePicker()}
              <View class="flex-row items-center gap-0.5">
                <ActionButton label="Compare with…" onPress={compareWith} />
                <View ref={(r) => (compareRecentButton = r)}>
                  <IconButton
                    icon={chevronDownIcon}
                    label="Compare With Recent"
                    onPress={() => showMenuUnder(compareRecentButton, recentMenu(comparable(), missing(), compareActions, home))}
                  />
                </View>
              </View>
              <View class="flex-row items-center gap-0.5">
                <ActionButton label="Open 3MF…" onPress={pick} />
                <View ref={(r) => (recentButton = r)}>
                  <IconButton
                    icon={chevronDownIcon}
                    label="Open Recent"
                    onPress={() => showMenuUnder(recentButton, recentMenu(recent(), missing(), recentActions, home))}
                  />
                </View>
              </View>
            </View>
            <If when={error()}>
              {(msg) => <Text class="text-destructive px-5 pb-2 text-sm">{msg()}</Text>}
            </If>
            <If when={other()}>
              {(o) => (
                <View testID="comparing" class="flex-row items-center gap-3 mx-5 mb-2 rounded-md bg-muted px-3 py-1.5">
                  <Text class="flex-1 text-sm text-foreground" style={{ numberOfLines: 1 }}>
                    Comparing with <Text class="font-semibold">{o().fileName}</Text>
                    {diff() ? `: ${diffSummary(diff()!)}` : ""}
                  </Text>
                  <ActionButton label="Stop comparing" size="sm" onPress={() => other.set(null)} />
                </View>
              )}
            </If>
            <If when={dragging()}>
              <Text class="text-info px-5 pb-2 text-sm">Drop to open</Text>
            </If>
            <Tabs class="flex-row gap-1 px-4 border-b border-border">
              <Each of={tabs()} key={(t) => t[0]}>
                {(t) => <PageTab label={t()[1]} selected={tab() === t()[0]} onPress={() => tab.set(t()[0])} />}
              </Each>
            </Tabs>
            <View class="flex-1">
              <If when={tab() === "overview" ? diff() : null}>
                {(d) => (
                  <OverviewCompare
                    diff={d()}
                    sections={compareOverview(r(), other()!)}
                    hereName={r().fileName}
                    thereName={other()!.fileName}
                    onShowObjects={() => tab.set("objects")}
                    onShowSettings={() => tab.set("settings")}
                  />
                )}
              </If>
              <If when={tab() === "overview" && !diff()}>
                <Overview
                  report={r()}
                  onShowPlate={(index) => {
                    plateToShow.set(index);
                    tab.set("objects");
                  }}
                />
              </If>
              <If when={tab() === "objects" ? diff() : null}>
                {(d) => <ObjectsCompare plates={d().plates} hereName={r().fileName} thereName={other()?.fileName ?? ""} />}
              </If>
              <If when={tab() === "objects" && !diff()}>
                <Objects
                  objects={r().objects}
                  plates={r().plates}
                  filaments={r().summary.filaments}
                  showPlate={plateToShow()}
                  onShown={() => plateToShow.set(null)}
                />
              </If>
              <If when={tab() === "settings"}>
                <Settings
                  settings={r().settings}
                  summary={r().summary}
                  fileName={r().fileName}
                  compare={other() ? { name: other()!.fileName, settings: other()!.settings } : null}
                />
              </If>
              <If when={tab() === "files"}>
                <Files path={r().path} entries={r().entries} />
              </If>
            </View>
          </View>
        )}
      </If>
    </View>
  );
}

mount(App);
