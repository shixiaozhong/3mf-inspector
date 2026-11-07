// How two projects' plates and objects differ: what the Objects tab shows while comparing, and
// the counts the comparison bar and the Overview give. Plates pair by number; objects by name,
// the n-th of a name here with the n-th there (by id), wherever they are placed.
import { formatCount, formatDuration, subtypeName } from "./common";
import { t } from "./i18n";
import { projectInfo, sliceTotals } from "./Overview";
import { compareSettings } from "./Settings";
import type { Filament, Kv, Obj, Part, Plate, Report } from "./types";

/** How a plate or an object compares: the same, different, in one file only, or (an object)
 * placed on another plate in the other file. */
export type DiffStatus = "same" | "changed" | "onlyHere" | "onlyThere" | "moved";

/** One thing that differs: what it is, and its value in this file and in the other ("—" unset). */
export interface Change {
  label: string;
  here: string;
  there: string;
}

export interface ObjectDiff {
  /** Unique in its plate's list: the objects' ids here and there. */
  key: string;
  name: string;
  status: DiffStatus;
  /** What the object is in each file, in a few words; where it is placed instead when moved,
   * and nothing on the side it is missing from. */
  here: string | null;
  there: string | null;
  changes: Change[];
}

export interface PlateDiff {
  /** The plate's number, `null` for the objects on no plate. */
  index: number | null;
  status: DiffStatus;
  /** The plate's own differences (name, slice…). */
  changes: Change[];
  objects: ObjectDiff[];
}

export interface ProjectDiff {
  plates: PlateDiff[];
  /** Each object once, wherever it shows. */
  objects: { changed: number; moved: number; onlyHere: number; onlyThere: number };
  /** Plates that are not the same. */
  platesDiffering: number;
  settings: number;
}

const unset = "—";
export const plateName = (index: number | null) => (index == null ? t().common.notOnPlate : t().common.plate(index));

/** Pairs `here` with `there` by a name: the n-th of a name with the n-th, in id order. */
function pairByName<T extends { id: number }>(here: T[], there: T[], name: (t: T) => string) {
  const nth = (list: T[]) => {
    const seen = new Map<string, number>();
    return new Map(
      [...list]
        .sort((a, b) => a.id - b.id)
        .map((t) => {
          const n = seen.get(name(t)) ?? 0;
          seen.set(name(t), n + 1);
          return [`${name(t)}\u0000${n}`, t] as const;
        }),
    );
  };
  const theirs = nth(there);
  const pairs = new Map<T, T>();
  for (const [key, t] of nth(here)) {
    const other = theirs.get(key);
    if (other) pairs.set(t, other);
  }
  return pairs;
}

/** A change when `here` and `there` differ. */
function change(out: Change[], label: string, here: string, there: string) {
  if (here !== there) out.push({ label, here: here || unset, there: there || unset });
}

/** Settings set for an object or part itself, key by key, each labelled by `label`. */
function compareKvs(out: Change[], label: (key: string) => string, here: Kv[], there: Kv[]) {
  const keys = [...new Set([...here, ...there].map((kv) => kv.key))].sort();
  for (const key of keys) {
    const value = (list: Kv[]) => list.find((kv) => kv.key === key)?.value ?? "";
    change(out, label(key), value(here), value(there));
  }
}

/** What pairs a part with its namesake: its name, or its id when it has none (the same in every
 * language, so pairing never depends on the interface's). */
const partKey = (p: Part) => p.name || `#${p.id}`;
const partName = (p: Part) => p.name || t().common.partNumber(p.id);
const partKind = (p: Part) => (p.text != null ? t().common.text : subtypeName(p.subtype));

/** How two objects of the same name differ: filament, parts and faces, the settings each sets
 * for itself, and their parts' (paired by name). */
export function objectChanges(here: Obj, there: Obj): Change[] {
  const out: Change[] = [];
  const m = t().compare;
  change(out, m.filament, here.extruder, there.extruder);
  change(out, m.parts, String(here.parts.length), String(there.parts.length));
  change(out, m.faces, formatCount(here.faceCount), formatCount(there.faceCount));
  compareKvs(out, (key) => key, here.overrides, there.overrides);
  const pairs = pairByName(here.parts, there.parts, partKey);
  const paired = new Set(pairs.values());
  for (const p of here.parts) {
    const name = partName(p);
    const q = pairs.get(p);
    if (!q) {
      out.push({ label: m.part(name), here: partKind(p), there: unset });
      continue;
    }
    const faces = (part: Part) => (part.faceCount ? formatCount(part.faceCount) : "");
    const repairs = (part: Part) => (part.repairs.length ? String(part.repairs.length) : "");
    change(out, m.partKind(name), partKind(p), partKind(q));
    change(out, m.partFilament(name), p.extruder, q.extruder);
    change(out, m.partFaces(name), faces(p), faces(q));
    change(out, m.partText(name), p.text ?? "", q.text ?? "");
    compareKvs(out, (key) => m.partSetting(name, key), p.overrides, q.overrides);
    change(out, m.partRepairs(name), repairs(p), repairs(q));
  }
  for (const q of there.parts) {
    if (!paired.has(q)) out.push({ label: m.part(partName(q)), here: unset, there: partKind(q) });
  }
  return out;
}

