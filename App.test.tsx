// `nsh test` runs this headless after `cargo test`: drop fixtures on the app
// and check what it shows.
import { expect, open, test } from "nsh/test";
import { Inspector } from "3mf-inspector/native";
import { platform } from "os";
import { compareOverview, compareProjects, diffSummary, objectChanges } from "./ui/compare";
import { objectsInWords } from "./ui/OverviewCompare";
import { buildTree, byName, treeKeyAction, visibleRows } from "./ui/Files";
import { matchesAll, matchParts, searchTerms } from "./ui/controls";
import { extras, faces, groupByPlate } from "./ui/Objects";
import { plateColors, projectInfo, sliceTotals } from "./ui/Overview";
import { recentMenu, splitPath, withRecent } from "./ui/Recent";
import { compareSettings } from "./ui/Settings";
import type { Entry, Obj, Part, Plate, Report, Setting } from "./ui/types";
import { setLanguageChoice } from "./ui/i18n";
import { en, zh } from "./ui/messages";

// The pure functions below say things in English, whatever the machine's language.
setLanguageChoice("en");

// A desktop window: files are dropped on desktops only.
const desktop = { platform: "macos", width: 1100, height: 800, locale: "en-US" } as const;
// A `file:` URL, as a file manager drops it (tests run from `asset:` URLs).
const local = (relative: string) => `file://${new URL(relative, import.meta.url).pathname}`;
const fixture = (name: string) => local(`./fixtures/${name}`);

async function openCube() {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf")]);
  await app.waitFor("text:cube.3mf");
  return app;
}

test("starts empty", async () => {
  const app = await open("./App.tsx", desktop);
  expect(app.texts()).toContain("3MF Inspector");
  expect(app.texts()).toContain("Open 3MF…");
});

test("opens a dropped project on Windows in headless mode", async () => {
  const app = await open("./App.tsx", { ...desktop, platform: "windows" });
  expect(app.texts()).toContain("3MF Inspector");
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf")]);
  await app.waitFor("text:cube.3mf");
});

test("closing the last macOS window quits the app", async () => {
  const app = await openCube();
  await app.window("main").pressClose();
  expect(app.quit()).toBe(true);
});

test("the Windows window menus open a recent file and toggle full screen", async () => {
  const app = await open("./App.tsx", { ...desktop, platform: "windows", storage: { recent: JSON.stringify([fixturePath("cube.3mf")]) } });
  await app.waitFor("text:Recent");
  await app.press("File");
  await app.chooseMenuItem("Open Recent > cube.3mf");
  await app.waitFor("text:Plate 1");
  const window = app.window("main");
  await app.press("View");
  await app.chooseMenuItem("Full Screen");
  expect(window.state()?.mode).toBe("fullScreen");
  await app.keyboard.press("f11");
  expect(window.state()?.mode).toBe("normal");
});

// The path the app reports for a fixture: `/…`, or `C:\\…` / `\\…` on Windows (tests run from `asset:`
// URLs, which `fileURLToPath` leaves as they are).
const localPath = (relative: string) => {
  const path = decodeURIComponent(new URL(relative, import.meta.url).pathname);
  // nsh's `platform()` says "windows" (not Node's "win32"); the URL may carry no drive (`/a/…`).
  return platform() === "windows" ? path.replace(/^\/([A-Za-z]:)/, "$1").replaceAll("/", "\\") : path;
};
const fixturePath = (name: string) => localPath(`./fixtures/${name}`);
const noActions = { onOpen() {}, onRemove() {}, onClear() {} };

test("the recent files: newest first, once, ten at most", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `/p/${i}.3mf`);
  expect(withRecent(ten, "/p/3.3mf")).toEqual(["/p/3.3mf", ...ten.filter((p) => p !== "/p/3.3mf")]);
  expect(withRecent(ten, "/p/new.3mf")).toEqual(["/p/new.3mf", ...ten.slice(0, 9)]);
  expect(splitPath("/Users/me/prints/a.3mf", "/Users/me")).toEqual({ name: "a.3mf", folder: "~/prints" });
  expect(splitPath("/a.3mf")).toEqual({ name: "a.3mf", folder: "/" });
  expect(splitPath("C:\\Users\\me\\prints\\a.3mf", "C:\\Users\\me")).toEqual({ name: "a.3mf", folder: "~\\prints" });
  expect(splitPath("C:\\a.3mf")).toEqual({ name: "a.3mf", folder: "C:\\" });
  expect(splitPath("\\\\nas\\share\\a.3mf")).toEqual({ name: "a.3mf", folder: "\\\\nas\\share" });
});

test("the recent menu names a file by its folder too when another has its name", () => {
  const items = recentMenu(["/x/a.3mf", "/y/a.3mf", "/y/b.3mf"], ["/y/b.3mf"], noActions, undefined, "Clear Menu");
  expect(items.map((i) => ("label" in i ? i.label : "-"))).toEqual(["a.3mf — /x", "a.3mf — /y", "b.3mf", "-", "Clear Menu"]);
  expect(items.map((i) => ("disabled" in i ? i.disabled : undefined))).toEqual([false, false, true, undefined, false]);
});

