import { computed, effect, Image, mount, platform, Scroll, setColorScheme, signal, Storage, Text, View, type ViewRef } from "nsh";
import { currentWindow, isAvailable as isDesktop, Menu, type MenuItem } from "nsh/desktop";
import { homedir } from "os";
import { Tabs } from "nsh/base";
import { Inspector } from "3mf-inspector/native";
import { formatBytes } from "./ui/common";
import { ActionButton, ChoiceButton, IconButton, PageTab, SegmentedControl } from "./ui/controls";
import { Files } from "./ui/Files";
import { compareOverview, compareProjects, diffSummary } from "./ui/compare";
import { Objects } from "./ui/Objects";
import { ObjectsCompare } from "./ui/ObjectsCompare";
import { Overview } from "./ui/Overview";
import { OverviewCompare } from "./ui/OverviewCompare";
import { loadRecent, RecentFiles, recentMenu, saveRecent, splitPath, withRecent, type RecentActions } from "./ui/Recent";
import { Settings } from "./ui/Settings";
import { isLanguageChoice, language, languageChoice, setLanguageChoice, t, type LanguageChoice } from "./ui/i18n";
import type { Report } from "./ui/types";
import appIcon from "./resources/icon.png";
import chevronDownIcon from "./ui/icons/chevron-down.svg";
import languageIcon from "./ui/icons/language.svg";
import monitorIcon from "./ui/icons/monitor.svg";
import moonIcon from "./ui/icons/moon.svg";
import sunIcon from "./ui/icons/sun.svg";

type TabId = "overview" | "objects" | "settings" | "files";

