import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Badge, Field, focusRing, formatBytes, formatCount, formatDuration, SectionTitle, Swatch, Thumbnail } from "./common";
import type { Plate, Report } from "./types";

function PlateCard(props: { path: string; plate: Plate }) {
  const p = () => props.plate;
  return (
    <View class="rounded-lg border border-border bg-card p-3 gap-2" style={{ width: 220 }}>
      <If when={p().thumbnail} else={<View class="rounded-md bg-muted items-center justify-center" style={{ width: 194, height: 194 }}><Text class="text-xs text-muted-foreground">No thumbnail</Text></View>}>
        {(t) => <Thumbnail path={props.path} entry={t()} size={194} />}
      </If>
      <View class="flex-row items-center gap-2">
        <Text class="text-foreground font-semibold">Plate {p().index}</Text>
        <If when={p().name}>
          <Text class="text-sm text-muted-foreground flex-1" style={{ numberOfLines: 1 }}>{p().name}</Text>
        </If>
        <If when={p().locked}>
          <Badge label="Locked" />
        </If>
      </View>
      <Text class="text-sm text-muted-foreground">
        {p().instances.length} {p().instances.length === 1 ? "instance" : "instances"}
      </Text>
      <If when={p().slice}>
        {(s) => (
          <View class="gap-1">
            <If when={s().prediction}>
              {(t) => <Text class="text-foreground text-sm">⏱ {formatDuration(t())}</Text>}
            </If>
            <If when={s().weight}>
              {(w) => <Text class="text-foreground text-sm">⚖ {w().toFixed(1)} g</Text>}
            </If>
            <View class="flex-row gap-1 flex-wrap">
              <If when={s().supportUsed}>
                <Badge label="Supports" />
              </If>
              <If when={s().outside}>
                <Badge label="Outside bed" tone="destructive" />
              </If>
              <If when={s().warnings.length > 0}>
                <Badge label={`${s().warnings.length} warnings`} tone="warning" />
              </If>
            </View>
          </View>
        )}
      </If>
    </View>
  );
}

export function Overview(props: { report: Report; onShowIssues: () => void }) {
  const r = () => props.report;
  const s = () => props.report.summary;
  const counts = () => {
    const c = { error: 0, warning: 0, info: 0 };
    for (const i of r().issues) c[i.level]++;
    return c;
  };
  return (
    <Scroll class="flex-1" contentClass="p-5 gap-6">
      <If when={counts().error + counts().warning > 0}>
        <Button
          onPress={props.onShowIssues}
          class={`rounded-lg border p-3 flex-row items-center gap-2 ${counts().error ? "border-destructive" : "border-warning"} ${focusRing}`}
        >
          <Text class={counts().error ? "text-destructive" : "text-warning"}>
            {counts().error ? "✖" : "⚠"} {counts().error} errors, {counts().warning} warnings
          </Text>
          <Text class="text-sm text-muted-foreground">— view the Issues tab</Text>
        </Button>
      </If>

      <View class="gap-3">
        <SectionTitle title={`Plates (${r().plates.length})`} />
        <If when={r().plates.length > 0} else={<Text class="text-sm text-muted-foreground">No plate data: a plain 3MF.</Text>}>
          <View class="flex-row flex-wrap gap-3">
            <Each of={r().plates}>{(p) => <PlateCard path={r().path} plate={p()} />}</Each>
          </View>
        </If>
      </View>

      <View class="flex-row flex-wrap gap-8">
        <View class="gap-1" style={{ minWidth: 340, flex: 1 }}>
          <SectionTitle title="Project" />
          <Field label="Application" value={s().application} />
          <Field label="3MF version" value={s().formatVersion} />
          <Field label="Title" value={s().title} />
          <Field label="Designer" value={s().designer} />
          <Field label="File size" value={formatBytes(r().fileSize)} />
          <Field label="Objects" value={`${s().objectCount} · ${formatCount(s().triangleCount)} triangles`} />
          <Field label="Sliced" value={s().sliced ? "Yes" : "No"} />
        </View>
        <View class="gap-1" style={{ minWidth: 340, flex: 1 }}>
          <SectionTitle title="Presets" />
          <If when={s().hasProjectSettings} else={<Text class="text-sm text-muted-foreground py-1">No project settings in this file.</Text>}>
            <Field label="Printer" value={s().printer} />
            <Field label="Printer model" value={s().printerModel} />
            <Field label="Process" value={s().process} />
            <Field label="Nozzle" value={s().nozzle} />
            <Field label="Layer height" value={s().layerHeight} />
          </If>
        </View>
      </View>

      <If when={s().filaments.length > 0}>
        <View class="gap-2">
          <SectionTitle title={`Filaments (${s().filaments.length})`} />
          <Each of={s().filaments}>
            {(f) => (
              <View class="flex-row items-center gap-3 py-1">
                <Text class="text-sm text-muted-foreground" style={{ width: 20 }}>{f().index}</Text>
                <Swatch color={f().color} size={16} />
                <Text class="text-foreground text-sm" style={{ width: 60 }}>{f().kind || "—"}</Text>
                <Text class="text-foreground text-sm flex-1">{f().preset || "—"}</Text>
                <Text class="text-xs text-muted-foreground">{f().color}</Text>
              </View>
            )}
          </Each>
        </View>
      </If>
    </Scroll>
  );
}