test("an opened project goes first in the recent files", async () => {
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify(["/gone/old.3mf"]) } });
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf")]);
  await app.waitFor("text:cube.3mf");
  await app.waitUntil(() => JSON.parse(app.storage().recent ?? "[]").length === 2);
  expect(JSON.parse(app.storage().recent)).toEqual([fixturePath("cube.3mf"), "/gone/old.3mf"]);
});

test("the start screen lists the recent files, and one opens with a press", async () => {
  const recent = [fixturePath("cube.3mf"), "/gone/old.3mf"];
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify(recent) } });
  await app.waitFor("text:Recent");
  expect(app.texts()).toContain("cube.3mf");
  expect(app.texts()).toContain("Not found · /gone");
  await app.press("label:old.3mf");
  expect(app.texts()).toContain("Cannot find old.3mf: it was moved or deleted.");
  await app.press("label:cube.3mf");
  await app.waitFor("text:Plate 1");
});

test("scrolls the recent panel to open the oldest project in a short window", async () => {
  const recent = [...Array.from({ length: 9 }, (_, i) => `/gone/recent-${i}.3mf`), fixturePath("cube.3mf")];
  const app = await open("./App.tsx", { ...desktop, height: 480, storage: { recent: JSON.stringify(recent) } });
  await app.waitFor("text:Recent");
  expect(app.texts()).toContain("Open 3MF…");
  await app.scroll("id:recent-scroll", 1000);
  expect(app.texts()).toContain("Open 3MF…");
  expect(app.texts()).toContain("Clear");
  await app.press("label:cube.3mf");
  await app.waitFor("text:Plate 1");
});

test("a recent file is removed from the list, or all with Clear", async () => {
  const recent = [fixturePath("cube.3mf"), "/gone/old.3mf"];
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify(recent) } });
  await app.waitFor("text:Recent");
  await app.press("label:Remove from Recent >> nth=0");
  expect(app.texts()).not.toContain("cube.3mf");
  expect(JSON.parse(app.storage().recent)).toEqual(["/gone/old.3mf"]);
  await app.press("Clear");
  expect(app.texts()).not.toContain("Recent");
  expect(app.storage().recent).toBe("[]");
});

test("the header's menu opens a recent file", async () => {
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify([fixturePath("bambu_plate.3mf")]) } });
  await app.waitFor("text:Recent");
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf")]);
  await app.waitFor("text:cube.3mf");
  await app.press("label:Open Recent");
  expect(app.menu()?.map((e) => e.label)).toEqual(["cube.3mf", "bambu_plate.3mf", "Clear Recent"]);
  await app.chooseMenuItem("bambu_plate.3mf");
  await app.waitFor("text:bambu_plate.3mf");
});

test("the appearance follows the choice and is kept", async () => {
  const app = await open("./App.tsx", desktop);
  for (const label of ["System", "Light", "Dark"]) expect(app.count(`label:${label}`)).toBe(1);
  await app.press("label:Dark");
  expect(app.storage()).toMatchObject({ appearance: "dark" });
  await app.press("label:System");
  expect(app.storage()).toMatchObject({ appearance: "system" });
});

test("opens a dropped project", async () => {
  const app = await openCube();
  expect(app.texts()).toContain("Plate 1");
  expect(app.texts()).toContain("Filaments (4)");
  await app.press("Objects (1)");
  expect(app.texts()).toContain("Cube");
});

test("searches settings", async () => {
  const app = await openCube();
  await app.press("Settings (21)");
  await app.type("id:search", "layer_height");
  expect(app.texts()).toContain("layer_height");
  expect(app.texts()).not.toContain("filament_colour");
});

test("says what is not read from another slicer's project", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("prusa_tetra.3mf")]);
  await app.waitFor("text:prusa_tetra.3mf");
  expect(app.texts()).toContain("Not an Orca-family project: plates, settings and slice results are not read");
  await app.press("Settings (0)");
  expect(app.texts()).toContain(
    "PrusaSlicer-2.8.1 keeps its settings in its own format, which is not read. Its files are in the Files tab.",
  );
});

test("an Orca-family project has no such note", async () => {
  const app = await openCube();
  expect(app.texts()).not.toContain("Not an Orca-family project: plates, settings and slice results are not read");
});

test("cuts a text where it matches a search", () => {
  const cut = (text: string, query: string) => matchParts(text, query).map((p) => (p.match ? `[${p.text}]` : p.text)).join("");
  expect(cut("layer_height", "")).toBe("layer_height");
  expect(cut("layer_height", "  HEIGHT ")).toBe("layer_[height]");
  expect(cut("first_layer_height", "layer")).toBe("first_[layer]_height");
  expect(cut("aaaa", "aa")).toBe("[aa][aa]");
  expect(cut("PLA, PLA", "pla")).toBe("[PLA], [PLA]");
  expect(cut("0.2", "x")).toBe("0.2");
  // Every word, in any order; overlapping matches make one.
  expect(cut("filament_bridge_speed", "speed filament")).toBe("[filament]_bridge_[speed]");
  expect(cut("layer_height", "lay layer")).toBe("[layer]_height");
  expect(cut("layer_height", "layer_h height")).toBe("[layer_height]");
});

