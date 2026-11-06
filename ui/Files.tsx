import { cleanup, computed, effect, Image, keymap, List, resource, signal, Text, token, View, type ImageAsset, type InputRef, type Signal } from "nsh";
import collapseAllIcon from "./icons/collapse-all.svg";
import expandAllIcon from "./icons/expand-all.svg";
import { Button, Editor, Input, ResizablePanel, ResizablePanelGroup, type EditorRef, type EditorSearchResult } from "nsh/base";
import { Inspector, type FilePreview } from "3mf-inspector/native";
import { Badge, type BadgeTone, focusRing, focusRingInset, formatBytes } from "./common";
import type { Entry, Issue } from "./types";

function ImagePreview(props: { path: string; entry: string }) {
  const src = resource(
    () => ({ path: props.path, entry: props.entry }),
    (s) => Inspector.image(s.path, s.entry),
  );
  return (
    <View class="flex-1 items-center justify-center p-4 bg-muted">
      <If when={src()} else={<Text class="text-sm text-muted-foreground">{src.error() ? `Cannot show image: ${src.error()}` : "Reading…"}</Text>}>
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

function Toggle(props: { label: string; tooltip: string; on: Signal<boolean> }) {
  return (
    <Button
      selected={props.on()}
      onPress={() => props.on.update((v) => !v)}
      tooltip={props.tooltip}
      accessibilityLabel={props.tooltip}
      class={`group rounded px-1.5 py-0.5 hover:bg-muted selected:bg-primary ${focusRing}`}
    >
      <Text class="text-xs font-mono text-muted-foreground group-selected:text-primary-foreground">{props.label}</Text>
    </Button>
  );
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
    if (r.error) return "Invalid regex";
    if (r.count === 0) return "No results";
    const total = r.count >= 10000 ? "10000+" : String(r.count);
    return r.current == null ? `${total} found` : `${r.current + 1} / ${total}`;
  };
  return (
    <View class="flex-row items-center gap-1.5 px-3 py-1.5 border-b border-border">
      <Input
        ref={(r) => (input = r)}
        testID="find"
        class="flex-1 rounded-md border border-input px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground"
        placeholder={`Find (${keymap.label("mod+f")})`}
        value={props.find.query()}
        onChange={(e) => props.find.query.set(e.value)}
        submitBehavior="submit"
        onSubmit={() => props.onNext()}
      />
      <Text
        class={`text-xs ${props.result?.error ? "text-destructive" : "text-muted-foreground"}`}
        style={{ minWidth: 76, textAlign: "right" }}
        tooltip={props.result?.error ?? undefined}
      >
        {status()}
      </Text>
      <Toggle label="Aa" tooltip="Match case" on={props.find.caseSensitive} />
      <Toggle label=".*" tooltip="Regular expression" on={props.find.regex} />
      <Button
        onPress={props.onPrevious}
        tooltip={`Previous match (${keymap.label("mod+shift+g")})`}
        accessibilityLabel="Previous match"
        class={`rounded px-1.5 py-0.5 hover:bg-muted ${focusRing}`}
      >
        <Text class="text-sm text-muted-foreground">↑</Text>
      </Button>
      <Button
        onPress={props.onNext}
        tooltip={`Next match (${keymap.label("mod+g")}, Enter)`}
        accessibilityLabel="Next match"
        class={`rounded px-1.5 py-0.5 hover:bg-muted ${focusRing}`}
      >
        <Text class="text-sm text-muted-foreground">↓</Text>
      </Button>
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
        else={<Text class="p-4 text-sm text-muted-foreground">{preview.error() ? `Cannot read: ${preview.error()}` : "Reading…"}</Text>}
      >
        {(p) => (
          <If
            when={!p().binary}
            else={
              <View class="flex-1 items-center justify-center p-4">
                <Text class="text-sm text-muted-foreground">Binary file: preview not supported</Text>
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
        <Button
          onPress={props.onClose}
          tooltip="Close preview"
          accessibilityLabel="Close preview"
          class={`rounded px-2 py-0.5 hover:bg-muted ${focusRing}`}
        >
          <Text class="text-sm text-muted-foreground">✕</Text>
        </Button>
      </View>
      <If when={props.entry.kind === "image"} else={<TextPreview path={props.path} entry={props.entry} find={props.find} />}>
        <ImagePreview path={props.path} entry={props.entry.name} />
      </If>
    </View>
  );
}

/** A row of the file tree: a folder (`dir:3D/Objects/`) or a file (its name). */
interface Row {
  id: string;
  label: string;
  depth: number;
  /** A folder's files, all levels down, and their size. */
  folder?: { count: number; size: number; children: Row[] };
  entry?: Entry;
}

/** The archive's entries as folders and files, folders first, each by name. */
function buildTree(entries: Entry[]): Row[] {
  const root: Row = { id: "", label: "", depth: -1, folder: { count: 0, size: 0, children: [] } };
  const dirs = new Map<string, Row>([["", root]]);
  for (const e of entries) {
    const parts = e.name.split("/");
    let parent = root;
    let prefix = "";
    for (const dir of parts.slice(0, -1)) {
      prefix += `${dir}/`;
      let row = dirs.get(prefix);
      if (!row) {
        row = { id: `dir:${prefix}`, label: dir, depth: parent.depth + 1, folder: { count: 0, size: 0, children: [] } };
        dirs.set(prefix, row);
        parent.folder!.children.push(row);
      }
      row.folder!.count++;
      row.folder!.size += e.size;
      parent = row;
    }
    parent.folder!.children.push({ id: e.name, label: parts[parts.length - 1], depth: parent.depth + 1, entry: e });
  }
  for (const row of dirs.values()) {
    row.folder!.children.sort((a, b) => Number(!a.folder) - Number(!b.folder) || a.label.localeCompare(b.label));
  }
  return root.folder!.children;
}

/** The rows shown: each folder's children while it is expanded. */
function visibleRows(rows: Row[], expanded: Set<string>, out: Row[] = []): Row[] {
  for (const row of rows) {
    out.push(row);
    if (row.folder && expanded.has(row.id)) visibleRows(row.folder.children, expanded, out);
  }
  return out;
}

/** A small icon button: `label` is its tooltip and what screen readers say. */
function IconButton(props: { icon: ImageAsset; label: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Button
      disabled={props.disabled}
      onPress={props.onPress}
      tooltip={props.label}
      accessibilityLabel={props.label}
      class={`rounded p-1 hover:bg-muted disabled:opacity-30 ${focusRing}`}
    >
      <Image src={props.icon} style={{ width: 16, height: 16, tintColor: token("foreground") }} />
    </Button>
  );
}

/** A kind of entry in its own color; "other" stays neutral. */
const kindTone = (kind: Entry["kind"]): BadgeTone => (kind === "other" ? "muted" : kind);

/** A row of the tree: pressed, never selected as text (the window's texts are selectable). */
function FileRow(props: { row: Row; expanded: boolean; previewed: boolean; compact: boolean; onPress: () => void }) {
  const row = () => props.row;
  return (
    <Button
      selected={props.previewed}
      onPress={props.onPress}
      class={`flex-row items-center gap-2 pr-5 py-1.5 border-b border-border hover:bg-muted selected:bg-accent select-none ${focusRingInset}`}
      style={{ paddingLeft: 12 + row().depth * 18 }}
    >
      <If
        when={row().entry}
        else={
          <>
            <Text class="text-xs text-muted-foreground" style={{ width: 14 }}>{props.expanded ? "▾" : "▸"}</Text>
            <Text class="text-foreground text-sm font-mono font-medium flex-1" style={{ numberOfLines: 1 }}>{row().label}/</Text>
            <Text class="text-xs text-muted-foreground">
              {row().folder?.count} {row().folder?.count === 1 ? "file" : "files"} · {formatBytes(row().folder?.size ?? 0)}
            </Text>
          </>
        }
      >
        {(e) => (
          <>
            {/* Where a folder has its chevron: names line up with their sibling folders'. */}
            <View style={{ width: 14 }} />
            <Text class="text-foreground text-sm font-mono flex-1" style={{ numberOfLines: 1, textOverflow: "ellipsis-middle" }}>
              {row().label}
            </Text>
            <View class="flex-row" style={{ width: 64, justifyContent: "flex-end" }}>
              <Badge label={e().kind} tone={kindTone(e().kind)} />
            </View>
            <Text class="text-xs text-muted-foreground" style={{ width: 80, textAlign: "right" }}>{formatBytes(e().size)}</Text>
            <If when={!props.compact}>
              <Text class="text-xs text-muted-foreground" style={{ width: 90, textAlign: "right" }}>{formatBytes(e().compressedSize)} zip</Text>
            </If>
          </>
        )}
      </If>
    </Button>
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
  const press = (row: Row) => {
    if (row.entry) return previewed.set(previewed() === row.id ? null : row.id);
    expanded.update((open) => {
      const next = new Set(open);
      if (!next.delete(row.id)) next.add(row.id);
      return next;
    });
  };
  return (
    <ResizablePanelGroup class="flex-1" handleClass="bg-transparent">
      <ResizablePanel minSize={320} size={current() ? 480 : null}>
        <View class="flex-1">
          <View class="flex-row items-center gap-1 pl-5 pr-3 py-1.5 border-b border-border">
            <Text class="text-xs text-muted-foreground flex-1" style={{ numberOfLines: 1 }}>
              {props.entries.length} files · {formatBytes(total())} uncompressed{current() ? "" : " · click a file to preview it"}
            </Text>
            <IconButton
              icon={expandAllIcon}
              label="Expand all"
              disabled={folderIds().length === 0 || allExpanded()}
              onPress={() => expanded.set(new Set(folderIds()))}
            />
            <IconButton icon={collapseAllIcon} label="Collapse all" disabled={expanded().size === 0} onPress={() => expanded.set(new Set())} />
          </View>
          <List each={rows()} keyExtractor={(r) => r.id} class="flex-1">
            {(r) => (
              <FileRow
                row={r()}
                expanded={expanded().has(r().id)}
                previewed={previewed() === r().id}
                compact={current() !== null}
                onPress={() => press(r())}
              />
            )}
          </List>
        </View>
      </ResizablePanel>
      <ResizablePanel minSize={320} visible={current() !== null}>
        <If when={current()}>{(e) => <FilePreview path={props.path} entry={e()} find={find} onClose={() => previewed.set(null)} />}</If>
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}

const icons = { error: "✖", warning: "⚠", info: "ℹ" } as const;
const iconClasses = { error: "text-destructive", warning: "text-warning", info: "text-info" } as const;

export function Issues(props: { issues: Issue[] }) {
  return (
    <View class="flex-1">
      <If when={props.issues.length > 0} else={<Text class="p-5 text-muted-foreground">✓ No issues found.</Text>}>
        <List each={props.issues} class="flex-1">
          {(i) => (
            <View class="flex-row gap-3 px-5 py-2 border-b border-border items-start">
              <Text class={iconClasses[i().level]} style={{ width: 16 }}>{icons[i().level]}</Text>
              <Text class="text-foreground text-sm flex-1">{i().message}</Text>
            </View>
          )}
        </List>
      </If>
    </View>
  );
}
