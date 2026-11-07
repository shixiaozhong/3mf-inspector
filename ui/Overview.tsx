import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Badge, focusRing, hint } from "./controls";
import { Field, formatCount, formatDuration, SectionTitle, Swatch, Thumbnail } from "./common";
import type { Filament, Issue, Kv, Obj, Plate, Report } from "./types";

/** "1 object", "2 objects". */
const count = (n: number, one: string) => `${formatCount(n)} ${n === 1 ? one : `${one}s`}`;

/** The colors a plate prints with: the sliced filaments when it was sliced, else its
 * objects' filaments from the project's list, each once, in filament order. */
export function plateColors(plate: Plate, objects: Obj[], filaments: Filament[]): string[] {
  if (plate.slice && plate.slice.filaments.length > 0) return plate.slice.filaments.map((f) => f.color);
  const ids = new Set(plate.instances.map((i) => i.objectId));
  const used = new Set(objects.filter((o) => ids.has(o.id)).map((o) => o.extruder));
  return filaments.filter((f) => used.has(String(f.index))).map((f) => f.color);
}

/** The objects on a plate, each counted once however many times it is placed. */
const objectCount = (plate: Plate) => new Set(plate.instances.map((i) => i.objectId)).size;

/** A plate: its picture, number and name, its objects and colors, and its slice when it has
 * one. Pressing it shows its objects. */
function PlateCard(props: { path: string; plate: Plate; colors: string[]; onPress: () => void }) {
  const p = () => props.plate;
  return (
    <Button
      onPress={props.onPress}
      tooltip={hint("Show its objects")}
      class={`rounded-lg border border-border bg-card p-2.5 gap-2 select-none hover:bg-muted ${focusRing}`}
    >
      <If
        when={p().thumbnail}
        else={
          <View class="w-full aspect-square rounded-md bg-muted items-center justify-center">
            <Text class="text-xs text-muted-foreground">No thumbnail</Text>
          </View>
        }
      >
        {(t) => <Thumbnail path={props.path} entry={t()} />}
      </If>
      <View class="flex-row items-center gap-2">
        <Text class="text-foreground text-sm font-semibold">Plate {p().index}</Text>
        <If when={p().name}>
          <Text class="text-sm text-muted-foreground flex-1" style={{ numberOfLines: 1 }}>
            {p().name}
          </Text>
        </If>
        <If when={p().locked}>
          <Badge label="Locked" />
        </If>
      </View>
      <View class="flex-row items-center gap-2">
        <Text class="text-sm text-muted-foreground">{count(objectCount(p()), "object")}</Text>
        <View class="flex-row gap-1">
          <Each of={props.colors} key="index">{(c) => <Swatch color={c()} />}</Each>
        </View>
      </View>
      <If when={p().slice}>
        {(s) => (
          <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
            <If when={s().prediction}>{(t) => <Text class="text-sm text-foreground">{formatDuration(t())}</Text>}</If>
            <If when={s().weight}>{(w) => <Text class="text-sm text-foreground tabular-nums">{w().toFixed(1)} g</Text>}</If>
            <If when={s().supportUsed}>
              <Badge label="Supports" />
            </If>
            <If when={s().outside}>
              <Badge label="Outside bed" tone="destructive" />
            </If>
            <If when={s().warnings.length > 0}>
              <Badge label={count(s().warnings.length, "warning")} tone="warning" />
            </If>
          </View>
        )}
      </If>
    </Button>
  );
}

/** The model metadata keys worth reading, in this order: what the project is, what saved it
 * in which format version, and where it comes from (a model site's id, region, origin, license). */
const projectKeys = [
  "Title",
  "Designer",
  "Application",
  "BambuStudio:3mfVersion",
  "DesignModelId",
  "DesignRegion",
  "Origin",
  "License",
];

/** Those of `projectKeys` the file sets, as it has them; empty ones (and "[]") left out. */
export function projectInfo(metadata: Kv[]): Kv[] {
  return projectKeys
    .map((key) => ({ key, value: metadata.find((kv) => kv.key === key)?.value.trim() ?? "" }))
    .filter((kv) => kv.value && kv.value !== "[]");
}

/** The project's key metadata, first on the page, each by its key in the file. Two columns,
 * as wide as the print's and the filaments' below (the keys come in pairs: title and designer,
 * application and version, model and region, origin and license); one on a narrow window. */
