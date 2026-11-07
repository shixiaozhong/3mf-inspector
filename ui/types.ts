// The report `Inspector.open` returns as JSON (src/parser.rs, camelCase).

export interface Kv {
  key: string;
  value: string;
}

export interface Filament {
  index: number;
  preset: string;
  kind: string;
  color: string;
}

export interface Summary {
  application: string;
  formatVersion: string;
  title: string;
  designer: string;
  printer: string;
  printerModel: string;
  process: string;
  nozzle: string;
  layerHeight: string;
  filaments: Filament[];
  plateCount: number;
  objectCount: number;
  triangleCount: number;
  sliced: boolean;
  hasProjectSettings: boolean;
  /** Written by Snapmaker Orca, OrcaSlicer or Bambu Studio: plates, settings and slice results are read. */
  orcaFamily: boolean;
}

export interface SliceFilament {
  id: string;
  kind: string;
  color: string;
  usedM: string;
  usedG: string;
}

export interface SliceInfo {
  prediction: number | null;
  weight: number | null;
  supportUsed: boolean;
  outside: boolean;
  filaments: SliceFilament[];
  warnings: string[];
}

export interface Instance {
  objectId: number;
  instanceId: number;
  objectName: string;
}

export interface Plate {
  index: number;
  name: string;
  locked: boolean;
  thumbnail: string | null;
  filamentMaps: string;
  instances: Instance[];
  slice: SliceInfo | null;
}

export interface Part {
  id: number;
  name: string;
  subtype: string;
  faceCount: number;
  matrix: string;
  /** The filament the part prints with (its `extruder`), when it says; not an override. */
  extruder: string;
  /** What an embossed text part says (`slic3rpe:text`). */
  text: string | null;
  /** The settings the part sets for itself. */
  overrides: Kv[];
  repairs: Kv[];
}

export interface Obj {
  id: number;
  name: string;
  extruder: string;
  faceCount: number;
  plates: number[];
  instanceCount: number;
  overrides: Kv[];
  parts: Part[];
}

export interface Setting {
  key: string;
  /** The value as text: a list's items joined by ", " (what the search matches). */
  value: string;
  /** A list's items, one per filament or extruder, when it has more than one. */
  items: string[] | null;
  /** What each item is about, when the list says (`different_settings_to_system`'s "process",
   * "filament 1"…, "printer"); else the items go by number. */
  itemLabels: string[] | null;
  changedIn: string[];
}

export interface Entry {
  name: string;
  size: number;
  compressedSize: number;
  kind: "model" | "image" | "gcode" | "config" | "other";
}

export type Level = "error" | "warning" | "info";

export interface Issue {
  level: Level;
  /** What kind of problem (`ui/messages.ts`'s `issues` say it in each language). */
  code: string;
  /** The values its sentence names, by name (`plate`, `file`…). */
  params: Record<string, string>;
  /** The sentence in English. */
  message: string;
}

export interface Report {
  path: string;
  fileName: string;
  fileSize: number;
  summary: Summary;
  metadata: Kv[];
  plates: Plate[];
  objects: Obj[];
  settings: Setting[];
  entries: Entry[];
  issues: Issue[];
}