test("a search matches what has every word, in key or value", () => {
  expect(matchesAll(searchTerms(""), "anything")).toBe(true);
  expect(matchesAll(searchTerms(" Speed  filament "), "filament_bridge_speed", "25")).toBe(true);
  expect(matchesAll(searchTerms("speed 25"), "filament_bridge_speed", "25, 25")).toBe(true);
  expect(matchesAll(searchTerms("speed wall"), "filament_bridge_speed", "25")).toBe(false);
});

test("highlights what a settings search matches", async () => {
  const app = await openCube();
  await app.press("Settings (21)");
  await app.type("id:search", "height");
  // Cut into spans around the match, each row still reads as one text.
  expect(app.texts()).toContain("mixed_color_layer_height_b");
  expect(app.texts()).toContain("initial_layer_print_height");
  expect(app.texts()).not.toContain("height");
});

test("shows a list value item by item, under column headers", async () => {
  const app = await openCube();
  await app.press("Settings (21)");
  await app.type("id:search", "filament_colour");
  for (const text of ["Key", "Value", "Changed in", "1", "#008CB3", "4", "#F5F4F2"]) expect(app.texts()).toContain(text);
  expect(app.texts()).not.toContain("#008CB3, #AC4A74, #CBAC00, #F5F4F2");
});

test("a multi-line value shows its first lines until expanded", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("bambu_plate.3mf")]);
  await app.waitFor("text:bambu_plate.3mf");
  await app.press("Settings (23)");
  await app.type("id:search", "layer_change_gcode");
  // 24 line breaks: 25 lines, 4 of them shown, one text each.
  expect(app.texts()).toContain("Show all 25 lines");
  const collapsed = app.texts().length;
  await app.press("Show all 25 lines");
  expect(app.texts()).toContain("Show fewer lines");
  await app.press("Show fewer lines");
  expect(app.texts().length).toBe(collapsed);
});

test("a setting's key shows whole in a tooltip", async () => {
  const app = await openCube();
  await app.press("Settings (21)");
  // Not the whole key: the highlight would cut it into spans that read the whole key too.
  await app.type("id:search", "lower bound");
  const key = "text:mixed_filament_height_lower_bound";
  expect(app.count(key)).toBe(1);
  await app.hover(key);
  await app.wait(800);
  expect(app.count(key)).toBe(2); // and its tooltip
});

test("searches settings by words in any order", async () => {
  const app = await openCube();
  await app.press("Settings (21)");
  await app.type("id:search", "height mixed filament");
  // The list can lag the field on a slow machine (Windows CI): wait for the result.
  await app.waitFor("text:2 shown");
  expect(app.texts()).toContain("mixed_filament_height_lower_bound");
  expect(app.texts()).not.toContain("mixed_color_layer_height_a");
});

test("a collapsed value says how many matches it hides", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("bambu_plate.3mf")]);
  await app.waitFor("text:bambu_plate.3mf");
  await app.press("Settings (23)");
  await app.type("id:search", "layer_change_gcode");
  expect(app.texts()).toContain("Show all 25 lines");
  await app.type("id:search", " g1");
  const label = app.texts().find((t) => t.startsWith("Show all 25 lines · "));
  expect(label).toMatch(/^Show all 25 lines · \d+ more match(es)?$/);
});

test("the keys that differ from system go by source and search for themselves", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("cube_changed.3mf")]);
  await app.waitFor("text:cube_changed.3mf");
  await app.press("Settings (22)");
  await app.type("id:search", "different_settings_to_system");
  for (const text of ["process", "filament 1", "filament 4", "printer", "wall_loops", "nozzle_diameter"]) {
    expect(app.texts()).toContain(text);
  }
  await app.press("label:Show wall_loops");
  // The setting, and the list that names it as changed.
  expect(app.texts()).toContain("2 shown");
  const texts = app.texts();
  expect(texts[texts.lastIndexOf("wall_loops") + 1]).toBe("2");
});

test("a search field clears with one press", async () => {
  const app = await openCube();
  await app.press("Settings (21)");
  expect(app.count("label:Clear")).toBe(0);
  await app.type("id:search", "layer_height");
  expect(app.texts()).not.toContain("21 shown");
  await app.press("label:Clear");
  expect(app.texts()).toContain("21 shown");
  expect(app.count("label:Clear")).toBe(0);
});

test("changed-only shows just the changed settings, the full list hidden behind it", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("cube_changed.3mf")]);
  await app.waitFor("text:cube_changed.3mf");
  await app.press("Settings (22)");
  await app.press("Changed from system (4)");
  expect(app.texts()).toContain("4 shown");
  expect(app.texts()).toContain("wall_loops");
  expect(app.texts()).not.toContain("filament_colour");
  await app.press("Changed from system (4)");
  expect(app.texts()).toContain("22 shown");
  expect(app.texts()).toContain("filament_colour");
});

