import { cleanup, computed, effect, Image, keymap, List, resource, signal, Text, token, View, type InputRef, type ListRef, type Signal, type ViewRef } from "nsh";
import { Button, Editor, ResizablePanel, ResizablePanelGroup, type EditorRef, type EditorSearchResult } from "nsh/base";
import { Inspector, type FilePreview } from "3mf-inspector/native";
import { formatBytes } from "./common";
import { Badge, type BadgeTone, focusRingInset, hint, IconButton, TextField, ToggleButton } from "./controls";
import chevronDownIcon from "./icons/chevron-down.svg";
import chevronUpIcon from "./icons/chevron-up.svg";
import closeIcon from "./icons/close.svg";
import collapseAllIcon from "./icons/collapse-all.svg";
import expandAllIcon from "./icons/expand-all.svg";
import { t } from "./i18n";
import type { Entry } from "./types";

/** An image of the archive, on the thumbnails' light ground once it shows (a black model stays
 * visible in dark mode); its "Reading…" or error on the theme's, where muted text reads. */
function ImagePreview(props: { path: string; entry: string }) {
  const src = resource(
    () => ({ path: props.path, entry: props.entry }),
    (s) => Inspector.image(s.path, s.entry),
  );
  return (
    <View
      class="flex-1 items-center justify-center p-4 bg-muted"
      style={{ backgroundColor: src() ? token("thumbnail") : undefined }}
    >
      <If when={src()} else={<Text class="text-sm text-muted-foreground">{src.error() ? t().files.cannotShowImage(String(src.error())) : t().files.reading}</Text>}>
        {(s) => <Image src={s()} class="size-full" style={{ objectFit: "contain" }} />}
      </If>
    </View>
  );
}

// The last few previews, so switching back to a file shows it at once. Keyed
// by the entry object, which each opening of a project makes anew: a project
// changed on disk and opened again is read again.
const cache = new Map<Entry, Promise<FilePreview>>();
function loadPreview(path: string, entry: Entry): Promise<FilePreview> {
  let preview = cache.get(entry);
  if (preview) cache.delete(entry);
  else preview = Inspector.preview(path, entry.name);
  cache.set(entry, preview); // most recent last
  preview.catch(() => cache.delete(entry));
  while (cache.size > 4) cache.delete(cache.keys().next().value!);
  return preview;
}

/** What the preview's find bar looks for: kept as files change. */
export interface Find {
  query: Signal<string>;
  caseSensitive: Signal<boolean>;
  regex: Signal<boolean>;
}

function FindBar(props: { find: Find; result: EditorSearchResult | null; onNext: () => void; onPrevious: () => void }) {
  let input: InputRef | undefined;
  keymap.bind({
    "mod+f": () => input?.focus(),
    "mod+g": () => props.onNext(),
    "mod+shift+g": () => props.onPrevious(),
  });
  const status = () => {
    const r = props.result;
    if (!props.find.query() || !r) return "";
    if (r.error) return t().files.invalidRegex;
    if (r.count === 0) return t().files.noResults;
    const total = r.count >= 10000 ? "10000+" : String(r.count);
    return r.current == null ? t().files.found(total) : `${r.current + 1} / ${total}`;
  };
  return (
    <View class="flex-row items-center gap-1.5 px-3 py-1.5 border-b border-border">
      <TextField
        ref={(r) => (input = r)}
        testID="find"
        placeholder={t().files.find(keymap.label("mod+f"))}
        value={props.find.query()}
        onChange={(q) => props.find.query.set(q)}
        onSubmit={() => props.onNext()}
      />
      <Text
        class={`min-w-20 text-right text-xs ${props.result?.error ? "text-destructive" : "text-muted-foreground"}`}
        tooltip={hint(props.result?.error)}
      >
        {status()}
      </Text>
      <ToggleButton
        label="Aa"
        description={t().files.matchCase}
        selected={props.find.caseSensitive()}
        onPress={() => props.find.caseSensitive.update((v) => !v)}
      />
      <ToggleButton
        label=".*"
        description={t().files.regex}
        selected={props.find.regex()}
        onPress={() => props.find.regex.update((v) => !v)}
      />
      <IconButton icon={chevronUpIcon} label={t().files.previous} shortcut={keymap.label("mod+shift+g")} onPress={props.onPrevious} />
      <IconButton icon={chevronDownIcon} label={t().files.next} shortcut={keymap.label("mod+g")} onPress={props.onNext} />
    </View>
  );
}

