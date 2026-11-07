import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import { Badge, focusRing, hint } from "./controls";
import { Field, formatCount, formatDuration, SectionTitle, Swatch, Thumbnail } from "./common";
import { issueText, t } from "./i18n";
import type { Filament, Issue, Kv, Obj, Plate, Report } from "./types";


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
      tooltip={hint(t().overview.showObjects)}
      class={`rounded-lg border border-border bg-card p-2.5 gap-2 select-none hover:bg-muted ${focusRing}`}
    >
      <If
        when={p().thumbnail}
        else={
          <View class="w-full aspect-square rounded-md bg-muted items-center justify-center">
            <Text class="text-xs text-muted-foreground">{t().overview.noThumbnail}</Text>
          </View>
        }
      >
        {(t) => <Thumbnail path={props.path} entry={t()} />}
      </If>
      <View class="flex-row items-center gap-2">
        <Text class="text-foreground text-sm font-semibold">{t().common.plate(p().index)}</Text>
        <If when={p().name}>
          <Text class="text-sm text-muted-foreground flex-1" style={{ numberOfLines: 1 }}>
            {p().name}
          </Text>
        </If>
        <If when={p().locked}>
          <Badge label={t().overview.locked} />
        </If>
      </View>
      <View class="flex-row items-center gap-2">
        <Text class="text-sm text-muted-foreground">{t().common.objects(objectCount(p()))}</Text>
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
              <Badge label={t().overview.supports} />
            </If>
            <If when={s().outside}>
              <Badge label={t().overview.outsideBed} tone="destructive" />
            </If>
            <If when={s().warnings.length > 0}>
              <Badge label={t().overview.warnings(s().warnings.length)} tone="warning" />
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
        <SectionTitle title={t().overview.project} />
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
      <Text class="text-foreground text-sm flex-1">{issueText(props.issue)}</Text>
    </View>
  );
}

/** The health checks, first on the page: errors, then warnings, then notes (info), as the
 * parser orders them, each with its icon. Nothing at all when the file has none. */
function Issues(props: { issues: Issue[] }) {
  return (
    <If when={props.issues.length > 0}>
      <View class="gap-1">
        <SectionTitle title={t().overview.issues(props.issues.length)} />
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
  const of = t().overview.slicedPlates(sliced.length, plates.length);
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
          <SectionTitle title={t().overview.print} />
          <If
            when={s().hasProjectSettings}
            else={<Text class="text-sm text-muted-foreground py-1">{t().overview.noProjectSettings}</Text>}
          >
            {/* Read from these keys of project_settings.config: shown by them, as the file has them. */}
            <Field isKey label="printer_settings_id" value={s().printer} />
            <Field isKey label="printer_model" value={s().printerModel} />
            <Field isKey label="print_settings_id" value={s().process} />
            <Field isKey label="nozzle_diameter" value={s().nozzle} />
            <Field isKey label="layer_height" value={s().layerHeight} />
          </If>
          <Field
            label={t().overview.objects}
            value={t().overview.objectsValue(formatCount(s().objectCount), formatCount(s().triangleCount))}
          />
          <Field label={t().overview.sliced} value={sliceTotals(r().plates) ?? t().common.no} />
        </View>
        <View class="min-w-80 flex-1 gap-1">
          <SectionTitle title={t().overview.filaments(s().filaments.length)} />
          <If when={s().filaments.length > 0} else={<Text class="text-sm text-muted-foreground py-1">{t().overview.noFilaments}</Text>}>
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
        <SectionTitle title={t().overview.plates(r().plates.length)} />
        <If when={r().plates.length > 0} else={<Text class="text-sm text-muted-foreground">{t().overview.noPlates}</Text>}>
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