test("objects go by plate, then those on none", () => {
  const obj = (id: number): Obj => ({ id, name: `o${id}`, extruder: "1", faceCount: 0, plates: [], instanceCount: 1, overrides: [], parts: [] });
  const plate = (index: number, ids: number[]): Plate => ({
    index, name: "", locked: false, thumbnail: null, filamentMaps: "", slice: null,
    instances: ids.map((objectId, i) => ({ objectId, instanceId: i, objectName: "" })),
  });
  const groups = groupByPlate([obj(1), obj(2), obj(3), obj(4)], [plate(2, [3, 3, 9]), plate(1, [1, 3])]);
  const shape = groups.map((g) => [g.plate?.index ?? null, g.objects.map((o) => `${o.object.name}×${o.instances}`)]);
  // Plates in order; twice on a plate counts; an unknown id is skipped; 2 and 4 are on none.
  expect(shape).toEqual([[1, ["o1×1", "o3×1"]], [2, ["o3×2"]], [null, ["o2×1", "o4×1"]]]);
  expect(groupByPlate([obj(1)], [plate(1, [1])]).length).toBe(1);
});

test("a plate's colors and the project's slice totals", () => {
  const obj = (id: number, extruder: string): Obj => ({ id, name: "", extruder, faceCount: 0, plates: [], instanceCount: 1, overrides: [], parts: [] });
  const filaments = [1, 2, 3].map((index) => ({ index, preset: "", kind: "PLA", color: `#${index}${index}${index}` }));
  const plate = (index: number, ids: number[], slice: Plate["slice"] = null): Plate => ({
    index, name: "", locked: false, thumbnail: null, filamentMaps: "", slice,
    instances: ids.map((objectId, i) => ({ objectId, instanceId: i, objectName: "" })),
  });
  const slice = (prediction: number | null, weight: number | null, colors: string[] = []): Plate["slice"] => ({
    prediction, weight, supportUsed: false, outside: false, warnings: [],
    filaments: colors.map((color, i) => ({ id: String(i + 1), kind: "", color, usedM: "", usedG: "" })),
  });
  // Unsliced: the objects' filaments, once each, in filament order.
  expect(plateColors(plate(1, [2, 1, 2]), [obj(1, "3"), obj(2, "1")], filaments)).toEqual(["#111", "#333"]);
  // Sliced: what the slice used.
  expect(plateColors(plate(1, [1], slice(60, 1, ["#abc"])), [obj(1, "3")], filaments)).toEqual(["#abc"]);
  expect(sliceTotals([plate(1, []), plate(2, [])])).toBeNull();
  expect(sliceTotals([plate(1, [], slice(3600, 10)), plate(2, [], slice(1800, 2.5))])).toBe("2 plates · 1h 30m · 12.5 g");
  expect(sliceTotals([plate(1, [], slice(60, null)), plate(2, [])])).toBe("1 of 2 plates · 1m 0s");
});

test("the Overview's project info: chosen keys as the file has them, empty ones left out", () => {
  const kv = (key: string, value: string) => ({ key, value });
  expect(
    projectInfo([
      kv("Application", "BambuStudio-02.07.01.62"), kv("BambuStudio:3mfVersion", "1"),
      kv("Title", "Bear"), kv("Designer", "Malu76"), kv("Description", "<p>long</p>"), kv("License", "[]"),
      kv("DesignModelId", "US60bb"), kv("DesignRegion", " "), kv("Origin", "original"),
      kv("Thumbnail_Small", "/Metadata/plate_1_small.png"),
    ]),
  ).toEqual([
    kv("Title", "Bear"), kv("Designer", "Malu76"), kv("Application", "BambuStudio-02.07.01.62"),
    kv("BambuStudio:3mfVersion", "1"), kv("DesignModelId", "US60bb"), kv("Origin", "original"),
  ]);
});

test("the Overview shows the project's key metadata above the plates", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("prusa_tetra.3mf")]);
  await app.waitFor("text:prusa_tetra.3mf");
  for (const text of ["Project", "Title", "Tetrahedron", "Application", "PrusaSlicer-2.8.1"]) expect(app.texts()).toContain(text);
  expect(app.texts()).not.toContain("All metadata (2)");
});

test("pressing a plate in the Overview shows its objects", async () => {
  const app = await openCube();
  await app.press("text:Plate 1");
  expect(app.texts()).toContain("Faces");
  expect(app.texts()).toContain("Cube");
});

test("an object's row says what it has: real overrides, filaments, text, special parts", () => {
  const part = (over: Partial<Part>): Part => ({
    id: 1, name: "", subtype: "normal_part", faceCount: 0, matrix: "", extruder: "", text: null, overrides: [], repairs: [], ...over,
  });
  const obj = (parts: Part[]): Obj => ({ id: 1, name: "o", extruder: "1", faceCount: 0, plates: [1], instanceCount: 1, overrides: [], parts });
  // A part's filament is not an override; the same filament as its object's says nothing.
  expect(extras(obj([part({}), part({ extruder: "1", text: "功\n夫" })]))).toEqual(["Text"]);
  expect(extras(obj([part({}), part({ extruder: "3" })]))).toEqual(["2 filaments"]);
  expect(
    extras(obj([part({ overrides: [{ key: "wall_loops", value: "4" }] }), part({ subtype: "modifier_part" })])),
  ).toEqual(["1 override", "Modifier"]);
});