function TextPreview(props: { path: string; entry: Entry; find: Find }) {
  let editor: EditorRef | undefined;
  const result = signal<EditorSearchResult | null>(null);
  // The editor searches its whole text on each change of the query: on a
  // 46 MB model that is ~150 ms, so it gets the query once typing pauses.
  const query = signal(props.find.query());
  effect(() => {
    const q = props.find.query();
    const timer = setTimeout(() => query.set(q), 150);
    cleanup(() => clearTimeout(timer));
  });
  const search = computed(() =>
    query() ? { query: query(), caseSensitive: props.find.caseSensitive(), regex: props.find.regex() } : null,
  );
  // Enter and the arrows search what is typed now, not what the pause left.
  const run = (command: "findNext" | "findPrevious") => {
    query.set(props.find.query());
    editor?.run(command);
  };
  const preview = resource(
    () => ({ path: props.path, entry: props.entry }),
    (s) => {
      result.set(null);
      return loadPreview(s.path, s.entry);
    },
  );
  return (
    <View class="flex-1">
      <If
        when={preview()}
        else={<Text class="p-4 text-sm text-muted-foreground">{preview.error() ? t().files.cannotRead(String(preview.error())) : t().files.reading}</Text>}
      >
        {(p) => (
          <If
            when={!p().binary}
            else={
              <View class="flex-1 items-center justify-center p-4">
                <Text class="text-sm text-muted-foreground">{t().files.binary}</Text>
              </View>
            }
          >
            <View class="flex-1">
              <FindBar
                find={props.find}
                result={result()}
                onNext={() => run("findNext")}
                onPrevious={() => run("findPrevious")}
              />
              {/* One editor per preview: a new one searches its text from the start. */}
              <Each of={[p()]} key={(q) => q}>
                {(q) => (
                  <Editor
                    ref={(r) => (editor = r)}
                    testID="preview"
                    class="flex-1"
                    value={q().text}
                    language={q().language ?? null}
                    foldRanges={q().folds}
                    search={search()}
                    onSearchChange={(e) => result.set(e.result)}
                    readOnly
                    activeLine={false}
                    scrollBeyondLastLine={false}
                    fontSize={12}
                    lineHeight={18}
                  />
                )}
              </Each>
            </View>
          </If>
        )}
      </If>
    </View>
  );
}

function FilePreview(props: { path: string; entry: Entry; find: Find; onClose: () => void }) {
  return (
    <View class="flex-1 border-l border-border">
      <View class="flex-row items-center gap-2 px-4 py-2 border-b border-border">
        <Text class="text-foreground text-sm font-mono flex-1" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
          {props.entry.name}
        </Text>
        <Text class="text-xs text-muted-foreground">{formatBytes(props.entry.size)}</Text>
        <IconButton icon={closeIcon} label={t().files.closePreview} onPress={props.onClose} />
      </View>
      <If when={props.entry.kind === "image"} else={<TextPreview path={props.path} entry={props.entry} find={props.find} />}>
        <ImagePreview path={props.path} entry={props.entry.name} />
      </If>
    </View>
  );
}

/** A row of the file tree: a folder (`dir:3D/Objects/`) or a file (its name). */
export interface Row {
  id: string;
  label: string;
  depth: number;
  /** A folder's files, all levels down, and their size and compressed size. */
  folder?: { count: number; size: number; compressed: number; children: Row[] };
  entry?: Entry;
}

/** Names in the order people count: "pick_2" before "pick_10". Runs of digits compare by value,
 * the rest as text (QuickJS's `localeCompare` takes no `numeric` option). */
export function byName(a: string, b: string): number {
  const runs = (s: string) => s.match(/\d+|\D+/g) ?? [];
  const [x, y] = [runs(a), runs(b)];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const [p, q] = [x[i], y[i]];
    const numbers = /^\d/.test(p) && /^\d/.test(q);
    const order = numbers ? Number(p) - Number(q) || p.length - q.length : p.localeCompare(q);
    if (order !== 0) return order;
  }
  return x.length - y.length;
}