/** How the app looks: the system's appearance, or light or dark whatever the system's. */
type Appearance = "system" | "light" | "dark";
const appearances = () =>
  [
    { value: "system", label: t().appearance.system, icon: monitorIcon },
    { value: "light", label: t().appearance.light, icon: sunIcon },
    { value: "dark", label: t().appearance.dark, icon: moonIcon },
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
    <SegmentedControl testID="appearance" options={appearances()} value={appearance()} onChange={chooseAppearance} />
  );

  // The language chosen (the system's unless one is), kept across launches.
  const chooseLanguage = (value: LanguageChoice) => {
    setLanguageChoice(value);
    Storage.setItem("language", value).catch(() => {});
  };
  Storage.getItem("language")
    .then((saved) => {
      if (isLanguageChoice(saved)) setLanguageChoice(saved);
    })
    .catch(() => {});
  /** Each language named in itself. */
  const languageNames = { en: "English", zh: "中文" } as const;
  /** The languages, the chosen one checked: each named in itself, the system's in the interface's. */
  const languageItems = (): MenuItem[] =>
    (
      [
        ["system", t().languages.system],
        ["en", languageNames.en],
        ["zh", languageNames.zh],
      ] as const
    ).map(([value, label]) => ({ label, checked: languageChoice() === value, onSelect: () => chooseLanguage(value) }));
  let languageButton: ViewRef | undefined;
  const languagePicker = () => (
    <View ref={(r) => (languageButton = r)}>
      {/* The language shown now, the system's too when it follows the system. */}
      <ChoiceButton
        icon={languageIcon}
        label={t().languages.label}
        value={languageNames[language()]}
        onPress={() => showMenuUnder(languageButton, languageItems())}
      />
    </View>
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
      error.set(t().errors.cannotCompare(e instanceof Error ? e.message : String(e)));
    }
  }
  async function compareWith() {
    error.set(null);
    try {
      const path = await Inspector.pick();
      if (path) await compareAgainst(path);
    } catch (e) {
      error.set(t().errors.cannotCompare(e instanceof Error ? e.message : String(e)));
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
    loading.set(splitPath(path).name);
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
      error.set(t().errors.chooseTwo(paths.length));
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
        error.set(t().errors.cannotCompare(e instanceof Error ? e.message : String(e)));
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
    error.set(t().errors.gone(splitPath(path).name));
    return true;
  }

  // The header's menus of recent files, each under its button: to open, and to compare with.
  let recentButton: ViewRef | undefined;
  let compareRecentButton: ViewRef | undefined;
  async function showMenuUnder(button: ViewRef | undefined, items: readonly (MenuItem | false)[]) {
    const at = await button?.measure();
    await Menu.popup(items, at ? { x: at.pagePosition.x, y: at.pagePosition.y + at.bounds.size.height + 4 } : undefined);
  }

  const isMac = platform.os === "macos";
  const isWindows = isDesktop && platform.os === "windows";
  const window = isDesktop ? currentWindow() : null;
  let windowedMode: "normal" | "maximized" = "normal";
  function toggleFullScreen() {
    const mode = window?.state()?.mode;
    if (!window || !mode) return;
    if (mode === "fullScreen") {
      window.setMode(windowedMode);
    } else {
      windowedMode = mode;
      window.setMode("fullScreen");
    }
  }

  const menus = computed<{ id: string; label: string; submenu: (MenuItem | false)[] }[]>(() => [
    {
      id: "file",
      label: t().menu.file,
      submenu: [
        { label: t().menu.open, shortcut: "mod+o", onSelect: pick },
        { label: t().menu.openRecent, submenu: recentMenu(recent(), missing(), recentActions, home, t().menu.clearMenu) },
        { type: "separator" },
        { label: t().menu.compareWith, disabled: !report(), onSelect: compareWith },
        {
          label: t().menu.compareWithRecent,
          disabled: !report(),
          submenu: recentMenu(comparable(), missing(), compareActions, home),
        },
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit", label: t().menu.exit },
      ],
    },
    {
      id: "edit",
      label: t().menu.edit,
      submenu: [
        { role: "undo", label: t().menu.undo },
        { role: "redo", label: t().menu.redo },
        { type: "separator" },
        { role: "cut", label: t().menu.cut },
        { role: "copy", label: t().menu.copy },
        { role: "paste", label: t().menu.paste },
        { role: "selectAll", label: t().menu.selectAll },
      ],
    },
    {
      id: "view",
      label: t().menu.view,
      submenu: [
        { label: t().menu.language, submenu: languageItems() },
        {
          label: t().menu.appearance,
          submenu: appearances().map(({ value, label }) => ({
            label, checked: appearance() === value, onSelect: () => chooseAppearance(value),
          })),
        },
        !isMac && { type: "separator" },
        !isMac && { label: t().menu.fullScreen, shortcut: "f11", onSelect: toggleFullScreen },
      ],
    },
  ]);

  if (window) {
    effect(() => {
      const opened = report();
      window.set({ title: opened ? `${opened.fileName} — 3MF Inspector` : "3MF Inspector" });
    });
    if (isWindows) {
      let iconSet = false;
      effect(() => {
        if (iconSet || !window.state()?.visible) return;
        iconSet = true;
        try {
          Inspector.setWindowIcon();
        } catch (error) {
          console.warn("Could not set the window icon", error);
        }
      });
    }
    effect(() =>
      Menu.setApplicationMenu([
        isMac && {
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
        ...menus(),
        isMac && {
          label: t().menu.window,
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
    ["overview", t().tabs.overview],
    ["objects", t().tabs.objects(report()?.objects.length ?? 0)],
    ["settings", t().tabs.settings(report()?.settings.length ?? 0)],
    ["files", t().tabs.files(report()?.entries.length ?? 0)],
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
      <If when={isWindows}>
        {/* NSH attaches the application menu to a hidden window on Windows. */}
        <View class="shrink-0 flex-row items-center gap-1 border-b border-border px-2 py-1">
          <Each of={menus()} key={(menu) => menu.id}>
            {(menu) => {
              let button: ViewRef | undefined;
              return (
                <View ref={(r) => (button = r)}>
                  <ActionButton label={menu().label} size="sm" variant="ghost" onPress={() => showMenuUnder(button, menu().submenu)} />
                </View>
              );
            }}
          </Each>
        </View>
      </If>
      <If
        when={report()}
        else={
          <View class="flex-1 min-h-0">
            <View class="shrink-0 flex-row items-center justify-end gap-2 px-5 pt-4">
              {languagePicker()}
              {appearancePicker()}
            </View>
            <Scroll bounces={false} class="flex-1 min-h-0" contentClass="grow items-center justify-center p-5 sm:p-8">
              <View class={`w-full shrink-0 gap-4 md:flex-row ${recent().length ? "max-w-3xl" : "max-w-md"}`}>
                <View
                  class={`min-w-0 justify-center gap-5 rounded-xl border border-dashed p-5 sm:p-7 md:flex-1 ${dragging() ? "border-info bg-info/10" : "border-border bg-muted/40"}`}
                >
                  <View class="gap-2">
                    <Image src={appIcon} class="-ms-1 size-11" />
                    <Text class="text-2xl font-semibold text-foreground">3MF Inspector</Text>
                    <Text class="text-sm text-muted-foreground">{t().start.drop}</Text>
                  </View>
                  <View class="flex-row flex-wrap items-center gap-2">
                    <ActionButton label={t().start.open} variant="primary" onPress={pick} />
                    <ActionButton label={t().start.compareTwo} variant="default" onPress={pickToCompare} />
                  </View>
                  <If when={loading()}>{(name) => <Text class="text-sm text-muted-foreground">{t().start.reading(name())}</Text>}</If>
                  <If when={error()}>{(msg) => <Text class="text-destructive text-sm">{msg()}</Text>}</If>
                </View>
                <If when={recent().length > 0}>
                  <View class="min-w-0 md:flex-1">
                    <RecentFiles
                      paths={recent()}
                      missing={missing()}
                      home={home}
                      {...recentActions}
                      onCompare={(path, against) => ifFound(path, (p) => compareRecent(p, against))}
                    />
                  </View>
                </If>
              </View>
            </Scroll>
          </View>
        }
      >
        {(r) => (
          <View class="flex-1" selectable>
            <View class="flex-row items-center gap-3 px-5 pt-4 pb-2">
              <View class="flex-1 gap-0.5">
                <Text class="text-foreground text-lg font-semibold" style={{ numberOfLines: 1 }}>{r().fileName}</Text>
                <Text class="text-xs text-muted-foreground" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
                  {formatBytes(r().fileSize)} · {r().summary.application || t().header.unknownApp} · {r().path}
                </Text>
                <If when={!r().summary.orcaFamily}>
                  <Text testID="not-orca" class="text-xs text-info">
                    {t().header.notOrca}
                  </Text>
                </If>
              </View>
              <If when={loading()}>{(name) => <Text class="text-sm text-muted-foreground">{t().start.reading(name())}</Text>}</If>
              {languagePicker()}
              {appearancePicker()}
              <View class="flex-row items-center gap-0.5">
                <ActionButton label={t().header.compareWith} onPress={compareWith} />
                <View ref={(r) => (compareRecentButton = r)}>
                  <IconButton
                    icon={chevronDownIcon}
                    label={t().menu.compareWithRecent}
                    onPress={() => showMenuUnder(compareRecentButton, recentMenu(comparable(), missing(), compareActions, home))}
                  />
                </View>
              </View>
              <View class="flex-row items-center gap-0.5">
                <ActionButton label={t().header.open} onPress={pick} />
                <View ref={(r) => (recentButton = r)}>
                  <IconButton
                    icon={chevronDownIcon}
                    label={t().menu.openRecent}
                    onPress={() =>
                      showMenuUnder(recentButton, recentMenu(recent(), missing(), recentActions, home, t().recent.clearRecent))
                    }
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
                    {t().header.comparingBefore}
                    <Text class="font-semibold">{o().fileName}</Text>
                    {t().header.comparingAfter(diff() ? diffSummary(diff()!) : null)}
                  </Text>
                  <ActionButton label={t().header.stopComparing} size="sm" onPress={() => other.set(null)} />
                </View>
              )}
            </If>
            <If when={dragging()}>
              <Text class="text-info px-5 pb-2 text-sm">{t().header.dropToOpen}</Text>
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