test("an object's faces: its parts' when they all say, else its own", () => {
  const part = (faceCount: number): Part => ({
    id: 1, name: "", subtype: "normal_part", faceCount, matrix: "", extruder: "", text: null, overrides: [], repairs: [],
  });
  const obj = (faceCount: number, parts: Part[]): Obj => ({ id: 1, name: "", extruder: "1", faceCount, plates: [], instanceCount: 1, overrides: [], parts });
  expect(faces(obj(12, [part(12), part(1036)]))).toBe(1048);
  expect(faces(obj(5000, [part(0), part(0)]))).toBe(5000);
  expect(faces(obj(5000, []))).toBe(5000);
});

test("the Objects tab lists each plate's objects under column headers", async () => {
  const app = await openCube();
  await app.press("Objects (1)");
  for (const text of ["Object", "Filament", "Parts", "Faces", "Plate 1", "1 object", "Cube"]) {
    expect(app.texts()).toContain(text);
  }
  expect(app.texts()).not.toContain("Not on a plate");
});

test("two files' settings compare by key", () => {
  const set = (key: string, value: string, items: string[] | null = null): Setting => ({
    key, value, items, itemLabels: null, changedIn: [],
  });
  const rows = compareSettings(
    [set("layer_height", "0.2"), set("wall_loops", "2"), set("only_a", "1")],
    [set("layer_height", "0.2"), set("wall_loops", "3"), set("only_b", "x")],
  );
  expect(rows.map((r) => [r.key, r.status])).toEqual([
    ["layer_height", "same"], ["only_a", "onlyHere"], ["only_b", "onlyThere"], ["wall_loops", "changed"],
  ]);
  expect(rows[2].here).toBeNull();
  expect(rows[3].there?.value).toBe("3");
});

test("the Overview lists the issues first", async () => {
  const app = await openCube();
  // The section's title, and no tab of its own.
  expect(app.count("text:Issues (3)")).toBe(1);
  expect(app.texts().slice(0, 7)).not.toContain("Issues (3)"); // the header and the four tabs
  expect(app.texts()).toContain("Plate 1 names thumbnail Metadata/plate_1.png, which is not in the archive");
});

test("notes show with the issues", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("prusa_tetra.3mf")]);
  await app.waitFor("text:prusa_tetra.3mf");
  expect(app.texts()).toContain("Issues (1)");
  expect(app.texts()).toContain(
    "Written by PrusaSlicer-2.8.1, not an Orca-family slicer: only the archive, the geometry and the 3MF checks are read",
  );
});

test("previews a file", async () => {
  const app = await openCube();
  await app.press("Files (7)");
  // Folders start collapsed.
  expect(app.texts()).toContain("Metadata/");
  expect(app.texts()).not.toContain("project_settings.config");
  await app.press("Metadata/");
  await app.press("project_settings.config");
  await app.waitFor('text:  "layer_height": "0.2",');
  await app.press("label:Close preview");
  expect(app.texts()).not.toContain('  "layer_height": "0.2",');
  await app.press("3D/");
  await app.press("Objects/");
  await app.press("Cube_1.model");
  await app.waitFor("id:preview");
  expect(app.texts().some((t) => t.startsWith("<?xml"))).toBe(true);
});