/** The archive's entries as folders and files, folders first, each by name (numbers by value). */
export function buildTree(entries: Entry[]): Row[] {
  const root: Row = { id: "", label: "", depth: -1, folder: { count: 0, size: 0, compressed: 0, children: [] } };
  const dirs = new Map<string, Row>([["", root]]);
  for (const e of entries) {
    const parts = e.name.split("/");
    let parent = root;
    let prefix = "";
    for (const dir of parts.slice(0, -1)) {
      prefix += `${dir}/`;
      let row = dirs.get(prefix);
      if (!row) {
        row = {
          id: `dir:${prefix}`,
          label: dir,
          depth: parent.depth + 1,
          folder: { count: 0, size: 0, compressed: 0, children: [] },
        };
        dirs.set(prefix, row);
        parent.folder!.children.push(row);
      }
      row.folder!.count++;
      row.folder!.size += e.size;
      row.folder!.compressed += e.compressedSize;
      parent = row;
    }
    parent.folder!.children.push({ id: e.name, label: parts[parts.length - 1], depth: parent.depth + 1, entry: e });
  }
  for (const row of dirs.values()) {
    row.folder!.children.sort((a, b) => Number(!a.folder) - Number(!b.folder) || byName(a.label, b.label));
  }
  return root.folder!.children;
}

/** The rows shown: each folder's children while it is expanded. */
export function visibleRows(rows: Row[], expanded: Set<string>, out: Row[] = []): Row[] {
  for (const row of rows) {
    out.push(row);
    if (row.folder && expanded.has(row.id)) visibleRows(row.folder.children, expanded, out);
  }
  return out;
}

/** An arrow key in the tree. */
export type TreeKey = "up" | "down" | "left" | "right";

/** What an arrow key does from the row `id` among the visible `rows`, as file managers do: up and
 * down move; right opens a folder, then goes to its first child; left closes a folder, else goes
 * to the folder around the row. `null`: nothing. */
export function treeKeyAction(
  rows: Row[],
  expanded: Set<string>,
  id: string,
  key: TreeKey,
): { focus: string } | { expand: string } | { collapse: string } | null {
  const at = rows.findIndex((r) => r.id === id);
  if (at < 0) return null;
  const row = rows[at];
  switch (key) {
    case "up":
      return at > 0 ? { focus: rows[at - 1].id } : null;
    case "down":
      return at < rows.length - 1 ? { focus: rows[at + 1].id } : null;
    case "right":
      if (!row.folder) return null;
      if (!expanded.has(row.id)) return { expand: row.id };
      return row.folder.children.length > 0 ? { focus: rows[at + 1].id } : null;
    case "left": {
      if (row.folder && expanded.has(row.id)) return { collapse: row.id };
      const parent = parentFolderId(row.id);
      return parent ? { focus: parent } : null;
    }
    default:
      return null;
  }
}

/** The folder a row is in: `dir:3D/` for `3D/3dmodel.model` and for `dir:3D/Objects/`. */
function parentFolderId(id: string): string | null {
  const path = id.startsWith("dir:") ? id.slice(4, -1) : id;
  const cut = path.lastIndexOf("/");
  return cut < 0 ? null : `dir:${path.slice(0, cut + 1)}`;
}

/** A row's leading inset by its depth in the tree: a level is 16 points (`ps-4`) past
 * the list's 12; deeper levels than these stay at the last. */
// The columns' widths, shared by the header and the rows so they line up.
const typeColumn = "w-16";
const sizeColumn = "w-20";
const compressedColumn = "w-24";

/** What a list cell shows while the row it showed is gone, until the list reuses it. */
const blankRow: Row = { id: "", label: "", depth: 0 };

const indents = ["ps-3", "ps-7", "ps-11", "ps-15", "ps-19", "ps-23"];

/** A kind of entry in its own color; "other" stays neutral. */
const kindTone = (kind: Entry["kind"]): BadgeTone => (kind === "other" ? "muted" : kind);