/** How two plates of the same number differ, themselves (their objects aside). */
export function plateChanges(here: Plate, there: Plate): Change[] {
  const out: Change[] = [];
  const m = t().compare;
  const yes = (v: boolean) => (v ? t().common.yes : t().common.no);
  change(out, m.name, here.name, there.name);
  change(out, m.locked, yes(here.locked), yes(there.locked));
  change(out, m.filamentMap, here.filamentMaps, there.filamentMaps);
  const time = (p: Plate) => (p.slice?.prediction ? formatDuration(p.slice.prediction) : "");
  const weight = (p: Plate) => (p.slice?.weight ? `${p.slice.weight.toFixed(1)} g` : "");
  change(out, m.printTime, time(here), time(there));
  change(out, m.weight, weight(here), weight(there));
  return out;
}

/** An object in a few words: its filament, parts and faces. */
const describe = (o: Obj, copies: number) => t().compare.describe(copies, o.extruder, o.parts.length, o.faceCount);

/** Where each object is placed: plate number (`null`: none) → object id → copies there. */
function placement(report: Report): Map<number | null, Map<number, number>> {
  const out = new Map<number | null, Map<number, number>>();
  const placed = new Set<number>();
  for (const plate of [...report.plates].sort((a, b) => a.index - b.index)) {
    const copies = new Map<number, number>();
    for (const i of plate.instances) {
      if (!report.objects.some((o) => o.id === i.objectId)) continue; // reported as an issue
      copies.set(i.objectId, (copies.get(i.objectId) ?? 0) + 1);
      placed.add(i.objectId);
    }
    out.set(plate.index, copies);
  }
  const unplaced = report.objects.filter((o) => !placed.has(o.id));
  if (unplaced.length > 0) out.set(null, new Map(unplaced.map((o) => [o.id, 1])));
  return out;
}

/** Where an object is placed, said for the other side of a moved one. */
function placedOn(where: Map<number | null, Map<number, number>>, id: number): string {
  const plates = [...where].filter(([, copies]) => copies.has(id)).map(([index]) => index);
  if (plates.every((i) => i == null)) return t().common.notOnPlate;
  return t().compare.onPlates(plates.map((i) => (i == null ? t().compare.noPlate : t().common.plate(i))));
}

/** A line of the Overview's comparison: a value of each file, `color` a filament's swatch. */
export interface OverviewRow {
  label: string;
  here: string;
  there: string;
  hereColor?: string;
  thereColor?: string;
  /** The label is a key of the file (`projectInfo`'s), shown as such. */
  key?: boolean;
}

export interface OverviewSection {
  title: string;
  rows: OverviewRow[];
}

const filamentText = (f: Filament | undefined) => (f ? [f.kind, f.preset, f.color].filter(Boolean).join(" · ") : "");

/** The Overview's facts of two projects side by side: their key metadata, what prints them and
 * with which filaments (by number); a row's values differ where they are not the same text. */
export function compareOverview(here: Report, there: Report): OverviewSection[] {
  const row = (label: string, a: string, b: string, extra: Partial<OverviewRow> = {}): OverviewRow => ({
    label, here: a || unset, there: b || unset, ...extra,
  });
  const ourInfo = projectInfo(here.metadata);
  const theirInfo = projectInfo(there.metadata);
  const keys = [...new Set([...ourInfo, ...theirInfo].map((kv) => kv.key))];
  const info = (list: Kv[], key: string) => list.find((kv) => kv.key === key)?.value ?? "";
  const [a, b] = [here.summary, there.summary];
  const o = t().overview;
  const objects = (r: Report) => o.objectsValue(formatCount(r.summary.objectCount), formatCount(r.summary.triangleCount));
  const filaments = [...new Set([...a.filaments, ...b.filaments].map((f) => f.index))].sort((x, y) => x - y);
  const filament = (r: Report, i: number) => r.summary.filaments.find((f) => f.index === i);
  return [
    { title: o.project, rows: keys.map((key) => row(key, info(ourInfo, key), info(theirInfo, key), { key: true })) },
    {
      title: o.print,
      rows: [
        // Read from these keys of project_settings.config: labelled by them, untranslated.
        row("printer_settings_id", a.printer, b.printer, { key: true }),
        row("printer_model", a.printerModel, b.printerModel, { key: true }),
        row("print_settings_id", a.process, b.process, { key: true }),
        row("nozzle_diameter", a.nozzle, b.nozzle, { key: true }),
        row("layer_height", a.layerHeight, b.layerHeight, { key: true }),
        row(o.objects, objects(here), objects(there)),
        row(t().compare.plateCount, formatCount(here.plates.length), formatCount(there.plates.length)),
        row(o.sliced, sliceTotals(here.plates) ?? t().common.no, sliceTotals(there.plates) ?? t().common.no),
        row(t().compare.issueCount, formatCount(here.issues.length), formatCount(there.issues.length)),
      ],
    },
    {
      title: t().compare.filaments,
      rows: filaments.map((i) =>
        row(t().common.filament(String(i)), filamentText(filament(here, i)), filamentText(filament(there, i)), {
          hereColor: filament(here, i)?.color,
          thereColor: filament(there, i)?.color,
        }),
      ),
    },
  ].filter((section) => section.rows.length > 0);
}