test("expands and collapses every folder", async () => {
  const app = await openCube();
  await app.press("Files (7)");
  expect(app.texts()).not.toContain("Cube_1.model");
  await app.press("Expand all");
  // Nested folders open too: 3D/Objects/Cube_1.model shows.
  expect(app.texts()).toContain("Cube_1.model");
  expect(app.texts()).toContain("project_settings.config");
  await expect(app.press("Expand all")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  await app.press("Collapse all");
  expect(app.texts()).not.toContain("Cube_1.model");
  expect(app.texts()).toContain("Metadata/");
  await expect(app.press("Collapse all")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
});

test("a second press on a file closes its preview", async () => {
  const app = await openCube();
  await app.press("Files (7)");
  await app.press("Metadata/");
  await app.press("project_settings.config");
  await app.waitFor("id:preview");
  await app.press("project_settings.config");
  await app.waitUntil(() => !app.texts().includes("Aa"));
  await app.press("project_settings.config");
  await app.waitFor("id:preview");
  // A folder's press leaves the preview open.
  await app.press("_rels/");
  expect(app.texts()).toContain("Aa");
});

test("finds in a preview", async () => {
  const app = await openCube();
  await app.press("Files (7)");
  await app.press("Metadata/");
  await app.press("project_settings.config");
  await app.waitFor("id:find");
  await app.type("id:find", "1.75");
  await app.waitFor("text:4 found");
  await app.press("label:Next match");
  await app.waitFor("text:1 / 4");
  await app.press("label:Next match");
  await app.waitFor("text:2 / 4");
  await app.press("label:Previous match");
  await app.waitFor("text:1 / 4");
  // Kept when another file opens.
  await app.press("model_settings.config");
  await app.waitFor("text:No results");
  expect(app.value("id:find")).toBe("1.75");
  await app.press("project_settings.config");
  await app.type("id:find", "(");
  await app.press(".*");
  await app.waitFor("text:Invalid regex");
});

test("Enter right after typing goes to the first match", async () => {
  const app = await openCube();
  await app.press("Files (7)");
  await app.press("Metadata/");
  await app.press("project_settings.config");
  await app.waitFor("id:find");
  await app.type("id:find", "1.75");
  // Before the pause that starts a search while typing.
  await app.submit("id:find");
  await app.waitFor("text:1 / 4");
});

test("the preview's icon buttons have names", async () => {
  const app = await openCube();
  await app.press("Files (7)");
  await app.press("Metadata/");
  await app.press("project_settings.config");
  await app.waitFor("id:find");
  await app.type("id:find", "1.75");
  await app.press("label:Next match");
  await app.waitFor("text:1 / 4");
  await app.press("label:Previous match");
  await app.waitFor("text:4 / 4");
  await app.press("label:Match case");
  await app.press("label:Regular expression");
  await app.press("label:Close preview");
  await app.waitUntil(() => !app.texts().includes("Aa"));
});

test("the file tree counts numbers by value, and sums each folder's sizes", () => {
  const entry = (name: string, size = 1): Entry => ({ name, size, compressedSize: size / 2, kind: "other" });
  const tree = buildTree(["M/pick_10.png", "M/pick_2.png", "M/pick_1.png", "M/plate_1.png"].map((n) => entry(n, 4)));
  expect(tree[0].folder?.children.map((r) => r.label)).toEqual(["pick_1.png", "pick_2.png", "pick_10.png", "plate_1.png"]);
  expect(tree[0].folder).toMatchObject({ count: 4, size: 16, compressed: 8 });
  expect(["a10", "a9", "a", "b1", "a09", "a1b"].sort(byName)).toEqual(["a", "a1b", "a9", "a09", "a10", "b1"]);
});

test("the arrow keys move through the file tree", () => {
  const entry = (name: string): Entry => ({ name, size: 1, compressedSize: 1, kind: "other" });
  const tree = buildTree(["3D/Objects/Cube_1.model", "3D/3dmodel.model", "Metadata/a.config", "[Content_Types].xml"].map(entry));
  const open = new Set(["dir:3D/", "dir:3D/Objects/"]);
  const rows = visibleRows(tree, open);
  // 3D/ ▾, Objects/ ▾, Cube_1.model, 3dmodel.model, Metadata/ ▸, [Content_Types].xml
  expect(rows.map((r) => r.id)).toEqual([
    "dir:3D/", "dir:3D/Objects/", "3D/Objects/Cube_1.model", "3D/3dmodel.model", "dir:Metadata/", "[Content_Types].xml",
  ]);
  const key = (id: string, k: "up" | "down" | "left" | "right") => treeKeyAction(rows, open, id, k);
  expect(key("dir:3D/", "up")).toBe(null);
  expect(key("dir:3D/", "down")).toEqual({ focus: "dir:3D/Objects/" });
  expect(key("[Content_Types].xml", "down")).toBe(null);
  expect(key("3D/3dmodel.model", "up")).toEqual({ focus: "3D/Objects/Cube_1.model" });
  // Right: a closed folder opens, an open one goes to its first child, a file does nothing.
  expect(key("dir:Metadata/", "right")).toEqual({ expand: "dir:Metadata/" });
  expect(key("dir:3D/", "right")).toEqual({ focus: "dir:3D/Objects/" });
  expect(key("3D/3dmodel.model", "right")).toBe(null);
  // Left: an open folder closes, anything else goes to its folder, the top level stays.
  expect(key("dir:3D/Objects/", "left")).toEqual({ collapse: "dir:3D/Objects/" });
  expect(key("3D/Objects/Cube_1.model", "left")).toEqual({ focus: "dir:3D/Objects/" });
  expect(key("dir:Metadata/", "left")).toBe(null);
  expect(key("[Content_Types].xml", "left")).toBe(null);
});

test("reports a file that is not a 3MF", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [local("./Cargo.toml")]);
  await app.waitFor("text:not a 3MF (zip) archive: invalid Zip archive: Could not find EOCD");
});

const report = async (name: string) => JSON.parse(await Inspector.open(fixturePath(name))) as Report;