/** A row of the tree, never selected as text (the window's texts are selectable). A pressable
 * view rather than a `Button`: it reports the keyboard focus (`onFocus`, for the arrow keys) and
 * says whether its folder is expanded, which a `Button` does not; Space and Return press it. */
function FileRow(props: {
  row: Row;
  expanded: boolean;
  previewed: boolean;
  compact: boolean;
  onPress: () => void;
  onFocus: () => void;
  onBlur: () => void;
  /** Called with this cell's view for the row it shows now (cells are reused for other rows). */
  onNode: (node: ViewRef) => () => void;
}) {
  const row = () => props.row;
  let node: ViewRef | undefined;
  effect(() => {
    props.row.id; // again for each row the cell shows
    if (node) cleanup(props.onNode(node));
  });
  return (
    <View
      ref={(n) => (node = n)}
      role="button"
      accessibilityState={{ selected: props.previewed, expanded: row().folder ? props.expanded : undefined }}
      onPress={props.onPress}
      onFocus={props.onFocus}
      onBlur={props.onBlur}
      class={`flex-row items-center gap-2 pe-5 py-1.5 border-b border-border hover:bg-muted selected:bg-accent select-none ${indents[Math.min(row().depth, indents.length - 1)]} ${focusRingInset}`}
    >
      <If
        when={row().entry}
        else={
          <>
            <Text class="w-3.5 text-xs text-muted-foreground">{props.expanded ? "▾" : "▸"}</Text>
            <View class="flex-1 flex-row items-baseline gap-2">
              <Text class="shrink text-foreground text-sm font-mono font-medium" style={{ numberOfLines: 1 }}>
                {row().label}/
              </Text>
              <Text class="text-xs text-muted-foreground">
                {t().files.fileCount(row().folder?.count ?? 0)}
              </Text>
            </View>
            <View class={typeColumn} />
            <Text class={`${sizeColumn} text-right text-xs text-muted-foreground tabular-nums`}>{formatBytes(row().folder?.size ?? 0)}</Text>
            <If when={!props.compact}>
              <Text class={`${compressedColumn} text-right text-xs text-muted-foreground tabular-nums`}>
                {formatBytes(row().folder?.compressed ?? 0)}
              </Text>
            </If>
          </>
        }
      >
        {(e) => (
          <>
            {/* Where a folder has its chevron: names line up with their sibling folders'. */}
            <View class="w-3.5" />
            <Text class="text-foreground text-sm font-mono flex-1" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
              {row().label}
            </Text>
            <View class={`${typeColumn} flex-row justify-end`}>
              <Badge label={t().files.kinds[e().kind] ?? e().kind} tone={kindTone(e().kind)} />
            </View>
            <Text class={`${sizeColumn} text-right text-xs text-muted-foreground tabular-nums`}>{formatBytes(e().size)}</Text>
            <If when={!props.compact}>
              <Text class={`${compressedColumn} text-right text-xs text-muted-foreground tabular-nums`}>
                {formatBytes(e().compressedSize)}
              </Text>
            </If>
          </>
        )}
      </If>
    </View>
  );
}

