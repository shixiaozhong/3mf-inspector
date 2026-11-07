import { mount, setColorScheme, signal, Storage, Text, View } from "nsh";
import { Tabs } from "nsh/base";
import { Inspector } from "3mf-inspector/native";
import { formatBytes } from "./ui/common";
import { ActionButton, PageTab, SegmentedControl } from "./ui/controls";
import { Files } from "./ui/Files";
import { Objects } from "./ui/Objects";
import { Overview } from "./ui/Overview";
import { Settings } from "./ui/Settings";
import type { Report } from "./ui/types";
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

  async function load(path: string) {
    loading.set(path.split("/").pop() ?? path);
    error.set(null);
    try {
      report.set(JSON.parse(await Inspector.open(path)) as Report);
      tab.set("overview");
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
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

  const launch = Inspector.launchPath();
  if (launch) load(launch);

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
        const file = e.uris.find((u) => u.toLowerCase().endsWith(".3mf")) ?? e.uris[0];
        if (file) load(file);
      }}
    >
      <If
        when={report()}
        else={
          <View class="flex-1 items-center justify-center p-8">
            <View class="absolute top-4 end-5">{appearancePicker()}</View>
            <View
              class={`min-w-md items-center justify-center gap-4 rounded-xl border-2 border-dashed p-12 ${dragging() ? "border-info" : "border-border"}`}
            >
              <Text class="text-foreground text-2xl font-semibold">3MF Inspector</Text>
              <Text class="text-muted-foreground">Drop a .3mf project here, or</Text>
              <ActionButton label="Open 3MF…" variant="primary" size="lg" onPress={pick} />
              <If when={loading()}>{(name) => <Text class="text-sm text-muted-foreground">Reading {name()}…</Text>}</If>
              <If when={error()}>{(msg) => <Text class="text-destructive text-sm">{msg()}</Text>}</If>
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
              <ActionButton label="Open 3MF…" onPress={pick} />
            </View>
            <If when={error()}>
              {(msg) => <Text class="text-destructive px-5 pb-2 text-sm">{msg()}</Text>}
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
              <If when={tab() === "overview"}>
                <Overview
                  report={r()}
                  onShowPlate={(index) => {
                    plateToShow.set(index);
                    tab.set("objects");
                  }}
                />
              </If>
              <If when={tab() === "objects"}>
                <Objects
                  objects={r().objects}
                  plates={r().plates}
                  filaments={r().summary.filaments}
                  showPlate={plateToShow()}
                  onShown={() => plateToShow.set(null)}
                />
              </If>
              <If when={tab() === "settings"}>
                <Settings settings={r().settings} summary={r().summary} fileName={r().fileName} />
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