/** What differs, in a few words: "2 plates, 1 object and 12 settings differ". */
export function diffSummary(d: ProjectDiff): string {
  const objects = d.objects.changed + d.objects.moved + d.objects.onlyHere + d.objects.onlyThere;
  return t().compare.summary(d.platesDiffering, objects, d.settings);
}

/** `here` beside `there`: their plates by number, each with its objects; and the counts. */
export function compareProjects(here: Report, there: Report): ProjectDiff {
  const pairs = pairByName(here.objects, there.objects, (o) => o.name);
  const reverse = new Map([...pairs].map(([a, b]) => [b, a]));
  const ours = placement(here);
  const theirs = placement(there);
  const objectsById = (r: Report) => new Map(r.objects.map((o) => [o.id, o]));
  const hereById = objectsById(here);
  const thereById = objectsById(there);
  const indices = [...new Set([...ours.keys(), ...theirs.keys()])].sort((a, b) =>
    a == null ? 1 : b == null ? -1 : a - b,
  );

  const plates = indices.map((index): PlateDiff => {
    const mine = ours.get(index);
    const other = theirs.get(index);
    const objects: ObjectDiff[] = [];
    const shown = new Set<number>(); // the other file's objects listed
    for (const [id, copies] of mine ?? []) {
      const o = hereById.get(id)!;
      const partner = pairs.get(o);
      const key = `${o.id}:${partner?.id ?? ""}`;
      if (!partner) {
        objects.push({ key, name: o.name, status: "onlyHere", here: describe(o, copies), there: null, changes: [] });
        continue;
      }
      const changes = objectChanges(o, partner);
      const theirCopies = other?.get(partner.id);
      if (theirCopies == null) {
        objects.push({ key, name: o.name, status: "moved", here: describe(o, copies), there: placedOn(theirs, partner.id), changes });
        continue;
      }
      shown.add(partner.id);
      change(changes, t().compare.copies, String(copies), String(theirCopies));
      const status = changes.length > 0 ? "changed" : "same";
      objects.push({ key, name: o.name, status, here: describe(o, copies), there: describe(partner, theirCopies), changes });
    }
    for (const [id, copies] of other ?? []) {
      if (shown.has(id)) continue;
      const o = thereById.get(id)!;
      const partner = reverse.get(o);
      const key = `${partner?.id ?? ""}:${o.id}`;
      if (!partner) {
        objects.push({ key, name: o.name, status: "onlyThere", here: null, there: describe(o, copies), changes: [] });
      } else {
        objects.push({ key, name: o.name, status: "moved", here: placedOn(ours, partner.id), there: describe(o, copies), changes: objectChanges(partner, o) });
      }
    }

    const herePlate = here.plates.find((p) => p.index === index);
    const therePlate = there.plates.find((p) => p.index === index);
    const changes = herePlate && therePlate ? plateChanges(herePlate, therePlate) : [];
    const status: DiffStatus =
      index != null && !herePlate ? "onlyThere"
      : index != null && !therePlate ? "onlyHere"
      : changes.length > 0 || objects.some((o) => o.status !== "same") ? "changed"
      : "same";
    return { index, status, changes, objects };
  });

  // Each object once: those paired by whether they moved or changed, the rest by their side.
  const counts = { changed: 0, moved: 0, onlyHere: 0, onlyThere: 0 };
  const where = (map: Map<number | null, Map<number, number>>, id: number) =>
    [...map].filter(([, c]) => c.has(id)).map(([i]) => `${i}`).join(",");
  for (const o of here.objects) {
    const partner = pairs.get(o);
    if (!partner) counts.onlyHere++;
    else if (where(ours, o.id) !== where(theirs, partner.id)) counts.moved++;
    else if (plates.some((p) => p.objects.some((d) => d.key === `${o.id}:${partner.id}` && d.status === "changed"))) counts.changed++;
  }
  counts.onlyThere = there.objects.filter((o) => !reverse.has(o)).length;

  return {
    plates,
    objects: counts,
    platesDiffering: plates.filter((p) => p.index != null && p.status !== "same").length,
    settings: compareSettings(here.settings, there.settings).filter((r) => r.status !== "same").length,
  };
}