export function Files(props: { path: string; entries: Entry[] }) {
  /** The file previewed: kept across projects (the same entry opens, a missing one closes). */
  const previewed = signal<string | null>(null);
  /** Folders start collapsed. */
  const expanded = signal(new Set<string>());
  const find: Find = { query: signal(""), caseSensitive: signal(false), regex: signal(false) };
  const byName = computed(() => new Map(props.entries.map((e) => [e.name, e])));
  const tree = computed(() => buildTree(props.entries));
  const rows = computed(() => visibleRows(tree(), expanded()));
  /** Every folder's id, nested ones too. */
  const folderIds = computed(() => {
    const ids: string[] = [];
    const walk = (rows: Row[]) => {
      for (const r of rows) if (r.folder) (ids.push(r.id), walk(r.folder.children));
    };
    walk(tree());
    return ids;
  });
  const allExpanded = () => folderIds().every((id) => expanded().has(id));
  const current = computed(() => byName().get(previewed() ?? "") ?? null);
  const total = () => props.entries.reduce((n, e) => n + e.size, 0);
  const setFolder = (id: string, open: boolean) =>
    expanded.update((folders) => {
      const next = new Set(folders);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  const press = (row: Row) => {
    if (row.entry) return previewed.set(previewed() === row.id ? null : row.id);
    setFolder(row.id, !expanded().has(row.id));
  };

  // The arrow keys move through the tree while one of its rows has the keyboard focus; bound
  // only then, so they stay the tabs' and the other controls' everywhere else.
  /** The row with the keyboard focus. */
  const focused = signal<string | null>(null);
  /** A row to focus once its cell exists (it was scrolled to). */
  const pending = signal<string | null>(null);
  /** The view of each row a cell shows now. */
  const nodes = new Map<string, ViewRef>();
  let list: ListRef | undefined;
  const focusRow = (id: string) => {
    const node = nodes.get(id);
    if (node) return node.focus();
    pending.set(id);
    const index = rows().findIndex((r) => r.id === id);
    if (index >= 0) list?.scrollToIndex({ index });
  };
  const onNode = (id: string, node: ViewRef) => {
    nodes.set(id, node);
    if (pending() === id) {
      pending.set(null);
      node.focus();
    }
    return () => {
      if (nodes.get(id) === node) nodes.delete(id);
    };
  };
  const hasFocus = computed(() => focused() !== null);
  effect(() => {
    if (!hasFocus()) return;
    const arrow = (key: TreeKey) => () => {
      const id = focused();
      const action = id ? treeKeyAction(rows(), expanded(), id, key) : null;
      if (!action) return;
      if ("focus" in action) focusRow(action.focus);
      else if ("expand" in action) setFolder(action.expand, true);
      else setFolder(action.collapse, false);
    };
    cleanup(
      keymap.bind({ up: arrow("up"), down: arrow("down"), left: arrow("left"), right: arrow("right") }, { when: "notEditing", repeat: true }),
    );
  });
  return (
    <ResizablePanelGroup class="flex-1" handleClass="bg-transparent">
      <ResizablePanel minSize={320} size={current() ? 480 : null}>
        <View class="flex-1">
          <View class="flex-row items-center gap-1 pl-5 pr-3 py-1.5 border-b border-border">
            <Text class="text-xs text-muted-foreground flex-1" style={{ numberOfLines: 1 }}>
              {t().files.summary(props.entries.length, formatBytes(total()), current() !== null)}
            </Text>
            <IconButton
              icon={expandAllIcon}
              label={t().files.expandAll}
              disabled={folderIds().length === 0 || allExpanded()}
              onPress={() => expanded.set(new Set(folderIds()))}
            />
            <IconButton icon={collapseAllIcon} label={t().files.collapseAll} disabled={expanded().size === 0} onPress={() => expanded.set(new Set())} />
          </View>
          <View class="flex-row items-center gap-2 ps-3 pe-5 py-1.5 border-b border-border">
            <View class="w-3.5" />
            <Text class="flex-1 text-xs font-medium text-muted-foreground">{t().files.name}</Text>
            <Text class={`${typeColumn} text-right text-xs font-medium text-muted-foreground`}>{t().files.type}</Text>
            <Text class={`${sizeColumn} text-right text-xs font-medium text-muted-foreground`}>{t().files.size}</Text>
            <If when={current() === null}>
              <Text class={`${compressedColumn} text-right text-xs font-medium text-muted-foreground`}>{t().files.compressed}</Text>
            </If>
          </View>
          <List ref={(l) => (list = l)} each={rows()} keyExtractor={(r) => r.id} class="flex-1">
            {(item) => {
              // A cell can read its row once more after the row is gone (a folder collapsed).
              const r = () => item() ?? blankRow;
              return (
                <FileRow
                  row={r()}
                  expanded={expanded().has(r().id)}
                  previewed={previewed() === r().id}
                  compact={current() !== null}
                  onPress={() => press(r())}
                  onFocus={() => focused.set(r().id)}
                  onBlur={() => focused() === r().id && focused.set(null)}
                  onNode={(node) => onNode(r().id, node)}
                />
              );
            }}
          </List>
        </View>
      </ResizablePanel>
      <ResizablePanel minSize={320} visible={current() !== null}>
        <If when={current()}>{(e) => <FilePreview path={props.path} entry={e()} find={find} onClose={() => previewed.set(null)} />}</If>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