test("two projects compare plate by plate, objects by name", async () => {
  const d = compareProjects(await report("cube_v2.3mf"), await report("cube.3mf"));
  expect(d.plates.map((p) => [p.index, p.status])).toEqual([[1, "changed"], [2, "onlyHere"]]);
  expect(d.plates[0].changes).toEqual([{ label: "Name", here: "Main", there: "—" }]);
  const cube = d.plates[0].objects[0];
  expect([cube.name, cube.status]).toEqual(["Cube", "changed"]);
  expect(cube.changes).toEqual([
    { label: "Filament", here: "2", there: "0" },
    { label: "layer_height", here: "0.28", there: "—" },
  ]);
  expect(d.objects).toEqual({ changed: 1, moved: 0, onlyHere: 0, onlyThere: 0 });
  expect(diffSummary(d)).toBe("2 plates and 1 object differ");
});

test("a project compared with itself has no differences", async () => {
  const d = compareProjects(await report("cube.3mf"), await report("cube.3mf"));
  expect(d.plates.every((p) => p.status === "same")).toBe(true);
  expect(diffSummary(d)).toBe("no differences");
});

test("objects of one name pair in order; one on another plate has moved", () => {
  const obj = (id: number, name: string, extruder = "1"): Obj => ({
    id, name, extruder, faceCount: 12, plates: [], instanceCount: 1, overrides: [], parts: [],
  });
  const plate = (index: number, ids: number[]): Plate => ({
    index, name: "", locked: false, thumbnail: null, filamentMaps: "",
    instances: ids.map((objectId) => ({ objectId, instanceId: 0, objectName: "" })), slice: null,
  });
  const project = (objects: Obj[], plates: Plate[]) => ({ objects, plates, settings: [] }) as unknown as Report;
  const here = project([obj(1, "Leg"), obj(2, "Leg", "2"), obj(3, "Top")], [plate(1, [1, 2]), plate(2, [3])]);
  const there = project([obj(7, "Leg"), obj(8, "Leg"), obj(9, "Top"), obj(10, "Foot")], [plate(1, [7, 8, 9]), plate(2, [10])]);
  const d = compareProjects(here, there);
  const statuses = d.plates.map((p) => p.objects.map((o) => `${o.name}:${o.status}`));
  expect(statuses).toEqual([
    ["Leg:same", "Leg:changed", "Top:moved"],
    ["Top:moved", "Foot:onlyThere"],
  ]);
  expect(d.plates[0].objects[2].here).toBe("On Plate 2");
  expect(d.objects).toEqual({ changed: 1, moved: 1, onlyHere: 0, onlyThere: 1 });
});

test("parts compare by name: kind, filament, their own settings", () => {
  const part = (id: number, name: string, extra: Partial<Part> = {}): Part => ({
    id, name, subtype: "normal_part", faceCount: 0, matrix: "", extruder: "", text: null, overrides: [], repairs: [], ...extra,
  });
  const obj = (parts: Part[]): Obj => ({ id: 1, name: "A", extruder: "1", faceCount: 0, plates: [], instanceCount: 1, overrides: [], parts });
  const changes = objectChanges(
    obj([part(1, "Body"), part(2, "Mod", { subtype: "modifier_part", overrides: [{ key: "infill", value: "40%" }] })]),
    obj([part(1, "Body", { extruder: "2" }), part(2, "Mod", { subtype: "modifier_part" }), part(3, "Logo", { text: "Hi" })]),
  );
  expect(changes).toEqual([
    { label: "Parts", here: "2", there: "3" },
    { label: "Part “Body” filament", here: "—", there: "2" },
    { label: "Part “Mod” infill", here: "40%", there: "—" },
    { label: "Part “Logo”", here: "—", there: "Text" },
  ]);
});

test("the Overview compares the projects' facts side by side", async () => {
  const sections = compareOverview(await report("cube_v2.3mf"), await report("bambu_plate.3mf"));
  expect(sections.map((s) => s.title)).toEqual(["Project", "Print", "Filaments"]);
  const print = Object.fromEntries(sections[1].rows.map((r) => [r.label, [r.here, r.there]]));
  expect(print.Plates).toEqual(["2", "1"]);
  expect(print.Issues[0]).toBe("4");
  const first = sections[2].rows[0];
  expect(first.label).toBe("Filament 1");
  expect(first.hereColor).toBe("#008CB3");
});

test("the objects' differences in words", () => {
  expect(objectsInWords({ changed: 1, moved: 0, onlyHere: 2, onlyThere: 0 })).toBe("1 differs · 2 only in this file");
  expect(objectsInWords({ changed: 0, moved: 0, onlyHere: 0, onlyThere: 0 })).toBe("None differ");
});

test("the header compares with a recent file, which goes first in the recent files", async () => {
  const recent = [fixturePath("cube.3mf"), fixturePath("cube_v2.3mf")];
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify(recent) } });
  await app.waitFor("text:Recent");
  await app.press("label:cube.3mf");
  await app.waitFor("text:Plate 1");
  await app.press("label:Compare With Recent");
  // The open file is not offered, nor emptying the list: it is the opening's too.
  expect(app.menu()?.map((e) => e.label)).toEqual(["cube_v2.3mf"]);
  await app.chooseMenuItem("cube_v2.3mf");
  await app.waitFor("text:Stop comparing");
  expect(app.texts()).toContain("Differences");
  expect(JSON.parse(app.storage().recent)).toEqual([fixturePath("cube_v2.3mf"), fixturePath("cube.3mf")]);
});

