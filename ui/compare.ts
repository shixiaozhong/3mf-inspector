// How two projects' plates and objects differ: what the Objects tab shows while comparing, and
// the counts the comparison bar and the Overview give. Plates pair by number; objects by name,
// the n-th of a name here with the n-th there (by id), wherever they are placed.
import { formatCount, formatDuration, subtypeName } from "./common";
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
const count = (n: number, one: string) => `${formatCount(n)} ${n === 1 ? one : `${one}s`}`;
export const plateName = (index: number | null) => (index == null ? "Not on a plate" : `Plate ${index}`);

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

/** Settings set for an object or part itself, key by key. */
function compareKvs(out: Change[], prefix: string, here: Kv[], there: Kv[]) {
  const keys = [...new Set([...here, ...there].map((kv) => kv.key))].sort();
  for (const key of keys) {
    const value = (list: Kv[]) => list.find((kv) => kv.key === key)?.value ?? "";
    change(out, `${prefix}${key}`, value(here), value(there));
  }
}

const partName = (p: Part) => p.name || `Part ${p.id}`;
const partKind = (p: Part) => (p.text != null ? "Text" : subtypeName(p.subtype));

/** How two objects of the same name differ: filament, parts and faces, the settings each sets
 * for itself, and their parts' (paired by name). */
export function objectChanges(here: Obj, there: Obj): Change[] {
  const out: Change[] = [];
  change(out, "Filament", here.extruder, there.extruder);
  change(out, "Parts", String(here.parts.length), String(there.parts.length));
  change(out, "Faces", formatCount(here.faceCount), formatCount(there.faceCount));
  compareKvs(out, "", here.overrides, there.overrides);
  const pairs = pairByName(here.parts, there.parts, partName);
  const paired = new Set(pairs.values());
  for (const p of here.parts) {
    const label = `Part “${partName(p)}”`;
    const q = pairs.get(p);
    if (!q) {
      out.push({ label, here: partKind(p), there: unset });
      continue;
    }
    change(out, `${label} kind`, partKind(p), partKind(q));
    change(out, `${label} filament`, p.extruder, q.extruder);
    change(out, `${label} faces`, p.faceCount ? formatCount(p.faceCount) : "", q.faceCount ? formatCount(q.faceCount) : "");
    change(out, `${label} text`, p.text ?? "", q.text ?? "");
    compareKvs(out, `${label} `, p.overrides, q.overrides);
    change(out, `${label} repairs`, p.repairs.length ? String(p.repairs.length) : "", q.repairs.length ? String(q.repairs.length) : "");
  }
  for (const q of there.parts) {
    if (!paired.has(q)) out.push({ label: `Part “${partName(q)}”`, here: unset, there: partKind(q) });
  }
  return out;
}

/** How two plates of the same number differ, themselves (their objects aside). */
export function plateChanges(here: Plate, there: Plate): Change[] {
  const out: Change[] = [];
  change(out, "Name", here.name, there.name);
  change(out, "Locked", here.locked ? "Yes" : "No", there.locked ? "Yes" : "No");
  change(out, "Filament map", here.filamentMaps, there.filamentMaps);
  const time = (p: Plate) => (p.slice?.prediction ? formatDuration(p.slice.prediction) : "");
  const weight = (p: Plate) => (p.slice?.weight ? `${p.slice.weight.toFixed(1)} g` : "");
  change(out, "Print time", time(here), time(there));
  change(out, "Weight", weight(here), weight(there));
  return out;
}

/** An object in a few words: its filament, parts and faces. */
const describe = (o: Obj, copies: number) =>
  [copies > 1 ? `×${copies}` : "", o.extruder ? `Filament ${o.extruder}` : "", count(o.parts.length, "part"), count(o.faceCount, "face")]
    .filter(Boolean)
    .join(" · ");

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
  if (plates.every((i) => i == null)) return "Not on a plate";
  return `On ${plates.map((i) => (i == null ? "no plate" : `Plate ${i}`)).join(", ")}`;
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
  const objects = (r: Report) => `${formatCount(r.summary.objectCount)} · ${formatCount(r.summary.triangleCount)} faces`;
  const filaments = [...new Set([...a.filaments, ...b.filaments].map((f) => f.index))].sort((x, y) => x - y);
  const filament = (r: Report, i: number) => r.summary.filaments.find((f) => f.index === i);
  return [
    { title: "Project", rows: keys.map((key) => row(key, info(ourInfo, key), info(theirInfo, key), { key: true })) },
    {
      title: "Print",
      rows: [
        row("Printer", a.printer, b.printer),
        row("Printer model", a.printerModel, b.printerModel),
        row("Process", a.process, b.process),
        row("Nozzle", a.nozzle, b.nozzle),
        row("Layer height", a.layerHeight, b.layerHeight),
        row("Objects", objects(here), objects(there)),
        row("Plates", formatCount(here.plates.length), formatCount(there.plates.length)),
        row("Sliced", sliceTotals(here.plates) ?? "No", sliceTotals(there.plates) ?? "No"),
        row("Issues", formatCount(here.issues.length), formatCount(there.issues.length)),
      ],
    },
    {
      title: "Filaments",
      rows: filaments.map((i) =>
        row(`Filament ${i}`, filamentText(filament(here, i)), filamentText(filament(there, i)), {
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
  const parts = [
    d.platesDiffering > 0 ? count(d.platesDiffering, "plate") : "",
    objects > 0 ? count(objects, "object") : "",
    d.settings > 0 ? count(d.settings, "setting") : "",
  ].filter(Boolean);
  if (parts.length === 0) return "no differences";
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `${list} ${parts.length === 1 && list.startsWith("1 ") ? "differs" : "differ"}`;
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
      change(changes, "Copies", String(copies), String(theirCopies));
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
