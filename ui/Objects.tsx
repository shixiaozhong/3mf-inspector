import { Scroll, signal, Text, View, type ScrollRef } from "nsh";
import { Collapsible } from "nsh/base";
import { formatCount, subtypeName, Swatch } from "./common";
import { Badge, focusRingInset, hint } from "./controls";
import { t } from "./i18n";
import type { Filament, Kv, Obj, Part, Plate } from "./types";

// The columns' widths, shared by the header and the rows so they line up.
const filamentColumn = "w-44";
const partsColumn = "w-16";
const facesColumn = "w-28";


/** One group of the page: a plate and the objects on it, or the objects on none. */
export interface PlateGroup {
  plate: Plate | null;
  /** The objects, in the order the plate lists them, each with how many times it is there. */
  objects: { object: Obj; instances: number }[];
}

/** The objects by plate, the plates in order, then those on no plate (when there are any). */
export function groupByPlate(objects: Obj[], plates: Plate[]): PlateGroup[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const placed = new Set<number>();
  const groups: PlateGroup[] = [...plates]
    .sort((a, b) => a.index - b.index)
    .map((plate) => {
      const counts = new Map<number, number>();
      for (const i of plate.instances) counts.set(i.objectId, (counts.get(i.objectId) ?? 0) + 1);
      const list: PlateGroup["objects"] = [];
      for (const [id, instances] of counts) {
        const object = byId.get(id);
        if (!object) continue; // the Issues tab reports a plate pointing to no object
        placed.add(id);
        list.push({ object, instances });
      }
      return { plate, objects: list };
    });
  const unplaced = objects.filter((o) => !placed.has(o.id));
  if (unplaced.length > 0) groups.push({ plate: null, objects: unplaced.map((object) => ({ object, instances: 1 })) });
  return groups;
}

/** The filament a part prints with: its own, else its object's. */
const partFilament = (p: Part, o: Obj) => p.extruder || o.extruder;

/** What an object has beyond one plain part: what its row says and why it expands. Settings
 * it or its parts set for themselves count as overrides; a part's filament does not. */
export function extras(o: Obj): string[] {
  const out: string[] = [];
  const overrides = o.overrides.length + o.parts.reduce((n, p) => n + p.overrides.length, 0);
  if (overrides > 0) out.push(t().objects.overrides(overrides));
  const filaments = new Set(o.parts.map((p) => partFilament(p, o)).filter(Boolean));
  if (filaments.size > 1) out.push(t().objects.filaments(filaments.size));
  if (o.parts.some((p) => p.text)) out.push(t().common.text);
  for (const subtype of new Set(o.parts.map((p) => p.subtype).filter((t) => t !== "normal_part"))) {
    out.push(subtypeName(subtype));
  }
  if (o.parts.some((p) => p.repairs.length > 0)) out.push(t().objects.repaired);
  return out;
}

const expandable = (o: Obj) => o.parts.length > 1 || extras(o).length > 0;

/** An object's faces: its parts' together when every part says how many, so the row adds up
 * to what it shows expanded (the slicer's own count leaves negative parts and modifiers out);
 * else the object's own (Creality Print records no part counts). */
export const faces = (o: Obj) =>
  o.parts.length > 0 && o.parts.every((p) => p.faceCount > 0)
    ? o.parts.reduce((n, p) => n + p.faceCount, 0)
    : o.faceCount;