test("two projects dropped together compare", async () => {
  const app = await open("./App.tsx", desktop);
  expect(app.texts()).toContain("Compare two files…");
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf"), fixture("cube_v2.3mf")]);
  await app.waitFor("text:Stop comparing");
  expect(app.texts()).toContain("Differences");
  const recent = JSON.parse(app.storage().recent) as string[];
  expect([...recent].sort()).toEqual([fixturePath("cube.3mf"), fixturePath("cube_v2.3mf")]);
});

test("three projects dropped together say to choose two", async () => {
  const app = await open("./App.tsx", desktop);
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf"), fixture("cube_v2.3mf"), fixture("bambu_plate.3mf")]);
  await app.waitFor("text:Choose two .3mf files to compare, not 3.");
});

test("a recent file's context menu compares it with another", async () => {
  const recent = [fixturePath("cube.3mf"), fixturePath("cube_v2.3mf"), "/gone/old.3mf"];
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify(recent) } });
  await app.waitFor("text:Recent");
  await app.rightClick("label:cube.3mf");
  expect(app.menu()?.map((e) => `${e.label}${e.disabled ? " (disabled)" : ""}`)).toEqual([
    "Open",
    "Compare With > cube_v2.3mf",
    "Compare With > old.3mf (disabled)",
    "Compare With > Other File…",
    "Remove from Recent",
  ]);
  await app.chooseMenuItem("Compare With > cube_v2.3mf");
  await app.waitFor("text:Stop comparing");
  // The file right-clicked is the one open.
  expect(app.texts()).toContain("cube.3mf (this file)");
});

test("Compare With › Other File… opens nothing until a file is chosen", async () => {
  const recent = [fixturePath("cube.3mf"), fixturePath("cube_v2.3mf")];
  const app = await open("./App.tsx", { ...desktop, storage: { recent: JSON.stringify(recent) } });
  await app.waitFor("text:Recent");
  await app.rightClick("label:cube.3mf");
  // Headless, the open dialog is cancelled (or cannot show): either way nothing opens.
  await app.chooseMenuItem("Compare With > Other File…");
  expect(app.texts()).toContain("Compare two files…");
  expect(app.texts()).not.toContain("Overview");
});

test("a Chinese system shows the interface in Chinese", async () => {
  const app = await open("./App.tsx", { ...desktop, locale: "zh-Hans-CN" });
  expect(app.texts()).toContain("打开 3MF…");
  expect(app.texts()).toContain("对比两个文件…");
  await app.dropFiles("3MF Inspector", [fixture("cube.3mf")]);
  await app.waitFor("text:cube.3mf");
  for (const text of ["概览", "对象 (1)", "参数 (21)", "文件 (7)", "问题 (3)", "盘 (1)"]) expect(app.texts()).toContain(text);
  // The parser's issues too, by their codes.
  expect(app.texts()).toContain("盘 1 指定的缩略图 Metadata/plate_1.png 不在 3MF 文件里");
  // Keys stay the file's.
  expect(app.texts()).toContain("Application");
});

test("the language is chosen from its menu and kept", async () => {
  const app = await open("./App.tsx", desktop);
  expect(app.texts()).toContain("English");
  await app.press("label:Language");
  expect(app.menu()?.map((e) => `${e.label}${e.checked ? " ✓" : ""}`)).toEqual(["System ✓", "English", "中文"]);
  // The button says the language shown: the system's (English here) until one is chosen.
  expect(app.texts()).toContain("English");
  await app.chooseMenuItem("中文");
  expect(app.texts()).toContain("打开 3MF…");
  expect(app.texts()).toContain("中文");
  expect(app.storage()).toMatchObject({ language: "zh" });
  // A saved choice wins over the system's language.
  const again = await open("./App.tsx", { ...desktop, locale: "zh-Hans-CN", storage: { language: "en" } });
  await again.waitFor("text:Open 3MF…");
});

test("issues are said in both languages, English as the parser says it", async () => {
  // That every code the parser has is here is the parser's test (`issue_codes_are_in_both_languages`).
  expect(Object.keys(zh.issues).sort()).toEqual(Object.keys(en.issues).sort());
  for (const name of ["cube.3mf", "cube_v2.3mf", "bambu_plate.3mf", "geometry_only.3mf", "prusa_tetra.3mf"]) {
    for (const issue of (await report(name)).issues) {
      const say = en.issues[issue.code as keyof typeof en.issues];
      expect(say(issue.params)).toBe(issue.message);
    }
  }
});

test("a menu of recent files with none says so", () => {
  expect(recentMenu([], [], noActions).map((i) => ("label" in i ? [i.label, i.disabled] : "-"))).toEqual([["No recent files", true]]);
  expect(recentMenu([], [], noActions, undefined, "Clear Recent").map((i) => ("label" in i ? i.label : "-"))).toEqual([
    "No recent files", "-", "Clear Recent",
  ]);
});