function ProjectInfo(props: { metadata: Kv[] }) {
  return (
    <If when={projectInfo(props.metadata).length > 0}>
      <View class="gap-1">
        <SectionTitle title="Project" />
        <View class="grid grid-cols-1 min-[720px]:grid-cols-2 gap-x-10">
          <Each of={projectInfo(props.metadata)}>
            {(kv) => (
              <View class="flex-row items-baseline gap-3 py-1">
                <Text class="w-48 text-xs font-mono text-muted-foreground">{kv().key}</Text>
                <Text class="flex-1 text-sm text-foreground">{kv().value}</Text>
              </View>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}

const icons = { error: "✖", warning: "⚠", info: "ℹ" } as const;
const iconClasses = { error: "text-destructive", warning: "text-warning", info: "text-info" } as const;

function IssueRow(props: { issue: Issue }) {
  return (
    <View class="flex-row gap-3 py-1 items-start">
      <Text class={`w-4 text-sm ${iconClasses[props.issue.level]}`}>{icons[props.issue.level]}</Text>
      <Text class="text-foreground text-sm flex-1">{props.issue.message}</Text>
    </View>
  );
}

/** The health checks, first on the page: errors, then warnings, then notes (info), as the
 * parser orders them, each with its icon. Nothing at all when the file has none. */
function Issues(props: { issues: Issue[] }) {
  return (
    <If when={props.issues.length > 0}>
      <View class="gap-1">
        <SectionTitle title={`Issues (${props.issues.length})`} />
        <Each of={props.issues}>{(i) => <IssueRow issue={i()} />}</Each>
      </View>
    </If>
  );
}

/** The project's slice: how many plates are sliced, and their time and weight together. */
export function sliceTotals(plates: Plate[]): string | null {
  const sliced = plates.filter((p) => p.slice && (p.slice.prediction ?? 0) > 0);
  if (sliced.length === 0) return null;
  const time = sliced.reduce((t, p) => t + (p.slice?.prediction ?? 0), 0);
  const weight = sliced.reduce((w, p) => w + (p.slice?.weight ?? 0), 0);
  const of = sliced.length === plates.length ? count(plates.length, "plate") : `${sliced.length} of ${count(plates.length, "plate")}`;
  return `${of} · ${formatDuration(time)}${weight > 0 ? ` · ${weight.toFixed(1)} g` : ""}`;
}

export function Overview(props: { report: Report; onShowPlate: (index: number) => void }) {
  const r = () => props.report;
  const s = () => props.report.summary;
  return (
    <Scroll class="flex-1" contentClass="p-5 gap-6">
      <Issues issues={r().issues} />

      <ProjectInfo metadata={r().metadata} />

      {/* What prints it, with what, and its slice. */}
      <View class="flex-row flex-wrap gap-x-10 gap-y-6">
        <View class="min-w-80 flex-1 gap-1">
          <SectionTitle title="Print" />
          <If
            when={s().hasProjectSettings}
            else={<Text class="text-sm text-muted-foreground py-1">No project settings in this file.</Text>}
          >
            <Field label="Printer" value={s().printer} />
            <Field label="Printer model" value={s().printerModel} />
            <Field label="Process" value={s().process} />
            <Field label="Nozzle" value={s().nozzle} />
            <Field label="Layer height" value={s().layerHeight} />
          </If>
          <Field label="Objects" value={`${formatCount(s().objectCount)} · ${formatCount(s().triangleCount)} faces`} />
          <Field label="Sliced" value={sliceTotals(r().plates) ?? "No"} />
        </View>
        <View class="min-w-80 flex-1 gap-1">
          <SectionTitle title={`Filaments (${s().filaments.length})`} />
          <If when={s().filaments.length > 0} else={<Text class="text-sm text-muted-foreground py-1">No filaments listed.</Text>}>
            <Each of={s().filaments}>
              {(f) => (
                <View class="flex-row items-center gap-3 py-1">
                  <Text class="w-5 text-sm text-muted-foreground tabular-nums">{f().index}</Text>
                  <Swatch color={f().color} />
                  <Text class="w-14 text-foreground text-sm">{f().kind || "—"}</Text>
                  <Text class="text-foreground text-sm flex-1" style={{ numberOfLines: 1 }}>
                    {f().preset || "—"}
                  </Text>
                  <Text class="text-xs text-muted-foreground font-mono">{f().color}</Text>
                </View>
              )}
            </Each>
          </If>
        </View>
      </View>

      <View class="gap-3">
        <SectionTitle title={`Plates (${r().plates.length})`} />
        <If when={r().plates.length > 0} else={<Text class="text-sm text-muted-foreground">No plate data: a plain 3MF.</Text>}>
          {/* As many columns as fit, each at least 11rem: the row fills the width. */}
          <View class="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">
            <Each of={r().plates}>
              {(p) => (
                <PlateCard
                  path={r().path}
                  plate={p()}
                  colors={plateColors(p(), r().objects, s().filaments)}
                  onPress={() => props.onShowPlate(p().index)}
                />
              )}
            </Each>
          </View>
        </If>
      </View>

    </Scroll>
  );
}