function KvList(props: { items: Kv[] }) {
  return (
    <View class="gap-0.5">
      <Each of={props.items}>
        {(kv) => (
          <View class="flex-row gap-2">
            <Text class="text-xs font-mono text-muted-foreground">{kv().key}</Text>
            <Text class="text-foreground text-xs font-mono flex-1">= {kv().value}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}

/** One part of an expanded object: its kind (an embossed text says so, and what it reads when
 * its name does not), its name, the filament it prints with, and its faces when known. */
function PartRow(props: { part: Part; object: Obj; filaments: Filament[] }) {
  const p = () => props.part;
  const text = () => p().text?.replace(/\s*\n\s*/g, " ").trim() ?? "";
  const filament = () => partFilament(p(), props.object);
  const color = () => props.filaments.find((f) => String(f.index) === filament())?.color;
  return (
    <View class="gap-1 py-2 border-t border-border">
      <View class="flex-row items-center gap-2">
        <If
          when={p().text != null}
          else={<Badge label={subtypeName(p().subtype)} tone={p().subtype === "normal_part" ? "muted" : "info"} />}
        >
          <Badge label={t().common.text} tone="info" />
        </If>
        <Text class="text-foreground text-sm">{p().name || t().common.partNumber(p().id)}</Text>
        <If when={text() && text() !== p().name.trim()}>
          <Text class="text-sm text-muted-foreground">“{text()}”</Text>
        </If>
        <View class="flex-1" />
        <If when={filament()}>
          <View class="flex-row items-center gap-1.5" tooltip={hint(t().common.filament(filament()))}>
            <If when={color()}>{(c) => <Swatch color={c()} />}</If>
            <Text class="text-xs text-muted-foreground tabular-nums">{filament()}</Text>
          </View>
        </If>
        <If when={p().faceCount > 0}>
          <Text class="text-xs text-muted-foreground tabular-nums">{t().common.faces(p().faceCount)}</Text>
        </If>
      </View>
      <If when={p().repairs.length > 0}>
        <View class="flex-row gap-1 flex-wrap">
          <Each of={p().repairs}>{(r) => <Badge label={`${r().key}: ${r().value}`} tone="warning" />}</Each>
        </View>
      </If>
      <If when={p().overrides.length > 0}>
        <KvList items={p().overrides} />
      </If>
    </View>
  );
}

/** The filament an object prints with: its color, number and material, from the project's list. */
function FilamentCell(props: { extruder: string; filaments: Filament[] }) {
  const filament = () => props.filaments.find((f) => String(f.index) === props.extruder);
  return (
    <View class={`${filamentColumn} flex-row items-center gap-2`}>
      <If when={props.extruder} else={<Text class="text-sm text-muted-foreground">—</Text>}>
        <If when={filament()}>{(f) => <Swatch color={f().color} />}</If>
        <Text class="text-sm text-foreground tabular-nums">{props.extruder}</Text>
        <If when={filament()?.kind}>{(kind) => <Text class="text-sm text-muted-foreground">{kind()}</Text>}</If>
      </If>
    </View>
  );
}

/** An object's line in its plate: name, filament, parts and faces; what it has beyond one
 * plain part (overrides, special parts, repairs) shows on it, and expands it. */
function ObjectRow(props: { object: Obj; instances: number; filaments: Filament[] }) {
  const o = () => props.object;
  const open = signal(false);
  const line = (
    <>
      <Text class="w-3 text-muted-foreground">{expandable(o()) ? (open() ? "▾" : "▸") : ""}</Text>
      <View class="flex-1 flex-row items-center gap-2">
        <Text class="shrink text-foreground" style={{ numberOfLines: 1 }}>
          {o().name}
        </Text>
        <If when={props.instances > 1}>
          <Text class="text-sm text-muted-foreground tabular-nums">×{props.instances}</Text>
        </If>
        <Each of={extras(o())}>{(e) => <Badge label={e()} tone="info" />}</Each>
      </View>
      <FilamentCell extruder={o().extruder} filaments={props.filaments} />
      <Text class={`${partsColumn} text-end text-sm text-foreground tabular-nums`}>{formatCount(o().parts.length)}</Text>
      <Text class={`${facesColumn} text-end text-sm text-foreground tabular-nums`}>{formatCount(faces(o()))}</Text>
    </>
  );
  const row = "flex-row items-center gap-3 px-5 py-2";
  return (
    <View class="border-b border-border">
      <If when={expandable(o())} else={<View class={row}>{line}</View>}>
        <Collapsible
          open={open()}
          reveal
          content={
            <View class="ps-11 pe-5 pb-3 gap-2">
              <If when={o().overrides.length > 0}>
                <View class="gap-1">
                  <Text class="text-xs font-semibold text-muted-foreground">{t().objects.objectSettings}</Text>
                  <KvList items={o().overrides} />
                </View>
              </If>
              <Each of={o().parts}>{(p) => <PartRow part={p()} object={o()} filaments={props.filaments} />}</Each>
            </View>
          }
        >
          <View
            role="button"
            accessibilityState={{ expanded: open() }}
            onPress={() => open.update((v) => !v)}
            class={`${row} hover:bg-muted select-none ${focusRingInset}`}
          >
            {line}
          </View>
        </Collapsible>
      </If>
    </View>
  );
}

function plateTitle(plate: Plate | null): string {
  if (!plate) return t().common.notOnPlate;
  return plate.name ? t().common.plateNamed(plate.index, plate.name) : t().common.plate(plate.index);
}

/** The column titles of a plate's table, under the plate's title. */
function ColumnHeaders() {
  const title = "text-xs font-medium text-muted-foreground";
  return (
    <View class="flex-row gap-3 px-5 py-1.5 border-b border-border">
      <Text class="w-3" />
      <Text class={`flex-1 ${title}`}>{t().objects.object}</Text>
      <Text class={`${filamentColumn} ${title}`}>{t().objects.filament}</Text>
      <Text class={`${partsColumn} text-end ${title}`}>{t().objects.parts}</Text>
      <Text class={`${facesColumn} text-end ${title}`}>{t().objects.faces}</Text>
    </View>
  );
}

export function Objects(props: {
  objects: Obj[];
  plates: Plate[];
  filaments: Filament[];
  /** A plate to scroll to once its section is laid out (pressed in the Overview). */
  showPlate?: number | null;
  /** The plate asked for is in view. */
  onShown?: () => void;
}) {
  const groups = () => groupByPlate(props.objects, props.plates);
  let scroll: ScrollRef | undefined;
  return (
    <If when={props.objects.length > 0} else={<Text class="p-5 text-muted-foreground">{t().objects.none}</Text>}>
      <Scroll ref={(r) => (scroll = r)} class="flex-1" contentClass="pb-5">
        <Each of={groups()}>
          {(g) => (
            // A plate is a section: its title, then a table of its objects with its own column titles.
            <View
              onLayout={(e) => {
                if (g().plate == null || g().plate?.index !== props.showPlate) return;
                scroll?.scrollTo({ y: e.bounds.origin.y, animated: false });
                props.onShown?.();
              }}
            >
              <View class="flex-row items-baseline gap-2 px-5 pt-5 pb-2">
                <Text role="header" class="text-sm font-semibold text-foreground">
                  {plateTitle(g().plate)}
                </Text>
                <Text class="text-xs text-muted-foreground">{t().common.objects(g().objects.length)}</Text>
              </View>
              <ColumnHeaders />
              <Each of={g().objects}>
                {(item) => <ObjectRow object={item().object} instances={item().instances} filaments={props.filaments} />}
              </Each>
            </View>
          )}
        </Each>
      </Scroll>
    </If>
  );
}
